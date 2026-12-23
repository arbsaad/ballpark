/**
 * Which US GAAP tags can supply each model field, best first. The first option
 * whose `sum` tags are all present for the period wins. Each `plus` group adds
 * the first tag it finds, or nothing. An option that adds up to zero gives way to
 * a later one that does not. `review` marks an option as a fallback a
 * person must confirm. See docs/edgar-import.md.
 */
export type Option = { sum: string[]; plus?: string[][]; review?: string };

const SHORT_TERM = ["ShortTermBorrowings", "CommercialPaper", "OtherShortTermBorrowings"];
const PRETAX = [
  "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
  "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
];
const INTEREST = ["InterestExpenseNonoperating", "InterestExpense"];

export const ANNUAL_RULES = {
  revenue: [
    { sum: ["Revenues"] },
    { sum: ["RevenueFromContractWithCustomerExcludingAssessedTax"] },
    { sum: ["RevenueFromContractWithCustomerIncludingAssessedTax"] },
    { sum: ["SalesRevenueNet"] },
  ],
  ebit: [
    { sum: ["OperatingIncomeLoss"] },
    ...PRETAX.flatMap((p) =>
      INTEREST.map((i) => ({
        sum: [p, i],
        review: "no operating income tag; this is pre-tax income plus interest expense, which includes other non-operating items",
      })),
    ),
  ],
  da: [
    { sum: ["DepreciationDepletionAndAmortization"] },
    { sum: ["DepreciationAmortizationAndAccretionNet"] },
    { sum: ["DepreciationAndAmortization"] },
    { sum: ["Depreciation", "AmortizationOfIntangibleAssets"], review: "added up from note disclosures, which can be rounded or leave out other amortization" },
    { sum: ["Depreciation"], review: "only depreciation was found; amortization may be missing" },
  ],
  capex: [
    { sum: ["PaymentsToAcquirePropertyPlantAndEquipment"] },
    { sum: ["PaymentsToAcquireProductiveAssets"] },
    { sum: ["PaymentsForCapitalImprovements"] },
  ],
  netIncome: [
    { sum: ["NetIncomeLoss"] },
    { sum: ["NetIncomeLossAvailableToCommonStockholdersBasic"] },
    { sum: ["ProfitLoss"], review: "includes income belonging to minority shareholders" },
  ],
} satisfies Record<string, Option[]>;

export const BALANCE_RULES = {
  debt: [
    { sum: ["LongTermDebtNoncurrent", "DebtCurrent"] },
    {
      // This tag often already contains the current portion of long-term debt, so the two are not added.
      sum: ["LongTermDebtNoncurrent", "ShortTermBankLoansAndNotesPayable"],
      review: "assumes notes and loans payable already include the current portion of long-term debt",
    },
    { sum: ["LongTermDebtNoncurrent"], plus: [["LongTermDebtCurrent"], SHORT_TERM] },
    { sum: ["LongTermDebtAndCapitalLeaseObligations", "DebtCurrent"] },
    {
      sum: ["LongTermDebtAndCapitalLeaseObligations", "LongTermDebtAndCapitalLeaseObligationsCurrent", "NotesAndLoansPayable"],
      review: "assumes notes and loans payable are short-term borrowings only, not part of long-term debt",
    },
    { sum: ["LongTermDebtAndCapitalLeaseObligations"], plus: [["LongTermDebtAndCapitalLeaseObligationsCurrent"], SHORT_TERM] },
    { sum: ["LongTermDebt"], plus: [SHORT_TERM], review: "taken from the total long-term debt tag, not the balance sheet lines" },
  ],
  leases: [
    { sum: ["OperatingLeaseLiability"] },
    { sum: ["OperatingLeaseLiabilityNoncurrent"], plus: [["OperatingLeaseLiabilityCurrent"]] },
  ],
  minorityInterest: [{ sum: ["MinorityInterest"], plus: [["RedeemableNoncontrollingInterestEquityCarryingAmount"]] }],
  preferred: [{ sum: ["PreferredStockValue"] }, { sum: ["PreferredStockValueOutstanding"] }],
  cash: [
    { sum: ["CashAndCashEquivalentsAtCarryingValue"] },
    { sum: ["CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"], review: "may include restricted cash" },
  ],
  investments: [
    { sum: ["ShortTermInvestments"], plus: [["MarketableSecuritiesNoncurrent"]] },
    { sum: ["MarketableSecuritiesCurrent"], plus: [["MarketableSecuritiesNoncurrent"]] },
    { sum: ["AvailableForSaleSecuritiesDebtSecuritiesCurrent"], plus: [["AvailableForSaleSecuritiesDebtSecuritiesNoncurrent"]] },
  ],
} satisfies Record<string, Option[]>;
