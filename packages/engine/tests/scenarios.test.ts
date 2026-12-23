import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluate, parseModel, type Controls, type Model } from "../src/index";

const raw = JSON.parse(readFileSync(resolve(__dirname, "../../../examples/colgate-palmolive.json"), "utf8"));
const load = (input: unknown): Model => {
  const r = parseModel(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.model;
};
const s = (value: number) => ({ value, source: "test", asOf: "2026-12-03" });
const withScenarios = (scenarios: unknown) => ({ ...raw, scenarios });
const value = (m: Model, controls: Controls = { method: "gordon", rateOverride: null }) => {
  const r = evaluate(m, controls);
  if (!r.ok) throw new Error(r.message);
  return r.value;
};
const prices = (m: Model, controls?: Controls) =>
  value(m, controls).scenarios.map((o) => (o.result.ok ? o.result.value.perShare : o.result.error.code));

describe("scenarios", () => {
  // Expected values come from a separate Python script that applies the formulas in docs/methodology.md.
  it.each([
    ["gordon", [62.715496, 94.259347]],
    ["exit", [73.341109, 122.55992]],
  ] as const)("matches an independent calculation (%s)", (method, expected) => {
    const got = prices(load(raw), { method, rateOverride: null }) as number[];
    expected.forEach((e, i) => expect(got[i]).toBeCloseTo(e, 5));
  });

  it("leaves the base case unchanged", () => {
    const { scenarios: _, ...plain } = raw;
    const a = value(load(raw));
    const b = value(load(plain));
    expect(a.perShare).toBe(b.perShare);
    expect(b.scenarios).toEqual([]);
    expect(b.football.some((f) => f.id === "scenarios")).toBe(false);
  });

  it("gives the base value for a change of zero", () => {
    const m = load(withScenarios([{ name: "Same", revenueGrowth: s(0) }]));
    expect(prices(m)).toEqual([value(m).perShare]);
  });

  it("adds the discount rate change to an override as well as to WACC", () => {
    const m = load(withScenarios([{ name: "Dearer money", discountRate: s(0.01) }]));
    expect(prices(m, { method: "gordon", rateOverride: 0.09 })[0]).toBeCloseTo(value(m, { method: "gordon", rateOverride: 0.1 }).perShare!, 8);
  });

  it("follows a correction to the base model", () => {
    const corrected = structuredClone(raw);
    corrected.bridge.debt.value += 1000;
    const before = prices(load(raw)) as number[];
    const after = prices(load(corrected)) as number[];
    after.forEach((p, i) => expect(p).toBeLessThan(before[i]!));
  });

  it("reports a scenario that cannot be valued and still values the rest", () => {
    const m = load(withScenarios([
      { name: "Runaway", terminalGrowth: s(0.1) },
      { name: "No multiple", exitMultiple: s(-20) },
      { name: "Fine", ebitMargin: s(0.01) },
    ]));
    const got = prices(m);
    expect(got.slice(0, 2)).toEqual(["GROWTH_NOT_BELOW_DISCOUNT_RATE", "INVALID_SCENARIO"]);
    expect(got[2]).toBeGreaterThan(value(m).perShare!);
    expect(value(m).football.find((f) => f.id === "scenarios")!.detail).toBe("Fine and base");
  });

  it("spans every scenario and the base on the football field", () => {
    const m = load(raw);
    const row = value(m).football.find((f) => f.id === "scenarios")!;
    const [bear, bull] = prices(m) as number[];
    expect([row.low, row.mid, row.high]).toEqual([bear, value(m).perShare, bull]);
  });

  it.each([
    ["a change with no source", [{ name: "A", revenueGrowth: { value: 0.01 } }], "scenarios.0.revenueGrowth.source"],
    ["a misspelt change", [{ name: "A", growth: s(0.01), ebitMargin: s(0) }], "scenarios.0"],
    ["a scenario that changes nothing", [{ name: "A" }], "scenarios.0"],
    ["a repeated name", [{ name: "A", ebitMargin: s(0) }, { name: "a", ebitMargin: s(0) }], "scenarios.1.name"],
    ["the name Base", [{ name: "Base", ebitMargin: s(0) }], "scenarios.0.name"],
  ])("rejects %s", (_, scenarios, path) => {
    const r = parseModel(withScenarios(scenarios));
    expect(!r.ok && r.issues.map((i) => i.path)).toContain(path);
  });
});
