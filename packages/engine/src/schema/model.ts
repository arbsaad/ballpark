import { z } from "zod";
import { isoDate, sourced, sourcedNumber } from "./sourced";

/**
 * Rates, margins and weights are stored as decimals: 0.05 means 5%.
 * Monetary amounts are in `meta.currency`, scaled by `meta.unit`.
 */

const rate = sourced(z.number().finite());
const fraction = sourced(z.number().finite().min(0).max(1));
const positiveNumber = sourced(z.number().finite().positive());
const nonNegativeNumber = sourced(z.number().finite().min(0));

export const SCHEMA_VERSION = 1 as const;

const meta = z.object({
  name: z.string().min(1),
  ticker: z.string().min(1).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/, "Expected an ISO 4217 code such as USD"),
  unit: z.enum(["thousands", "millions"]),
  valuationDate: isoDate,
  /** Fiscal year end as MM-DD, for example "12-31". */
  fiscalYearEnd: z.string().regex(/^\d{2}-\d{2}$/, "Expected MM-DD"),
});

/** Methodology switches that change the numbers, kept in the model so a saved file reproduces. */
const settings = z.object({
  /** Cash flows arrive mid-period rather than at period end. */
  midYearConvention: z.boolean(),
});

const historicalYear = z.object({
  year: z.number().int().min(1900).max(2200),
  revenue: sourcedNumber,
  ebit: sourcedNumber,
  da: nonNegativeNumber,
  capex: nonNegativeNumber,
  /** Optional. Needed only to apply peer P/E multiples to the target. */
  netIncome: sourcedNumber.optional(),
});

const assumptions = z
  .object({
    /** Number of explicit projection years. */
    years: z.number().int().min(1).max(15),
    /** One entry per projection year. */
    revenueGrowth: z.array(rate).min(1),
    /** One entry per projection year. */
    ebitMargin: z.array(rate).min(1),
    daPctRevenue: nonNegativeNumber,
    capexPctRevenue: nonNegativeNumber,
    /** Change in net working capital as a share of the change in revenue. */
    nwcPctIncrementalRevenue: rate,
    taxRate: fraction,
  })
  .superRefine((a, ctx) => {
    if (a.revenueGrowth.length !== a.years) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["revenueGrowth"],
        message: `Expected ${a.years} revenue growth entries, got ${a.revenueGrowth.length}`,
      });
    }
    if (a.ebitMargin.length !== a.years) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ebitMargin"],
        message: `Expected ${a.years} EBIT margin entries, got ${a.ebitMargin.length}`,
      });
    }
  });

const wacc = z.object({
  riskFree: rate,
  equityRiskPremium: rate,
  beta: z.object({
    kind: z.enum(["levered", "unlevered"]),
    value: sourcedNumber,
  }),
  sizePremium: rate.optional(),
  countryRiskPremium: rate.optional(),
  preTaxCostOfDebt: rate,
  /** Target debt / (debt + equity), between 0 and 1. */
  targetDebtToCapital: fraction,
});

const terminal = z.object({
  growth: rate,
  exitMultiple: positiveNumber,
});

const bridge = z.object({
  debt: nonNegativeNumber,
  leases: nonNegativeNumber,
  minorityInterest: nonNegativeNumber,
  preferred: nonNegativeNumber,
  cash: nonNegativeNumber,
  investments: nonNegativeNumber,
  shares: z.object({
    basic: positiveNumber,
    options: z.array(z.object({ count: nonNegativeNumber, strike: nonNegativeNumber })),
    rsus: nonNegativeNumber,
  }),
});

/**
 * Peer figures are entered by hand or imported by the user. Market data is
 * not redistributed with this project. Earnings and EBITDA may be negative;
 * the comps module will exclude a negative-denominator multiple explicitly.
 */
const peer = z.object({
  name: z.string().min(1),
  ticker: z.string().min(1),
  price: positiveNumber,
  sharesOutstanding: positiveNumber,
  debt: nonNegativeNumber,
  cash: nonNegativeNumber,
  minorityInterest: nonNegativeNumber.optional(),
  preferred: nonNegativeNumber.optional(),
  /**
   * Optional dilution. When either is given the peer's market cap uses diluted
   * shares by the treasury stock method at the peer's own price.
   */
  rsus: nonNegativeNumber.optional(),
  options: z.array(z.object({ count: nonNegativeNumber, strike: nonNegativeNumber })).optional(),
  ebitda: sourcedNumber,
  sales: sourcedNumber,
  netIncome: sourcedNumber,
});

const comps = z
  .object({
    peers: z.array(peer),
    /** Tickers of peers that are listed but excluded from the statistics. */
    excluded: z.array(z.string()),
  })
  .superRefine((c, ctx) => {
    const tickers = new Set(c.peers.map((p) => p.ticker));
    c.excluded.forEach((t, i) => {
      if (!tickers.has(t)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["excluded", i],
          message: `Excluded ticker "${t}" is not in the peer list`,
        });
      }
    });
    if (tickers.size !== c.peers.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["peers"],
        message: "Peer tickers must be unique",
      });
    }
  });

/**
 * A named case, stored as changes added to the base model rather than as a
 * second copy of it, so correcting a base input corrects every scenario.
 * Strict, because a misspelt change would otherwise be ignored silently.
 */
const scenario = z
  .object({
    /** Wildcards are refused because the Excel export looks scenarios up by name. */
    name: z.string().trim().min(1).max(40).regex(/^[^*?~]*$/, "Must not contain *, ? or ~"),
    /** Points added to every forecast year. */
    revenueGrowth: rate.optional(),
    ebitMargin: rate.optional(),
    /** Points added to the discount rate, whether WACC or an override. */
    discountRate: rate.optional(),
    terminalGrowth: rate.optional(),
    /** Turns of EBITDA added to the exit multiple. */
    exitMultiple: sourcedNumber.optional(),
  })
  .strict()
  .refine((s) => Object.keys(s).length > 1, "A scenario must change at least one input");

const scenarios = z.array(scenario).max(6).superRefine((list, ctx) => {
  const seen = new Set(["base"]);
  list.forEach((s, i) => {
    const key = s.name.toLowerCase();
    if (seen.has(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [i, "name"],
        message: key === "base" ? '"Base" is the model itself; use another name' : `Scenario "${s.name}" is listed twice`,
      });
    }
    seen.add(key);
  });
});

export const modelSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  meta,
  settings,
  /** Optional. Last traded price of the target, shown next to the valuation. */
  marketPrice: positiveNumber.optional(),
  historicals: z.array(historicalYear),
  assumptions,
  wacc,
  terminal,
  bridge,
  comps,
  /** Optional. Other cases, each valued next to the base model. */
  scenarios: scenarios.optional(),
});

export type Model = z.infer<typeof modelSchema>;
export type Scenario = z.infer<typeof scenario>;

export type ValidationIssue = { path: string; message: string };

export type ParseResult =
  | { ok: true; model: Model }
  | { ok: false; issues: ValidationIssue[] };

/**
 * Validate unknown input (for example a loaded JSON file) as a Model.
 * Returns issues as data rather than throwing.
 */
export function parseModel(input: unknown): ParseResult {
  const result = modelSchema.safeParse(input);
  if (result.success) {
    return { ok: true, model: result.data };
  }
  return {
    ok: false,
    issues: result.error.issues.map((i) => ({
      path: i.path.join("."),
      message: i.message,
    })),
  };
}
