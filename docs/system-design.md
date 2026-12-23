# System design

Ballpark turns public filings and a person's assumptions into a valuation that can be checked line by line. Two requirements shape it: **every number must be traceable**, and **the same inputs must always give the same answer**.

```mermaid
flowchart LR
  SEC[(SEC EDGAR)] -->|facts, cached| Client
  subgraph edgar [packages/edgar]
    Client[client: fetch, retry] --> Draft[draft: date filter, map, check]
  end
  Draft -->|draft with blanks and warnings| Person((Person))
  Person -->|finished model| Validate
  subgraph engine [packages/engine, no I/O]
    Validate[schema validation] --> Value[DCF, comps, scenarios, reverse DCF, trace]
  end
  Value --> Web[Web app, in the browser] --> PDF[PDF report]
  Value --> CLI[Command line]
  Value --> Excel[Excel, live formulas]
```

The model file is the contract between the parts. The import writes one, a person completes it, and the web app, command line and Excel export all read it through the same validator and engine.

## Decisions

### 1. The engine does no I/O

It never opens a file, calls a network or reads the clock. The valuation date is an input.

- **Instead of:** fetching prices or filings inside the calculation.
- **Gain:** one engine runs in the browser, in Node and in tests, and an old model gives the same answer years later.
- **Cost:** nothing refreshes itself. Each entry point has to supply its own data.

### 2. The import leaves blanks

A missing or doubtful figure is left blank or marked for checking.

- **Instead of:** filling gaps with zero, an average or a model's guess.
- **Gain:** a person sees what is uncertain. On unseen companies, 9% of figures differed from a commercial database with no warning ([accuracy.md](accuracy.md)).
- **Cost:** a draft always needs work before it can be valued, and some warnings turn out to be unnecessary. In the second test, 10 of 15 marked figures that had a value were right.

### 3. History is read as of a date

Only facts filed by the valuation date are used, and the latest of those wins.

- **Instead of:** always taking today's figures, as most databases do.
- **Gain:** a valuation dated last March uses what was public last March.
- **Cost:** results can disagree with a database that shows only one version. Two of the twelve unmarked differences came from this.

### 4. Errors are values

A model that cannot be valued returns a coded error. The reverse DCF does the same when no answer exists, or more than one.

- **Instead of:** throwing exceptions, or letting `NaN` reach the screen.
- **Gain:** the type checker makes every caller deal with failure.
- **Cost:** more code at each call.

### 5. No server and no database

The web app is static files, and models are files the user keeps.

- **Instead of:** accounts and stored models.
- **Gain:** no user data to protect, almost nothing to run, and it can be hosted anywhere.
- **Cost:** no sharing or history. The EDGAR import works only from the command line, because it needs a contact name for SEC and a place to cache. A web version would need a small server.

### 6. A scenario is a set of changes

A bull or bear case stores only the amounts it adds to the base model, each with a source.

- **Instead of:** a full copy of the model for each case.
- **Gain:** correcting a base input corrects every case, and a reader sees exactly what each case assumes. The Excel export can switch cases with one cell.
- **Cost:** a case cannot replace the forecast year by year. That needs a second model file.

### 7. The PDF is printed by the browser

The page has a second layout for paper, and the export button opens the print dialog.

- **Instead of:** a PDF library that draws the report again.
- **Gain:** one set of components, selectable text, sharp charts and no added download.
- **Cost:** one more click to save, no PDF from the command line, and page breaks that vary between browsers.

## When something fails

| Failure | What happens |
|---|---|
| SEC is busy or down | Up to four attempts with growing waits, then an error. Nothing is written. |
| SEC refuses the request | No retry. The message says which setting to fix. |
| A company changes its tags | The next tag in the list is tried, otherwise the field is blank. |
| A filing contradicts itself | The figure is marked, with both amounts. |
| An unfinished draft is valued | The validator rejects it and lists the empty fields. |
| One scenario is impossible | It shows its own error. The base case and the other scenarios are still valued. |
| The market price cannot be explained by one input | The reverse DCF says so. |

## How it is checked

- The engine reproduces printed results from three published examples.
- LibreOffice recalculates every formula in the exported workbooks, and the results are compared with the engine.
- The example's scenarios are compared with a separate Python calculation.
- The import was scored on 30 companies, 10 of them after the last change to its mapping rules.
- Each implied value from the reverse DCF is put back into the model and must give the market price again.

## What would change at a larger scale

- **Thousands of companies:** SEC's bulk files instead of one request per company, and facts in a table keyed by company, tag, period and filing date.
- **Several users on one model:** a server, accounts and version history. The model format could stay the same.
- **Better coverage:** reading each filing's own statement structure, which would reach custom tags and share classes. It is a larger parser, so it should wait until those gaps matter.
