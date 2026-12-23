# SEC EDGAR import

`ballpark import <ticker|CIK>` drafts a model from a US company's SEC filings. It fills in five years of history and the balance sheet items. Growth, margins, the discount rate, options and peers stay blank, because those are judgements.

The rule behind the design: **a wrong number that looks right is worse than a blank.** Every figure is either filled with its source, filled and marked for checking, or left blank with the reason.

## Steps

1. **Fetch.** `client.ts` reads two JSON files from data.sec.gov: every tagged fact the company has filed, and its profile. It retries when SEC is busy, with growing waits. `--cache` stores the responses so a run can be repeated exactly.
2. **Filter by date.** Facts filed after the valuation date are dropped before anything else happens.
3. **Map.** `rules.ts` lists, for each model field, the US GAAP tags that can supply it, best first.
4. **Check.** `draft.ts` compares each figure with others in the same filing and records what does not add up.
5. **Write.** The draft uses the normal model format with `null` where a person must decide. The existing validator rejects it until those are filled, so an unfinished draft cannot be valued by accident.

Fetching is the only step that touches the network. The rest is one pure function, `draftModel(facts, submissions, date)`, so the tests need no network.

## Rules, and where they come from

| Rule | Reason |
|---|---|
| Use the latest figure filed on or before the valuation date. If it was restated, note the first figure. | The model should use what a reader could have known that day. |
| Never treat a missing tag as zero. | About 40% of the custom tags in early filings were unnecessary, because a standard tag existed [2]. A standard tag can be absent although the company has the item. |
| Withhold a figure with an impossible sign. Do not flip it. | Reversed signs were the largest group of calculation errors in early filings, at 43%, and SEC's validation did not catch calculation errors [1]. |
| Compare totals within a filing, and flag any that disagree. | A quarter of first-round filings contained calculation errors [1]. |
| Read annual figures from 10-K and 8-K forms only. | Proxy statements also carry net income, often rounded. |
| Record the form, date, accession number and tag, and note why a figure needs checking. | This separates where a value came from and why it was chosen [3]. |
| Label a 52- or 53-week year by the nearest month end. | A year ending 3 January 2026 is fiscal 2025. |
| Reject banks, insurers and real estate companies. | Ballpark does not value them. |

Error rates fell as filers gained experience [4], so these percentages describe the early years of XBRL and not today's filings. They show which checks to write first.

## Traps found while building it

- Colgate's notes payable already include the current portion of its long-term debt. Adding both tags counts it twice.
- Flowserve leaves a zero in `Revenues` and reports sales under another tag.
- Caterpillar reports net income under a tag most companies do not use.
- Coca-Cola's short-term borrowings are under `NotesAndLoansPayable`. The commercial paper tag holds only part of them, and its latest filing leaves that tag out.
- McDonald's files two depreciation totals that differ by a factor of almost five.

## Limits

- SEC's data leaves out figures split by share class, so companies with several classes get no share count.
- Amounts filed only under a company's own custom tag are not found. Verizon's capital spending is one.
- Options, RSUs and peers are not imported.
- SEC asks automated tools to name a contact, so the command needs `BALLPARK_SEC_USER_AGENT`. On 2026-12-23 it was run by ticker against the live site: KO, MSFT and CL imported, BRK-B was refused as an insurer, and a made-up ticker was reported as unknown.
- Coca-Cola's investments are filed under tags the rules do not read, so the import reports them as not found.

How often it is right: [accuracy.md](accuracy.md).

## References

1. Debreceny, Farewell, Piechocki, Felden and Gräning (2010), "Does it add up? Early evidence on the data quality of XBRL filings to the SEC". *Journal of Accounting and Public Policy* 29.
2. Debreceny, Farewell, Piechocki, Felden, Gräning and d'Eri (2011), "Flex or Break? Extensions in XBRL Disclosures to the SEC". *Accounting Horizons* 25(4).
3. Buneman, Khanna and Tan (2001), "Why and Where: A Characterization of Data Provenance". *ICDT*.
4. Du, Vasarhelyi and Zheng (2013), "XBRL Mandate: Thousands of Filing Errors and So What?". *Journal of Information Systems* 27(1).
