import { bridgeToEquity } from "../bridge/bridge";
import { computeDcf } from "../dcf";
import { err, ok, type Result } from "../errors/result";
import type { Model } from "../schema/model";
import type { Method } from "../valuation/valuation";

export type Lever = "growth" | "margin" | "rate";

export type Implied = {
  lever: Lever;
  /** Average over the forecast for growth and margin, the discount rate itself for rate. */
  base: number;
  implied: number;
  /** implied - base. For growth and margin, the same number of points is added to every year. */
  change: number;
};

/** How far each lever is searched, in points either side of the model, or as absolute discount rates. */
const LIMIT = { growth: 0.3, margin: 0.5 };
const RATE_RANGE: [number, number] = [0.01, 0.4];
const STEPS = 120;

const mean = (xs: { value: number }[]) => xs.reduce((s, x) => s + x.value, 0) / xs.length;

/**
 * Reverse DCF: the one change that makes value per share equal `price`, with
 * every other input as the model has it. It scans the whole range first, because
 * value does not always rise with growth, and refuses to choose between answers.
 */
export function impliedByPrice(model: Model, price: number, method: Method, rate: number, lever: Lever): Result<Implied> {
  const a = model.assumptions;
  const valueAt = (x: number): number | null => {
    const shift = (list: typeof a.revenueGrowth) => list.map((s) => ({ ...s, value: s.value + x }));
    const m: Model =
      lever === "rate"
        ? model
        : { ...model, assumptions: { ...a, ...(lever === "growth" ? { revenueGrowth: shift(a.revenueGrowth) } : { ebitMargin: shift(a.ebitMargin) }) } };
    const dcf = computeDcf(m, lever === "rate" ? x : rate);
    if (!dcf.ok) return null;
    const terminal = dcf.value[method];
    if (!terminal.ok) return null;
    const bridge = bridgeToEquity(m, terminal.value.enterpriseValue);
    return bridge.ok && bridge.value.perShare.ok ? bridge.value.perShare.value.price : null;
  };

  const [from, to] = lever === "rate" ? RATE_RANGE : [-LIMIT[lever], LIMIT[lever]];
  // Just above the growth rate the value runs to infinity, so start there rather than at an undefined point.
  const start = lever === "rate" && method === "gordon" ? Math.max(from, model.terminal.growth.value + 1e-4) : from;
  const brackets: [number, number][] = [];
  let last: { x: number; gap: number } | null = null;
  for (let i = 0; i <= STEPS; i++) {
    const x = start + ((to - start) * i) / STEPS;
    const v = valueAt(x);
    const point = v === null ? null : { x, gap: v - price };
    if (last && point && last.gap < 0 !== point.gap < 0) brackets.push([last.x, x]);
    last = point;
  }
  if (brackets.length === 0) return err("NO_IMPLIED_VALUE", `No ${lever} in the range searched gives a value of ${price} per share`);
  if (brackets.length > 1) return err("AMBIGUOUS_IMPLIED_VALUE", `More than one ${lever} gives a value of ${price} per share`);

  let [lo, hi] = brackets[0] as [number, number];
  const lowSide = (valueAt(lo) as number) < price;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const v = valueAt(mid);
    if (v === null) return err("NO_IMPLIED_VALUE", `The value per share is undefined close to the implied ${lever}`);
    if (v < price === lowSide) lo = mid;
    else hi = mid;
  }
  const x = (lo + hi) / 2;
  const base = lever === "rate" ? rate : mean(lever === "growth" ? a.revenueGrowth : a.ebitMargin);
  return ok(lever === "rate" ? { lever, base, implied: x, change: x - base } : { lever, base, implied: base + x, change: x });
}
