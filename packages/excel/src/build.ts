import { applyScenario, buildGrid, evaluate, type Controls, type Evaluation, type Grid, type Model } from "@ballpark/engine";
import type { Workbook } from "exceljs";
import { col, excelSerial, FMT, NA, Sheet, type Cached } from "./sheet";

export type BuildOptions = {
  /**
   * Store the engine's numbers as cached results next to each formula. They let
   * viewers that do not recalculate (Quick Look, mail previews) show values.
   * The verification script turns this off so a spreadsheet program has to
   * compute every cell itself.
   */
  withResults?: boolean;
  /** Name of the scenario the workbook opens on. Default: the base model. */
  scenario?: string;
  /** YYYY-MM-DD printed on the About sheet. */
  generatedOn: string;
};

export type BuildResult =
  | { ok: true; workbook: Workbook }
  | { ok: false; message: string };

const BASE = "Base";
const GORDON = "Perpetual growth";
const EXIT = "Exit multiple";

const STEP_RATE = 0.005;
const STEP_GROWTH = 0.005;
const STEP_MULTIPLE = 1;
const AXIS = [-2, -1, 0, 1, 2] as const;

const num = (n: number | null | undefined): Cached => (n === null || n === undefined ? "n/m" : n);

function at<T>(items: readonly T[], i: number): T {
  const v = items[i];
  if (v === undefined) throw new Error(`Missing entry at index ${i}`);
  return v;
}

/** Distinct "source (date)" strings, in order, joined for one row. */
function joinSources(fields: readonly { source: string; asOf: string }[]): string {
  const seen: string[] = [];
  for (const f of fields) {
    const s = `${f.source} (${f.asOf})`;
    if (!seen.includes(s)) seen.push(s);
  }
  return seen.join("; ");
}

export async function buildWorkbook(model: Model, controls: Controls, options: BuildOptions): Promise<BuildResult> {
  const evaluated = evaluate(model, controls);
  if (!evaluated.ok) return { ok: false, message: `${evaluated.message} (${evaluated.code})` };
  const base = evaluated.value;
  // Input cells always hold the base model. Calculated cells hold the scenario the workbook opens on.
  let ev = base;
  let live = model;
  const active = model.scenarios?.find((s) => s.name === options.scenario);
  if (options.scenario !== undefined && !active) return { ok: false, message: `The model has no scenario called "${options.scenario}"` };
  if (active) {
    const applied = applyScenario(model, base.rate, active);
    if (!applied.ok) return { ok: false, message: `${applied.error.message} (${applied.error.code})` };
    const run = evaluate(applied.value.model, { method: controls.method, rateOverride: applied.value.rate });
    if (!run.ok) return { ok: false, message: `${run.message} (${run.code})` };
    live = applied.value.model;
    ev = run.value;
  }
  const wr = options.withResults ?? true;

  const gordonGrid = controls.method === "gordon" ? ev.grid : buildGrid(live, "gordon", ev.rate);
  const exitGrid = controls.method === "exit" ? ev.grid : buildGrid(live, "exit", ev.rate);
  if (!gordonGrid || !exitGrid) return { ok: false, message: "Sensitivity axes could not be built (INVALID_AXIS)" };

  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ballpark";
  wb.created = new Date(`${options.generatedOn}T00:00:00Z`);

  const about = new Sheet(wb.addWorksheet("About"), wr);
  const inputs = new Sheet(wb.addWorksheet("Inputs"), wr);
  const scenarioSheet = model.scenarios?.length ? new Sheet(wb.addWorksheet("Scenarios"), wr) : null;
  const optionsSheet = new Sheet(wb.addWorksheet("Options"), wr);
  const waccSheet = new Sheet(wb.addWorksheet("WACC"), wr);
  const dcf = new Sheet(wb.addWorksheet("DCF"), wr);
  const bridge = new Sheet(wb.addWorksheet("Bridge"), wr);
  const sens = new Sheet(wb.addWorksheet("Sensitivity"), wr);
  const comps = new Sheet(wb.addWorksheet("Comps"), wr);
  const football = new Sheet(wb.addWorksheet("Football"), wr);
  const recon = new Sheet(wb.addWorksheet("Reconciliation"), wr);

  const name = (sheet: string, addr: string, nm: string) => {
    const [c, r] = addr.match(/^([A-Z]+)(\d+)$/)?.slice(1) ?? [];
    wb.definedNames.add(`${sheet}!$${c}$${r}`, nm);
  };

  // ---------------------------------------------------------------- Inputs
  inputs.widths([46, 16, 44, 12, 52, 8, 12]);
  inputs.v("A1", "Inputs", { bold: true });
  inputs.v("A2", "Blue values are inputs: change them and everything else recalculates. Source and date record where each figure came from.");
  ["Item", "Value", "Source", "As of", "Note"].forEach((h, i) => inputs.heading(`${col(i + 1)}4`, h));
  let r = 5;
  const section = (title: string) => {
    r += 1;
    inputs.v(`A${r}`, title, { bold: true });
    r += 1;
  };
  type SourcedField = { value: number; source: string; asOf: string; note?: string | undefined };
  const sourcedRow = (label: string, f: SourcedField, fmt: string, nm?: string): string => {
    inputs.v(`A${r}`, label);
    inputs.v(`B${r}`, f.value, { input: true, fmt });
    inputs.v(`C${r}`, f.source);
    inputs.v(`D${r}`, f.asOf);
    if (f.note) inputs.v(`E${r}`, f.note);
    if (nm) name("Inputs", `B${r}`, nm);
    const addr = `Inputs!$B$${r}`;
    r += 1;
    return addr;
  };
  const plainRow = (label: string, value: number | string | null, fmt: string | undefined, note: string, nm?: string, input = true) => {
    inputs.v(`A${r}`, label);
    inputs.v(`B${r}`, value, { input, ...(fmt ? { fmt } : {}) });
    inputs.v(`E${r}`, note);
    if (nm) name("Inputs", `B${r}`, nm);
    const addr = `Inputs!$B$${r}`;
    r += 1;
    return addr;
  };

  const m = model.meta;
  r = 5;
  inputs.v(`A${r}`, "Valuation", { bold: true });
  r += 1;
  plainRow("Company", m.name, undefined, "", undefined, false);
  plainRow("Ticker", m.ticker ?? "", undefined, "", undefined, false);
  plainRow("Currency", m.currency, undefined, "", undefined, false);
  plainRow("Unit", m.unit, undefined, "All money figures in the workbook use this unit, except per-share values.", undefined, false);
  plainRow("Valuation date", excelSerial(m.valuationDate), FMT.date, "", "ValDate");
  const [fyeMonth, fyeDay] = m.fiscalYearEnd.split("-").map(Number) as [number, number];
  plainRow("Fiscal year end, month", fyeMonth, FMT.int, `Fiscal year end ${m.fiscalYearEnd} (MM-DD)`, "FyeMonth");
  plainRow("Fiscal year end, day", fyeDay, FMT.int, "", "FyeDay");
  plainRow("Mid-year discounting (1 = on, 0 = off)", model.settings.midYearConvention ? 1 : 0, FMT.int, "", "MidYear");
  plainRow(
    "Terminal value method",
    controls.method === "gordon" ? GORDON : EXIT,
    undefined,
    `Choose "${GORDON}" or "${EXIT}". Both are always calculated on the DCF sheet.`,
    "TermMethod",
  );
  inputs.ws.getCell(`B${r - 1}`).dataValidation = {
    type: "list",
    allowBlank: false,
    formulae: [`"${GORDON},${EXIT}"`],
  };
  plainRow(
    "Discount rate override (leave blank to use WACC)",
    controls.rateOverride,
    FMT.pct,
    controls.rateOverride === null ? "Blank: the discount rate is the WACC built on the WACC sheet." : "Entered in the interface when this file was exported.",
    "RateOverride",
  );

  section("Operating forecast");
  const a = model.assumptions;
  const growthAddr: string[] = [];
  const marginAddr: string[] = [];
  const firstYear = ev.dcf.fiscal.firstProjectedYear;
  a.revenueGrowth.forEach((g, i) => growthAddr.push(sourcedRow(`Revenue growth, year ${i + 1} (FY${firstYear + i})`, g, FMT.pct)));
  a.ebitMargin.forEach((g, i) => marginAddr.push(sourcedRow(`EBIT margin, year ${i + 1} (FY${firstYear + i})`, g, FMT.pct)));
  sourcedRow("D&A, % of revenue", a.daPctRevenue, FMT.pct, "DaPct");
  sourcedRow("Capex, % of revenue", a.capexPctRevenue, FMT.pct, "CapexPct");
  sourcedRow("Net working capital, % of incremental revenue", a.nwcPctIncrementalRevenue, FMT.pct, "NwcPct");
  sourcedRow("Tax rate on EBIT", a.taxRate, FMT.pct, "TaxRate");

  section("Cost of capital");
  const w = model.wacc;
  sourcedRow("Risk-free rate", w.riskFree, FMT.pct, "RiskFree");
  sourcedRow("Equity risk premium", w.equityRiskPremium, FMT.pct, "Erp");
  plainRow("Beta type", w.beta.kind, undefined, 'Either "levered" or "unlevered". An unlevered beta is relevered at the target structure.', "BetaKind");
  sourcedRow("Beta", w.beta.value, "0.00", "BetaIn");
  sourcedRow("Size premium", w.sizePremium ?? { value: 0, source: "Not provided, treated as 0", asOf: m.valuationDate }, FMT.pct, "SizePrem");
  sourcedRow("Country risk premium", w.countryRiskPremium ?? { value: 0, source: "Not provided, treated as 0", asOf: m.valuationDate }, FMT.pct, "CountryPrem");
  sourcedRow("Pre-tax cost of debt", w.preTaxCostOfDebt, FMT.pct, "PreTaxKd");
  sourcedRow("Target debt / capital", w.targetDebtToCapital, FMT.pct, "DebtToCap");

  section("Terminal value");
  sourcedRow("Perpetual growth rate", model.terminal.growth, FMT.pct, scenarioSheet ? "BaseTermGrowth" : "TermGrowth");
  sourcedRow("Exit multiple (EV / EBITDA)", model.terminal.exitMultiple, FMT.multiple, scenarioSheet ? "BaseExitMultiple" : "ExitMultiple");

  section("Balance sheet and shares");
  const b = model.bridge;
  sourcedRow("Debt", b.debt, FMT.money, "Debt");
  sourcedRow("Lease liabilities", b.leases, FMT.money, "Leases");
  sourcedRow("Minority interest", b.minorityInterest, FMT.money, "Minority");
  sourcedRow("Preferred equity", b.preferred, FMT.money, "PrefEquity");
  sourcedRow("Cash", b.cash, FMT.money, "Cash");
  sourcedRow("Investments", b.investments, FMT.money, "Investments");
  sourcedRow("Basic shares (millions or thousands as in the unit above)", b.shares.basic, FMT.count, "BasicShares");
  sourcedRow("Restricted stock units", b.shares.rsus, FMT.count, "RsuCount");
  r += 1;
  inputs.v(`A${r}`, "Stock options are listed on the Options sheet.");
  r += 1;

  section("Historical figures");
  inputs.v(`A${r - 1}`, "Historical figures", { bold: true });
  inputs.v(`F${r - 1}`, "Year", { bold: true });
  inputs.v(`G${r - 1}`, "Metric", { bold: true });
  const histStart = r;
  const years = [...model.historicals].sort((x, y) => x.year - y.year);
  for (const h of years) {
    const rows: [string, string, SourcedField | undefined, string][] = [
      ["Revenue", "revenue", h.revenue, FMT.money],
      ["EBIT", "ebit", h.ebit, FMT.money],
      ["D&A", "da", h.da, FMT.money],
      ["Capex", "capex", h.capex, FMT.money],
      ["Net income", "netincome", h.netIncome, FMT.money],
    ];
    for (const [label, key, field, fmt] of rows) {
      if (!field) continue;
      sourcedRow(`${label}, FY${h.year}`, field, fmt);
      inputs.v(`F${r - 1}`, h.year);
      inputs.v(`G${r - 1}`, key);
    }
  }
  const histEnd = r - 1;
  const hist = (metric: string, yearExpr: string) =>
    `SUMIFS(Inputs!$B$${histStart}:$B$${histEnd},Inputs!$F$${histStart}:$F$${histEnd},${yearExpr},Inputs!$G$${histStart}:$G$${histEnd},"${metric}")`;
  const latestYear = `MAX(Inputs!$F$${histStart}:$F$${histEnd})`;
  inputs.ws.views = [{ state: "frozen", ySplit: 4 }];

  // ------------------------------------------------------------- Scenarios
  if (scenarioSheet) {
    const list = model.scenarios!;
    const lastC = col(3 + list.length);
    scenarioSheet.widths([44, 16, 12, ...list.map(() => 16)]);
    scenarioSheet.v("A1", "Scenarios", { bold: true });
    scenarioSheet.v("A2", "Choose a scenario in B4 and the whole workbook recalculates. Each column holds changes added to the base inputs; the Inputs sheet does not change.");
    scenarioSheet.v("A4", "Scenario in use", { bold: true });
    scenarioSheet.v("B4", active?.name ?? BASE, { input: true, bold: true });
    scenarioSheet.ws.getCell("B4").dataValidation = { type: "list", allowBlank: false, formulae: [`$C$6:$${lastC}$6`] };
    name("Scenarios", "B4", "ScenarioName");
    ["Change", "In use", BASE, ...list.map((s) => s.name)].forEach((h, i) => scenarioSheet.heading(`${col(i + 1)}6`, h));
    const changes = [
      ["Revenue growth, every year", "revenueGrowth", FMT.pct, "ShiftGrowth"],
      ["EBIT margin, every year", "ebitMargin", FMT.pct, "ShiftMargin"],
      ["Discount rate", "discountRate", FMT.pct, "ShiftRate"],
      ["Perpetual growth rate", "terminalGrowth", FMT.pct, "ShiftTermGrowth"],
      ["Exit multiple (turns)", "exitMultiple", FMT.multiple, "ShiftMultiple"],
    ] as const;
    changes.forEach(([label, key, fmt, nm], i) => {
      const row = 7 + i;
      scenarioSheet.v(`A${row}`, label);
      scenarioSheet.f(`B${row}`, `INDEX($C${row}:$${lastC}${row},MATCH(ScenarioName,$C$6:$${lastC}$6,0))`, active?.[key]?.value ?? 0, { fmt });
      name("Scenarios", `B${row}`, nm);
      scenarioSheet.v(`C${row}`, 0, { fmt });
      list.forEach((s, j) => scenarioSheet.v(`${col(4 + j)}${row}`, s[key]?.value ?? 0, { input: true, fmt }));
    });
    scenarioSheet.v("A13", "Perpetual growth rate used");
    scenarioSheet.f("B13", "BaseTermGrowth+ShiftTermGrowth", live.terminal.growth.value, { fmt: FMT.pct });
    name("Scenarios", "B13", "TermGrowth");
    scenarioSheet.v("A14", "Exit multiple used");
    scenarioSheet.f("B14", "IF(BaseExitMultiple+ShiftMultiple>0,BaseExitMultiple+ShiftMultiple,NA())", live.terminal.exitMultiple.value, { fmt: FMT.multiple });
    name("Scenarios", "B14", "ExitMultiple");
    scenarioSheet.v("A16", "Value per share", { bold: true });
    scenarioSheet.f("B16", "ValuePerShare", ev.perShare ?? NA, { fmt: FMT.price, bold: true });
    scenarioSheet.v("A17", "Ballpark at export (typed in, not a formula)");
    [base.perShare, ...base.scenarios.map((s) => (s.result.ok ? s.result.value.perShare : null))].forEach((p, i) =>
      scenarioSheet.v(`${col(3 + i)}17`, p ?? "n/m", { fmt: FMT.price, align: "right" }),
    );
    ["Source of each change", "Scenario", "As of", "Note"].forEach((h, i) => scenarioSheet.heading(`${col(i + 1)}19`, h));
    let row = 20;
    for (const s of list) {
      for (const [label, key] of changes) {
        const f = s[key];
        if (!f) continue;
        [`${label}: ${f.source}`, s.name, f.asOf, f.note ?? ""].forEach((t, i) => scenarioSheet.v(`${col(i + 1)}${row}`, t));
        row += 1;
      }
    }
  }
  const shifted = (formula: string, nm: string) => (scenarioSheet ? `${formula}+${nm}` : formula);

  // --------------------------------------------------------------- Options
  optionsSheet.widths([12, 18, 12, 44, 12, 22, 22]);
  optionsSheet.v("A1", "Stock options", { bold: true });
  optionsSheet.v("A2", "One row per tranche. The last two columns are helpers for the treasury stock method; leave them as formulas.");
  ["Tranche", "Number of options", "Strike", "Source", "As of", "Options with strike up to this", "Their strike proceeds"].forEach((h, i) =>
    optionsSheet.heading(`${col(i + 1)}4`, h),
  );
  const opts = b.shares.options;
  const optFirst = 5;
  const optLast = optFirst + opts.length - 1;
  const hasOptions = opts.length > 0;
  const optRange = (c: string) => `Options!$${c}$${optFirst}:$${c}$${optLast}`;
  const trancheC: number[] = [];
  const trancheS: number[] = [];
  opts.forEach((o, i) => {
    const row = optFirst + i;
    optionsSheet.v(`A${row}`, `Tranche ${i + 1}`);
    optionsSheet.v(`B${row}`, o.count.value, { input: true, fmt: FMT.count });
    optionsSheet.v(`C${row}`, o.strike.value, { input: true, fmt: FMT.price });
    optionsSheet.v(`D${row}`, joinSources([o.count, o.strike]));
    optionsSheet.v(`E${row}`, o.count.asOf);
    const within = opts.filter((x) => x.strike.value <= o.strike.value);
    const cj = within.reduce((s, x) => s + x.count.value, 0);
    const sj = within.reduce((s, x) => s + x.count.value * x.strike.value, 0);
    trancheC.push(cj);
    trancheS.push(sj);
    optionsSheet.f(`F${row}`, `SUMPRODUCT((${optRange("C")}<=C${row})*${optRange("B")})`, cj, { fmt: FMT.count });
    optionsSheet.f(`G${row}`, `SUMPRODUCT((${optRange("C")}<=C${row})*${optRange("B")}*${optRange("C")})`, sj, { fmt: FMT.money });
  });

  // ------------------------------------------------------------------ WACC
  waccSheet.widths([44, 16, 60]);
  waccSheet.v("A1", "Discount rate", { bold: true });
  const wr_ = ev.waccResult;
  const waccLines: [string, string, string, number | null | undefined, string, string][] = [
    ["Target debt / equity", "DebtToCap/(1-DebtToCap)", "DE", wr_?.debtToEquity, FMT.factor, "Target debt / capital divided by one minus itself"],
    ["Levered beta", 'IF(BetaKind="unlevered",BetaIn*(1+(1-TaxRate)*DE),BetaIn)', "LevBeta", wr_?.leveredBeta, "0.0000", "An unlevered beta is relevered at the target structure"],
    ["Cost of equity", "RiskFree+LevBeta*Erp+SizePrem+CountryPrem", "Ke", wr_?.costOfEquity, FMT.pct, "Risk-free rate + beta x equity risk premium + size and country premiums"],
    ["After-tax cost of debt", "PreTaxKd*(1-TaxRate)", "KdAfterTax", wr_?.afterTaxCostOfDebt, FMT.pct, "Pre-tax cost of debt x (1 - tax rate)"],
    ["WACC", "(1-DebtToCap)*Ke+DebtToCap*KdAfterTax", "Wacc", wr_?.wacc, FMT.pct, "Equity weight x cost of equity + debt weight x after-tax cost of debt"],
  ];
  waccLines.forEach(([label, formula, nm, result, fmt, note], i) => {
    const row = 3 + i;
    waccSheet.v(`A${row}`, label);
    const guarded = i === 0 ? `IF(DebtToCap>=1,NA(),${formula})` : formula;
    waccSheet.f(`B${row}`, guarded, result === undefined || result === null ? NA : result, { fmt });
    waccSheet.v(`C${row}`, note);
    name("WACC", `B${row}`, nm);
  });
  waccSheet.v("A9", "Discount rate used", { bold: true });
  waccSheet.f("B9", shifted("IF(ISNUMBER(RateOverride),RateOverride,Wacc)", "ShiftRate"), ev.rate, { fmt: FMT.pct, bold: true });
  waccSheet.f("C9", 'IF(ISNUMBER(RateOverride),"Override entered on the Inputs sheet","WACC from the inputs above")', base.rateSource === "override" ? "Override entered on the Inputs sheet" : "WACC from the inputs above");
  name("WACC", "B9", "DiscountRate");

  // ------------------------------------------------------------------- DCF
  dcf.widths([46, 14, ...Array.from({ length: a.years }, () => 14)]);
  dcf.v("A1", "Discounted cash flow", { bold: true });
  const fiscal = ev.dcf.fiscal;
  const fye = (yearExpr: string) =>
    `DATE(${yearExpr},FyeMonth,MIN(FyeDay,DAY(EOMONTH(DATE(${yearExpr},FyeMonth,1),0))))`;
  const yr = "YEAR(ValDate)";
  dcf.v("A3", "Valuation date");
  dcf.f("B3", "ValDate", excelSerial(m.valuationDate), { fmt: FMT.date });
  dcf.v("A4", "First fiscal year end after the valuation date");
  dcf.f("B4", `IF(${fye(yr)}-ValDate>0,${fye(yr)},${fye(`${yr}+1`)})`, excelSerial(fiscal.firstYearEnd), { fmt: FMT.date });
  dcf.v("A5", "Previous fiscal year end");
  dcf.f("B5", fye("YEAR(B4)-1"), excelSerial(fiscal.previousYearEnd), { fmt: FMT.date });
  dcf.v("A6", "First projected fiscal year");
  dcf.f("B6", "YEAR(B4)", fiscal.firstProjectedYear, { fmt: FMT.int });
  dcf.v("A7", "Share of the first year still to come");
  dcf.f("B7", "(B4-ValDate)/(B4-B5)", fiscal.stubFraction, { fmt: FMT.factor });
  name("DCF", "B6", "FirstYear");
  name("DCF", "B7", "Stub");

  const R = { year: 9, rev: 10, growth: 11, margin: 12, ebit: 13, da: 14, ebitda: 15, tax: 16, nopat: 17, capex: 18, nwc: 19, ufcf: 20, frac: 22, cf: 23, end: 24, time: 25, df: 26, pv: 27 };
  const labels: [number, string][] = [
    [R.year, "Fiscal year"],
    [R.rev, "Revenue"],
    [R.growth, "Revenue growth"],
    [R.margin, "EBIT margin"],
    [R.ebit, "EBIT"],
    [R.da, "D&A"],
    [R.ebitda, "EBITDA"],
    [R.tax, "Taxes on EBIT"],
    [R.nopat, "NOPAT"],
    [R.capex, "Capex"],
    [R.nwc, "Change in net working capital"],
    [R.ufcf, "Unlevered free cash flow"],
    [R.frac, "Share of the year counted"],
    [R.cf, "Cash flow counted"],
    [R.end, "Period end (years from valuation date)"],
    [R.time, "Cash flow time (years)"],
    [R.df, "Discount factor"],
    [R.pv, "Present value"],
  ];
  labels.forEach(([row, text]) => dcf.v(`A${row}`, text, row === R.ufcf || row === R.pv ? { bold: true } : undefined));

  dcf.v(`B${R.year - 1}`, "Base year");
  dcf.f(`B${R.year}`, "FirstYear-1", fiscal.firstProjectedYear - 1, { fmt: FMT.int, bold: true });
  const baseRevenue = ev.dcf.years[0] ? ev.dcf.years[0].revenue / (1 + live.assumptions.revenueGrowth[0]!.value) : 0;
  dcf.f(`B${R.rev}`, hist("revenue", `B${R.year}`), baseRevenue, { fmt: FMT.money });

  const years0 = ev.dcf.years;
  const lastCol = col(2 + a.years);
  years0.forEach((y, i) => {
    const c = col(3 + i);
    const p = col(2 + i);
    dcf.f(`${c}${R.year}`, `${p}${R.year}+1`, y.year, { fmt: FMT.int, bold: true });
    dcf.f(`${c}${R.growth}`, shifted(growthAddr[i]!, "ShiftGrowth"), live.assumptions.revenueGrowth[i]!.value, { fmt: FMT.pct1 });
    dcf.f(`${c}${R.margin}`, shifted(marginAddr[i]!, "ShiftMargin"), live.assumptions.ebitMargin[i]!.value, { fmt: FMT.pct1 });
    dcf.f(`${c}${R.rev}`, `${p}${R.rev}*(1+${c}${R.growth})`, y.revenue, { fmt: FMT.money });
    dcf.f(`${c}${R.ebit}`, `${c}${R.rev}*${c}${R.margin}`, y.ebit, { fmt: FMT.money });
    dcf.f(`${c}${R.da}`, `${c}${R.rev}*DaPct`, y.da, { fmt: FMT.money });
    dcf.f(`${c}${R.ebitda}`, `${c}${R.ebit}+${c}${R.da}`, y.ebitda, { fmt: FMT.money });
    dcf.f(`${c}${R.tax}`, `MAX(${c}${R.ebit},0)*TaxRate`, y.taxes, { fmt: FMT.money });
    dcf.f(`${c}${R.nopat}`, `${c}${R.ebit}-${c}${R.tax}`, y.nopat, { fmt: FMT.money });
    dcf.f(`${c}${R.capex}`, `${c}${R.rev}*CapexPct`, y.capex, { fmt: FMT.money });
    dcf.f(`${c}${R.nwc}`, `NwcPct*(${c}${R.rev}-${p}${R.rev})`, y.deltaNwc, { fmt: FMT.money });
    dcf.f(`${c}${R.ufcf}`, `${c}${R.nopat}+${c}${R.da}-${c}${R.capex}-${c}${R.nwc}`, y.ufcf, { fmt: FMT.money, bold: true });
    dcf.f(`${c}${R.frac}`, i === 0 ? "Stub" : "1", y.periodFraction, { fmt: FMT.factor });
    dcf.f(`${c}${R.cf}`, `${c}${R.ufcf}*${c}${R.frac}`, y.cashFlow, { fmt: FMT.money });
    dcf.f(`${c}${R.end}`, i === 0 ? "Stub" : `${p}${R.end}+1`, fiscal.stubFraction + i, { fmt: FMT.years });
    dcf.f(
      `${c}${R.time}`,
      i === 0 ? `IF(MidYear=1,${c}${R.end}/2,${c}${R.end})` : `IF(MidYear=1,${c}${R.end}-0.5,${c}${R.end})`,
      y.time,
      { fmt: FMT.years },
    );
    dcf.f(`${c}${R.df}`, `1/(1+DiscountRate)^${c}${R.time}`, y.discountFactor, { fmt: FMT.factor });
    dcf.f(`${c}${R.pv}`, `${c}${R.cf}*${c}${R.df}`, y.presentValue, { fmt: FMT.money, bold: true });
  });

  const last = at(years0, years0.length - 1);
  const rate = ev.rate;
  const terminalTime = fiscal.stubFraction + a.years - 1;
  const terminalDf = 1 / Math.pow(1 + rate, terminalTime);
  const uplift = model.settings.midYearConvention ? Math.pow(1 + rate, 0.5) : 1;

  const S = { sumPv: 29, ufcf: 30, ebitda: 31, tTime: 32, tDf: 33, uplift: 34 };
  dcf.v(`A${S.sumPv}`, "Present value of explicit cash flows");
  dcf.f(`B${S.sumPv}`, `SUM(C${R.pv}:${lastCol}${R.pv})`, ev.dcf.pvOfCashFlows, { fmt: FMT.money });
  dcf.v(`A${S.ufcf}`, "Final-year free cash flow");
  dcf.f(`B${S.ufcf}`, `${lastCol}${R.ufcf}`, last.ufcf, { fmt: FMT.money });
  dcf.v(`A${S.ebitda}`, "Final-year EBITDA");
  dcf.f(`B${S.ebitda}`, `${lastCol}${R.ebitda}`, last.ebitda, { fmt: FMT.money });
  dcf.v(`A${S.tTime}`, "Terminal date (years from valuation date)");
  dcf.f(`B${S.tTime}`, `${lastCol}${R.end}`, terminalTime, { fmt: FMT.years });
  dcf.v(`A${S.tDf}`, "Discount factor at the terminal date");
  dcf.f(`B${S.tDf}`, `1/(1+DiscountRate)^B${S.tTime}`, terminalDf, { fmt: FMT.factor });
  dcf.v(`A${S.uplift}`, "Mid-year uplift on the perpetuity value");
  dcf.f(`B${S.uplift}`, "IF(MidYear=1,(1+DiscountRate)^0.5,1)", uplift, { fmt: FMT.factor });

  const g = ev.dcf.gordon;
  const x = ev.dcf.exit;
  const G = { tv: 36, pv: 37, ev: 38, share: 39, mult: 40 };
  const X = { tv: 42, pv: 43, ev: 44, share: 45, growth: 46 };
  dcf.v(`A${G.tv - 1}`, "Perpetual growth method", { bold: true });
  dcf.v(`A${G.tv}`, "Terminal value");
  dcf.f(`B${G.tv}`, `IF(OR(TermGrowth>=DiscountRate,B${S.ufcf}<=0),NA(),B${S.ufcf}*(1+TermGrowth)/(DiscountRate-TermGrowth)*B${S.uplift})`, g.ok ? g.value.terminalValue : NA, { fmt: FMT.money });
  dcf.v(`A${G.pv}`, "Present value of terminal value");
  dcf.f(`B${G.pv}`, `B${G.tv}*B${S.tDf}`, g.ok ? g.value.pvTerminalValue : NA, { fmt: FMT.money });
  dcf.v(`A${G.ev}`, "Enterprise value", { bold: true });
  dcf.f(`B${G.ev}`, `B${S.sumPv}+B${G.pv}`, g.ok ? g.value.enterpriseValue : NA, { fmt: FMT.money, bold: true });
  dcf.v(`A${G.share}`, "Terminal value share of enterprise value");
  dcf.f(`B${G.share}`, `B${G.pv}/B${G.ev}`, g.ok ? g.value.terminalValueShare : NA, { fmt: FMT.pct1 });
  dcf.v(`A${G.mult}`, "Implied exit multiple (EV / final-year EBITDA)");
  dcf.f(`B${G.mult}`, `IF(B${S.ebitda}>0,B${G.tv}/B${S.ebitda},NA())`, g.ok ? num(g.value.impliedExitMultiple) : NA, { fmt: FMT.multiple });

  dcf.v(`A${X.tv - 1}`, "Exit multiple method", { bold: true });
  dcf.v(`A${X.tv}`, "Terminal value");
  dcf.f(`B${X.tv}`, `IF(B${S.ebitda}<=0,NA(),B${S.ebitda}*ExitMultiple)`, x.ok ? x.value.terminalValue : NA, { fmt: FMT.money });
  dcf.v(`A${X.pv}`, "Present value of terminal value");
  dcf.f(`B${X.pv}`, `B${X.tv}*B${S.tDf}`, x.ok ? x.value.pvTerminalValue : NA, { fmt: FMT.money });
  dcf.v(`A${X.ev}`, "Enterprise value", { bold: true });
  dcf.f(`B${X.ev}`, `B${S.sumPv}+B${X.pv}`, x.ok ? x.value.enterpriseValue : NA, { fmt: FMT.money, bold: true });
  dcf.v(`A${X.share}`, "Terminal value share of enterprise value");
  dcf.f(`B${X.share}`, `B${X.pv}/B${X.ev}`, x.ok ? x.value.terminalValueShare : NA, { fmt: FMT.pct1 });
  dcf.v(`A${X.growth}`, "Implied perpetual growth rate");
  dcf.f(
    `B${X.growth}`,
    `IF(B${X.tv}+B${S.ufcf}*B${S.uplift}<=0,NA(),(B${X.tv}*DiscountRate-B${S.ufcf}*B${S.uplift})/(B${X.tv}+B${S.ufcf}*B${S.uplift}))`,
    x.ok ? num(x.value.impliedGrowth) : NA,
    { fmt: FMT.pct },
  );

  const SEL = { ev: 48, share: 49 };
  const selected = controls.method === "gordon" ? g : x;
  dcf.v(`A${SEL.ev - 1}`, "Selected method (Inputs sheet)", { bold: true });
  dcf.v(`A${SEL.ev}`, "Enterprise value");
  dcf.f(`B${SEL.ev}`, `IF(TermMethod="${GORDON}",B${G.ev},B${X.ev})`, selected.ok ? selected.value.enterpriseValue : NA, { fmt: FMT.money, bold: true });
  dcf.v(`A${SEL.share}`, "Terminal value share of enterprise value");
  dcf.f(`B${SEL.share}`, `IF(TermMethod="${GORDON}",B${G.share},B${X.share})`, selected.ok ? selected.value.terminalValueShare : NA, { fmt: FMT.pct1 });
  dcf.ws.views = [{ state: "frozen", xSplit: 1 }];

  // ---------------------------------------------------------------- Bridge
  bridge.widths([54, 18, 60]);
  bridge.v("A1", "Enterprise value to value per share", { bold: true });
  const br = ev.bridge;
  const BR = { ev: 3, debt: 4, leases: 5, minority: 6, pref: 7, cash: 8, inv: 9, equity: 10, net: 11, basic: 13, rsu: 14, base: 15, price: 17, diluted: 18, rebuilt: 19, diff: 20 };
  const bl = (row: number, text: string, bold = false) => bridge.v(`A${row}`, text, bold ? { bold } : undefined);
  bl(BR.ev, "Enterprise value (selected method)");
  bridge.f(`B${BR.ev}`, `DCF!B${SEL.ev}`, selected.ok ? selected.value.enterpriseValue : NA, { fmt: FMT.money });
  bl(BR.debt, "Less: debt");
  bridge.f(`B${BR.debt}`, "Debt", br.debt, { fmt: FMT.money });
  bl(BR.leases, "Less: lease liabilities");
  bridge.f(`B${BR.leases}`, "Leases", br.leases, { fmt: FMT.money });
  bl(BR.minority, "Less: minority interest");
  bridge.f(`B${BR.minority}`, "Minority", br.minorityInterest, { fmt: FMT.money });
  bl(BR.pref, "Less: preferred equity");
  bridge.f(`B${BR.pref}`, "PrefEquity", br.preferred, { fmt: FMT.money });
  bl(BR.cash, "Plus: cash");
  bridge.f(`B${BR.cash}`, "Cash", br.cash, { fmt: FMT.money });
  bl(BR.inv, "Plus: investments");
  bridge.f(`B${BR.inv}`, "Investments", br.investments, { fmt: FMT.money });
  bl(BR.equity, "Equity value", true);
  bridge.f(`B${BR.equity}`, `B${BR.ev}-B${BR.debt}-B${BR.leases}-B${BR.minority}-B${BR.pref}+B${BR.cash}+B${BR.inv}`, br.equityValue, { fmt: FMT.money, bold: true });
  bl(BR.net, "Net claims on enterprise value (debt, leases, minority, preferred, less cash and investments)");
  const netClaims = br.debt + br.leases + br.minorityInterest + br.preferred - br.cash - br.investments;
  bridge.f(`B${BR.net}`, `B${BR.debt}+B${BR.leases}+B${BR.minority}+B${BR.pref}-B${BR.cash}-B${BR.inv}`, netClaims, { fmt: FMT.money });
  name("Bridge", `B${BR.net}`, "NetClaims");
  bl(BR.basic, "Basic shares");
  bridge.f(`B${BR.basic}`, "BasicShares", b.shares.basic.value, { fmt: FMT.count });
  bl(BR.rsu, "Restricted stock units");
  bridge.f(`B${BR.rsu}`, "RsuCount", b.shares.rsus.value, { fmt: FMT.count });
  bl(BR.base, "Shares before options");
  const baseShares = b.shares.basic.value + b.shares.rsus.value;
  bridge.f(`B${BR.base}`, `B${BR.basic}+B${BR.rsu}`, baseShares, { fmt: FMT.count });
  name("Bridge", `B${BR.base}`, "BaseShares");

  /**
   * Price per share by the treasury stock method for an equity value `e`.
   *
   * The price solves  price x (base + sum of count x max(0, 1 - strike / price)) = equity.
   * Written as  equity = price x base + sum of count x max(0, price - strike),  the
   * right-hand side is the largest of a set of straight lines in price, so the
   * answer is the smallest of  (equity + S) / (base + C)  over each tranche's
   * "all options with a strike at or below this one" set (S = their strike
   * proceeds, C = their count) and over the empty set. That needs no sorting
   * and no iteration, and gives the same answer as the engine.
   */
  const priceExpr = (e: string) => {
    const candidates = [`(${e})/BaseShares`];
    for (let j = 0; j < opts.length; j++) {
      candidates.push(`((${e})+Options!$G$${optFirst + j})/(BaseShares+Options!$F$${optFirst + j})`);
    }
    return `IF((${e})<=0,NA(),MIN(${candidates.join(",")}))`;
  };

  bl(BR.price, "Value per diluted share", true);
  const price = br.perShare.ok ? br.perShare.value.price : NA;
  bridge.f(`B${BR.price}`, priceExpr(`B${BR.equity}`), price, { fmt: FMT.price, bold: true });
  name("Bridge", `B${BR.price}`, "ValuePerShare");
  bl(BR.diluted, "Diluted shares at that price");
  bridge.f(`B${BR.diluted}`, `B${BR.equity}/B${BR.price}`, br.perShare.ok ? br.perShare.value.dilutedShares : NA, { fmt: FMT.count });
  bl(BR.rebuilt, "Check: diluted shares rebuilt from the price");
  const rebuilt = hasOptions
    ? `B${BR.base}+SUMPRODUCT((B${BR.price}>${optRange("C")})*${optRange("B")}*(1-${optRange("C")}/B${BR.price}))`
    : `B${BR.base}`;
  bridge.f(`B${BR.rebuilt}`, rebuilt, br.perShare.ok ? br.perShare.value.dilutedShares : NA, { fmt: FMT.count });
  bl(BR.diff, "Check: difference (should be zero)");
  bridge.f(`B${BR.diff}`, `B${BR.rebuilt}-B${BR.diluted}`, br.perShare.ok ? 0 : NA, { fmt: "0.000000" });
  bridge.v("C17", "Solved exactly, with no iteration: see the note on the About sheet.");

  // ----------------------------------------------------------- Sensitivity
  sens.widths([34, 14, 14, 14, 14, 14]);
  sens.v("A1", "Sensitivity", { bold: true });
  sens.v("A2", "Each cell is a full valuation at that discount rate and terminal assumption. n/m: not meaningful (for example growth at or above the discount rate).");
  const sensBlock = (
    startRow: number,
    title: string,
    grid: Grid,
    kind: "gordon" | "exit",
  ): { evTop: number; shareTop: number } => {
    const colAxis = kind === "gordon" ? "TermGrowth" : "ExitMultiple";
    const colStep = kind === "gordon" ? STEP_GROWTH : STEP_MULTIPLE;
    const colFmt = kind === "gordon" ? FMT.pct : FMT.multiple;
    const colLabel = kind === "gordon" ? "Perpetual growth rate" : "Exit multiple (EV / EBITDA)";
    sens.v(`A${startRow}`, title, { bold: true });
    const blocks: ("ev" | "share")[] = ["ev", "share"];
    const tops: Record<string, number> = {};
    blocks.forEach((measure, bi) => {
      const top = startRow + 2 + bi * 9;
      tops[measure] = top;
      sens.v(`A${top}`, measure === "ev" ? "Enterprise value" : "Value per share", { bold: true });
      sens.v(`B${top}`, colLabel, { bold: true });
      sens.v(`A${top + 1}`, "Discount rate", { bold: true });
      AXIS.forEach((k, j) => {
        const c = col(2 + j);
        if (measure === "ev") {
          sens.f(`${c}${top + 1}`, k === 0 ? colAxis : `${colAxis}+${colStep}*${k}`, grid.columns[j]!, { fmt: colFmt, bold: true });
        } else {
          sens.f(`${c}${top + 1}`, `${c}${tops.ev! + 1}`, grid.columns[j]!, { fmt: colFmt, bold: true });
        }
      });
      AXIS.forEach((k, i) => {
        const row = top + 2 + i;
        if (measure === "ev") {
          sens.f(`A${row}`, k === 0 ? "DiscountRate" : `DiscountRate+${STEP_RATE}*${k}`, grid.rates[i]!, { fmt: FMT.pct, bold: true });
        } else {
          sens.f(`A${row}`, `A${tops.ev! + 2 + i}`, grid.rates[i]!, { fmt: FMT.pct, bold: true });
        }
        AXIS.forEach((_, j) => {
          const c = col(2 + j);
          const cell = grid.cells[i]![j]!;
          const rr = `$A${row}`;
          const cc = `${c}$${top + 1}`;
          if (measure === "ev") {
            const pvCf = `SUMPRODUCT(DCF!$C$${R.cf}:$${lastCol}$${R.cf}/(1+${rr})^DCF!$C$${R.time}:$${lastCol}$${R.time})`;
            const tdf = `(1+${rr})^DCF!$B$${S.tTime}`;
            const formula =
              kind === "gordon"
                ? `IF(OR(${cc}>=${rr},DCF!$B$${S.ufcf}<=0),"n/m",${pvCf}+DCF!$B$${S.ufcf}*(1+${cc})/(${rr}-${cc})*IF(MidYear=1,(1+${rr})^0.5,1)/${tdf})`
                : `IF(DCF!$B$${S.ebitda}<=0,"n/m",${pvCf}+DCF!$B$${S.ebitda}*${cc}/${tdf})`;
            sens.f(`${c}${row}`, formula, cell.ok ? cell.enterpriseValue : "n/m", { fmt: FMT.money, align: "right" });
          } else {
            const evRef = `${c}${tops.ev! + 2 + i}`;
            sens.f(
              `${c}${row}`,
              `IF(ISNUMBER(${evRef}),IFERROR(${priceExpr(`${evRef}-NetClaims`)},"n/m"),"n/m")`,
              cell.ok ? num(cell.perShare) : "n/m",
              { fmt: FMT.price, align: "right" },
            );
          }
        });
      });
    });
    return { evTop: tops.ev!, shareTop: tops.share! };
  };
  const gBlock = sensBlock(4, "Perpetual growth method", gordonGrid, "gordon");
  const xBlock = sensBlock(24, "Exit multiple method", exitGrid, "exit");

  // ----------------------------------------------------------------- Comps
  comps.widths([24, 8, 9, 10, 10, 9, 10, 10, 10, 10, 10, 10, 10, 11, 11, 11, 10, 10, 10, 11, 11, 11, 70]);
  comps.v("A1", "Comparable companies", { bold: true });
  comps.v("A2", "Include = 1 to use a peer in the statistics, 0 to leave it out. n/m: the denominator is zero or negative, so that peer is left out of that multiple only.");
  const heads = ["Peer", "Ticker", "Include", "Price", "Basic shares", "RSUs", "Debt", "Cash", "Minority", "Preferred", "EBITDA", "Sales", "Net income", "Diluted shares", "Market cap", "Enterprise value", "EV / EBITDA", "EV / Sales", "P / E", "EV / EBITDA used", "EV / Sales used", "P / E used", "Sources for this peer"];
  heads.forEach((h, i) => comps.heading(`${col(i + 1)}4`, h));
  const peers = model.comps.peers;
  const pFirst = 5;
  const pLast = pFirst + peers.length - 1;
  const excluded = new Set(model.comps.excluded);

  // Peer option tranches go in a block below the statistics.
  const peerOpts = peers.flatMap((p) => (p.options ?? []).map((o) => ({ ticker: p.ticker, ...o })));
  const statsTop = pLast + 3;
  const poHeader = statsTop + 10;
  const poFirst = poHeader + 1;
  const poLast = poFirst + peerOpts.length - 1;
  const po = (c: string) => `$${c}$${poFirst}:$${c}$${poLast}`;

  peers.forEach((p, i) => {
    const row = pFirst + i;
    const row_ = ev.comps.peers[i]!;
    comps.v(`A${row}`, p.name);
    comps.v(`B${row}`, p.ticker);
    comps.v(`C${row}`, excluded.has(p.ticker) ? 0 : 1, { input: true, fmt: FMT.int });
    comps.v(`D${row}`, p.price.value, { input: true, fmt: FMT.price });
    comps.v(`E${row}`, p.sharesOutstanding.value, { input: true, fmt: FMT.count });
    comps.v(`F${row}`, p.rsus?.value ?? 0, { input: true, fmt: FMT.count });
    comps.v(`G${row}`, p.debt.value, { input: true, fmt: FMT.money });
    comps.v(`H${row}`, p.cash.value, { input: true, fmt: FMT.money });
    comps.v(`I${row}`, p.minorityInterest?.value ?? 0, { input: true, fmt: FMT.money });
    comps.v(`J${row}`, p.preferred?.value ?? 0, { input: true, fmt: FMT.money });
    comps.v(`K${row}`, p.ebitda.value, { input: true, fmt: FMT.money });
    comps.v(`L${row}`, p.sales.value, { input: true, fmt: FMT.money });
    comps.v(`M${row}`, p.netIncome.value, { input: true, fmt: FMT.money });
    const optionTerm = peerOpts.length > 0 ? `+SUMPRODUCT((${po("A")}=B${row})*(D${row}>${po("C")})*${po("B")}*(1-${po("C")}/D${row}))` : "";
    comps.f(`N${row}`, `E${row}+F${row}${optionTerm}`, row_.shares, { fmt: FMT.count });
    comps.f(`O${row}`, `D${row}*N${row}`, row_.marketCap, { fmt: FMT.money });
    comps.f(`P${row}`, `O${row}+G${row}+I${row}+J${row}-H${row}`, row_.enterpriseValue, { fmt: FMT.money });
    const mult = (k: "evToEbitda" | "evToSales" | "priceToEarnings") => {
      const v = row_.multiples[k];
      return v.ok ? v.value : "n/m";
    };
    comps.f(`Q${row}`, `IF(K${row}>0,P${row}/K${row},"n/m")`, mult("evToEbitda"), { fmt: FMT.multiple, align: "right" });
    comps.f(`R${row}`, `IF(L${row}>0,P${row}/L${row},"n/m")`, mult("evToSales"), { fmt: FMT.multiple, align: "right" });
    comps.f(`S${row}`, `IF(M${row}>0,O${row}/M${row},"n/m")`, mult("priceToEarnings"), { fmt: FMT.multiple, align: "right" });
    (["Q", "R", "S"] as const).forEach((src, k) => {
      const used = col(20 + k);
      const kind = (["evToEbitda", "evToSales", "priceToEarnings"] as const)[k]!;
      const mv = row_.multiples[kind];
      comps.f(`${used}${row}`, `IF(AND($C${row}=1,ISNUMBER(${src}${row})),${src}${row},"")`, !row_.excluded && mv.ok ? mv.value : "", { fmt: FMT.multiple, align: "right" });
    });
    const fields = [p.price, p.sharesOutstanding, p.debt, p.cash, p.ebitda, p.sales, p.netIncome, ...(p.rsus ? [p.rsus] : []), ...(p.minorityInterest ? [p.minorityInterest] : []), ...(p.preferred ? [p.preferred] : [])];
    comps.v(`W${row}`, joinSources(fields));
  });

  const statLabels: [string, string, (s: Extract<Evaluation["comps"]["stats"]["evToEbitda"], { ok: true }>["value"]) => number, (rng: string) => string][] = [
    ["Peers used", "count", (s) => s.count, (rng) => `COUNT(${rng})`],
    ["Mean", "mean", (s) => s.mean, (rng) => `AVERAGE(${rng})`],
    ["Median", "median", (s) => s.median, (rng) => `MEDIAN(${rng})`],
    ["Minimum", "min", (s) => s.min, (rng) => `MIN(${rng})`],
    ["Maximum", "max", (s) => s.max, (rng) => `MAX(${rng})`],
    ["25th percentile", "q1", (s) => s.q1, (rng) => `PERCENTILE(${rng},0.25)`],
    ["75th percentile", "q3", (s) => s.q3, (rng) => `PERCENTILE(${rng},0.75)`],
  ];
  comps.v(`A${statsTop - 1}`, "Statistics of the included peers", { bold: true });
  const kinds = ["evToEbitda", "evToSales", "priceToEarnings"] as const;
  statLabels.forEach(([label, , pick, fn], si) => {
    const row = statsTop + si;
    comps.v(`A${row}`, label);
    kinds.forEach((kind, k) => {
      const target = col(17 + k);
      const used = col(20 + k);
      const rng = `${used}$${pFirst}:${used}$${pLast}`;
      const st = ev.comps.stats[kind];
      const formula = si === 0 ? fn(rng) : `IF(COUNT(${rng})=0,NA(),${fn(rng)})`;
      const result: Cached = st.ok ? pick(st.value) : si === 0 ? 0 : NA;
      comps.f(`${target}${row}`, formula, result, { fmt: si === 0 ? FMT.int : FMT.multiple, align: "right" });
    });
  });
  const statRow = (key: "q1" | "median" | "q3") => statsTop + statLabels.findIndex((s) => s[1] === key);

  comps.v(`A${poHeader - 1}`, "Peer stock options", { bold: true });
  ["Ticker", "Number of options", "Strike", "Source"].forEach((h, i) => comps.heading(`${col(i + 1)}${poHeader}`, h));
  let pp = poFirst;
  for (const p of peers) {
    for (const o of p.options ?? []) {
      comps.v(`A${pp}`, p.ticker);
      comps.v(`B${pp}`, o.count.value, { input: true, fmt: FMT.count });
      comps.v(`C${pp}`, o.strike.value, { input: true, fmt: FMT.price });
      comps.v(`D${pp}`, joinSources([o.count, o.strike]));
      pp += 1;
    }
  }

  // Implied values
  const impTop = (peerOpts.length > 0 ? poLast : poHeader) + 3;
  comps.v(`A${impTop - 1}`, "Target company at peer multiples", { bold: true });
  ["Basis", "", "", "Target metric", "25th", "Median", "75th"].forEach((h, i) => h && comps.heading(`${col(i + 1)}${impTop}`, h));
  const tgt = ev.target;
  const metricRows = [
    { label: "EV / EBITDA, implied enterprise value", metric: `${hist("ebit", latestYear)}+${hist("da", latestYear)}`, value: tgt.ebitda, kind: 0, res: ev.implied.evFromEbitda },
    { label: "EV / Sales, implied enterprise value", metric: hist("revenue", latestYear), value: tgt.sales, kind: 1, res: ev.implied.evFromSales },
    { label: "P / E, implied equity value", metric: hist("netincome", latestYear), value: tgt.netIncome ?? 0, kind: 2, res: ev.implied.equityFromEarnings },
  ];
  const impRows: number[] = [];
  metricRows.forEach((mr, i) => {
    const row = impTop + 1 + i;
    impRows.push(row);
    comps.v(`A${row}`, mr.label);
    comps.f(`D${row}`, mr.metric, mr.value, { fmt: FMT.money });
    const statCol = col(17 + mr.kind);
    (["q1", "median", "q3"] as const).forEach((key, k) => {
      const c = col(5 + k);
      const out: Cached = mr.res.ok ? (key === "q1" ? mr.res.value.low : key === "median" ? mr.res.value.median : mr.res.value.high) : NA;
      comps.f(`${c}${row}`, `IF(OR(D${row}<=0,ISERROR(${statCol}${statRow(key)})),NA(),${statCol}${statRow(key)}*D${row})`, out, { fmt: FMT.money });
    });
  });
  comps.ws.views = [{ state: "frozen", xSplit: 2, ySplit: 4 }];

  // -------------------------------------------------------------- Football
  football.widths([34, 14, 14, 14, 50]);
  football.v("A1", "Football field: value per share by method", { bold: true });
  football.v("A2", "Ranges are not confidence intervals. DCF ranges cover one step either way on both sensitivity axes; peer ranges run from the 25th to the 75th percentile.");
  ["Basis", "Low", "Median or base", "High", "Detail"].forEach((h, i) => football.heading(`${col(i + 1)}4`, h));
  const fb = (id: string) => ev.football.find((f) => f.id === id);
  const fbRow = (row: number, label: string, detail: string, id: string, lo: string, mid: string, hi: string) => {
    const f = fb(id);
    football.v(`A${row}`, label);
    football.f(`B${row}`, lo, f ? f.low : "n/m", { fmt: FMT.price, align: "right" });
    football.f(`C${row}`, mid, f ? num(f.mid) : "n/m", { fmt: FMT.price, align: "right" });
    football.f(`D${row}`, hi, f ? f.high : "n/m", { fmt: FMT.price, align: "right" });
    football.v(`E${row}`, detail);
  };
  const inner = (top: number) => `Sensitivity!$C$${top + 3}:$E$${top + 5}`;
  fbRow(5, "DCF, perpetual growth", "WACC +/-0.5 pt, growth +/-0.5 pt", "dcf-gordon", `MIN(${inner(gBlock.shareTop)})`, `Sensitivity!$D$${gBlock.shareTop + 4}`, `MAX(${inner(gBlock.shareTop)})`);
  fbRow(6, "DCF, exit multiple", "WACC +/-0.5 pt, multiple +/-1.0x", "dcf-exit", `MIN(${inner(xBlock.shareTop)})`, `Sensitivity!$D$${xBlock.shareTop + 4}`, `MAX(${inner(xBlock.shareTop)})`);
  const evPrice = (ref: string) => `IFERROR(${priceExpr(`${ref}-NetClaims`)},"n/m")`;
  const eqPrice = (ref: string) => `IFERROR(${priceExpr(ref)},"n/m")`;
  const peerRow = (row: number, label: string, id: string, impRow: number, convert: (ref: string) => string) =>
    fbRow(row, label, "25th to 75th percentile, median marked", id, convert(`Comps!$E$${impRow}`), convert(`Comps!$F$${impRow}`), convert(`Comps!$G$${impRow}`));
  peerRow(7, "Peers, EV / EBITDA", "ev-ebitda", at(impRows, 0), evPrice);
  peerRow(8, "Peers, EV / Sales", "ev-sales", at(impRows, 1), evPrice);
  peerRow(9, "Peers, P / E", "pe", at(impRows, 2), eqPrice);

  // -------------------------------------------------------- Reconciliation
  recon.widths([52, 22, 22, 16, 12]);
  recon.v("A1", "Reconciliation with Ballpark", { bold: true });
  recon.v("A2", "The second column is what Ballpark showed on screen when this file was exported (typed in, not a formula). The third column is the workbook's own formula. If you change inputs here, they will differ.");
  ["Figure", "Ballpark at export", "This workbook", "Difference", "Status"].forEach((h, i) => recon.heading(`${col(i + 1)}4`, h));
  type Rec = [string, number, string, string];
  const recs: Rec[] = [
    ["Discount rate", ev.rate, "DiscountRate", FMT.pct],
    ["Enterprise value", ev.terminal.enterpriseValue, `Bridge!B${BR.ev}`, FMT.money],
    ["Equity value", ev.bridge.equityValue, `Bridge!B${BR.equity}`, FMT.money],
    ["Terminal value share of enterprise value", ev.terminal.terminalValueShare, `DCF!B${SEL.share}`, FMT.pct1],
  ];
  if (ev.perShare !== null) recs.push(["Value per diluted share", ev.perShare, "ValuePerShare", FMT.price]);
  if (g.ok && g.value.impliedExitMultiple !== null) recs.push(["Implied exit multiple (perpetual growth method)", g.value.impliedExitMultiple, `DCF!B${G.mult}`, FMT.multiple]);
  if (x.ok && x.value.impliedGrowth !== null) recs.push(["Implied perpetual growth (exit multiple method)", x.value.impliedGrowth, `DCF!B${X.growth}`, FMT.pct]);
  recs.forEach(([label, value, ref, fmt], i) => {
    const row = 5 + i;
    recon.v(`A${row}`, label);
    recon.v(`B${row}`, value, { fmt });
    recon.f(`C${row}`, ref, value, { fmt });
    recon.f(`D${row}`, `C${row}-B${row}`, 0, { fmt: "0.000000" });
    recon.f(`E${row}`, `IF(ABS(D${row})<=0.000001*MAX(1,ABS(B${row})),"OK","Differs")`, "OK");
  });

  // ----------------------------------------------------------------- About
  about.widths([110]);
  const lines = [
    ["Ballpark valuation workbook", true],
    [`${m.name}${m.ticker ? ` (${m.ticker})` : ""}, valuation date ${m.valuationDate}. Exported ${options.generatedOn}.`, false],
    ["", false],
    ["How to use it", true],
    ["Blue cells on the Inputs, Options and Comps sheets are inputs. Everything else is a formula, so changing an input recalculates the whole workbook.", false],
    [`The terminal value method is a drop-down on the Inputs sheet ("${GORDON}" or "${EXIT}"). Both methods are always calculated.`, false],
    ...(scenarioSheet ? [["The Scenarios sheet has a drop-down that switches the whole workbook between the base model and each scenario.", false] as const] : []),
    ["The Reconciliation sheet compares this workbook with the figures Ballpark showed when the file was exported.", false],
    ["", false],
    ["Limits of this file", true],
    ["The number of stock option tranches is fixed at export. To add a tranche, add a row on the Options sheet and extend the MIN(...) lists in the per-share formulas.", false],
    ["The per-share value is solved exactly by the treasury stock method without iteration, using the smallest of a set of candidate prices. The Bridge sheet checks it by rebuilding diluted shares from the price.", false],
    ["Net operating losses are not modelled: no tax credit is taken on a negative EBIT.", false],
    ["There is no chart in this file. The football field is a table on the Football sheet.", false],
    ["", false],
    ["Research tool, not investment advice. Results depend entirely on the assumptions entered. Formulas and limitations are in docs/methodology.md in the Ballpark repository.", false],
  ] as const;
  lines.forEach(([text, bold], i) => about.v(`A${i + 1}`, text, { bold, wrap: true }));

  wb.calcProperties.fullCalcOnLoad = true;
  return { ok: true, workbook: wb };
}

export async function workbookBytes(wb: Workbook): Promise<Uint8Array> {
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
