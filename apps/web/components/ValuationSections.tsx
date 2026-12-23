import { impliedByPrice, type Lever, type Model } from "@ballpark/engine";
import type { Controls, Evaluation } from "@ballpark/engine";
import { fmtMultiple, fmtNumber, fmtPct, fmtPrice } from "../lib/format";
import { Section } from "./ui";

export function Projections({ ev, model }: { ev: Evaluation; model: Model }) {
  const yrs = ev.dcf.years;
  const first = ev.dcf.fiscal;
  const prevRev = (i: number) => (i === 0 ? null : yrs[i - 1]?.revenue ?? null);
  const stub = first.stubFraction !== 1;
  return (
    <Section
      id="projections"
      title="Projected cash flows"
    >
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>{model.meta.currency} {model.meta.unit}</th>
              {yrs.map((y) => (
                <th key={y.year}>{y.year}E</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Revenue</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.revenue)}</td>
              ))}
            </tr>
            <tr className="sub">
              <td>Growth</td>
              {yrs.map((y, i) => {
                const p = prevRev(i);
                const base = i === 0 ? model.historicals.find((h) => h.year === y.year - 1)?.revenue.value : p;
                return <td key={y.year}>{base ? fmtPct(y.revenue / base - 1) : "—"}</td>;
              })}
            </tr>
            <tr>
              <td>EBITDA</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.ebitda)}</td>
              ))}
            </tr>
            <tr>
              <td>EBIT</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.ebit)}</td>
              ))}
            </tr>
            <tr className="sub">
              <td>Taxes</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(-y.taxes)}</td>
              ))}
            </tr>
            <tr>
              <td>NOPAT</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.nopat)}</td>
              ))}
            </tr>
            <tr className="sub">
              <td>Plus D&amp;A</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.da)}</td>
              ))}
            </tr>
            <tr className="sub">
              <td>Less capex</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(-y.capex)}</td>
              ))}
            </tr>
            <tr className="sub">
              <td>Less change in working capital</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(-y.deltaNwc)}</td>
              ))}
            </tr>
            <tr className="total">
              <td>Unlevered free cash flow</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.ufcf)}</td>
              ))}
            </tr>
            {stub ? (
              <tr className="sub">
                <td>Counted after valuation date ({fmtPct(first.stubFraction, 1)} of year 1)</td>
                {yrs.map((y) => (
                  <td key={y.year}>{fmtNumber(y.cashFlow)}</td>
                ))}
              </tr>
            ) : null}
            <tr className="sub">
              <td>Years from valuation date</td>
              {yrs.map((y) => (
                <td key={y.year}>{y.time.toFixed(2)}</td>
              ))}
            </tr>
            <tr className="sub">
              <td>Discount factor</td>
              {yrs.map((y) => (
                <td key={y.year}>{y.discountFactor.toFixed(4)}</td>
              ))}
            </tr>
            <tr className="total final">
              <td>Present value</td>
              {yrs.map((y) => (
                <td key={y.year}>{fmtNumber(y.presentValue)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="note">
        Sum of present values: {fmtNumber(ev.dcf.pvOfCashFlows)}. Discounting is {ev.dcf.midYearConvention ? "mid-year" : "end-of-year"}.
        Taxes are charged on positive EBIT only; a loss earns no tax credit.
      </p>
    </Section>
  );
}

export function TerminalValue({ ev, controls }: { ev: Evaluation; controls: Controls }) {
  const gordon = controls.method === "gordon" ? ev.terminal : ev.otherTerminal.ok ? ev.otherTerminal.value : null;
  const exit = controls.method === "exit" ? ev.terminal : ev.otherTerminal.ok ? ev.otherTerminal.value : null;
  const otherErr = ev.otherTerminal.ok ? null : ev.otherTerminal.message;
  const cols: { key: string; title: string; t: typeof gordon; selected: boolean }[] = [
    { key: "gordon", title: "Perpetual growth", t: gordon, selected: controls.method === "gordon" },
    { key: "exit", title: "Exit multiple", t: exit, selected: controls.method === "exit" },
  ];
  return (
    <Section
      id="terminal"
      title="Terminal value"
    >
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th />
              {cols.map((c) => (
                <th key={c.key}>
                  {c.title}
                  {c.selected ? <span className="accent"> (in use)</span> : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Terminal value at final year-end</td>
              {cols.map((c) => (
                <td key={c.key}>{c.t ? fmtNumber(c.t.terminalValue) : "—"}</td>
              ))}
            </tr>
            <tr>
              <td>Present value of terminal value</td>
              {cols.map((c) => (
                <td key={c.key}>{c.t ? fmtNumber(c.t.pvTerminalValue) : "—"}</td>
              ))}
            </tr>
            <tr>
              <td>Enterprise value</td>
              {cols.map((c) => (
                <td key={c.key}>{c.t ? fmtNumber(c.t.enterpriseValue) : "—"}</td>
              ))}
            </tr>
            <tr className="total">
              <td>Terminal value share of EV</td>
              {cols.map((c) => (
                <td key={c.key}>{c.t ? fmtPct(c.t.terminalValueShare) : "—"}</td>
              ))}
            </tr>
            <tr>
              <td>Implied exit multiple (TV / final-year EBITDA)</td>
              {cols.map((c) => (
                <td key={c.key}>{c.t ? fmtMultiple(c.t.impliedExitMultiple) : "—"}</td>
              ))}
            </tr>
            <tr>
              <td>Implied perpetual growth</td>
              {cols.map((c) => (
                <td key={c.key}>{c.t ? fmtPct(c.t.impliedGrowth, 2) : "—"}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {otherErr ? <p className="warn">The other method cannot be computed: {otherErr}</p> : null}
      <p className="note">
        Both methods are always computed. Terminal value share is the part of enterprise value that comes from beyond the forecast period. Each method implies a value for the other's input: a growth rate for the exit multiple, and a multiple for the growth rate.
      </p>
    </Section>
  );
}

export function Bridge({ ev, model }: { ev: Evaluation; model: Model }) {
  const b = ev.bridge;
  const sh = b.perShare.ok ? b.perShare.value : null;
  const row = (label: string, v: number, sign: 1 | -1) => (
    <tr className="sub">
      <td>{sign === -1 ? "Less" : "Plus"} {label}</td>
      <td>{fmtNumber(sign * v)}</td>
    </tr>
  );
  return (
    <Section
      id="bridge"
      title="Enterprise value to share price"
    >
      <div className="tablewrap">
        <table>
          <tbody>
            <tr>
              <td>Enterprise value</td>
              <td>{fmtNumber(b.enterpriseValue)}</td>
            </tr>
            {row("debt", b.debt, -1)}
            {row("leases", b.leases, -1)}
            {row("minority interest", b.minorityInterest, -1)}
            {row("preferred stock", b.preferred, -1)}
            {row("cash", b.cash, 1)}
            {row("investments", b.investments, 1)}
            <tr className="total">
              <td>Equity value</td>
              <td>{fmtNumber(b.equityValue)}</td>
            </tr>
            <tr className="sub">
              <td>Basic shares</td>
              <td>{fmtNumber(model.bridge.shares.basic.value, 1)}</td>
            </tr>
            <tr className="sub">
              <td>Plus RSUs</td>
              <td>{fmtNumber(sh?.rsus ?? model.bridge.shares.rsus.value, 1)}</td>
            </tr>
            <tr className="sub">
              <td>Plus net new shares from in-the-money options</td>
              <td>{sh ? fmtNumber(sh.optionNetShares, 2) : "—"}</td>
            </tr>
            <tr>
              <td>Diluted shares</td>
              <td>{sh ? fmtNumber(sh.dilutedShares, 2) : "—"}</td>
            </tr>
            <tr className="total final">
              <td>Value per share</td>
              <td>{fmtPrice(ev.perShare)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {ev.perShareNote ? <p className="warn">{ev.perShareNote}</p> : null}
      <p className="note">Diluted shares by the treasury stock method, solved at the price it produces.</p>
    </Section>
  );
}

const LEVERS: [Lever, string][] = [
  ["growth", "Average revenue growth"],
  ["margin", "Average EBIT margin"],
  ["rate", "Discount rate"],
];

/** Reverse DCF: what one input would have to be for the DCF to equal the market price. */
export function ImpliedByMarket({ ev, controls, model }: { ev: Evaluation; controls: Controls; model: Model }) {
  const market = ev.market;
  if (!market) return null;
  return (
    <Section id="implied" title="What the market price implies">
      <p className="note">
        The DCF equals the market price of {fmtPrice(market.price)} if one of these changes and everything else stays as it is.
      </p>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Input</th>
              <th>Model</th>
              <th>Implied</th>
            </tr>
          </thead>
          <tbody>
            {LEVERS.map(([lever, label]) => {
              const r = impliedByPrice(model, market.price, controls.method, ev.rate, lever);
              return (
                <tr key={lever}>
                  <td>{label}</td>
                  {r.ok ? (
                    <>
                      <td>{fmtPct(r.value.base, 2)}</td>
                      <td>{fmtPct(r.value.implied, 2)}</td>
                    </>
                  ) : (
                    <td colSpan={2}>{r.error.message}</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
