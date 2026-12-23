import { describe, expect, it } from "vitest";
import { edit, userEdited } from "../lib/edit";
import { loadDefault } from "../lib/default-model";
import { evaluate, type Controls } from "@ballpark/engine";

const gordon: Controls = { method: "gordon", rateOverride: null };
const exit: Controls = { method: "exit", rateOverride: null };

function ok(model = loadDefault(), c: Controls = gordon) {
  const r = evaluate(model, c);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
}

describe("evaluate: the default model", () => {
  it("produces a complete valuation", () => {
    const v = ok();
    expect(v.rateSource).toBe("wacc");
    expect(v.rate).toBeGreaterThan(0.05);
    expect(v.rate).toBeLessThan(0.12);
    expect(v.terminal.terminalValueShare).toBeGreaterThan(0);
    expect(v.terminal.terminalValueShare).toBeLessThan(1);
    expect(v.perShare).not.toBeNull();
  });

  it("makes the sensitivity centre cell equal the headline figures", () => {
    for (const c of [gordon, exit]) {
      const v = ok(loadDefault(), c);
      const centre = v.grid.cells[2]![2]!;
      if (!centre.ok) throw new Error("centre cell failed");
      expect(centre.enterpriseValue).toBe(v.terminal.enterpriseValue);
      expect(centre.perShare).toBe(v.perShare);
    }
  });

  it("reproduces equity value from price x diluted shares", () => {
    const v = ok();
    const sh = v.bridge.perShare;
    if (!sh.ok) throw new Error("no per-share value");
    expect(sh.value.price * sh.value.dilutedShares).toBeCloseTo(v.bridge.equityValue, 6);
  });

  it("builds an ordered football field with each range low <= mid <= high", () => {
    const v = ok();
    expect(v.football.map((r) => r.id)).toEqual(["dcf-gordon", "dcf-exit", "scenarios", "ev-ebitda", "ev-sales"]);
    for (const r of v.football) {
      expect(r.low).toBeLessThanOrEqual(r.high);
      if (r.mid !== null) {
        expect(r.mid).toBeGreaterThanOrEqual(r.low - 1e-9);
        expect(r.mid).toBeLessThanOrEqual(r.high + 1e-9);
      }
    }
  });

  it("always reports both terminal methods and the implied cross-checks", () => {
    const v = ok();
    expect(v.otherTerminal.ok).toBe(true);
    expect(v.terminal.impliedExitMultiple).not.toBeNull();
    const w = ok(loadDefault(), exit);
    expect(w.terminal.impliedGrowth).not.toBeNull();
  });

  it("includes WACC, DCF and bridge lines in the audit trail with unique ids", () => {
    const ids = ok().trace.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some((i) => i.startsWith("bridge."))).toBe(true);
    expect(ids.some((i) => i.startsWith("wacc."))).toBe(true);
  });
});

describe("evaluate: controls and failure", () => {
  it("uses an override rate when given", () => {
    const v = ok(loadDefault(), { method: "gordon", rateOverride: 0.1 });
    expect(v.rate).toBe(0.1);
    expect(v.rateSource).toBe("override");
  });

  it("returns an error, not a number, when growth is not below the rate", () => {
    const r = evaluate(loadDefault(), { method: "gordon", rateOverride: 0.02 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("GROWTH_NOT_BELOW_DISCOUNT_RATE");
      // The message is for people: percentages, not raw floats.
      expect(r.message).toBe("Terminal growth (2.50%) must be below the discount rate (2.00%)");
    }
  });

  it("still evaluates the exit method when growth is not below the rate", () => {
    const r = evaluate(loadDefault(), { method: "exit", rateOverride: 0.02 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.otherTerminal.ok).toBe(false);
  });
});

describe("edits", () => {
  it("rejects an invalid entry and leaves the original untouched", () => {
    const m = loadDefault();
    const r = edit(m, (d) => void (d.assumptions.taxRate.value = 1.5));
    expect(r.ok).toBe(false);
    expect(m.assumptions.taxRate.value).toBe(0.255);
  });

  it("accepts a valid entry and returns a new model", () => {
    const m = loadDefault();
    const r = edit(m, (d) => userEdited(d.terminal.growth, 0.02, "2026-11-28"));
    if (!r.ok) throw new Error("rejected");
    expect(r.model.terminal.growth.value).toBe(0.02);
    expect(m.terminal.growth.value).toBe(0.025);
  });

  it("stamps provenance on an edit and keeps the previous source in the note", () => {
    const m = loadDefault();
    const r = edit(m, (d) => userEdited(d.terminal.growth, 0.02, "2026-11-28"));
    if (!r.ok) throw new Error("rejected");
    const g = r.model.terminal.growth;
    expect(g.source).toBe("Entered in the interface");
    expect(g.asOf).toBe("2026-11-28");
    expect(g.note).toContain("Ballpark author assumption");
    // A second edit keeps the original note rather than overwriting it with the first edit.
    const r2 = edit(r.model, (d) => userEdited(d.terminal.growth, 0.021, "2026-11-29"));
    if (!r2.ok) throw new Error("rejected");
    expect(r2.model.terminal.growth.note).toContain("Ballpark author assumption");
  });

  it("changes the valuation in the expected direction", () => {
    const base = ok().terminal.enterpriseValue;
    const r = edit(loadDefault(), (d) => userEdited(d.terminal.growth, 0.03, "2026-11-28"));
    if (!r.ok) throw new Error("rejected");
    expect(ok(r.model).terminal.enterpriseValue).toBeGreaterThan(base);
  });

  it("excluding a peer changes the statistics count", () => {
    const before = ok().comps.stats.evToEbitda;
    const r = edit(loadDefault(), (d) => void (d.comps.excluded = [...d.comps.excluded, "CLX"]));
    if (!r.ok) throw new Error("rejected");
    const after = ok(r.model).comps.stats.evToEbitda;
    if (!before.ok || !after.ok) throw new Error("stats failed");
    expect(after.value.count).toBe(before.value.count - 1);
  });
});
