"use client";
import { useMemo, useState } from "react";
import type { Model } from "@ballpark/engine";
import { Assumptions } from "../components/Assumptions";
import { Comps } from "../components/Comps";
import { FootballField } from "../components/FootballField";
import { KeyFigures } from "../components/KeyFigures";
import { Masthead } from "../components/Masthead";
import { ModelFile } from "../components/ModelFile";
import { Scenarios } from "../components/Scenarios";
import { Sensitivity } from "../components/Sensitivity";
import { Trace } from "../components/Trace";
import { Bridge, ImpliedByMarket, Projections, TerminalValue } from "../components/ValuationSections";
import { edit } from "../lib/edit";
import { loadDefault } from "../lib/default-model";
import { evaluate, modelFileName, readModelText, workbookFileName, writeModelText, type Controls } from "@ballpark/engine";

export default function Page() {
  const [model, setModel] = useState<Model>(() => loadDefault());
  const [controls, setControls] = useState<Controls>({ method: "gordon", rateOverride: null });
  const [rejected, setRejected] = useState<string | null>(null);
  const [isDefault, setIsDefault] = useState(true);
  const [loadProblems, setLoadProblems] = useState<string[]>([]);
  const [loadedName, setLoadedName] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const result = useMemo(() => evaluate(model, controls), [model, controls]);

  const apply = (change: (draft: Model) => void) => {
    const r = edit(model, change);
    if (r.ok) {
      setModel(r.model);
      setRejected(null);
    } else {
      setRejected(r.issues.map((i) => `${i.path}: ${i.message}`).join("; "));
    }
  };

  const loadFile = (text: string, fileName: string) => {
    const r = readModelText(text);
    if (r.ok) {
      setModel(r.model);
      setControls({ method: "gordon", rateOverride: null });
      setIsDefault(false);
      setLoadedName(fileName);
      setLoadProblems([]);
      setRejected(null);
    } else {
      setLoadProblems([`Could not load ${fileName}. The model on screen is unchanged.`, ...r.problems]);
    }
  };

  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([writeModelText(model)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = modelFileName(model);
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    setExporting(true);
    try {
      // Loaded on demand: the Excel library is large and most visits never export.
      const { buildWorkbook, workbookBytes } = await import("@ballpark/excel");
      const built = await buildWorkbook(model, controls, { generatedOn: new Date().toISOString().slice(0, 10) });
      if (!built.ok) {
        setLoadProblems([`Could not export to Excel: ${built.message}`]);
        return;
      }
      const bytes = await workbookBytes(built.workbook);
      const blob = new Blob([bytes as BlobPart], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = workbookFileName(model);
      a.click();
      URL.revokeObjectURL(url);
      setLoadProblems([]);
    } catch (e) {
      setLoadProblems([`Could not export to Excel: ${e instanceof Error ? e.message : "unknown error"}`]);
    } finally {
      setExporting(false);
    }
  };

  // The browser's own PDF engine, laid out by the print rules in globals.css. It keeps text
  // selectable and needs no library. The page title is the file name the browser suggests.
  const exportPdf = () => {
    const title = document.title;
    document.title = modelFileName(model).replace(/\.json$/, "");
    window.addEventListener("afterprint", () => { document.title = title; }, { once: true });
    window.print();
  };

  const resetToDefault = () => {
    setModel(loadDefault());
    setControls({ method: "gordon", rateOverride: null });
    setIsDefault(true);
    setLoadedName(null);
    setLoadProblems([]);
    setRejected(null);
  };

  const toggleExcluded = (ticker: string) =>
    apply((d) => {
      const set = new Set(d.comps.excluded);
      if (set.has(ticker)) set.delete(ticker);
      else set.add(ticker);
      d.comps.excluded = [...set];
    });

  const waccValue = result.ok ? (result.value.waccResult?.wacc ?? null) : null;
  const firstYear = result.ok ? (result.value.dcf.years[0]?.year ?? 0) : (model.historicals.reduce((m, h) => Math.max(m, h.year), 0) + 1);

  return (
    <>
      <Masthead
        model={model}
        ev={result.ok ? result.value : null}
        loadedName={loadedName}
        actions={<ModelFile isDefault={isDefault} onLoad={loadFile} onSave={saveFile} onReset={resetToDefault} onExport={() => void exportExcel()} onPdf={exportPdf} canExport={result.ok} exporting={exporting} />}
      >
        {result.ok ? <FootballField rows={result.value.football} base={result.value.perShare} market={result.value.market?.price ?? null} /> : null}
      </Masthead>
      {loadProblems.length > 0 ? (
        <div className="wrap">
          <div className="err" role="alert">
            <p style={{ margin: 0 }}>{loadProblems[0]}</p>
            <ul>{loadProblems.slice(1).map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        </div>
      ) : null}
      {result.ok ? <KeyFigures ev={result.value} controls={controls} model={model} /> : null}
      <div className="wrap layout">
        <Assumptions
          model={model}
          controls={controls}
          waccValue={waccValue}
          onControls={setControls}
          onModel={apply}
          firstYear={firstYear}
        />
        <main className="main">
          {rejected ? <p className="err" role="alert">That entry was rejected: {rejected}</p> : null}
          {result.ok ? (
            <>
              <Projections ev={result.value} model={model} />
              <div className="pair">
                <TerminalValue ev={result.value} controls={controls} />
                <Bridge ev={result.value} model={model} />
                <ImpliedByMarket ev={result.value} controls={controls} model={model} />
              </div>
              <Scenarios ev={result.value} model={model} />
              <Sensitivity ev={result.value} controls={controls} />
              <Comps ev={result.value} model={model} onToggleExcluded={toggleExcluded} />
              <Trace lines={result.value.trace} />
            </>
          ) : (
            <p className="warn" role="alert">
              This valuation cannot be computed: {result.message} ({result.code}). Adjust the assumptions.
            </p>
          )}
          <footer className="foot">
            <p>
              Research tool, not investment advice. Results depend entirely on the assumptions entered. Formulas and limitations are in docs/methodology.md.
            </p>
          </footer>
        </main>
      </div>
    </>
  );
}
