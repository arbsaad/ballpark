import type { Controls, Evaluation, Model } from "@ballpark/engine";
import { fmtMultiple, fmtNumber, fmtPct, fmtPrice } from "../lib/format";

/**
 * Stays in view while scrolling on wide screens. Terminal value share and the
 * implied cross-check are shown here on purpose, so a valuation can never be
 * read without them.
 */
export function KeyFigures({ ev, controls, model }: { ev: Evaluation; controls: Controls; model: Model }) {
  const t = ev.terminal;
  const isGordon = controls.method === "gordon";
  const figures: [string, string][] = [
    ["Value per share", fmtPrice(ev.perShare)],
    [`Enterprise value, ${model.meta.currency} ${model.meta.unit}`, fmtNumber(t.enterpriseValue)],
    ["Equity value", fmtNumber(ev.bridge.equityValue)],
    [ev.rateSource === "wacc" ? "Discount rate, WACC" : "Discount rate, override", fmtPct(ev.rate, 2)],
    ["Terminal value share of EV", fmtPct(t.terminalValueShare, 1)],
    isGordon
      ? ["Implied exit multiple", fmtMultiple(t.impliedExitMultiple)]
      : ["Implied perpetual growth", fmtPct(t.impliedGrowth, 2)],
  ];
  return (
    <div className="keybar" role="region" aria-label="Key figures">
      <dl className="wrap keygrid">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
