# Model file format

A model is one JSON file. Ballpark validates it when you load it and lists every problem with its path, so a mistake in a hand-edited file points at the field. `examples/colgate-palmolive.json` is a complete, valid file (Colgate-Palmolive, 2026-12-03); the quickest way to value a real company is to copy it and replace the values.

## Sourced numbers

Every input is an object with a value, a source and a date:

```json
{ "value": 0.045, "source": "US Treasury 10-year yield, 2026-11-27", "asOf": "2026-11-27", "note": "optional" }
```

`source` must not be empty and `asOf` must be a real date (YYYY-MM-DD). This is deliberate: a number with no stated origin is rejected on load. Percentages are decimals in the file (0.045 for 4.5%).

## Top-level fields

| Field | Contents |
|---|---|
| `schemaVersion` | Currently `1`. |
| `meta` | `name`, `ticker`, `currency`, `unit` (for example "millions"), `valuationDate`, `fiscalYearEnd` as `MM-DD`. |
| `settings` | `midYearConvention`: true or false. |
| `marketPrice` | Optional sourced number: the target's last traded price. When present, the interface and command line show it next to the DCF value per share and the gap between them. |
| `historicals` | One entry per year: `year`, and sourced `revenue`, `ebit`, `da`, `capex`. `netIncome` is optional but needed for the P/E row. The year before the first forecast year must be present, because its revenue is the starting point. |
| `assumptions` | `years` (forecast length), and one sourced `revenueGrowth` and `ebitMargin` per forecast year, plus `daPctRevenue`, `capexPctRevenue`, `nwcPctIncrementalRevenue` and `taxRate`. |
| `wacc` | `riskFree`, `equityRiskPremium`, `beta` (`kind` is `levered` or `unlevered`, plus a sourced `value`), `preTaxCostOfDebt`, `targetDebtToCapital`. `sizePremium` and `countryRiskPremium` are optional. |
| `terminal` | Sourced `growth` and `exitMultiple`. |
| `bridge` | Sourced `debt`, `leases`, `minorityInterest`, `preferred`, `cash`, `investments`, and `shares`: `basic`, `rsus`, and `options` as a list of tranches, each with a sourced `count` and `strike`. |
| `comps` | `peers` (each with `name`, `ticker`, sourced `price`, `sharesOutstanding`, `debt`, `cash`, `ebitda`, `sales`, `netIncome`, and optional `minorityInterest`, `preferred`, `rsus`, `options`) and `excluded`, a list of tickers to leave out of the statistics. |
| `scenarios` | Optional, up to six. Each has a unique `name` and one or more sourced changes: `revenueGrowth`, `ebitMargin`, `discountRate`, `terminalGrowth`, `exitMultiple`. |

## Scenarios

A scenario holds only what differs from the base model, as amounts to add:

```json
{
  "name": "Bear",
  "revenueGrowth": { "value": -0.01, "source": "Ballpark author assumption", "asOf": "2026-12-03" },
  "exitMultiple": { "value": -2, "source": "Ballpark author assumption", "asOf": "2026-12-03" }
}
```

This takes one point off growth in every forecast year and two turns off the exit multiple. A misspelt field is rejected rather than ignored, and the name "Base" is reserved.

## Rules worth knowing

- Money figures use the unit in `meta.unit`; share counts and prices do not.
- The model is rejected, not patched, if a field is missing or out of range. A tax rate above 100% or a negative share count is an error, not a warning.
- A valid file can still be impossible to value, for example terminal growth at or above the discount rate. The interface then says why instead of showing a number.
- Keep real deal or client data out of any public repository. The file is plain text and carries your sources.
