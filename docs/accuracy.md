# How accurate is the EDGAR import?

On ten companies the rules had never seen, **114 of 140 figures (81%) matched a commercial database within 1%. Twelve (9%) differed with no warning.** Net income matched every time. Operating income and debt were the weakest.

Measured on 23 December 2026.

## Method

- **Development set, 8 companies.** The mapping rules were written by looking at these only: CL, NFLX, HD, DCI, IT, CSCO, DIS, GILD.
- **First test, 20 companies**, chosen before the rules were written: AAPL, WMT, JNJ, XOM, PG, KO, CAT, VZ, MCD, MSFT, DKS, JKHY, AIT, HRL, DECK, DVA, ALGN, SNAP, FLS, BWA. The rules were committed (`1c963eb`) and then scored.
- The failures led to fixes (`7686855`), so the first test set was no longer unseen.
- **Second test, 10 new companies**, scored once after those fixes: ABBV, COST, PM, TMO, IBM, RTX, OC, SCI, ALSN, GMED. This is the headline figure.

Each company was imported as of the day its latest annual report was filed. The comparison covers two years of revenue, operating income, D&A, capex and net income, and one balance sheet of debt, cash, minority interest and preferred stock. The reference is FinancialModelingPrep data from [Bigdata.com](https://bigdata.com). A match is within 1%.

## Results

| | First test, rules unseen | First test, after fixes | **Second test, unseen** |
|---|---:|---:|---:|
| Figures compared | 280 | 280 | **140** |
| Match | 216 | 226 | **114** |
| Differs, marked for checking | 10 | 14 | **5** |
| **Differs, no warning** | **20** | **16** | **12** |
| Blank, database has a figure | 4 | 4 | **1** |
| Blank, database has zero | 20 | 20 | **8** |
| Year not imported | 10 | 0 | **0** |

The middle column is not evidence of accuracy, since the fixes were made from those same companies.

Second test by field:

| Field | Match | Differs, marked | Differs, no warning | Blank |
|---|---:|---:|---:|---:|
| Revenue | 19 | 0 | 1 | 0 |
| Operating income | 13 | 2 | 5 | 0 |
| D&A | 18 | 2 | 0 | 0 |
| Capex | 18 | 0 | 2 | 0 |
| Net income | 20 | 0 | 0 | 0 |
| Debt | 6 | 1 | 2 | 1 |
| Cash | 9 | 0 | 1 | 0 |
| Minority interest | 6 | 0 | 1 | 3 |
| Preferred stock | 5 | 0 | 0 | 5 |

## The twelve differences with no warning

In all twelve, the import's figure is what the company filed under the tags used. I traced them through the SEC data:

- **Restated later (2).** Owens Corning's 2024 revenue and SCI's 2024 capex. The database has the first figure and the import has the restated one, as designed.
- **Operating income (5).** Thermo Fisher (2), Owens Corning (2) and Allison. The database is higher than the filed operating income each time. For Owens Corning in 2025 the gap is mostly a goodwill impairment. I did not find a filed figure that explains the others in full.
- **Capex definition (1).** RTX. The database adds purchases of intangible assets.
- **Left out by the import (2).** RTX has a small redeemable minority interest under a tag the rules do not read. Owens Corning's debt lines add up to less than the total in the same filing.
- **Not explained (2).** AbbVie's debt and Owens Corning's cash, both within 3%.

The database is not always right either. For Globus Medical it reports long-term debt equal to the company's operating lease liability. The import left debt blank.

## After the second test

One check was added because of these results: debt lines that add up to less than the filing's own total are now marked, as well as those that add up to more. It adds a warning and changes no figure. The table is from before it.

A rule for short-term notes was added on 2026-12-23, after a live import left them out of Coca-Cola's debt. It can change debt for a company that files the same three tags. The companies above were not scored again.

## What this does not show

- Agreement with a database is not proof of correctness. The figures were not checked by hand against the printed 10-Ks.
- Thirty companies is a small sample, and most are large.
- The database's own values are not published here because of its terms, so repeating the test needs access to it.
