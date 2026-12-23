# Architecture

How the code is laid out. For the main decisions and their costs, see [system-design.md](system-design.md).

## Principles

- The engine is a pure TypeScript package with no UI dependencies, no I/O and no randomness. The valuation date is an input, never read from the clock.
- Every input carries provenance: `{ value, source, asOf }`.
- Errors are values, not exceptions. An impossible model (for example terminal growth at or above WACC) returns a typed error instead of `NaN` or a nonsense number.
- The DCF core returns a line-item trace: an id, a label, the formula text, the value and the ids it depends on. This is the audit trail in the interface and in the tests.

## Engine modules

```
packages/engine/src/
  schema/        Zod schemas, provenance type, model type
  projections/   revenue -> EBIT -> NOPAT -> UFCF
  wacc/          CAPM build-up, unlever / relever beta
  discounting/   periods, mid-year convention, stub period
  terminal/      Gordon growth, exit multiple, implied cross-checks
  bridge/        EV -> equity value, treasury stock method
  comps/         multiples and summary statistics
  sensitivity/   WACC x terminal growth or exit multiple grid
  trace/         line-item trace
  reverse/       input implied by the market price
  scenarios/     changes added to the base model, valued side by side
  valuation/     evaluate: one model and controls -> everything shown
  io/            model file reader and writer
  errors/        typed error results
  dcf.ts         computeDcf: ties the modules together
```

## Web interface

`apps/web` is a Next.js app that imports the engine as a workspace package and runs it in the browser. It holds the model in React state. `valuation/` in the engine turns a model and the user's controls into one evaluation (headline figures, sensitivity grids, comps, football-field rows, trace) by calling the engine; components only render it. `lib/edit.ts` applies each edit to a copy of the model and validates it against the schema, so an invalid entry never reaches the engine and the previous valid model is kept. There is no server code, no storage and no network call.

`io/model-io.ts` in the engine reads and writes model files: it parses the text, validates it with the engine's schema and returns either a model or a short list of problems, so a bad file never replaces the model on screen. `packages/excel` builds the Excel workbook. The web app loads it only when the user clicks export, because the spreadsheet library is large. `build.ts` writes each calculation as a formula that mirrors the engine and stores the engine's number as the cached result; `packages/excel/tests/excel.test.ts` then has LibreOffice recalculate every formula from scratch and compares the answers with the engine (see section 11 of the methodology).

The PDF report is the same page under the print rules at the end of `app/globals.css`. Printing always uses the light colours, hides the controls and moves the assumptions to an appendix.

## EDGAR import

`packages/edgar` drafts a model from SEC filings. `client.ts` does the fetching and `draft.ts` is a pure function, so the engine still has no I/O. Only the command line uses it. See [edgar-import.md](edgar-import.md).

## Persistence

No database. A model is a versioned JSON document validated against the schema on load (format in model-format.md). The interface saves and loads it as a file the user downloads or picks; it never stores a model itself.
