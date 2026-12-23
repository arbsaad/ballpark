# Ballpark

Ballpark values a company two ways, with a discounted cash flow (DCF) and with multiples from comparable companies, and puts both on one chart. I built it because a valuation is a range, not a single number, and most spreadsheets hide that. The main output is a football field, the bar chart that lines up the range from each method, hence the name.

It opens on Colgate-Palmolive (NYSE: CL), valued on 3 December 2026. On that day the base DCF gives $77.00 a share against a market price of $98.46. That gap comes from the assumptions I chose. You can change every one of them and watch it move.

It's a research tool, not investment advice. There's a [live preview](https://ballpark.saad.services).

![Overview, dark theme](screenshots/overview-dark.png)

More screenshots: [light theme](screenshots/overview-light.png), [full page](screenshots/full-page-dark.png), [mobile](screenshots/mobile-dark.png), [PDF report](screenshots/pdf-report.png), [command line](screenshots/cli-value.png).

## How it's designed

Most valuation spreadsheets I've seen mix inputs, logic and outputs in the same cells, and nobody can tell where a number came from. I held this one to two rules: you can trace every number back to its source, and the same inputs always give the same answer.

```mermaid
flowchart LR
  SEC[(SEC filings)] --> Import[Import] -->|draft with blanks and warnings| Person((Person))
  Person --> File[/Model file: every input has a source and date/]
  File --> Engine[Engine: validates, values, traces. No I/O]
  Engine --> Web[Web page and PDF]
  Engine --> CLI[Command line]
  Engine --> Excel[Excel with live formulas]
```

| Decision | What it buys | What it costs |
|---|---|---|
| The engine never reads a file, a network or the clock | The same code runs in the browser, in Node and in tests, and an old model gives the same answer years later | Nothing refreshes itself |
| The import leaves doubtful figures blank or marked | A person sees what is uncertain | A draft always needs work |
| Filings are read as of the valuation date | No hindsight in an old valuation | Can disagree with databases that keep one version |
| Errors are returned as values | An impossible model gives a coded error, never a `NaN` | More code at each call |
| A scenario stores only its changes from the base | Correcting an input corrects every scenario | A scenario can't replace the forecast year by year |
| No server and no database | No user data to protect, and it hosts anywhere | No sharing or history |

How I know the numbers are right:

- The engine reproduces printed results from three published worked examples, two in full and one in part.
- Expected values in the tests come from a separate Python script that applies the written formulas.
- LibreOffice recalculates every formula in 13 exported workbooks, and each cell must match the engine.
- The import was scored on 30 companies, 10 of them after its rules were frozen. The [results](docs/accuracy.md) include what it gets wrong.

[docs/system-design.md](docs/system-design.md) has the full reasoning, what happens when something fails, and what I'd change at a larger scale.

## What it does

- Projects free cash flow and discounts it, end-of-year or mid-year, with a stub period for the first year. Terminal value is worked out by perpetual growth and by exit multiple, and you always see both side by side, with the share of enterprise value each one accounts for and the multiple or growth rate it implies.
- Builds WACC from CAPM, relevering an industry beta with the Hamada formula. You can also set the discount rate yourself.
- Gets from enterprise value to a price per share. Options and RSUs go through the treasury stock method, solved exactly instead of by iteration.
- Values the company on peer multiples (EV/EBITDA, EV/Sales, P/E) and lets you untick peers to see what changes.
- Works backwards from the market price to the growth, margin or discount rate it implies.
- Values bull and bear scenarios next to the base case, and each change has its own source.
- Drafts a model from a US company's SEC filings. Every figure gets a source, and the doubtful ones get a warning.
- Shows sensitivity grids and the football field.
- Saves and loads a model as JSON. You can export it to Excel with live formulas and a scenario switch, or to a PDF report.
- Runs from the command line without a browser.

The web interface runs entirely in your browser. It doesn't send or store anything.

## Getting started

You need Node 20 or later (`.nvmrc` says 22) and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/arbsaad/ballpark.git
cd ballpark
pnpm install
pnpm --filter @ballpark/web dev
```

Then open http://localhost:3000. For a production build, run `pnpm --filter @ballpark/web build` and then `pnpm --filter @ballpark/web start`.

### Command line

```bash
pnpm build:cli
node packages/cli/dist/ballpark.mjs --help
```

```bash
ballpark validate model.json                 # list every problem, with its field path
ballpark value model.json                    # key figures, cash flows, sensitivity, value ranges
ballpark value model.json --method exit --rate 0.09
ballpark value model.json --json             # main figures as JSON, for scripts
ballpark export model.json -o colgate.xlsx   # Excel workbook with live formulas
```

The build is a single file, `dist/ballpark.mjs`, which runs anywhere with Node and nothing else installed. The exit code is 0 on success and 1 for a bad file, a bad option or a model that can't be valued.

### Valuing your own company

For a US company, start from its SEC filings:

```bash
export BALLPARK_SEC_USER_AGENT="Your Name you@example.com"   # SEC asks for a contact
ballpark import KO -o ko.json
```

It fills in the history and balance sheet, then lists what to check and what's left for you to do. Check the result against the 10-K: in testing, 9% of its figures differed from a commercial database with no warning.

To start from an example instead, copy `examples/colgate-palmolive.json`, replace the numbers and sources, and load it with **Load model** (or pass it to the command line). Every number needs a source and a date. If either is missing, the file is rejected and you get the exact field path. The format is described in [docs/model-format.md](docs/model-format.md).

### Hosting it as static files

The interface has no server code, so you can export it as plain files and serve it from any static host, including under a sub-path:

```bash
BALLPARK_BASE_PATH=/software/ballpark pnpm --filter @ballpark/web build:static
```

The site is written to `apps/web/out/`. Copy its contents to whatever folder your host serves at that path. Leave `BALLPARK_BASE_PATH` unset to serve from the root.

## How it's built

TypeScript in strict mode, with Zod for the model schema, Vitest for tests and pnpm workspaces. The interface is Next.js 15 and React 19. I drew the football field in plain HTML and CSS, so there's no charting library. The fonts are self-hosted IBM Plex. The Excel export uses [ExcelJS](https://github.com/exceljs/exceljs) and is only loaded when you click export. The PDF doesn't need a library either: it's the browser's own print output with a layout made for paper.

```
ballpark/
├── packages/engine/    calculation engine, valuation pipeline, model file reader and writer
├── packages/excel/     Excel workbook builder
├── packages/edgar/     SEC EDGAR import
├── packages/cli/       command-line tool, bundled to a single file
├── apps/web/           Next.js interface
├── docs/               system design, import accuracy, architecture, methodology, user guide, model format
├── examples/           colgate-palmolive.json, the model the interface opens on
└── screenshots/
```

[docs/architecture.md](docs/architecture.md) describes the modules, and [docs/methodology.md](docs/methodology.md) has every formula.

## Testing

```bash
pnpm typecheck
pnpm test
```

There are 223 tests: 153 for the engine, 18 for the EDGAR import, 17 for the Excel export, 15 for the command line and 20 for the interface. Most expected values come from a separate script that applies the formulas in the methodology document, and the engine also reproduces the printed results of three published worked examples (two in full, one in part; see section 8 of the methodology).

The Excel tests do something I'm fairly pleased with. Each workbook is recalculated in LibreOffice and every formula cell is compared with the engine's number, across 13 cases. They're skipped if LibreOffice isn't installed, and CI installs it.

## Known limitations

- The Colgate-Palmolive model is a snapshot. Prices, consensus-based growth and margins, and balance sheet items go stale, so refresh them before you rely on them.
- The peer multiples are rough. The peers use different fiscal periods (Procter & Gamble and Clorox to June 2026, Church & Dwight to December 2025) and reported rather than adjusted earnings. Clorox's EBITDA includes charges and only part of a year of an acquisition. Kimberly-Clark is listed but excluded, because its Kenvue deal closed in November and the figures I have are from before it. There's no adjustment for size, growth or margin differences between peers.
- Colgate's FY2025 GAAP net income includes an impairment charge and I couldn't verify an adjusted figure, so the P/E method isn't applied to it.
- Options and RSUs are aggregate tranches. Vesting, performance conditions and convertibles aren't modelled, and neither are net operating losses or a full balance sheet.
- The football-field ranges are sensitivity and percentile ranges, not confidence intervals.
- Scenarios are written in the model file; the interface shows them but can't edit them. A change applies to every forecast year alike.
- The PDF comes from the browser's print dialog, so there's no PDF command, and page breaks vary a little between browsers. It has been checked in Chrome and in WebKit, the engine Safari uses, but not in Firefox.
- Edits are lost on reload unless you save the model file.
- The Excel export fixes the number of option tranches at export time and has no chart (the football field is a table). CI checks its formulas in LibreOffice. The same 13 cases also matched in Microsoft Excel 16.118 for Mac on 2026-12-23, but that was a manual run.
- The published-example tests cover discounting, terminal value and the equity bridge, but not the projection module, because the sources print free cash flow directly. One of them (LIUC) uses a non-standard terminal value convention and is only checked in part.
- The EDGAR import misses figures filed under custom tags and share counts for companies with several share classes. See [docs/edgar-import.md](docs/edgar-import.md).
- Non-financial companies only.

## Data sources

Each input in the Colgate-Palmolive file names its own source and date. In short:

- Colgate's non-GAAP operating profit, share count, options, RSUs and cash come from its FY2025 Form 10-K and Q3 2026 Form 10-Q on SEC EDGAR.
- Other statement figures, prices, market capitalisations and analyst consensus come from the Bigdata.com company tearsheet (FinancialModelingPrep data), rounded to $10 million.
- The risk-free rate is the 10-year Treasury constant maturity from FRED. The equity risk premium, the Household Products beta and the credit spread come from Aswath Damodaran's January 2026 datasets.
- Anything marked "Ballpark author assumption" is mine.

Provider prices and consensus figures may carry redistribution terms, so check them before republishing a modified file. The published-example tests use printed figures from three teaching sources, credited in the methodology.

## Security, contributing, licence

The project handles no credentials. To report a vulnerability, see [SECURITY.md](SECURITY.md). To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md). The code is MIT licensed ([LICENSE](LICENSE)).

Ballpark is a research and analytical tool. It does not give investment advice, and what it outputs depends entirely on the assumptions you put in.
