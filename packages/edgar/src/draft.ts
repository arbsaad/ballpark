import { daysBetween, SCHEMA_VERSION } from "@ballpark/engine";
import { ANNUAL_RULES, BALANCE_RULES, type Option } from "./rules";

type Fact = { start?: string; end: string; val: number; accn: string; form: string; filed: string };
type Units = Record<string, { units: Record<string, Fact[]> }>;
type Facts = { cik: number; entityName: string; facts: { "us-gaap"?: Units; dei?: Units } };
type Submissions = { name: string; tickers: string[]; sic: string; fiscalYearEnd: string };

type Blank = { value: number | null; source: string; asOf: string; note?: string };

export type FieldReport = {
  path: string;
  /** mapped: usable. review: a value that needs a person's check. missing: left blank. */
  status: "mapped" | "review" | "missing";
  value: number | null;
  tags: string[];
  reasons: string[];
  url: string | null;
};
export type Draft = { model: Record<string, unknown>; fields: FieldReport[]; toFill: string[]; ticker: string | null; name: string };
export type DraftResult = { ok: true; draft: Draft } | { ok: false; message: string };

const HISTORY_YEARS = 5;
const FORECAST_YEARS = 5;
const MILLION = 1e6;
/** A year, plus the time a late filer takes to report. */
const MAX_AGE_DAYS = 480;
const YEAR_TAGS = ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"];
const DA_TOTALS = ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"];
// Proxy statements also carry tagged net income, rounded, so only financial reports count.
const ANNUAL_FORMS = /^(10-K|10-KT|8-K)(\/A)?$/;
const BALANCE_FORMS = /^(10-K|10-KT|10-Q|8-K)(\/A)?$/;

const filingUrl = (cik: number, accn: string) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}/`;

/** 52/53-week years end a few days either side of a month end. Label them by that month end. */
function nearestMonthEnd(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, d <= 15 ? m - 1 : m, 0)).toISOString().slice(0, 10);
}

/** The latest version of one tag for one period among filings public on the valuation date. */
function pick(units: Units, tag: string, end: string, annual: boolean, unit = "USD"): { fact: Fact; restatedFrom: Fact | null } | null {
  const found = (units[tag]?.units[unit] ?? [])
    .filter((f) => f.end === end && (annual ? isYear(f) && ANNUAL_FORMS.test(f.form) : !f.start && BALANCE_FORMS.test(f.form)))
    .sort((a, b) => a.filed.localeCompare(b.filed));
  const fact = found.at(-1);
  if (!fact) return null;
  const first = found[0] as Fact;
  return { fact, restatedFrom: first.val === fact.val ? null : first };
}

const isYear = (f: Fact) => f.start !== undefined && daysBetween(f.start, f.end) >= 350 && daysBetween(f.start, f.end) <= 380;

type Found = { value: number; tags: string[]; facts: Fact[]; reasons: string[]; notes: string[] };

function applyRules(units: Units, options: Option[], end: string, annual: boolean): Found | null {
  let zero: Found | null = null;
  for (const o of options) {
    const parts = o.sum.map((t) => ({ t, hit: pick(units, t, end, annual) }));
    if (parts.some((p) => !p.hit)) continue;
    for (const group of o.plus ?? []) {
      const extra = group.map((t) => ({ t, hit: pick(units, t, end, annual) })).find((p) => p.hit);
      if (extra) parts.push(extra);
    }
    const notes: string[] = [];
    for (const { t, hit } of parts) {
      if (hit?.restatedFrom) notes.push(`${t} was ${hit.restatedFrom.val / MILLION} when first filed on ${hit.restatedFrom.filed}`);
    }
    const reasons = o.review ? [o.review] : [];
    const found = { value: parts.reduce((s, p) => s + p.hit!.fact.val, 0), tags: parts.map((p) => p.t), facts: parts.map((p) => p.hit!.fact), reasons, notes };
    // Some filers leave a zero in a tag they no longer use.
    if (found.value !== 0) return found;
    zero ??= found;
  }
  return zero;
}

/**
 * Turns SEC company facts into a draft model. It fills what the filings state,
 * marks what a person must check, and leaves the rest blank. Nothing is guessed,
 * and nothing filed after `valuationDate` is used.
 */
export function draftModel(factsInput: unknown, submissionsInput: unknown, valuationDate: string): DraftResult {
  const company = factsInput as Facts;
  const info = submissionsInput as Submissions;
  const sic = Number(info?.sic);
  if (sic >= 6000 && sic <= 6999) {
    return { ok: false, message: `${info.name} is a financial or real estate company (SIC ${info.sic}). Ballpark values non-financial companies only.` };
  }
  const all = company?.facts?.["us-gaap"];
  if (!all) return { ok: false, message: "This filer has no US GAAP data, so it cannot be imported." };

  // Point in time: drop everything the market could not have read yet.
  const known = (units: Units): Units =>
    Object.fromEntries(
      Object.entries(units).map(([tag, t]) => [
        tag,
        { units: Object.fromEntries(Object.entries(t.units).map(([u, fs]) => [u, fs.filter((f) => f.filed <= valuationDate)])) },
      ]),
    );
  const gaap = known(all);
  const dei = known(company.facts.dei ?? {});

  const yearEnds = [
    // Filers switch tags, so one tag's last year is not always the last year reported.
    ...new Set(YEAR_TAGS.flatMap((t) => gaap[t]?.units.USD ?? []).filter((f) => isYear(f) && /^10-K/.test(f.form)).map((f) => f.end)),
  ].sort();
  const latestYearEnd = yearEnds.at(-1);
  if (!latestYearEnd) return { ok: false, message: `No annual report in US dollars was filed on or before ${valuationDate}.` };
  if (daysBetween(latestYearEnd, valuationDate) > MAX_AGE_DAYS) {
    return { ok: false, message: `The last annual report before ${valuationDate} is for the year to ${latestYearEnd}, which is too old to value from.` };
  }
  const balanceDate = (gaap.Assets?.units.USD ?? []).filter((f) => BALANCE_FORMS.test(f.form)).map((f) => f.end).sort().at(-1) ?? latestYearEnd;

  const fields: FieldReport[] = [];
  const record = (path: string, found: Found | null, end: string, allowNegative: boolean, extra: string[] = []): Blank => {
    if (!found) {
      fields.push({ path, status: "missing", value: null, tags: [], reasons: ["no matching tag; enter 0 only if the company has none"], url: null });
      return { value: null, source: "", asOf: valuationDate };
    }
    const reasons = [...found.reasons, ...extra];
    const wrongSign = found.value < 0 && !allowNegative;
    if (wrongSign) reasons.push(`filed as ${found.value / MILLION}, but this field cannot be negative`);
    const value = wrongSign ? null : found.value / MILLION;
    const newest = [...found.facts].sort((a, b) => a.filed.localeCompare(b.filed)).at(-1) as Fact;
    fields.push({ path, status: reasons.length > 0 ? "review" : "mapped", value, tags: found.tags, reasons, url: filingUrl(company.cik, newest.accn) });
    const filings = [...new Set(found.facts.map((f) => `Form ${f.form} filed ${f.filed}, accession ${f.accn}`))].join("; ");
    const note = [...(reasons.length > 0 ? [`REVIEW: ${reasons.join("; ")}.`] : []), ...found.notes.map((n) => `${n}.`)].join(" ");
    return { value, source: `SEC EDGAR, ${filings} (${found.tags.join(" + ")})`, asOf: end, ...(note ? { note } : {}) };
  };

  const years = yearEnds.slice(-HISTORY_YEARS);
  let previousRevenue: number | null = null;
  const historicals = years.map((end) => {
    const year = Number(nearestMonthEnd(end).slice(0, 4));
    const get = (k: keyof typeof ANNUAL_RULES) => applyRules(gaap, ANNUAL_RULES[k], end, true);
    const at = (tag: string) => pick(gaap, tag, end, true)?.fact.val;
    const found = { revenue: get("revenue"), ebit: get("ebit"), da: get("da"), capex: get("capex"), netIncome: get("netIncome") };

    const revenueChecks: string[] = [];
    const revenue = found.revenue?.value ?? null;
    if (revenue !== null && previousRevenue && (revenue > previousRevenue * 3 || revenue < previousRevenue / 3)) {
      revenueChecks.push("more than three times away from the year before");
    }
    const contract = at("RevenueFromContractWithCustomerExcludingAssessedTax");
    if (revenue !== null && contract !== undefined && contract > revenue * 1.01) revenueChecks.push("smaller than the revenue from customer contracts in the same filing");
    previousRevenue = revenue;

    const ebitChecks: string[] = [];
    const costs = at("CostsAndExpenses");
    if (found.ebit && found.ebit.reasons.length === 0 && revenue !== null && costs !== undefined && Math.abs(revenue - costs - found.ebit.value) > 0.01 * Math.abs(revenue)) {
      ebitChecks.push(`revenue less total costs and expenses gives ${(revenue - costs) / MILLION}`);
    }
    const incomeChecks: string[] = [];
    const total = at("ProfitLoss");
    const minority = at("NetIncomeLossAttributableToNoncontrollingInterest");
    if (found.netIncome && total !== undefined && minority !== undefined && Math.abs(total - minority - found.netIncome.value) > 0.01 * Math.abs(total)) {
      incomeChecks.push(`total profit less the minority share gives ${(total - minority) / MILLION}`);
    }
    const daChecks: string[] = [];
    const totals = DA_TOTALS.map(at).filter((v) => v !== undefined);
    if (totals.length > 1 && Math.max(...totals) > Math.min(...totals) * 1.01) {
      daChecks.push(`the filing has more than one total: ${[...new Set(totals)].map((v) => v / MILLION).join(", ")}`);
    }
    const amortization = at("AmortizationOfIntangibleAssets") ?? 0;
    if (found.da && (at("Depreciation") ?? 0) + amortization > Math.max(found.da.value, 0) * 1.01) {
      daChecks.push(`smaller than depreciation plus intangible amortization, ${((at("Depreciation") ?? 0) + amortization) / MILLION}`);
    }
    const p = `historicals.${year}`;
    return {
      year,
      revenue: record(`${p}.revenue`, found.revenue, end, true, revenueChecks),
      ebit: record(`${p}.ebit`, found.ebit, end, true, ebitChecks),
      da: record(`${p}.da`, found.da, end, false, daChecks),
      capex: record(`${p}.capex`, found.capex, end, false),
      netIncome: record(`${p}.netIncome`, found.netIncome, end, true, incomeChecks),
    };
  });

  /** The long-term debt total, when filed, shows whether the current portion was missed or counted twice. */
  const debtChecks = (found: Found, end: string): string[] => {
    if (!found.tags.includes("LongTermDebtNoncurrent") || found.reasons.length > 0) return [];
    const part = (tag: string) => pick(gaap, tag, end, false)?.fact.val;
    const total = part("LongTermDebt");
    const current = found.tags.includes("LongTermDebtCurrent") ? (part("LongTermDebtCurrent") ?? 0) : 0;
    const longTerm = (part("LongTermDebtNoncurrent") ?? 0) + current;
    const hasCurrent = found.tags.includes("LongTermDebtCurrent") || found.tags.includes("DebtCurrent");
    if (total !== undefined && (longTerm > total * 1.01 || (found.tags.includes("LongTermDebtCurrent") && longTerm < total * 0.99))) return [`long-term debt adds up to ${longTerm / MILLION}, but the filing's total is ${total / MILLION}`];
    if (!hasCurrent && (total === undefined || Math.abs(total - found.value) > 0.01 * total)) return ["no current portion of long-term debt was found"];
    return [];
  };

  const balance = (k: keyof typeof BALANCE_RULES): Blank => {
    const current = applyRules(gaap, BALANCE_RULES[k], balanceDate, false);
    if (current || balanceDate === latestYearEnd) return record(`bridge.${k}`, current, balanceDate, false, k === "debt" && current ? debtChecks(current, balanceDate) : []);
    const older = applyRules(gaap, BALANCE_RULES[k], latestYearEnd, false);
    return record(`bridge.${k}`, older, latestYearEnd, false, [`not in the ${balanceDate} balance sheet; this is from the last annual report`]);
  };

  const cover = (dei.EntityCommonStockSharesOutstanding?.units.shares ?? []).sort((a, b) => a.filed.localeCompare(b.filed) || a.end.localeCompare(b.end)).at(-1);
  // Companies with several share classes report each one separately, and SEC leaves those out of this data.
  const coverIsCurrent = cover !== undefined && cover.end >= balanceDate;
  const basic = record(
    "bridge.shares.basic",
    coverIsCurrent && cover.val > 0 ? { value: cover.val, tags: ["EntityCommonStockSharesOutstanding"], facts: [cover], reasons: [], notes: [] } : null,
    cover?.end ?? balanceDate,
    false,
  );

  const blank = (): Blank => ({ value: null, source: "", asOf: valuationDate });
  const perYear = () => Array.from({ length: FORECAST_YEARS }, blank);
  const model = {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      name: info.name,
      ...(info.tickers[0] ? { ticker: info.tickers[0] } : {}),
      currency: "USD",
      unit: "millions",
      valuationDate,
      fiscalYearEnd: nearestMonthEnd(latestYearEnd).slice(5),
    },
    settings: { midYearConvention: false },
    marketPrice: blank(),
    historicals,
    assumptions: {
      years: FORECAST_YEARS,
      revenueGrowth: perYear(),
      ebitMargin: perYear(),
      daPctRevenue: blank(),
      capexPctRevenue: blank(),
      nwcPctIncrementalRevenue: blank(),
      taxRate: blank(),
    },
    wacc: {
      riskFree: blank(),
      equityRiskPremium: blank(),
      beta: { kind: "levered", value: blank() },
      preTaxCostOfDebt: blank(),
      targetDebtToCapital: blank(),
    },
    terminal: { growth: blank(), exitMultiple: blank() },
    bridge: {
      debt: balance("debt"),
      leases: balance("leases"),
      minorityInterest: balance("minorityInterest"),
      preferred: balance("preferred"),
      cash: balance("cash"),
      investments: balance("investments"),
      shares: { basic, options: [], rsus: blank() },
    },
    comps: { peers: [], excluded: [] },
  };
  return {
    ok: true,
    draft: {
      model,
      fields,
      toFill: ["marketPrice", "assumptions", "wacc", "terminal", "bridge.shares.options and rsus", "comps.peers"],
      ticker: info.tickers[0] ?? null,
      name: info.name,
    },
  };
}
