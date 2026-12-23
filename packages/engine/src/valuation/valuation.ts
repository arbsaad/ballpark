import { bridgeToEquity, type BridgeResult } from "../bridge/bridge";
import { treasuryStockPrice } from "../bridge/treasury";
import { computeComps, impliedFromComps, type CompsResult, type ImpliedValuation } from "../comps/comps";
import { computeDcf, type DcfResult } from "../dcf";
import { computeScenarios, type ScenarioOutcome } from "../scenarios/scenarios";
import type { Model } from "../schema/model";
import { centredAxis, sensitivityGrid } from "../sensitivity/sensitivity";
import type { TerminalOutcome } from "../terminal/terminal";
import type { TraceLine } from "../trace/trace";
import { computeWacc, type WaccResult } from "../wacc/wacc";

export type Method = "gordon" | "exit";

export type Controls = {
  method: Method;
  /** Discount rate override. null means use the WACC built from the model's inputs. */
  rateOverride: number | null;
};

export type GridCell =
  | { ok: true; enterpriseValue: number; perShare: number | null; terminalValueShare: number }
  | { ok: false; code: string };

export type Grid = { rates: number[]; columns: number[]; cells: GridCell[][] };

export type FootballRow = {
  id: string;
  label: string;
  detail: string;
  low: number;
  /** Median or base value, shown as a tick. */
  mid: number | null;
  high: number;
};

export type Evaluation = {
  waccResult: WaccResult | null;
  waccError: string | null;
  rate: number;
  rateSource: "wacc" | "override";
  dcf: DcfResult;
  /** Terminal outcome for the selected method. */
  terminal: TerminalOutcome;
  /** The other method, for the cross-check. May be an error. */
  otherTerminal: { ok: true; value: TerminalOutcome } | { ok: false; code: string; message: string };
  bridge: BridgeResult;
  perShare: number | null;
  perShareNote: string | null;
  grid: Grid;
  comps: CompsResult;
  implied: ImpliedValuation;
  target: { year: number; ebitda: number; sales: number; netIncome: number | null };
  football: FootballRow[];
  /** The model's scenarios, valued with the selected method. Empty when it has none. */
  scenarios: ScenarioOutcome[];
  /** Market price and how far the DCF value per share sits from it, when the model has a price. */
  market: { price: number; asOf: string; source: string; gapToPrice: number | null } | null;
  trace: TraceLine[];
};

export type EvaluationResult =
  | { ok: true; value: Evaluation }
  | { ok: false; code: string; message: string };

const failure = (code: string, message: string): EvaluationResult => ({ ok: false, code, message });

export function perShareFor(model: Model, enterpriseValue: number): number | null {
  const b = bridgeToEquity(model, enterpriseValue);
  if (!b.ok || !b.value.perShare.ok) return null;
  return b.value.perShare.value.price;
}

export function buildGrid(model: Model, method: Method, rate: number): Grid | null {
  const rates = centredAxis(rate, 0.005, 2);
  const centre = method === "gordon" ? model.terminal.growth.value : model.terminal.exitMultiple.value;
  const columns = method === "gordon" ? centredAxis(centre, 0.005, 2) : centredAxis(centre, 1, 2);
  const g = sensitivityGrid(model, method, rates, columns);
  if (!g.ok) return null;
  return {
    rates: g.value.rates,
    columns: g.value.columns,
    cells: g.value.cells.map((row) =>
      row.map((c): GridCell =>
        c.ok
          ? {
              ok: true,
              enterpriseValue: c.enterpriseValue,
              perShare: perShareFor(model, c.enterpriseValue),
              terminalValueShare: c.terminalValueShare,
            }
          : { ok: false, code: c.error.code },
      ),
    ),
  };
}

/** Range of per-share values over the inner 3x3 of a 5x5 grid (+/- one step on each axis). */
function innerRange(grid: Grid): { low: number; high: number } | null {
  const values: number[] = [];
  for (let r = 1; r <= 3; r++) {
    for (let c = 1; c <= 3; c++) {
      const cell = grid.cells[r]?.[c];
      if (cell && cell.ok && cell.perShare !== null) values.push(cell.perShare);
    }
  }
  if (values.length === 0) return null;
  return { low: Math.min(...values), high: Math.max(...values) };
}

export function evaluate(model: Model, controls: Controls): EvaluationResult {
  // Discount rate
  const w = computeWacc(model);
  const waccResult = w.ok ? w.value : null;
  const waccError = w.ok ? null : w.error.message;
  let rate: number;
  let rateSource: "wacc" | "override";
  if (controls.rateOverride !== null) {
    rate = controls.rateOverride;
    rateSource = "override";
  } else if (waccResult) {
    rate = waccResult.wacc;
    rateSource = "wacc";
  } else {
    return failure("INVALID_CAPITAL_STRUCTURE", waccError ?? "WACC could not be computed");
  }

  const run = computeDcf(model, rate);
  if (!run.ok) return failure(run.error.code, run.error.message);
  const dcf = run.value;

  const selected = controls.method === "gordon" ? dcf.gordon : dcf.exit;
  const other = controls.method === "gordon" ? dcf.exit : dcf.gordon;
  if (!selected.ok) return failure(selected.error.code, selected.error.message);
  const terminal = selected.value;

  const b = bridgeToEquity(model, terminal.enterpriseValue);
  if (!b.ok) return failure(b.error.code, b.error.message);
  const perShare = b.value.perShare.ok ? b.value.perShare.value.price : null;
  const perShareNote = b.value.perShare.ok ? null : b.value.perShare.error.message;

  const grid = buildGrid(model, controls.method, rate);
  if (!grid) return failure("INVALID_AXIS", "Sensitivity axes could not be built");

  // Target metrics from the latest historical year.
  const latest = [...model.historicals].sort((x, y) => y.year - x.year)[0];
  if (!latest) return failure("MISSING_BASE_YEAR", "The model has no historical year");
  const target = {
    year: latest.year,
    ebitda: latest.ebit.value + latest.da.value,
    sales: latest.revenue.value,
    netIncome: latest.netIncome?.value ?? null,
  };

  const comps = computeComps(model);
  const implied = impliedFromComps(comps, {
    ebitda: target.ebitda,
    sales: target.sales,
    netIncome: target.netIncome ?? 0,
  });

  // Football field, in value per share.
  const football: FootballRow[] = [];
  const gordonGrid = buildGrid(model, "gordon", rate);
  const exitGrid = buildGrid(model, "exit", rate);
  const gordonRange = gordonGrid ? innerRange(gordonGrid) : null;
  const exitRange = exitGrid ? innerRange(exitGrid) : null;
  const centreOf = (m: Method) => {
    const t = m === "gordon" ? dcf.gordon : dcf.exit;
    return t.ok ? perShareFor(model, t.value.enterpriseValue) : null;
  };
  if (gordonRange) {
    football.push({
      id: "dcf-gordon",
      label: "DCF, perpetual growth",
      detail: "WACC ±0.5 pt, growth ±0.5 pt",
      low: gordonRange.low,
      mid: centreOf("gordon"),
      high: gordonRange.high,
    });
  }
  if (exitRange) {
    football.push({
      id: "dcf-exit",
      label: "DCF, exit multiple",
      detail: "WACC ±0.5 pt, multiple ±1.0x",
      low: exitRange.low,
      mid: centreOf("exit"),
      high: exitRange.high,
    });
  }
  const scenarios = computeScenarios(model, controls.method, rate);
  const valued = scenarios.flatMap((s) => (s.result.ok ? [{ name: s.scenario.name, price: s.result.value.perShare }] : []));
  if (perShare !== null && valued.length > 0) {
    const prices = [perShare, ...valued.map((s) => s.price)];
    football.push({
      id: "scenarios",
      label: "DCF, scenarios",
      detail: `${valued.map((s) => s.name).join(", ")} and base`,
      low: Math.min(...prices),
      mid: perShare,
      high: Math.max(...prices),
    });
  }
  const addEv = (id: string, label: string, detail: string, r: ImpliedValuation["evFromEbitda"]) => {
    if (!r.ok) return;
    const low = perShareFor(model, r.value.low);
    const mid = perShareFor(model, r.value.median);
    const high = perShareFor(model, r.value.high);
    if (low !== null && high !== null) football.push({ id, label, detail, low, mid, high });
  };
  addEv("ev-ebitda", "Peers, EV/EBITDA", "25th to 75th percentile, median marked", implied.evFromEbitda);
  addEv("ev-sales", "Peers, EV/Sales", "25th to 75th percentile, median marked", implied.evFromSales);
  if (target.netIncome !== null && implied.equityFromEarnings.ok) {
    const sh = model.bridge.shares;
    const toShare = (equity: number) => {
      const r = treasuryStockPrice(
        equity,
        sh.basic.value,
        sh.rsus.value,
        sh.options.map((o) => ({ count: o.count.value, strike: o.strike.value })),
      );
      return r.ok ? r.value.price : null;
    };
    const e = implied.equityFromEarnings.value;
    const low = toShare(e.low);
    const mid = toShare(e.median);
    const high = toShare(e.high);
    if (low !== null && high !== null) {
      football.push({ id: "pe", label: "Peers, P/E", detail: "25th to 75th percentile, median marked", low, mid, high });
    }
  }

  return {
    ok: true,
    value: {
      waccResult,
      waccError,
      rate,
      rateSource,
      dcf,
      terminal,
      otherTerminal: other.ok
        ? { ok: true, value: other.value }
        : { ok: false, code: other.error.code, message: other.error.message },
      bridge: b.value,
      perShare,
      perShareNote,
      grid,
      comps,
      implied,
      target,
      football,
      scenarios,
      market: model.marketPrice
        ? {
            price: model.marketPrice.value,
            asOf: model.marketPrice.asOf,
            source: model.marketPrice.source,
            gapToPrice: perShare === null ? null : perShare / model.marketPrice.value - 1,
          }
        : null,
      trace: [...(waccResult?.trace ?? []), ...dcf.trace, ...b.value.trace],
    },
  };
}
