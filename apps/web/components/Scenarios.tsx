import type { Evaluation, Model, Scenario } from "@ballpark/engine";
import { fmtGap, fmtPrice } from "../lib/format";
import { Section, provText } from "./ui";

const points = (v: number) => `${fmtGap(v, 2).replace("%", "")} pt`;
const turns = (v: number) => `${v < 0 ? "\u2212" : "+"}${Math.abs(v).toFixed(1)}x`;

const CHANGES: [Exclude<keyof Scenario, "name">, string, (v: number) => string][] = [
  ["revenueGrowth", "Revenue growth, every year", points],
  ["ebitMargin", "EBIT margin, every year", points],
  ["discountRate", "Discount rate", points],
  ["terminalGrowth", "Perpetual growth", points],
  ["exitMultiple", "Exit multiple", turns],
];

/** Each scenario as its changes from the base model and the value they lead to. */
export function Scenarios({ ev, model }: { ev: Evaluation; model: Model }) {
  if (ev.scenarios.length === 0) return null;
  const market = ev.market?.price ?? null;
  const failed = ev.scenarios.flatMap(({ scenario, result }) => (result.ok ? [] : [`${scenario.name}: ${result.error.message}`]));
  const prices = [ev.perShare, ...ev.scenarios.map((s) => (s.result.ok ? s.result.value.perShare : null))];
  return (
    <Section id="scenarios" title="Scenarios">
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Change from the base model</th>
              <th>Base</th>
              {ev.scenarios.map(({ scenario }) => <th key={scenario.name}>{scenario.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {CHANGES.filter(([key]) => ev.scenarios.some((s) => s.scenario[key])).map(([key, label, show]) => (
              <tr key={key} className="sub">
                <td>{label}</td>
                <td>—</td>
                {ev.scenarios.map(({ scenario }) => {
                  const change = scenario[key];
                  return <td key={scenario.name}>{change ? show(change.value) : "—"}</td>;
                })}
              </tr>
            ))}
            <tr className="total final">
              <td>Value per share, {model.meta.currency}</td>
              {prices.map((p, i) => <td key={i}>{fmtPrice(p)}</td>)}
            </tr>
            {market !== null ? (
              <tr className="sub">
                <td>Against market price</td>
                {prices.map((p, i) => <td key={i}>{fmtGap(p === null ? null : p / market - 1)}</td>)}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {failed.map((f) => <p key={f} className="warn">{f}</p>)}
      {ev.scenarios.map(({ scenario }) => (
        <p key={scenario.name} className="note">
          {scenario.name}. {CHANGES.flatMap(([key, label]) => (scenario[key] ? [`${label}: ${provText(scenario[key]).replace(/\.$/, "")}`] : [])).join("; ")}.
        </p>
      ))}
      <p className="note">
        Each scenario is a full valuation with these changes added to the base model, so editing a base input moves every column. The exit multiple only matters when that method is in use.
      </p>
    </Section>
  );
}
