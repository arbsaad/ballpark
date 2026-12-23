import { parseModel, type Model } from "@ballpark/engine";

/**
 * The model the interface opens on: Colgate-Palmolive (NYSE: CL), valued on
 * 2026-12-03. Every input carries its source and date. Provider figures come
 * from the Bigdata.com company tearsheet (FinancialModelingPrep statements,
 * rounded to $10 million); items marked 10-K or 10-Q were read from the filing
 * text. Projection assumptions are mine and are labelled as such.
 */
const TEN_K = "Colgate-Palmolive FY2025 Form 10-K (SEC, filed 2026-02-23)";
const TEN_Q = "Colgate-Palmolive Q3 2026 Form 10-Q (SEC, filed 2026-10-30)";
const FMP = "FinancialModelingPrep statements via Bigdata.com tearsheet";
const MKT = "Bigdata.com company tearsheet (FinancialModelingPrep quote)";
const CONS = "Analyst consensus (FinancialModelingPrep via Bigdata.com)";
const ASSUME = "Ballpark author assumption";

const RETRIEVED = "2026-12-03";
const src = (source: string, asOf: string) => (value: number, note?: string) => ({
  value,
  source,
  asOf,
  ...(note ? { note } : {}),
});

const tenK = src(TEN_K, "2025-12-31");
const tenQ = src(TEN_Q, "2026-09-30");
const fmpFy = src(FMP, "2025-12-31");
const fmpQ3 = src(FMP, "2026-09-30");
const market = src(MKT, RETRIEVED);
const consensus = src(CONS, RETRIEVED);
const assume = src(ASSUME, RETRIEVED);

const peerSrc = (name: string, period: string, asOf: string) => src(`${name} ${period} (${FMP})`, asOf);

export const DEFAULT_INPUT = {
  schemaVersion: 1,
  meta: {
    name: "Colgate-Palmolive Company",
    ticker: "CL",
    currency: "USD",
    unit: "millions",
    valuationDate: "2026-12-03",
    fiscalYearEnd: "12-31",
  },
  settings: { midYearConvention: false },
  marketPrice: market(98.46, "NYSE last price, 2026-12-03 close."),
  historicals: [
    {
      year: 2024,
      revenue: fmpFy(20100),
      ebit: tenK(4353, "Non-GAAP operating profit; GAAP was 4,268 before restructuring charges."),
      da: fmpFy(605),
      capex: fmpFy(561),
      netIncome: fmpFy(2890, "GAAP, attributable to the company."),
    },
    {
      year: 2025,
      revenue: fmpFy(20380),
      ebit: tenK(
        4347,
        "Non-GAAP operating profit. GAAP was 3,306 after impairment, restructuring, ERISA litigation and acquisition costs.",
      ),
      da: fmpFy(630),
      capex: fmpFy(564),
      // Net income is left out for 2025: GAAP net income (2,130) includes the impairment
      // charge and no adjusted figure was verified, so the P/E method is not applied.
    },
  ],
  assumptions: {
    years: 5,
    revenueGrowth: [
      consensus(0.05, "2026: nine months reported plus Q4 consensus revenue, against 2025 net sales of 20,380."),
      consensus(0.025, "2027: sum of the four quarterly consensus revenue estimates."),
      consensus(0.035, "2028: quarterly consensus where available, extended."),
      assume(0.035, "Held at the 2028 rate."),
      assume(0.03, "Fades toward terminal growth."),
    ],
    ebitMargin: [
      consensus(0.21, "2026: reported nine-month operating income plus Q4 consensus EBIT, rounded."),
      consensus(0.225, "2027: consensus EBIT of about 4.94 billion on consensus revenue."),
      consensus(0.23, "2028: consensus EBIT margin for the first three quarters."),
      assume(0.23, "Held flat."),
      assume(0.23, "Held flat."),
    ],
    daPctRevenue: fmpFy(0.031, "FY2025: depreciation and amortization of 630 on net sales of 20,380."),
    capexPctRevenue: assume(0.03, "Between the FY2025 ratio (2.8%) and the 2021-2025 average (3.3%)."),
    nwcPctIncrementalRevenue: fmpFy(0.08, "FY2025 receivables plus inventory less payables, 1,620, as a share of net sales."),
    taxRate: fmpFy(0.255, "Average effective rate 2023-2025 (27.6%, 22.9%, 26.1%)."),
  },
  wacc: {
    riskFree: src("U.S. 10-year Treasury constant maturity (FRED DGS10)", "2026-12-02")(0.0507),
    equityRiskPremium: src("Damodaran implied ERP, start of 2026 (histimpl)", "2026-01-01")(0.0423),
    beta: {
      kind: "unlevered",
      value: src("Damodaran Household Products (US), 110 firms, unlevered beta corrected for cash", "2026-01-01")(0.74),
    },
    preTaxCostOfDebt: src("Risk-free rate plus Damodaran A+ default spread of 0.70%; S&P issuer rating A+ (April 2025)", RETRIEVED)(
      0.0577,
    ),
    targetDebtToCapital: market(0.1, "Debt and leases of about 8.3 billion against a market capitalization of about 78.3 billion."),
  },
  terminal: {
    growth: assume(0.025, "Below the risk-free rate and long-run nominal growth."),
    exitMultiple: assume(15, "EV/EBITDA. Below Colgate's current multiple of about 16.7x on 2026 EBITDA and near P&G's 15.6x."),
  },
  bridge: {
    debt: fmpQ3(7710, "Notes payable 532 plus long-term debt 7,180."),
    leases: fmpFy(566, "Current 118 plus non-current 448 lease obligations at year end."),
    minorityInterest: fmpQ3(352),
    preferred: tenQ(0),
    cash: tenQ(1527, "Cash and cash equivalents."),
    investments: tenQ(0),
    shares: {
      basic: tenQ(794.920513, "Shares outstanding on the 10-Q cover, 2026-09-30."),
      rsus: tenK(2.988, "2,058 restricted stock units plus 930 performance units, thousands, at 2025-12-31."),
      options: [
        {
          count: tenK(12.619, "Options outstanding at 2025-12-31, in millions. Of these 10.174 are exercisable."),
          strike: tenK(79, "Weighted-average exercise price."),
        },
      ],
    },
  },
  comps: {
    peers: [
      {
        name: "Procter & Gamble",
        ticker: "PG",
        price: market(175.13),
        sharesOutstanding: market(2317.7, "Market capitalization of 405.91 billion divided by the price."),
        debt: peerSrc("Procter & Gamble", "FY2026 (June)", "2026-06-30")(35030, "Includes leases."),
        cash: peerSrc("Procter & Gamble", "FY2026 (June)", "2026-06-30")(9940),
        minorityInterest: peerSrc("Procter & Gamble", "FY2026 (June)", "2026-06-30")(230),
        ebitda: peerSrc("Procter & Gamble", "FY2026 (June)", "2026-06-30")(24410),
        sales: peerSrc("Procter & Gamble", "FY2026 (June)", "2026-06-30")(87030),
        netIncome: peerSrc("Procter & Gamble", "FY2026 (June)", "2026-06-30")(16050),
      },
      {
        name: "Church & Dwight",
        ticker: "CHD",
        price: market(113.48),
        sharesOutstanding: market(236.0, "Market capitalization of 26.78 billion divided by the price."),
        debt: peerSrc("Church & Dwight", "FY2025", "2025-12-31")(2210),
        cash: peerSrc("Church & Dwight", "FY2025", "2025-12-31")(409),
        ebitda: peerSrc("Church & Dwight", "FY2025", "2025-12-31")(1300),
        sales: peerSrc("Church & Dwight", "FY2025", "2025-12-31")(6200),
        netIncome: peerSrc("Church & Dwight", "FY2025", "2025-12-31")(737),
      },
      {
        name: "The Clorox Company",
        ticker: "CLX",
        price: market(111.99),
        sharesOutstanding: market(121.2, "Market capitalization of 13.57 billion divided by the price."),
        debt: peerSrc("Clorox", "FY2026 (June)", "2026-06-30")(5520, "Raised to fund the GOJO acquisition."),
        cash: peerSrc("Clorox", "FY2026 (June)", "2026-06-30")(143),
        minorityInterest: peerSrc("Clorox", "FY2026 (June)", "2026-06-30")(162),
        ebitda: peerSrc("Clorox", "FY2026 (June)", "2026-06-30")(
          1170,
          "As reported. Includes charges, and only part of a year of the acquired business.",
        ),
        sales: peerSrc("Clorox", "FY2026 (June)", "2026-06-30")(6720),
        netIncome: peerSrc("Clorox", "FY2026 (June)", "2026-06-30")(587),
      },
      {
        name: "Kimberly-Clark",
        ticker: "KMB",
        price: market(109.56),
        sharesOutstanding: market(332.6, "Market capitalization of 36.44 billion divided by the price. Predates the Kenvue share issue."),
        debt: peerSrc("Kimberly-Clark", "FY2025", "2025-12-31")(7300),
        cash: peerSrc("Kimberly-Clark", "FY2025", "2025-12-31")(688),
        ebitda: peerSrc("Kimberly-Clark", "FY2025", "2025-12-31")(3090),
        sales: peerSrc("Kimberly-Clark", "FY2025", "2025-12-31")(16450),
        netIncome: peerSrc("Kimberly-Clark", "FY2025", "2025-12-31")(2020),
      },
    ],
    // Kimberly-Clark closed its acquisition of Kenvue on 2026-11-02. Its share count and balance sheet
    // changed, but the figures above are pre-deal, so it is listed and left out of the statistics.
    excluded: ["KMB"],
  },
  scenarios: [
    {
      name: "Bear",
      revenueGrowth: assume(-0.01, "Private label takes share and pricing stalls."),
      ebitMargin: assume(-0.015, "Input costs are not passed on."),
      terminalGrowth: assume(-0.005, "Closer to long-run inflation."),
      exitMultiple: assume(-2, "Market pays less for slower growth."),
    },
    {
      name: "Bull",
      revenueGrowth: assume(0.015, "Emerging markets and pet nutrition grow faster."),
      ebitMargin: assume(0.02, "Pricing and mix hold."),
      terminalGrowth: assume(0.0025, "Still below the risk-free rate."),
      exitMultiple: assume(2, "Nearer the peer median."),
    },
  ],
};

export function loadDefault(): Model {
  const parsed = parseModel(DEFAULT_INPUT);
  if (!parsed.ok) {
    throw new Error(`Default model is invalid: ${JSON.stringify(parsed.issues)}`);
  }
  return parsed.model;
}
