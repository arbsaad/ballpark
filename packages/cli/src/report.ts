import type { Draft } from "@ballpark/edgar";
import { impliedByPrice, type Evaluation, type Lever, type Method, type Model } from "@ballpark/engine";

const nf = (digits: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const N0 = nf(0);
const N2 = nf(2);

export const money = (n: number | null | undefined): string =>
  n === null || n === undefined ? "n/m" : n < 0 ? `(${N0.format(-n)})` : N0.format(n);
export const price = (n: number | null | undefined): string => (n === null || n === undefined ? "n/m" : N2.format(n));
export const pct = (n: number | null | undefined, digits = 1): string =>
  n === null || n === undefined ? "n/m" : `${nf(digits).format(n * 100)}%`;
export const mult = (n: number | null | undefined): string => (n === null || n === undefined ? "n/m" : `${nf(1).format(n)}x`);

const pad = (s: string, w: number) => s.padStart(w);

/** Rows of cells, first column left-aligned and the rest right-aligned. */
function table(rows: string[][], firstWidth: number, colWidth: number): string[] {
  return rows.map((r) => r.map((c, i) => (i === 0 ? c.padEnd(firstWidth) : pad(c, colWidth))).join("  ").trimEnd());
}

export function renderReport(model: Model, ev: Evaluation, method: Method): string {
  const m = model.meta;
  const unit = `${m.currency} ${m.unit}`;
  const lines: string[] = [];
  const methodName = method === "gordon" ? "perpetual growth" : "exit multiple";
  lines.push(`${m.name}${m.ticker ? ` (${m.ticker})` : ""}`);
  lines.push(`Valuation date ${m.valuationDate}, fiscal year end ${m.fiscalYearEnd}, ${unit}`);
  lines.push(`Terminal value: ${methodName}. Discount rate ${pct(ev.rate, 2)} (${ev.rateSource === "override" ? "override" : "WACC"})`);
  lines.push("");

  const other = method === "gordon" ? ev.terminal.impliedExitMultiple : ev.terminal.impliedGrowth;
  const keys: [string, string][] = [
    ["Enterprise value", money(ev.terminal.enterpriseValue)],
    ["Equity value", money(ev.bridge.equityValue)],
    ["Value per share", ev.perShare === null ? `n/m${ev.perShareNote ? ` (${ev.perShareNote})` : ""}` : `${price(ev.perShare)}  diluted, treasury stock method`],
    ["Terminal value share of EV", pct(ev.terminal.terminalValueShare)],
    ...(ev.market
      ? ([["Market price", `${price(ev.market.price)}  ${m.valuationDate === ev.market.asOf ? "" : `as of ${ev.market.asOf}`}`.trimEnd()],
          ["DCF value vs market", ev.market.gapToPrice === null ? "n/m" : `${ev.market.gapToPrice >= 0 ? "+" : "-"}${pct(Math.abs(ev.market.gapToPrice), 1)}`]] as [string, string][])
      : []),
    [method === "gordon" ? "Implied exit multiple" : "Implied perpetual growth", method === "gordon" ? mult(other) : pct(other, 2)],
  ];
  for (const [k, v] of keys) lines.push(`${k.padEnd(28)}${v}`);
  lines.push("");

  if (ev.market) {
    lines.push(`What the market price of ${price(ev.market.price)} implies (one change at a time)`);
    for (const [lever, label] of LEVERS) {
      const r = impliedByPrice(model, ev.market.price, method, ev.rate, lever);
      lines.push(`${label.padEnd(28)}${r.ok ? `${pct(r.value.implied, 2)}  against ${pct(r.value.base, 2)} in the model` : r.error.message}`);
    }
    lines.push("");
  }

  if (ev.scenarios.length > 0) {
    lines.push("Scenarios: value per share");
    lines.push(`${"Base".padEnd(28)}${price(ev.perShare)}`);
    for (const { scenario, result } of ev.scenarios) lines.push(`${scenario.name.padEnd(28)}${result.ok ? price(result.value.perShare) : result.error.message}`);
    lines.push("");
  }

  lines.push(`Projected cash flows (${unit})`);
  const yrs = ev.dcf.years;
  const head = ["", ...yrs.map((y) => `${y.year}E`)];
  const row = (label: string, pick: (y: (typeof yrs)[number]) => number) => [label, ...yrs.map((y) => money(pick(y)))];
  lines.push(
    ...table(
      [
        head,
        row("Revenue", (y) => y.revenue),
        row("EBITDA", (y) => y.ebitda),
        row("EBIT", (y) => y.ebit),
        row("Taxes", (y) => -y.taxes),
        row("NOPAT", (y) => y.nopat),
        row("D&A", (y) => y.da),
        row("Capex", (y) => -y.capex),
        row("Change in working capital", (y) => -y.deltaNwc),
        row("Unlevered free cash flow", (y) => y.ufcf),
        row("Present value", (y) => y.presentValue),
      ],
      28,
      9,
    ),
  );
  lines.push("");

  const g = ev.grid;
  const axisLabel = method === "gordon" ? "perpetual growth rate" : "exit multiple";
  const colText = (v: number) => (method === "gordon" ? pct(v, 1) : mult(v));
  lines.push(`Sensitivity: value per share (down: discount rate, across: ${axisLabel})`);
  lines.push(
    ...table(
      [["", ...g.columns.map(colText)], ...g.rates.map((r, i) => [pct(r, 2), ...g.cells[i]!.map((c) => (c.ok ? price(c.perShare) : "n/m"))])],
      28,
      9,
    ),
  );
  lines.push("");

  lines.push("Value per share by method (low, median or base, high)");
  const ft = ev.football.map((f) => [f.label, price(f.low), price(f.mid), price(f.high)]);
  lines.push(...table(ft.length > 0 ? ft : [["No ranges available", "", "", ""]], 28, 9));
  lines.push("");
  lines.push("Research tool, not investment advice. Results depend entirely on the assumptions in the model file.");
  return lines.join("\n");
}

const LEVERS: [Lever, string][] = [
  ["growth", "Average revenue growth"],
  ["margin", "Average EBIT margin"],
  ["rate", "Discount rate"],
];

/** What an import filled in, what needs checking and what is still blank. */
export function renderImport(draft: Draft, target: string): string {
  const by = (s: string) => draft.fields.filter((f) => f.status === s);
  const lines = [`Wrote ${target}, a draft for ${draft.name}.`, `${by("mapped").length} figures filled, ${by("review").length} to check, ${by("missing").length} not found.`];
  for (const f of by("review")) lines.push(`  check    ${f.path}: ${f.reasons.join("; ")}`, `           ${f.url}`);
  for (const f of by("missing")) lines.push(`  missing  ${f.path}: ${f.reasons.join("; ")}`);
  lines.push(`Yours to fill: ${draft.toFill.join(", ")}.`, `Then run: ballpark validate ${target}`);
  return lines.join("\n");
}

/** The figures a script is most likely to want, as plain JSON. */
export function summary(model: Model, ev: Evaluation, method: Method) {
  return {
    company: model.meta.name,
    ticker: model.meta.ticker ?? null,
    valuationDate: model.meta.valuationDate,
    currency: model.meta.currency,
    unit: model.meta.unit,
    method,
    discountRate: ev.rate,
    discountRateSource: ev.rateSource,
    enterpriseValue: ev.terminal.enterpriseValue,
    equityValue: ev.bridge.equityValue,
    valuePerShare: ev.perShare,
    terminalValueShare: ev.terminal.terminalValueShare,
    impliedExitMultiple: ev.terminal.impliedExitMultiple ?? null,
    impliedPerpetualGrowth: ev.terminal.impliedGrowth ?? null,
    marketPrice: ev.market?.price ?? null,
    dcfVersusMarket: ev.market?.gapToPrice ?? null,
    impliedByMarketPrice: ev.market
      ? Object.fromEntries(
          LEVERS.map(([lever]) => {
            const r = impliedByPrice(model, ev.market!.price, method, ev.rate, lever);
            return [lever, r.ok ? r.value.implied : null];
          }),
        )
      : null,
    scenarios: ev.scenarios.map(({ scenario, result }) => ({
      name: scenario.name,
      discountRate: result.ok ? result.value.rate : null,
      enterpriseValue: result.ok ? result.value.enterpriseValue : null,
      valuePerShare: result.ok ? result.value.perShare : null,
      error: result.ok ? null : result.error.code,
    })),
    football: ev.football.map((f) => ({ id: f.id, label: f.label, low: f.low, mid: f.mid, high: f.high })),
  };
}
