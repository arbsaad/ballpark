"use client";
import { useRef } from "react";
import { ThemeToggle } from "./ThemeToggle";

type Props = {
  isDefault: boolean;
  onLoad: (text: string, fileName: string) => void;
  onSave: () => void;
  onReset: () => void;
  onExport: () => void;
  onPdf: () => void;
  canExport: boolean;
  exporting: boolean;
};

/** Load, save and reset controls for the model file. */
export function ModelFile({ isDefault, onLoad, onSave, onReset, onExport, onPdf, canExport, exporting }: Props) {
  const input = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    onLoad(await file.text(), file.name);
    // Clear the value so choosing the same file again still fires onChange.
    if (input.current) input.current.value = "";
  };

  return (
    <div className="filebar">
      <button type="button" onClick={() => input.current?.click()}>Load model</button>
      <button type="button" onClick={onSave}>Save model</button>
      <button type="button" className="export" onClick={onExport} disabled={!canExport || exporting}>
        {exporting ? "Preparing..." : "Export to Excel"}
      </button>
      <button type="button" className="export" onClick={onPdf} disabled={!canExport}>Export to PDF</button>
      {isDefault ? null : <button type="button" onClick={onReset}>Reset to Colgate-Palmolive</button>}
      <ThemeToggle />
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Choose a model JSON file"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </div>
  );
}
