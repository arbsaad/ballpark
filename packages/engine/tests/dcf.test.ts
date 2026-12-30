import { describe, expect, it } from "vitest";
import { computeDcf, daysBetween, fiscalPosition, fiscalYearEndIn, parseModel, type Model } from "../src";
import { validModel } from "./fixtures";

/**
 * Hand case. Fictional company, round numbers chosen so the arithmetic can be
 * followed by hand. Expected values below come from an independent script
 * (not the engine) that applies the formulas in docs/methodology.md; see
 * the year-1 check next to the first test.
 *
 *   base revenue 1000 (fiscal 2026), growth 10% for 3 years, EBIT margin 20%
 *   tax 25%, D&A 5% of revenue, capex 6% of revenue, NWC 10% of revenue change
 *   discount rate 10%, terminal growth 3%, exit multiple 8x EBITDA
 */
function handCase(opts: { midYear?: boolean; valuationDate?: string } = {}): Model {
  const m = validModel() as unknown as Record<string, any>;
  const s = (value: number) => ({ value, source: "Hand case (illustrative)", asOf: "2026-11-24" });
  m.meta.valuationDate = opts.valuationDate ?? "2026-12-31";
  m.settings.midYearConvention = opts.midYear ?? false;
  m.historicals = [{ year: 2026, revenue: s(1000), ebit: s(150), da: s(40), capex: s(50) }];
  m.assumptions = {
    years: 3,
    revenueGrowth: [s(0.1), s(0.1), s(0.1)],
    ebitMargin: [s(0.2), s(0.2), s(0.2)],
    daPctRevenue: s(0.05),
    capexPctRevenue: s(0.06),
    nwcPctIncrementalRevenue: s(0.1),
    taxRate: s(0.25),
  };
  m.terminal = { growth: s(0.03), exitMultiple: s(8) };
  const parsed = parseModel(m);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.model;
}

function run(model: Model, rate = 0.1, overrides = {}) {
  const r = computeDcf(model, rate, overrides);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

function gordonOf(model: Model, rate = 0.1, overrides = {}) {
  const g = run(model, rate, overrides).gordon;
  if (!g.ok) throw new Error(g.error.code);
  return g.value;
}

function exitOf(model: Model, rate = 0.1, overrides = {}) {
  const e = run(model, rate, overrides).exit;
  if (!e.ok) throw new Error(e.error.code);
  return e.value;
}

const D = 8; // decimal places for toBeCloseTo

describe("projections", () => {
  it("matches the year-by-year hand arithmetic", () => {
    // Year 1: revenue 1100, EBIT 220, tax 55, NOPAT 165, D&A 55, capex 66,
    // change in NWC 0.1 x (1100 - 1000) = 10, UFCF = 165 + 55 - 66 - 10 = 144.
    const years = run(handCase()).years;
    expect(years.map((y) => y.year)).toEqual([2027, 2028, 2029]);
    expect(years[0]!.revenue).toBeCloseTo(1100, D);
    expect(years[0]!.ebit).toBeCloseTo(220, D);
    expect(years[0]!.taxes).toBeCloseTo(55, D);
    expect(years[0]!.nopat).toBeCloseTo(165, D);
    expect(years[0]!.deltaNwc).toBeCloseTo(10, D);
    expect(years[0]!.ufcf).toBeCloseTo(144, D);
    expect(years[1]!.ufcf).toBeCloseTo(158.4, D);
    expect(years[2]!.ufcf).toBeCloseTo(174.24, D);
    expect(years[2]!.ebitda).toBeCloseTo(332.75, D);
  });

  it("gives no tax credit on a loss", () => {
    const loss = handCase();
    loss.assumptions.ebitMargin = loss.assumptions.ebitMargin.map((x) => ({ ...x, value: -0.1 }));
    const y1 = run(loss).years[0]!;
    expect(y1.ebit).toBeCloseTo(-110, D);
    expect(y1.taxes).toBe(0);
    expect(y1.nopat).toBeCloseTo(-110, D);
  });
});

describe("DCF, end-of-year discounting", () => {
  const model = handCase();

  it("discounts explicit cash flows", () => {
    expect(run(model).pvOfCashFlows).toBeCloseTo(392.72727272727263, D);
  });

  it("Gordon growth terminal value and enterprise value", () => {
    const g = gordonOf(model);
    expect(g.terminalValue).toBeCloseTo(2563.8171428571427, D);
    expect(g.pvTerminalValue).toBeCloseTo(1926.2337662337654, D);
    expect(g.enterpriseValue).toBeCloseTo(2318.961038961038, D);
    expect(g.terminalValueShare).toBeCloseTo(0.8306451612903226, D);
    expect(g.impliedExitMultiple).toBeCloseTo(7.704935064935064, D);
    expect(g.impliedGrowth).toBe(0.03);
  });

  it("exit multiple terminal value and enterprise value", () => {
    const e = exitOf(model);
    expect(e.terminalValue).toBeCloseTo(2662, D);
    expect(e.pvTerminalValue).toBeCloseTo(2000, D);
    expect(e.enterpriseValue).toBeCloseTo(2392.727272727272, D);
    expect(e.terminalValueShare).toBeCloseTo(0.8358662613981762, D);
    expect(e.impliedGrowth).toBeCloseTo(0.03242320819112628, D);
    expect(e.impliedExitMultiple).toBeCloseTo(8, D);
  });
});

describe("DCF, mid-year convention", () => {
  const model = handCase({ midYear: true });

  it("discounts cash flows half a year earlier", () => {
    const r = run(model);
    expect(r.years.map((y) => y.time)).toEqual([0.5, 1.5, 2.5]);
    expect(r.pvOfCashFlows).toBeCloseTo(411.8958385540958, D);
  });

  it("Gordon terminal value carries the mid-year uplift; exit multiple does not", () => {
    const g = gordonOf(model);
    expect(g.terminalValue).toBeCloseTo(2688.954104518889, D);
    expect(g.pvTerminalValue).toBeCloseTo(2020.2510176700887, D);
    expect(g.enterpriseValue).toBeCloseTo(2432.1468562241844, D);
    expect(g.impliedExitMultiple).toBeCloseTo(8.081004070680358, D);

    const e = exitOf(model);
    expect(e.terminalValue).toBeCloseTo(2662, D);
    expect(e.pvTerminalValue).toBeCloseTo(2000, D);
    expect(e.enterpriseValue).toBeCloseTo(2411.895838554095, D);
    expect(e.impliedGrowth).toBeCloseTo(0.029336746288804696, D);
  });

  it("raises enterprise value relative to end-of-year timing", () => {
    expect(gordonOf(model).enterpriseValue).toBeGreaterThan(gordonOf(handCase()).enterpriseValue);
  });
});

describe("stub period", () => {
  it("a valuation dated on a fiscal year end values a full first year", () => {
    const pos = fiscalPosition("2026-12-31", "12-31");
    expect(pos.ok && pos.value.stubFraction).toBe(1);
    expect(pos.ok && pos.value.firstProjectedYear).toBe(2027);
  });

  it("scales the first-year cash flow and shifts every discount time", () => {
    const r = run(handCase({ valuationDate: "2027-07-01" }));
    const stub = 183 / 365;
    expect(r.fiscal.stubFraction).toBeCloseTo(stub, 12);
    expect(r.years[0]!.cashFlow).toBeCloseTo(144 * stub, D);
    expect(r.years[1]!.cashFlow).toBeCloseTo(158.4, D);
    expect(r.years[0]!.time).toBeCloseTo(stub, 12);
    expect(r.years[2]!.time).toBeCloseTo(stub + 2, 12);
    expect(r.pvOfCashFlows).toBeCloseTo(343.3897758748881, D);
    expect(gordonOf(handCase({ valuationDate: "2027-07-01" })).enterpriseValue).toBeCloseTo(2363.377042971808, D);
    expect(exitOf(handCase({ valuationDate: "2027-07-01" })).enterpriseValue).toBeCloseTo(2440.733621161604, D);
  });

  it("combines stub and mid-year timing", () => {
    const model = handCase({ valuationDate: "2027-07-01", midYear: true });
    const r = run(model);
    const stub = 183 / 365;
    expect(r.years.map((y) => y.time)).toEqual([
      expect.closeTo(stub / 2, 12),
      expect.closeTo(stub + 0.5, 12),
      expect.closeTo(stub + 1.5, 12),
    ]);
    expect(r.pvOfCashFlows).toBeCloseTo(358.45510870734705, D);
    expect(gordonOf(model).enterpriseValue).toBeCloseTo(2477.0356276296397, D);
    expect(exitOf(model).enterpriseValue).toBeCloseTo(2455.7989539940627, D);
  });

  it("clamps a 29 February fiscal year end in non-leap years", () => {
    expect(fiscalYearEndIn(2027, "02-29")).toBe("2027-02-28");
    expect(fiscalYearEndIn(2028, "02-29")).toBe("2028-02-29");
    expect(daysBetween("2027-12-31", "2028-12-31")).toBe(366);
  });

  it("rolls to the next fiscal year when the date is after this year's end", () => {
    const pos = fiscalPosition("2027-12-31", "09-30");
    expect(pos.ok && pos.value.firstYearEnd).toBe("2028-09-30");
    expect(pos.ok && pos.value.previousYearEnd).toBe("2027-09-30");
  });
});

describe("cross-checks between terminal methods", () => {
  it.each([false, true])("growth implied by the exit value reproduces it (mid-year: %s)", (midYear) => {
    const model = handCase({ midYear });
    const exit = exitOf(model);
    const rebuilt = gordonOf(model, 0.1, { terminalGrowth: exit.impliedGrowth as number });
    expect(rebuilt.terminalValue).toBeCloseTo(exit.terminalValue, 6);
    expect(rebuilt.enterpriseValue).toBeCloseTo(exit.enterpriseValue, 6);
  });

  it.each([false, true])("multiple implied by the Gordon value reproduces it (mid-year: %s)", (midYear) => {
    const model = handCase({ midYear });
    const gordon = gordonOf(model);
    const rebuilt = exitOf(model, 0.1, { exitMultiple: gordon.impliedExitMultiple as number });
    expect(rebuilt.enterpriseValue).toBeCloseTo(gordon.enterpriseValue, 6);
  });

  it("terminal value share stays between 0 and 1", () => {
    for (const rate of [0.06, 0.08, 0.1, 0.14, 0.2]) {
      for (const method of [gordonOf(handCase(), rate), exitOf(handCase(), rate)]) {
        expect(method.terminalValueShare).toBeGreaterThan(0);
        expect(method.terminalValueShare).toBeLessThan(1);
      }
    }
  });

  it("enterprise value falls as the discount rate rises", () => {
    const rates = [0.06, 0.07, 0.08, 0.09, 0.1, 0.12, 0.15];
    const gordon = rates.map((r) => gordonOf(handCase(), r).enterpriseValue);
    const exit = rates.map((r) => exitOf(handCase(), r).enterpriseValue);
    for (let i = 1; i < rates.length; i++) {
      expect(gordon[i]!).toBeLessThan(gordon[i - 1]!);
      expect(exit[i]!).toBeLessThan(exit[i - 1]!);
    }
  });
});

describe("errors are values", () => {
  it("rejects terminal growth at or above the discount rate", () => {
    const g = run(handCase(), 0.1, { terminalGrowth: 0.1 }).gordon;
    expect(g.ok).toBe(false);
    expect(!g.ok && g.error.code).toBe("GROWTH_NOT_BELOW_DISCOUNT_RATE");
    const above = run(handCase(), 0.1, { terminalGrowth: 0.12 }).gordon;
    expect(!above.ok && above.error.code).toBe("GROWTH_NOT_BELOW_DISCOUNT_RATE");
  });

  it("still returns the exit-multiple valuation when Gordon growth is impossible", () => {
    const r = run(handCase(), 0.1, { terminalGrowth: 0.12 });
    expect(r.exit.ok).toBe(true);
  });

  it("rejects an invalid discount rate", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, -2]) {
      const r = computeDcf(handCase(), bad);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe("INVALID_DISCOUNT_RATE");
    }
  });

  it("reports a missing base year instead of guessing", () => {
    const m = handCase();
    m.historicals = [];
    const r = computeDcf(m, 0.1);
    expect(!r.ok && r.error.code).toBe("MISSING_BASE_YEAR");
  });

  it("refuses a perpetuity on a non-positive final cash flow", () => {
    const m = handCase();
    m.assumptions.ebitMargin = m.assumptions.ebitMargin.map((x) => ({ ...x, value: 0.02 }));
    const r = run(m);
    expect(!r.gordon.ok && r.gordon.error.code).toBe("NON_POSITIVE_TERMINAL_CASH_FLOW");
  });

  it("refuses an exit multiple on non-positive EBITDA", () => {
    const m = handCase();
    m.assumptions.ebitMargin = m.assumptions.ebitMargin.map((x) => ({ ...x, value: -0.2 }));
    const r = run(m);
    expect(!r.exit.ok && r.exit.error.code).toBe("NON_POSITIVE_TERMINAL_EBITDA");
  });

  it("never returns NaN or Infinity in a successful result", () => {
    const r = run(handCase());
    for (const line of r.trace) expect(Number.isFinite(line.value)).toBe(true);
  });
});

describe("line-item trace", () => {
  const r = run(handCase({ valuationDate: "2027-07-01", midYear: true }));

  it("has unique ids", () => {
    const ids = r.trace.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("depends only on inputs or on lines recorded earlier", () => {
    const seen = new Set<string>();
    for (const line of r.trace) {
      for (const dep of line.deps) {
        expect(dep.startsWith("input.") || seen.has(dep), `${line.id} depends on unknown ${dep}`).toBe(true);
      }
      seen.add(line.id);
    }
  });

  it("agrees with the structured result", () => {
    const byId = new Map(r.trace.map((l) => [l.id, l.value]));
    expect(byId.get("pv.explicit")).toBe(r.pvOfCashFlows);
    expect(byId.get("gordon.ev")).toBe(r.gordon.ok ? r.gordon.value.enterpriseValue : undefined);
    expect(byId.get("exit.ev")).toBe(r.exit.ok ? r.exit.value.enterpriseValue : undefined);
  });

  it("explains every line with a label and a formula", () => {
    for (const line of r.trace) {
      expect(line.label.length).toBeGreaterThan(0);
      expect(line.formula.length).toBeGreaterThan(0);
    }
  });

  it.each([false, true])("gives a Gordon formula that works out to the value beside it (mid-year: %s)", (midYear) => {
    const dcf = run(handCase({ midYear }));
    const line = dcf.trace.find((l) => l.id === "gordon.tv")!;
    const code = line.formula.replace("final UFCF", "ufcf").replaceAll(" x ", " * ").replaceAll("^", " ** ");
    const worked = new Function("ufcf", "g", "rate", `return ${code}`)(dcf.years.at(-1)!.ufcf, 0.03, 0.1);
    expect(worked).toBeCloseTo(line.value, 8);
  });

  it("lists the first-year fraction behind every discount factor", () => {
    const factors = r.trace.filter((l) => l.id.startsWith("df."));
    expect(factors).toHaveLength(4);
    for (const line of factors) expect(line.deps, line.id).toContain("stub");
  });

  it("omits lines for a method that could not be computed", () => {
    const failing = run(handCase(), 0.1, { terminalGrowth: 0.12 });
    expect(failing.trace.some((l) => l.id === "gordon.ev")).toBe(false);
    expect(failing.trace.some((l) => l.id === "exit.ev")).toBe(true);
  });
});
