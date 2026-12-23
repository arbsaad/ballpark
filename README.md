# Ballpark

Ballpark values a company two ways, with a discounted cash flow (DCF) and with multiples from comparable companies, and puts both on one chart. I built it because a valuation is a range, not a single number, and most spreadsheets hide that. The football field is the main output, hence the name.

It opens on Colgate-Palmolive (NYSE: CL), valued on 3 December 2026. On that day the base DCF gives $77.00 a share against a market price of $98.46. The gap is a result of the assumptions I chose, and you can change every one of them and watch it move.

It's a research tool, not investment advice.

![Overview, dark theme](screenshots/overview-dark.png)

More screenshots: [light theme](screenshots/overview-light.png), [full page](screenshots/full-page-dark.png), [mobile](screenshots/mobile-dark.png), [command line](screenshots/cli-value.png).

## Why I wrote it

Most valuation spreadsheets I've seen mix inputs, logic and outputs in the same cells, and nobody can tell where a number came from. In Ballpark every input is stored with its source and a date, the calculations live in a separate engine with its own tests, and every calculated number can be traced back to the lines that produced it. It's aimed at finance students and junior analysts who want to check the work, not just read the answer.

## What it does

- Projects free cash flow, discounts it (end-of-year or mid-year, with a stub period for the first year) and computes terminal value by perpetual growth and by exit multiple. Both are always shown side by side, with the terminal value's share of enterprise value and the multiple or growth rate each one implies.
- Builds WACC from CAPM, relevering an industry beta with the Hamada formula, or lets you override the discount rate.
- Bridges enterprise value to a price per share, with options and RSUs handled by the treasury stock method, solved exactly rather than by iteration.
- Values the company on peer multiples (EV/EBITDA, EV/Sales, P/E) and lets you untick peers to see what changes.
- Works backwards from the market price to the growth, margin or discount rate it implies.
- Drafts a model from a US company's SEC filings, with a source on every figure and a warning on the doubtful ones.
- Shows sensitivity grids and the football field.
- Saves and loads a model as JSON, and exports to Excel with live formulas.
- Runs from the command line without a browser.

For how it fits together and why, read [docs/system-design.md](docs/system-design.md). The import's results on companies it had never seen, failures included, are in [docs/accuracy.md](docs/accuracy.md).

The web interface runs entirely in the browser. Nothing is sent anywhere and nothing is stored.

## Getting started

You need Node 20 or later (`.nvmrc` says 22) and [pnpm](https://pnpm.io).

```bash
git clone <repository-url>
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

It fills in the history and balance sheet, and lists what to check and what is left for you. In testing, 9% of its figures differed from a commercial database with no warning, so check it against the 10-K.

To start from an example instead, copy `examples/colgate-palmolive.json`, replace the numbers and sources, and load it with **Load model** (or pass it to the command line). Every number needs a source and a date, and a file that's missing either is rejected with the exact field path. The format is described in [docs/model-format.md](docs/model-format.md).

### Hosting it as static files

The interface has no server code, so it can be exported as plain files and served from any static host, including under a sub-path:

```bash
BALLPARK_BASE_PATH=/software/ballpark pnpm --filter @ballpark/web build:static
```

The site is written to `apps/web/out/`. Copy its contents to whatever folder your host serves at that path. Leave `BALLPARK_BASE_PATH` unset to serve from the root.

## How it's built

TypeScript in strict mode, with Zod for the model schema, Vitest for tests and pnpm workspaces. The interface is Next.js 15 and React 19. The football field is plain HTML and CSS, so there's no charting library, and the fonts are self-hosted IBM Plex. The Excel export uses [ExcelJS](https://github.com/exceljs/exceljs) and is only loaded when you click export.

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

Two design decisions are worth knowing about. Errors are returned as values, so an impossible model (terminal growth at or above the discount rate, say) gives a typed error instead of a NaN. And the engine never reads the clock: the valuation date is an input. [docs/architecture.md](docs/architecture.md) has the rest, and [docs/methodology.md](docs/methodology.md) has every formula.

## Testing

```bash
pnpm typecheck
pnpm test
```

There are 203 tests: 140 for the engine, 17 for the EDGAR import, 12 for the Excel export, 14 for the command line and 20 for the interface. Most expected values come from a separate script that applies the formulas in the methodology document, and the engine also reproduces the printed results of three published worked examples (two in full, one in part; see section 8 of the methodology).

The Excel tests do something I'm fairly pleased with. Each workbook is recalculated in LibreOffice and every formula cell is compared with the engine's number, across nine scenarios. They're skipped if LibreOffice isn't installed, and CI installs it.

## Known limitations

- The Colgate-Palmolive model is a snapshot. Prices, consensus-based growth and margins, and balance sheet items go stale and need refreshing before anyone relies on them.
- The peer multiples are rough. The peers use different fiscal periods (Procter & Gamble and Clorox to June 2026, Church & Dwight to December 2025) and reported rather than adjusted earnings. Clorox's EBITDA includes charges and only part of a year of an acquisition. Kimberly-Clark is listed but excluded, because its Kenvue deal closed in November and the figures I have are from before it. There's no adjustment for size, growth or margin differences between peers.
- Colgate's FY2025 GAAP net income includes an impairment charge and I couldn't verify an adjusted figure, so the P/E method isn't applied to it.
- Options and RSUs are aggregate tranches. Vesting, performance conditions and convertibles aren't modelled, and neither are net operating losses or a full balance sheet.
- The football-field ranges are sensitivity and percentile ranges, not confidence intervals.
- Edits are lost on reload unless you save the model file.
- The Excel export fixes the number of option tranches at export time and has no chart (the football field is a table). Its formulas are verified against LibreOffice, not Microsoft Excel itself.
- The published-example tests cover discounting, terminal value and the equity bridge, but not the projection module, because the sources print free cash flow directly. One of them (LIUC) uses a non-standard terminal value convention and is only checked in part.
- The EDGAR import misses figures filed under custom tags and share counts for companies with several share classes. See [docs/edgar-import.md](docs/edgar-import.md).
- Non-financial companies only.

## Roadmap

Not built yet: scenarios (base, bull, bear), a PDF memo and a hosted demo.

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
