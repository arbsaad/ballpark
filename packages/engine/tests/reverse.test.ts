import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluate, impliedByPrice, parseModel, type Lever, type Model } from "../src/index";

const load = (raw: unknown): Model => {
  const r = parseModel(raw);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.model;
};
const colgate = load(JSON.parse(readFileSync(resolve(__dirname, "../../../examples/colgate-palmolive.json"), "utf8")));

const revalue = (m: Model, method: "gordon" | "exit", rate: number, lever: Lever, change: number) => {
  const c = structuredClone(m);
  if (lever === "growth") c.assumptions.revenueGrowth.forEach((g) => (g.value += change));
  if (lever === "margin") c.assumptions.ebitMargin.forEach((g) => (g.value += change));
  const r = evaluate(c, { method, rateOverride: lever === "rate" ? rate + change : rate });
  if (!r.ok) throw new Error(r.message);
  return r.value.perShare;
};

describe("impliedByPrice", () => {
  for (const method of ["gordon", "exit"] as const) {
    for (const lever of ["growth", "margin", "rate"] as const) {
      it(`putting the implied ${lever} back in reproduces the market price (${method})`, () => {
        const ev = evaluate(colgate, { method, rateOverride: null });
        if (!ev.ok) throw new Error(ev.message);
        const price = colgate.marketPrice!.value;
        const r = impliedByPrice(colgate, price, method, ev.value.rate, lever);
        if (!r.ok) throw new Error(r.error.message);
        expect(r.value.implied - r.value.base).toBeCloseTo(r.value.change, 12);
        expect(revalue(colgate, method, ev.value.rate, lever, r.value.change)).toBeCloseTo(price, 6);
      });
    }
  }

  it("returns no change when the price is already the DCF value", () => {
    const m = structuredClone(colgate);
    const ev = evaluate(m, { method: "gordon", rateOverride: 0.09 });
    if (!ev.ok) throw new Error(ev.message);
    const r = impliedByPrice(m, ev.value.perShare!, "gordon", 0.09, "margin");
    expect(r.ok && Math.abs(r.value.change)).toBeLessThan(1e-9);
  });

  it("says so when no value in range reaches the price", () => {
    const r = impliedByPrice(colgate, 1e9, "gordon", 0.09, "margin");
    expect(!r.ok && r.error.code).toBe("NO_IMPLIED_VALUE");
  });

  it("refuses to choose when growth first adds value and then destroys it", () => {
    const m = structuredClone(colgate);
    // Growth so capital hungry that value peaks inside the search range.
    m.assumptions.nwcPctIncrementalRevenue.value = 1.1;
    m.terminal.exitMultiple.value = 2;
    const at = (d: number) => revalue(m, "exit", 0.09, "growth", d) ?? 0;
    const peak = Math.max(...Array.from({ length: 61 }, (_, i) => at(-0.3 + i * 0.01)));
    expect(peak).toBeGreaterThan(Math.max(at(-0.3), at(0.3)));
    const r = impliedByPrice(m, (peak + Math.max(at(-0.3), at(0.3))) / 2, "exit", 0.09, "growth");
    expect(!r.ok && r.error.code).toBe("AMBIGUOUS_IMPLIED_VALUE");
  });
});
