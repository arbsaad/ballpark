import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { run, type Io } from "../src/main";

const SAMPLE = resolve(__dirname, "../../../examples/colgate-palmolive.json");
const sampleText = readFileSync(SAMPLE, "utf8");

function harness(files: Record<string, string> = { "m.json": sampleText }) {
  const out: string[] = [];
  const err: string[] = [];
  const written = new Map<string, Uint8Array>();
  const io: Io = {
    out: (t) => out.push(t),
    err: (t) => err.push(t),
    readText: async (p) => {
      const f = files[p];
      if (f === undefined) throw new Error("ENOENT");
      return f;
    },
    writeBytes: async (p, b) => void written.set(p, b),
    today: () => "2026-12-04",
    makeDir: async () => {},
    fetch: async () => {
      throw new Error("no network in tests");
    },
    env: () => undefined,
  };
  return { io, out, err, written };
}

describe("cli", () => {
  it("prints help with no arguments and with --help", async () => {
    for (const argv of [[], ["--help"]]) {
      const h = harness();
      expect(await run(argv, h.io)).toBe(0);
      expect(h.out.join("\n")).toContain("Usage");
    }
  });

  it("prints a version", async () => {
    const h = harness();
    expect(await run(["--version"], h.io)).toBe(0);
    expect(h.out[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("validates a good model", async () => {
    const h = harness();
    expect(await run(["validate", "m.json"], h.io)).toBe(0);
    expect(h.out[0]).toContain("valid model");
  });

  it("lists problems for a bad model and exits 1", async () => {
    const bad = JSON.stringify({ ...JSON.parse(sampleText), meta: {} });
    const h = harness({ "m.json": bad });
    expect(await run(["validate", "m.json"], h.io)).toBe(1);
    expect(h.err.join("\n")).toContain("not a valid model");
    expect(h.err.length).toBeGreaterThan(1);
  });

  it("reports a file that is not JSON", async () => {
    const h = harness({ "m.json": "not json" });
    expect(await run(["value", "m.json"], h.io)).toBe(1);
  });

  it("reports a missing file", async () => {
    const h = harness();
    expect(await run(["value", "nope.json"], h.io)).toBe(1);
    expect(h.err[0]).toContain("cannot read");
  });

  it("prints the valuation report", async () => {
    const h = harness();
    expect(await run(["value", "m.json"], h.io)).toBe(0);
    const text = h.out.join("\n");
    for (const s of ["Enterprise value", "Equity value", "Value per share", "Projected cash flows", "Sensitivity", "Research tool"]) {
      expect(text).toContain(s);
    }
  });

  it("gives matching figures in JSON and respects --method and --rate", async () => {
    const a = harness();
    await run(["value", "m.json", "--json"], a.io);
    const g = JSON.parse(a.out[0]!);
    expect(g.method).toBe("gordon");
    expect(g.valuePerShare).toBeGreaterThan(0);

    const b = harness();
    await run(["value", "m.json", "--json", "--method", "exit"], b.io);
    expect(JSON.parse(b.out[0]!).method).toBe("exit");

    const c = harness();
    await run(["value", "m.json", "--json", "--rate", "0.12"], c.io);
    const hi = JSON.parse(c.out[0]!);
    expect(hi.discountRate).toBe(0.12);
    expect(hi.discountRateSource).toBe("override");
    expect(hi.enterpriseValue).toBeLessThan(g.enterpriseValue);
  });

  it("rejects bad options with exit 1", async () => {
    const cases = [
      ["value", "m.json", "--rate", "9"],
      ["value", "m.json", "--rate", "abc"],
      ["value", "m.json", "--method", "foo"],
      ["export", "m.json", "--json"],
      ["value", "m.json", "-o", "x.xlsx"],
      ["frobnicate", "m.json"],
      ["value"],
      ["value", "a", "b"],
      ["value", "m.json", "--nope"],
    ];
    for (const argv of cases) {
      const h = harness();
      expect(await run(argv, h.io), argv.join(" ")).toBe(1);
      expect(h.err.length).toBeGreaterThan(0);
    }
  });

  it("exports a workbook", async () => {
    const h = harness();
    expect(await run(["export", "m.json", "-o", "out.xlsx"], h.io)).toBe(0);
    const bytes = h.written.get("out.xlsx")!;
    expect(bytes.length).toBeGreaterThan(5000);
    // An .xlsx is a zip file.
    expect(String.fromCharCode(bytes[0]!, bytes[1]!)).toBe("PK");
  });

  it("names the export after the model when no output is given", async () => {
    const h = harness();
    await run(["export", "m.json"], h.io);
    expect([...h.written.keys()][0]).toMatch(/\.xlsx$/);
  });

  it("prints what the market price implies, as text and JSON", async () => {
    const h = harness();
    await run(["value", "m.json"], h.io);
    expect(h.out.join("\n")).toMatch(/Average revenue growth +\d+\.\d+% {2}against 3\.50% in the model/);
    const j = harness();
    await run(["value", "m.json", "--json"], j.io);
    expect(JSON.parse(j.out.join("\n")).impliedByMarketPrice.rate).toBeCloseTo(0.0693, 3);
  });

  it("prints each scenario, as text and JSON", async () => {
    const h = harness();
    await run(["value", "m.json"], h.io);
    expect(h.out.join("\n")).toMatch(/Bear +62\.72\nBull +94\.26/);
    const j = harness();
    await run(["value", "m.json", "--json"], j.io);
    expect(JSON.parse(j.out.join("\n")).scenarios.map((s: { name: string; error: string | null }) => [s.name, s.error])).toEqual([["Bear", null], ["Bull", null]]);
  });

  it("import writes a draft that does not validate until it is finished", async () => {
    const annual = { start: "2025-01-01", end: "2025-12-31", val: 1e9, accn: "1-26-1", form: "10-K", filed: "2026-02-20" };
    const responses: Record<string, unknown> = {
      submissions: { name: "Test Co", tickers: ["TST"], sic: "3500" },
      companyfacts: { cik: 1, facts: { "us-gaap": { NetIncomeLoss: { units: { USD: [annual] } }, Revenues: { units: { USD: [annual] } } } } },
    };
    const h = harness();
    h.io.env = () => "Test test@example.com";
    h.io.fetch = async (url) => ({ ok: true, status: 200, json: async () => responses[url.includes("companyfacts") ? "companyfacts" : "submissions"] });
    expect(await run(["import", "1"], h.io)).toBe(0);
    const text = new TextDecoder().decode(h.written.get("tst-2026-12-04-draft.json"));
    expect(JSON.parse(text).historicals[0].revenue.value).toBe(1000);
    expect(h.out.join("\n")).toContain("missing  historicals.2025.capex");
    expect(await run(["validate", "d.json"], harness({ "d.json": text }).io)).toBe(1);
  });

  it("import needs a contact for SEC and rejects a bad date", async () => {
    const h = harness();
    expect(await run(["import", "1"], h.io)).toBe(1);
    expect(h.err[0]).toContain("BALLPARK_SEC_USER_AGENT");
    expect(await run(["import", "1", "--date", "2026-02-30"], harness().io)).toBe(1);
  });
});
