/**
 * Errors are values. A calculation that cannot produce a meaningful number
 * returns an error with a stable code, never NaN, Infinity or an exception.
 */
export type EngineErrorCode =
  | "INVALID_DISCOUNT_RATE"
  | "GROWTH_NOT_BELOW_DISCOUNT_RATE"
  | "NON_POSITIVE_TERMINAL_CASH_FLOW"
  | "NON_POSITIVE_TERMINAL_EBITDA"
  | "MISSING_BASE_YEAR"
  | "INVALID_DATE"
  | "INVALID_CAPITAL_STRUCTURE"
  | "INVALID_ENTERPRISE_VALUE"
  | "NON_POSITIVE_EQUITY_VALUE"
  | "NON_POSITIVE_DENOMINATOR"
  | "NO_VALID_MULTIPLES"
  | "INVALID_AXIS"
  | "NO_IMPLIED_VALUE"
  | "AMBIGUOUS_IMPLIED_VALUE"
  | "INVALID_SCENARIO";

export type EngineError = { code: EngineErrorCode; message: string };

export type Result<T> = { ok: true; value: T } | { ok: false; error: EngineError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });

export const err = <T = never>(code: EngineErrorCode, message: string): Result<T> => ({
  ok: false,
  error: { code, message },
});
