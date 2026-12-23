import type { ReactNode } from "react";
import type { Evaluation, Model } from "@ballpark/engine";
import { fmtDate, fmtGap, fmtPct, fmtPrice } from "../lib/format";

/** Company, headline value and, beside them, the chart passed as children. */
export function Masthead({
  model,
  ev,
  loadedName,
  actions,
  children,
}: {
  model: Model;
  ev: Evaluation | null;
  loadedName: string | null;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const m = model.meta;
  const mk = ev?.market ?? null;
  const w = ev?.waccResult ?? null;
  return (
    <header>
      <div className="topbar">
        <div className="wrap headrow">
          <div className="brand">
            <span className="wordmark">Ballpark</span>
            <span className="tagline">DCF and comparable-company valuation</span>
          </div>
          {actions}
        </div>
      </div>
      <div className="wrap hero">
        <div className="lead">
          <h1>
            {m.name}
            {m.ticker ? <span className="ticker">{m.ticker}</span> : null}
          </h1>
          <div className="meta">
            <span>Valued {fmtDate(m.valuationDate)}</span>
            <span>Fiscal year end {m.fiscalYearEnd}</span>
            <span>{m.currency}, {m.unit}</span>
            {loadedName ? <span>Loaded from {loadedName}</span> : null}
          </div>
          {ev ? (
            <>
              <div className="headline">
                <div className="label">DCF value per share, {m.currency}</div>
                <div className="figure num">{fmtPrice(ev.perShare)}</div>
                {ev.perShare === null ? <div className="label">{ev.perShareNote ?? "Not meaningful"}</div> : null}
              </div>
              {mk ? (
                <dl className="against" title={`${mk.source}, ${mk.asOf}`}>
                  <div>
                    <dt>Market price, {fmtDate(mk.asOf)}</dt>
                    <dd className="num">{fmtPrice(mk.price)}</dd>
                  </div>
                  {mk.gapToPrice !== null ? (
                    <div>
                      <dt>DCF against market</dt>
                      <dd className={`num ${mk.gapToPrice >= 0 ? "pos" : "neg"}`}>{fmtGap(mk.gapToPrice)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              {w ? (
                <p className="note">
                  WACC {fmtPct(w.wacc, 2)} from cost of equity {fmtPct(w.costOfEquity, 2)} (beta {w.leveredBeta.toFixed(2)}) and after-tax cost of debt {fmtPct(w.afterTaxCostOfDebt, 2)} at {fmtPct(w.debtWeight, 0)} debt.
                </p>
              ) : null}
            </>
          ) : null}
        </div>
        {children}
      </div>
    </header>
  );
}
