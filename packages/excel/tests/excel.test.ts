import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { readModelText, type Controls, type Model } from "@ballpark/engine";
import { buildWorkbook, workbookBytes } from "../src";

const exampleText = readFileSync(resolve(__dirname, "../../../examples/colgate-palmolive.json"), "utf8");

function loadDefault(): Model {
  const r = readModelText(exampleText);
  if (!r.ok) throw new Error(r.problems.join("; "));
  return r.model;
}

const TODAY = "2026-11-28";
const gordon: Controls = { method: "gordon", rateOverride: null };
const exit: Controls = { method: "exit", rateOverride: null };

function variant(change: (m: Model) => void): Model {
  const m = JSON.parse(JSON.stringify(loadDefault())) as Model;
  change(m);
  return m;
}

const scenarios: { name: string; model: Model; controls: Controls; scenario?: string }[] = [
  { name: "sample, perpetual growth", model: loadDefault(), controls: gordon },
  { name: "sample, exit multiple", model: loadDefault(), controls: exit },
  { name: "mid-year discounting", model: variant((m) => { m.settings.midYearConvention = true; }), controls: gordon },
  { name: "discount rate override", model: loadDefault(), controls: { method: "gordon", rateOverride: 0.09 } },
  {
    name: "unlevered beta with size premium",
    model: variant((m) => {
      m.wacc.beta = { kind: "unlevered", value: m.wacc.beta.value };
      m.wacc.sizePremium = { value: 0.01, source: "test", asOf: "2026-11-27" };
    }),
    controls: exit,
  },
  { name: "no options anywhere", model: variant((m) => { m.bridge.shares.options = []; m.comps.peers.forEach((p) => { delete p.options; }); }), controls: gordon },
  {
    name: "valuation date mid-year, March year end",
    model: variant((m) => { m.meta.valuationDate = "2026-06-15"; m.meta.fiscalYearEnd = "03-31"; m.historicals = m.historicals.map((h) => ({ ...h, year: h.year + 1 })); }),
    controls: gordon,
  },
  {
    name: "three option tranches with a tie, deep in the money",
    model: variant((m) => {
      const s = { source: "test", asOf: "2026-11-27" };
      m.bridge.shares.options = [
        { count: { value: 8, ...s }, strike: { value: 10, ...s } },
        { count: { value: 5, ...s }, strike: { value: 10, ...s } },
        { count: { value: 4, ...s }, strike: { value: 22, ...s } },
      ];
    }),
    controls: gordon,
  },
  { name: "peers excluded", model: variant((m) => { m.comps.excluded = ["ALDR", "BRNT"]; }), controls: gordon },
  { name: "bear scenario", model: loadDefault(), controls: gordon, scenario: "Bear" },
  { name: "bull scenario, exit multiple", model: loadDefault(), controls: exit, scenario: "Bull" },
  {
    name: "scenario on top of a rate override",
    model: variant((m) => { m.scenarios = [{ name: "Dearer money", discountRate: { value: 0.01, source: "test", asOf: "2026-11-27" } }]; }),
    controls: { method: "gordon", rateOverride: 0.09 },
    scenario: "Dearer money",
  },
  { name: "no scenarios", model: variant((m) => { m.scenarios = []; }), controls: gordon },
];

describe("Excel export: structure", () => {
  it("has the expected sheets and all reconciliation rows read OK", async () => {
    const r = await buildWorkbook(loadDefault(), gordon, { generatedOn: TODAY });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.workbook.worksheets.map((w) => w.name)).toEqual([
      "About", "Inputs", "Scenarios", "Options", "WACC", "DCF", "Bridge", "Sensitivity", "Comps", "Football", "Reconciliation",
    ]);
    const rec = r.workbook.getWorksheet("Reconciliation")!;
    for (let row = 5; row <= 11; row++) {
      const cell = rec.getCell(`E${row}`).value as { result?: string } | null;
      if (cell) expect(cell.result).toBe("OK");
    }
  });

  it("round-trips through the xlsx writer and reader", async () => {
    const r = await buildWorkbook(loadDefault(), gordon, { generatedOn: TODAY });
    if (!r.ok) throw new Error(r.message);
    const bytes = await workbookBytes(r.workbook);
    expect(bytes.length).toBeGreaterThan(5000);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(bytes as unknown as ArrayBuffer);
    expect(back.getWorksheet("DCF")).toBeDefined();
  });

  it("opens on a chosen scenario without changing the inputs", async () => {
    const r = await buildWorkbook(loadDefault(), gordon, { generatedOn: TODAY, scenario: "Bear" });
    if (!r.ok) throw new Error(r.message);
    const sheet = r.workbook.getWorksheet("Scenarios")!;
    // The live figure must equal the one the engine gave for the same scenario from the base model.
    expect((sheet.getCell("B16").value as { result: number }).result).toBeCloseTo(sheet.getCell("D17").value as number, 9);
    expect((sheet.getCell("B14").value as { result: number }).result).toBe(loadDefault().terminal.exitMultiple.value - 2);
    const missing = await buildWorkbook(loadDefault(), gordon, { generatedOn: TODAY, scenario: "Nope" });
    expect(missing.ok).toBe(false);
  });

  it("refuses a model that cannot be valued", async () => {
    const m = variant((x) => { x.terminal.growth.value = 0.5; });
    const r = await buildWorkbook(m, gordon, { generatedOn: TODAY });
    expect(r.ok).toBe(false);
  });
});

const hasSoffice = spawnSync("soffice", ["--version"]).status === 0;

describe.skipIf(!hasSoffice)("Excel export: LibreOffice recalculation matches the engine", () => {
  for (const sc of scenarios) {
    it(sc.name, async () => {
      const dir = mkdtempSync(join(tmpdir(), "ballpark-xlsx-"));
      const pick = sc.scenario ? { scenario: sc.scenario } : {};
      const withValues = await buildWorkbook(sc.model, sc.controls, { generatedOn: TODAY, withResults: true, ...pick });
      const bare = await buildWorkbook(sc.model, sc.controls, { generatedOn: TODAY, withResults: false, ...pick });
      if (!withValues.ok || !bare.ok) throw new Error("build failed");
      const bareFile = join(dir, "bare.xlsx");
      writeFileSync(bareFile, await workbookBytes(bare.workbook));
      const out = join(dir, "out");
      execFileSync("soffice", ["--headless", "--calc", "--convert-to", "xlsx", "--outdir", out, bareFile], { stdio: "pipe", timeout: 120_000 });

      const recalculated = new ExcelJS.Workbook();
      await recalculated.xlsx.readFile(join(out, "bare.xlsx"));

      const problems: string[] = [];
      let formulas = 0;
      for (const ws of withValues.workbook.worksheets) {
        const other = recalculated.getWorksheet(ws.name);
        if (!other) { problems.push(`missing sheet ${ws.name}`); continue; }
        ws.eachRow((row) => row.eachCell((cell) => {
          // ExcelJS's .value getter hides falsy results (0 and ""), so read the model.
          const v = cell.model as unknown as { formula?: string; result?: unknown };
          if (v.formula === undefined) return;
          formulas += 1;
          const expected = v.result;
          let got = (other.getCell(cell.address).model as unknown as { result?: unknown }).result;
          if (got instanceof Date) got = Math.round(got.getTime() / 86_400_000) + 25569;
          const where = `${ws.name}!${cell.address} (${v.formula.slice(0, 60)})`;
          if (expected && typeof expected === "object" && "error" in (expected as object)) {
            if (!(got && typeof got === "object" && "error" in (got as object))) problems.push(`${where}: expected error, got ${JSON.stringify(got)}`);
          } else if (typeof expected === "number") {
            if (typeof got !== "number" || Math.abs(got - expected) > 1e-9 * Math.max(1, Math.abs(expected))) problems.push(`${where}: expected ${expected}, got ${JSON.stringify(got)}`);
          } else if ((expected ?? "") !== (got ?? "")) {
            problems.push(`${where}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
          }
        }));
      }
      expect(formulas).toBeGreaterThan(100);
      expect(problems.slice(0, 15)).toEqual([]);
    }, 150_000);
  }
});
