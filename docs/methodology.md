# Methodology

Status: covers the DCF core (milestone 1), WACC, the enterprise-to-equity bridge and diluted shares (milestone 2), the published examples the engine is checked against (milestone 3), and comparable companies and sensitivity grids (milestone 4).

Rates, margins and weights are decimals (0.10 means 10%). Money is in the model's currency and unit.

## 1. Projections

For each projected fiscal year t:

```
revenue_t = revenue_(t-1) x (1 + growth_t)
EBIT_t    = revenue_t x EBIT margin_t
D&A_t     = revenue_t x D&A %
EBITDA_t  = EBIT_t + D&A_t
taxes_t   = max(EBIT_t, 0) x tax rate
NOPAT_t   = EBIT_t - taxes_t
capex_t   = revenue_t x capex %
dNWC_t    = NWC % x (revenue_t - revenue_(t-1))
UFCF_t    = NOPAT_t + D&A_t - capex_t - dNWC_t
```

The base revenue is the historical revenue of the fiscal year before the first projected year. If it is missing the engine returns `MISSING_BASE_YEAR` rather than guessing.

Simplifications, stated so they are not mistaken for features:
- No tax credit on a loss, and net operating loss carry-forwards are not modelled.
- Working capital is a single percentage of incremental revenue, not a balance-sheet build.
- There is no balance sheet and no debt schedule.

## 2. Timing

The first projected year is the one ending on the first fiscal year end strictly after the valuation date. Its length is the stub fraction:

```
stub = days from valuation date to that year end / days in that fiscal year
```

A valuation dated exactly on a fiscal year end therefore values a full first year (stub = 1). A 29 February fiscal year end falls on 28 February in non-leap years.

Year 1 contributes `UFCF_1 x stub`. Later years contribute their full UFCF.

Time of each cash flow, measured in years from the valuation date, for year i = 1..N:

| | Year 1 | Year i >= 2 |
|---|---|---|
| End of period | stub | stub + (i - 1) |
| Mid-year | stub / 2 | stub + (i - 1) - 0.5 |

Discount factor: `1 / (1 + r)^time`. The terminal date is the end of year N: `T = stub + (N - 1)`.

## 3. Terminal value

Both methods are computed for every valuation so each can be checked against the other.

**Gordon growth.** With the final-year full-period UFCF:

```
TV_gordon = UFCF_N x (1 + g) / (r - g)            end-of-period
TV_gordon = UFCF_N x (1 + g) / (r - g) x (1+r)^0.5   mid-year
```

The mid-year factor is there because the perpetuity's cash flows also arrive half a year earlier than year-end timing assumes. Valuing the plain Gordon formula and discounting it at `T - 0.5` is the same thing. The uplift form is used so that `TV_gordon` is stated at the terminal date and can be compared directly with an exit-multiple value.

**Exit multiple.**

```
TV_exit = EBITDA_N x multiple
```

It is a value at the terminal date and is discounted at `T` under both conventions.

**Present value and enterprise value.**

```
PV(TV) = TV x 1 / (1 + r)^T
EV     = sum of PV(cash flows) + PV(TV)
terminal value share = PV(TV) / EV
```

**Cross-checks shown for each method.**
- Implied exit multiple: `TV / EBITDA_N`.
- Implied perpetual growth, from solving the Gordon formula for g, with u = 1 (end-of-period) or (1+r)^0.5 (mid-year):

```
g = (TV x r - UFCF_N x u) / (TV + UFCF_N x u)
```

## 4. When the engine refuses

Errors come back as values with a stable code. No result contains NaN or Infinity.

| Code | Condition |
|---|---|
| `INVALID_DISCOUNT_RATE` | Rate is not finite or is at or below -100% |
| `GROWTH_NOT_BELOW_DISCOUNT_RATE` | Terminal growth is at or above the discount rate |
| `NON_POSITIVE_TERMINAL_CASH_FLOW` | Final-year UFCF is not positive, so a perpetuity is not meaningful |
| `NON_POSITIVE_TERMINAL_EBITDA` | Final-year EBITDA is not positive, so an exit multiple is not meaningful |
| `MISSING_BASE_YEAR` | No historical revenue for the year before the first projected year |
| `INVALID_DATE` | Malformed valuation date or fiscal year end |

A terminal method that cannot be computed returns its error inside the result; the other method is still reported.

## 5. WACC

Computed at the model's target capital structure.

```
D/E         = (D/V) / (1 - D/V)
beta        = unlevered beta x (1 + (1 - t) x D/E)        if the input is unlevered (Hamada)
            = the input as entered                         if the input is levered
cost of equity         = risk-free + beta x ERP + size premium + country premium
after-tax cost of debt = pre-tax cost of debt x (1 - t)
WACC        = (1 - D/V) x cost of equity + D/V x after-tax cost of debt
```

A levered beta is used as entered and is assumed to already reflect the target structure; it is not re-levered. The tax rate is the projection tax rate, used as the marginal rate for the debt tax shield. A target debt weight of 100% is rejected (`INVALID_CAPITAL_STRUCTURE`) because equity would have no weight and D/E is undefined. Size and country premiums are optional and default to zero. Betas are entered by the user; no beta data is bundled.

Example: unlevered beta 0.9, risk-free 4%, ERP 5%, size 1%, country 0.5%, pre-tax cost of debt 5%, tax 25%, D/V 20%. D/E = 0.25, levered beta = 0.9 x (1 + 0.75 x 0.25) = 1.06875, cost of equity = 10.84375%, after-tax cost of debt = 3.75%, WACC = 0.8 x 10.84375% + 0.2 x 3.75% = 9.425%.

## 6. Enterprise value to equity value

```
equity value = EV - debt - leases - minority interest - preferred stock + cash + investments
```

All balance-sheet items are used as entered, each with its own source and date. A negative equity value is reported as is; a per-share value is then refused (`NON_POSITIVE_EQUITY_VALUE`).

### Diluted shares: the treasury stock method

```
diluted shares = basic + RSUs + sum over option tranches of  count x (1 - strike / price)   [if price > strike]
price          = equity value / diluted shares
```

RSUs are counted in full. An option adds shares only when the price exceeds its strike, and then adds the shares left after the exercise proceeds buy back stock at the price.

This looks circular but has an exact solution. Multiplying through, equity value as a function of price is

```
E(P) = P x (basic + RSUs) + sum over tranches of  count x max(P - strike, 0)
```

which is continuous, piecewise linear and strictly increasing in P, so exactly one price solves `E(P) = equity value`. The engine adds tranches in order of strike and solves each linear piece, so there is no iteration, no tolerance and no convergence failure. The tests check it against an independent fixed-point iteration, and check that `price x diluted shares` reproduces the equity value.

Limitations: option and RSU terms are entered as aggregate tranches; vesting schedules, performance conditions, convertibles and warrants with special terms are not modelled.

## 7. Worked example (the hand case in the tests)

Fictional company. Base revenue 1,000 (fiscal 2026); growth 10% for three years; EBIT margin 20%; tax 25%; D&A 5% and capex 6% of revenue; NWC 10% of the change in revenue; discount rate 10%; terminal growth 3%; exit multiple 8x. Valuation date 2026-12-31, fiscal year end 12-31.

Year 1: revenue 1,100; EBIT 220; taxes 55; NOPAT 165; D&A 55; capex 66; change in NWC 0.10 x (1,100 - 1,000) = 10; UFCF = 165 + 55 - 66 - 10 = 144.
Years 2 and 3 give UFCF of 158.4 and 174.24, and year-3 EBITDA of 332.75.

| Case | PV of cash flows | EV, Gordon | EV, exit multiple |
|---|---|---|---|
| End-of-period | 392.73 | 2,318.96 | 2,392.73 |
| Mid-year | 411.90 | 2,432.15 | 2,411.90 |
| Valuation 2027-07-01, end-of-period | 343.39 | 2,363.38 | 2,440.73 |
| Valuation 2027-07-01, mid-year | 358.46 | 2,477.04 | 2,455.80 |

For the end-of-period case: Gordon TV 2,563.82 gives a terminal value share of 83.1% and an implied exit multiple of 7.70x; the exit-multiple TV of 2,662 implies perpetual growth of 3.24%.

The expected values in `packages/engine/tests/dcf.test.ts` and `wacc-bridge.test.ts` were produced by a separate script that applies these formulas independently of the engine. They are checks of the engine against the formulas above. Checks against published valuations are in section 8.

## 8. Published examples

`packages/engine/tests/published-examples.test.ts` reproduces printed results from published worked examples. Only numbers are transcribed, with the source, licence note and date checked. When a source prints free cash flow directly, revenue stands in for it (margin 100%, no tax, D&A, capex or working capital), so these examples test discounting, terminal value and the equity bridge. They do not test the projection module, because the sources do not publish an operating build.

| Source | What is reproduced | Scope |
|---|---|---|
| ICAN preparation page on accountants.ng, "Discounted Cash Flow Valuation of a Business" (updated 2026-11-08) | PV of five flows, terminal value, EV 868.8, equity 718.8, five printed sensitivity rows | Full valuation, standard Gordon growth |
| OpenStax, Principles of Finance, section 11.3 (Mayweather Inc.; CC BY-NC-SA) | Per-year PVs, terminal value, total 13,554,477, per-share 13.55 | Full valuation, exit multiple on final-year cash flow |
| LIUC Universita Cattaneo, Corporate Finance, Lesson 10 (2018), slides 28-29 | PV of three flows (6,716.90) and the equity bridge (44,678.36) | Partial |

The LIUC slide discounts its terminal value four years for a three-year forecast and applies no growth step-up. That is the slide's own convention, not standard Gordon growth. The engine does not implement it. The test records the slide's value as arithmetic on its printed formula and states the engine's standard result beside it (enterprise value about 55,612 against the printed 52,517.36). The slide's formula also uses 2,508 and 2,687 for years 2 and 3 where its cash flow table prints 2,507 and 2,688; the printed 6,716.90 follows the formula's figures.

These are teaching examples, not independent validation of every code path. Two of the three are published by a course site and a lecture, and the ICAN page has no named author.

## 9. Comparable companies

```
market cap = price x shares
EV         = market cap + debt + minority interest + preferred - cash
EV/EBITDA  = EV / EBITDA
EV/Sales   = EV / sales
P/E        = market cap / net income
```

Shares are basic unless a peer has `rsus` or `options` entered. Then they are diluted by the treasury stock method at the peer's own price: RSUs in full, and each in-the-money option tranche adds `count x (1 - strike / price)` shares. The price is known, so there is no circularity and no iteration. Out-of-the-money and at-the-money options add nothing. A peer with neither field keeps basic shares, and the row records which was used. Peer figures are entered by the user; whether EBITDA and net income are trailing, forward or adjusted is recorded in each input's source note and is not checked by the engine.

A multiple whose denominator is zero or negative is not meaningful. It is left out of the statistics and the peer row records `NON_POSITIVE_DENOMINATOR`. It is never shown as zero, infinity or NaN. Peers the user lists under `excluded` stay in the table but do not enter the statistics.

Statistics per multiple: count, mean, median, minimum, maximum, and the 25th and 75th percentiles. Percentiles use linear interpolation at position p x (n - 1) over the sorted values, which is Excel's `PERCENTILE.INC`. A multiple with no usable peers returns `NO_VALID_MULTIPLES`.

**Implied valuation of the target.** The peer 25th percentile, median and 75th percentile multiples are applied to the target's own EBITDA, sales and net income. EV/EBITDA and EV/Sales give an enterprise value; P/E gives an equity value. A target metric that is not positive gives no value for that multiple. The low-to-high range is the interquartile range of peer multiples, not a confidence interval. With few peers the percentiles are close to the extremes and say little; the count is reported so this is visible.

Limitations: option and RSU data are aggregate tranches entered by hand; there is no adjustment for size, growth or margin differences between peers and the target (the interface will show those figures beside each multiple instead); no treatment of leases in EV; and no handling of differing fiscal year ends.

## 10. Sensitivity grids

`sensitivityGrid` returns enterprise value over a grid of discount rates and either terminal growth rates (Gordon method) or exit multiples. Each cell is a complete `computeDcf` run, so a cell is identical to what the main valuation would give at that rate and growth, and the terminal value share is reported per cell. A cell that cannot be computed, for example growth at or above the discount rate, carries its error code and the rest of the grid is still filled. `centredAxis` builds evenly spaced axis values around a centre, rounded to 12 decimals to avoid values like 0.12000000000000001.

The tests compare the grid with the five sensitivity rows printed on the ICAN preparation page (section 8).

## 11. Excel export

The workbook is built from the same model as the screen, with every calculation written as a formula rather than a pasted number. Defined names such as `DiscountRate`, `TaxRate` and `Stub` keep the formulas readable.

**Dates and the stub period.** The first fiscal year end after the valuation date, the previous one and the share of the first year still to come are computed with `DATE`, `EOMONTH` and subtraction, matching section 2.

**Treasury stock method without iteration.** The price per share solves price x (base shares + sum of count x max(0, 1 - strike / price)) = equity value. Multiplying out gives equity value = price x base shares + sum of count x max(0, price - strike). The right-hand side is increasing in price and is the largest of a set of straight lines, one for the empty set of options and one for each set made of all tranches with a strike at or below a given strike. So the price is the smallest of (equity value + S) / (base shares + C) over those sets, where C is the number of options in the set and S their total strike proceeds. This needs no sorting and no goal seek, and it gives the engine's answer to rounding error. The Bridge sheet rebuilds diluted shares from the price as a check.

**Sensitivity grids.** Each grid cell is a closed-form enterprise value: the present value of the counted cash flows at that discount rate (a `SUMPRODUCT` over the DCF sheet's cash flow and time rows) plus the discounted terminal value. Per-share cells apply the formula above to that cell's equity value.

**Scenarios.** When the model has scenarios, a Scenarios sheet lists their changes beside a zero-change Base column, and a drop-down picks one. The growth, margin, discount rate and terminal formulas each add the chosen change, so the whole workbook moves while the Inputs sheet keeps the base model. The Football sheet has no scenarios row, because the workbook calculates one scenario at a time.

**Verification.** `packages/excel/tests/excel.test.ts` writes each test workbook twice, once with the engine's numbers stored beside the formulas and once with formulas only. LibreOffice opens the second file, recalculates every formula and saves it, and the test compares each recalculated cell with the engine's number to within 1e-9 relative. Thirteen cases run: both terminal methods, mid-year discounting, a rate override, an unlevered beta with a size premium, no options, a March year end with a mid-year valuation date, three option tranches with a tied strike, excluded peers, a scenario under each terminal method, a scenario on top of a rate override, and a model without scenarios. Deliberately breaking a formula (a tax rate, the option candidates, the mid-year uplift in the grids) makes the test fail. The LibreOffice tests are skipped when `soffice` is not installed; CI installs it.

**Limits.** The number of option tranches is fixed at export. CI checks the numbers in LibreOffice only. On 2026-12-23 the same thirteen cases were recalculated in Microsoft Excel 16.118 for Mac and every formula matched to the same tolerance; that run was manual, so a later change is not checked in Excel until someone repeats it.

## 12. Reverse DCF

The DCF asks what a company is worth given the assumptions. The reverse DCF asks which assumption would make it worth the market price. It fixes the price and solves for one input while the others stay as they are, the approach described by Takács, Ulbert and Fodor (2019, *Applied Economics*). When the unknown is the discount rate, the answer is an implied cost of capital, the rate that equates value and price, as in Gebhardt, Lee and Swaminathan (2001, *Journal of Accounting Research*). Neither paper's full model is used: Ballpark keeps its own projections and terminal value.

| Input | What is solved | Range searched |
|---|---|---|
| Growth | The same number of points added to every year's revenue growth | -30 to +30 points |
| Margin | The same number of points added to every year's EBIT margin | -50 to +50 points |
| Discount rate | One rate for all years. With perpetual growth it starts just above the growth rate. | 1% to 40% |

Growth and margin are reported as averages over the forecast years. The perpetual growth rate and the exit multiple do not change.

**Method.** The range is cut into 120 steps, and the value per share is computed at each one with the same functions as the main valuation. A step where the value crosses the price is narrowed by bisection. The scan comes first because value does not always rise with growth: when growth needs a lot of working capital, more of it can lower the value, and two growth rates can then give the same price.

**No answer.** `NO_IMPLIED_VALUE` means nothing in the range gives the price. `AMBIGUOUS_IMPLIED_VALUE` means more than one value does. Two crossings inside a single step would be missed.

**Reading it.** Each line changes one input alone, so the three are alternatives and do not add up. An implied value far from the model's says that the market expects something else or that another input is wrong. It does not say which.

## 13. Scenarios

A scenario is a set of amounts added to the base model:

| Change | Added to |
|---|---|
| Revenue growth, EBIT margin | Every forecast year |
| Discount rate | The rate in use, whether WACC or an override |
| Perpetual growth, exit multiple | The terminal assumption |

The changed model then goes through sections 1 to 6 like any other, using the terminal value method selected for the base case. A change to the exit multiple therefore has no effect under perpetual growth, and the reverse.

**Base case.** It is the model itself, never a stored copy, so the two cannot drift apart. A change of zero gives the base value exactly.

**When one fails.** Each scenario returns its own result. One with growth at or above its discount rate, or an exit multiple at or below zero (`INVALID_SCENARIO`), shows its error and the others are still valued.

**Football field.** The scenarios row runs from the lowest to the highest value among the base and the scenarios that could be valued, with the base marked.

**Reading it.** Scenarios carry no probabilities, so there is no weighted average. The range is only as wide as the cases someone chose to write down.

**Check.** The Colgate-Palmolive scenarios are compared with a separate Python calculation under both terminal methods.
