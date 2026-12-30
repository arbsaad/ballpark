# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Repository scaffold: pnpm workspace, TypeScript base configuration, CI workflow, MIT licence.
- `packages/engine`: versioned model schema with provenance on every input.
- DCF core: projections, unlevered free cash flow, mid-year and stub-period discounting, Gordon growth and exit-multiple terminal values with implied-multiple and implied-growth cross-checks.
- Line-item trace and typed errors for the DCF core.
- `settings.midYearConvention` in the model schema.
- Methodology document with formulas and a worked example.
- WACC by CAPM build-up with beta relevering, optional size and country premiums.
- Enterprise value to equity value bridge and value per diluted share by the treasury stock method, solved exactly.
- Tests reproducing printed results from three published worked examples (OpenStax Mayweather, an ICAN preparation page, LIUC Lesson 10), with sources and licences recorded in `docs/methodology.md`.
- Comparable-company module: peer multiples (EV/EBITDA, EV/Sales, P/E), summary statistics and implied values for a target.
- Sensitivity grids over discount rate x terminal growth and discount rate x exit multiple, checked against printed rows from a published example.
- Optional RSU and option data on peers, so peer market caps can be diluted by the treasury stock method.
- Web interface (`apps/web`): key figures bar, projections, terminal value cross-check, equity bridge, sensitivity grid, peer table, football field and audit trail, on a fictional sample model.
- Optional historical net income in the model schema, used to apply peer P/E multiples to the target.

- Load and save a model as JSON in the interface, with validation errors listed by field path. `examples/colgate-palmolive.json` and `docs/model-format.md`.
- Excel export with live formulas (inputs with sources, WACC, DCF, bridge, sensitivity grids, comps, football-field values, reconciliation). The treasury stock method is solved in closed form inside the workbook. Verified by LibreOffice recalculation against the engine across nine scenarios.
- `.nvmrc` and a LibreOffice step in CI.
- Optional `marketPrice` in the model: shown in the header, key figures, football field and command-line report, with the gap between DCF value per share and the market.
- Command-line tool (`packages/cli`): `validate`, `value` (text report or `--json`) and `export`, bundled to a single file that runs with Node alone. CI builds it and runs it on the example model.
- SEC EDGAR import (`packages/edgar`, `ballpark import`): drafts a model from a US company's filings as of a date, with a source on every figure, and marks or leaves blank what is uncertain. Scored on 30 companies in `docs/accuracy.md`.
- Reverse DCF: the growth, margin or discount rate implied by the market price, in the interface, the text report and `--json`.
- `docs/system-design.md`, `docs/edgar-import.md` and `docs/accuracy.md`.
- Scenarios: named changes to the base model, each with a source, valued by the full engine and shown in the interface, football field, command-line report and `--json`. The Excel workbook has a drop-down that switches every formula between them.
- PDF report from the interface, printed by the browser with a layout for paper and the assumptions and their sources as an appendix.
- New web layout: the football field sits beside the headline value, key figures and assumptions stay in view while scrolling, and the chart is readable on a phone.

### Changed
- The interface opens on a real company, Colgate-Palmolive (valuation date 2026-12-03), with a source and date on every input; the fictional sample is removed. The example file is now `examples/colgate-palmolive.json`.
- Dark theme is the default, with a light theme toggle that is remembered in the browser. Header, key figures and tables restyled in IBM Plex Sans and Mono.
- Valuation pipeline and model file reader and writer moved from `apps/web` into `packages/engine`, and the Excel builder into `packages/excel`, so the web app and the command line share one implementation.
- Static export (`pnpm --filter @ballpark/web build:static`) with a configurable base path (`BALLPARK_BASE_PATH`), so the interface can be hosted from a sub-path such as `/software/ballpark`.

### Changed
- Interface wording and labels simplified: plain sentence-case labels, no explanatory subtitles under headings.
- Project renamed from Valuation Studio to Ballpark.

### Fixed
- The middle cell of a sensitivity grid is now exactly the base case; the axis centre was previously rounded.
- The growth-versus-rate error message states percentages instead of raw decimals.
- With mid-year discounting on, the audit trail's formula for the Gordon terminal value now includes the mid-year factor the value already had. Discount factors now list the first-year fraction they depend on. No valuation changes.
