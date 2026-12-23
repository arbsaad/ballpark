# User guide

The interface opens on a valuation of Colgate-Palmolive dated 2026-12-03, with the source and date of every input shown beside it. Change any input and the valuation updates; the original is one click away. To value another company, load your own model file (see "Your own model" below).

## Your own model

The buttons above the title work with files.

- **Load model** reads a model JSON file. If the file is not valid, nothing changes and the problems are listed with their field paths. The file format is in [model-format.md](model-format.md); `examples/colgate-palmolive.json` is a complete example to copy.
- **Save model** downloads the model as it is now, including any edits you made, so you can come back to it. Nothing is stored in the browser or sent anywhere.
- **Export to Excel** downloads a workbook of the current valuation. See "Excel export" below.
- **Export to PDF** opens the browser's print dialog with a report of the current valuation. Choose "Save as PDF" as the destination. The report is always in light colours and ends with every assumption and its source. The audit trail is left out.
- **Reset to Colgate-Palmolive** returns to the built-in model.
- **Light** and **Dark** switch the theme. Dark is the default; the choice is remembered in this browser.

## Reading the page

**The top of the page** shows the value per share, the market price and the football field.

**The bar below it** stays in view on a wide screen. It shows value per share, enterprise value, equity value, the discount rate, the terminal value share of enterprise value, and the implied cross-check for the terminal method you chose. Read the terminal value share before the headline number: when most of the value sits beyond the forecast, the result is mostly a view about the long run.

**Assumptions (left, or below the results on a narrow screen).**
- Method: perpetual growth or exit multiple. Both are always computed; this chooses which one drives the headline.
- Mid-year discounting: treats each year's cash flow as arriving mid-year.
- Discount rate: WACC built from the cost-of-capital inputs, or an override you enter.
- Every input shows its source and date underneath. When you change an input, its source becomes "Entered in the interface" with today's date, and the previous source stays in the note.

**Entering numbers.** Type and press Enter or leave the field. Percentages are entered as percentages (type 2.5 for 2.5%). An entry that is not a number is reverted. An entry the model rejects, such as a tax rate above 100%, is refused with the reason and the previous value kept.

**If the valuation cannot be computed.** For example, perpetual growth at or above the discount rate. The page says so and names the cause instead of showing a number. Fix the assumption and the results return.

## Sections

- **Projected cash flows**: revenue to unlevered free cash flow, with discount factors and present values.
- **Terminal value**: both methods side by side, each showing the exit multiple or growth rate it implies.
- **Enterprise value to share price**: the claims deducted, cash added, and the dilution from RSUs and options.
- **Scenarios**: each scenario's changes from the base model, their sources and the value per share they give. Shown when the model file has scenarios; they are edited in the file (see [model-format.md](model-format.md)).
- **Sensitivity**: value per share or enterprise value across discount rates and growth rates or exit multiples. The centre cell is the base case and equals the headline figure.
- **Comparable companies**: peer multiples with size and margin shown beside them. Untick a peer to leave it out of the statistics. n/m means the multiple is not meaningful for that peer.
- **Football field**: value per share under each method. DCF bars span one step either way on both axes of the sensitivity grid; the scenarios bar spans the lowest to the highest scenario; peer bars span the 25th to 75th percentile. These are ranges, not confidence intervals.
- **Audit trail**: every calculated number with its formula and what it depends on.

## Excel export

The workbook has live formulas, so you can change an input in Excel and everything recalculates. Blue cells are inputs; the Inputs sheet keeps each source and date. The terminal value method is a drop-down on the Inputs sheet, and both methods are always calculated on the DCF sheet. If the model has scenarios, the Scenarios sheet has a drop-down that switches the whole workbook to one of them. The Reconciliation sheet lists the figures Ballpark showed on screen at export next to the workbook's own result for each, so you can see that they agree before you start changing things.

Limits of the file: the number of option tranches is fixed when you export, there is no chart (the football field is a table), and a negative EBIT earns no tax credit. The About sheet repeats these.

## Command line

Everything above except editing is available from a terminal, using the same model file. Run `pnpm build:cli`, then `node packages/cli/dist/ballpark.mjs`:

- `validate model.json` checks the file and lists every problem with its field path.
- `value model.json` prints the key figures, projected cash flows, the scenarios, the per-share sensitivity grid and the value range by method. Add `--method exit` or `--rate 0.09` to change the terminal value method or discount rate, or `--json` for the main figures as JSON.
- `import KO -o draft.json` drafts a model from a US company's SEC filings. It lists what it filled, what to check and what is missing. Fill in the rest, then run `validate`. Set `BALLPARK_SEC_USER_AGENT` to a name and contact email first, which SEC asks for. Add `--date` for an earlier valuation date, or `--cache folder` to keep SEC's responses. A CIK number works in place of the ticker.
- `export model.json -o out.xlsx` writes the same Excel workbook as the button in the interface.

The command exits with 1 if the file is invalid or the model cannot be valued (for example terminal growth at or above the discount rate), and prints the reason.

## What the market price implies

When the model has a market price, a table shows the average growth, average margin or discount rate that would make the DCF equal to it. Each row changes one input and leaves the rest alone. The command line prints the same table.

## Limits

This is a research tool. It does not give investment advice. Edits are not saved unless you save the model file. See docs/methodology.md for formulas and the limitations of each calculation.
