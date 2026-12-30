import { buildTiming, discountFactor } from "./discounting/discounting";
import { fiscalPosition, type FiscalPosition } from "./discounting/fiscal";
import { err, ok, type Result } from "./errors/result";
import { project, type ProjectionRow } from "./projections/projections";
import type { Model } from "./schema/model";
import { exitMultiple, gordonGrowth, type TerminalInputs, type TerminalOutcome } from "./terminal/terminal";
import { TraceBuilder, type TraceLine } from "./trace/trace";

export type DcfYear = ProjectionRow & {
  /** Share of this fiscal year that falls after the valuation date (1 except for year 1). */
  periodFraction: number;
  /** Cash flow counted in the valuation: UFCF x period fraction. */
  cashFlow: number;
  /** Time in years from the valuation date at which the cash flow is treated as arriving. */
  time: number;
  discountFactor: number;
  presentValue: number;
};

export type DcfResult = {
  discountRate: number;
  midYearConvention: boolean;
  fiscal: FiscalPosition;
  years: DcfYear[];
  pvOfCashFlows: number;
  /**
   * The two terminal methods are computed side by side so each can be checked
   * against the other. A method that cannot be computed returns its error here
   * rather than failing the whole valuation.
   */
  gordon: Result<TerminalOutcome>;
  exit: Result<TerminalOutcome>;
  trace: TraceLine[];
};

/**
 * Enterprise value by discounted cash flow at a given discount rate.
 *
 * The discount rate is a parameter rather than read from the model because the
 * sensitivity table re-runs this function across a grid of rates. A WACC build
 * from the model's CAPM inputs is added in a later milestone.
 *
 * Terminal growth and exit multiple come from the model unless overridden,
 * which is how the sensitivity table varies them without copying the model.
 */
export function computeDcf(
  model: Model,
  discountRate: number,
  overrides: { terminalGrowth?: number; exitMultiple?: number } = {},
): Result<DcfResult> {
  if (!Number.isFinite(discountRate) || discountRate <= -1) {
    return err("INVALID_DISCOUNT_RATE", `Discount rate must be a finite number above -100%, got ${discountRate}`);
  }

  const fiscal = fiscalPosition(model.meta.valuationDate, model.meta.fiscalYearEnd);
  if (!fiscal.ok) return fiscal;
  const pos = fiscal.value;

  const base = model.historicals.find((h) => h.year === pos.firstProjectedYear - 1);
  if (!base) {
    return err(
      "MISSING_BASE_YEAR",
      `Historical revenue for fiscal year ${pos.firstProjectedYear - 1} is required to project from`,
    );
  }

  const midYear = model.settings.midYearConvention;
  const growth = overrides.terminalGrowth ?? model.terminal.growth.value;
  const multiple = overrides.exitMultiple ?? model.terminal.exitMultiple.value;

  const trace = new TraceBuilder();
  trace.line("stub", "First-year fraction after valuation date", "days to first year end / days in that fiscal year", pos.stubFraction, [
    "input.meta.valuationDate",
    "input.meta.fiscalYearEnd",
  ]);

  const rows = project(model, base.revenue.value, pos.firstProjectedYear, trace);
  const timing = buildTiming(pos.stubFraction, rows.length, midYear);

  const years: DcfYear[] = rows.map((row, i) => {
    const periodFraction = i === 0 ? pos.stubFraction : 1;
    const time = timing.cashFlowTimes[i] as number;
    const cashFlow = trace.line(
      `cf.${row.year}`,
      `Cash flow counted ${row.year}`,
      i === 0 ? "UFCF x first-year fraction" : "UFCF",
      row.ufcf * periodFraction,
      i === 0 ? [`ufcf.${row.year}`, "stub"] : [`ufcf.${row.year}`],
    );
    const df = trace.line(
      `df.${row.year}`,
      `Discount factor ${row.year}`,
      midYear ? "1 / (1 + rate)^(mid-period time)" : "1 / (1 + rate)^(period-end time)",
      discountFactor(discountRate, time),
      ["input.discountRate", "stub"],
    );
    const presentValue = trace.line(`pv.${row.year}`, `Present value ${row.year}`, "cash flow x discount factor", cashFlow * df, [
      `cf.${row.year}`,
      `df.${row.year}`,
    ]);
    return { ...row, periodFraction, cashFlow, time, discountFactor: df, presentValue };
  });

  const pvOfCashFlows = trace.line(
    "pv.explicit",
    "Present value of explicit cash flows",
    "sum of present values",
    years.reduce((sum, y) => sum + y.presentValue, 0),
    years.map((y) => `pv.${y.year}`),
  );

  const last = years[years.length - 1] as DcfYear;
  const terminalDf = trace.line(
    "df.terminal",
    "Discount factor at terminal date",
    "1 / (1 + rate)^(terminal time)",
    discountFactor(discountRate, timing.terminalTime),
    ["input.discountRate", "stub"],
  );

  const terminalInputs: TerminalInputs = {
    rate: discountRate,
    growth,
    finalUfcf: last.ufcf,
    finalEbitda: last.ebitda,
    exitMultiple: multiple,
    midYear,
    terminalDiscountFactor: terminalDf,
    pvOfCashFlows,
  };

  const gordon = gordonGrowth(terminalInputs);
  const exit = exitMultiple(terminalInputs);

  if (gordon.ok) {
    const g = gordon.value;
    trace.line(
      "gordon.tv",
      "Terminal value, Gordon growth",
      midYear ? "final UFCF x (1 + g) / (rate - g) x (1 + rate)^0.5" : "final UFCF x (1 + g) / (rate - g)",
      g.terminalValue,
      [`ufcf.${last.year}`, "input.terminal.growth", "input.discountRate"],
    );
    trace.line("gordon.pvtv", "PV of terminal value, Gordon growth", "terminal value x terminal discount factor", g.pvTerminalValue, [
      "gordon.tv",
      "df.terminal",
    ]);
    trace.line("gordon.ev", "Enterprise value, Gordon growth", "PV of cash flows + PV of terminal value", g.enterpriseValue, [
      "pv.explicit",
      "gordon.pvtv",
    ]);
  }
  if (exit.ok) {
    const e = exit.value;
    trace.line("exit.tv", "Terminal value, exit multiple", "final EBITDA x exit multiple", e.terminalValue, [
      `ebitda.${last.year}`,
      "input.terminal.exitMultiple",
    ]);
    trace.line("exit.pvtv", "PV of terminal value, exit multiple", "terminal value x terminal discount factor", e.pvTerminalValue, [
      "exit.tv",
      "df.terminal",
    ]);
    trace.line("exit.ev", "Enterprise value, exit multiple", "PV of cash flows + PV of terminal value", e.enterpriseValue, [
      "pv.explicit",
      "exit.pvtv",
    ]);
  }

  return ok({
    discountRate,
    midYearConvention: midYear,
    fiscal: pos,
    years,
    pvOfCashFlows,
    gordon,
    exit,
    trace: trace.build(),
  });
}
