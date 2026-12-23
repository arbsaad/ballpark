"use client";
import type { Model } from "@ballpark/engine";
import { userEdited } from "../lib/edit";
import type { Controls, Method } from "@ballpark/engine";
import { fmtPct } from "../lib/format";
import { Field, NumInput, Segmented, provText } from "./ui";

type Props = {
  model: Model;
  controls: Controls;
  waccValue: number | null;
  onControls: (c: Controls) => void;
  onModel: (change: (draft: Model) => void) => void;
  firstYear: number;
};

const today = () => new Date().toISOString().slice(0, 10);

export function Assumptions({ model, controls, waccValue, onControls, onModel, firstYear }: Props) {
  const a = model.assumptions;
  const w = model.wacc;
  const set =
    (pick: (d: Model) => { source: string; asOf: string; value: number; note?: string | undefined }) => (v: number) =>
      onModel((d) => userEdited(pick(d), v, today()));

  return (
    <aside className="side panel" aria-label="Assumptions">
      <h2>Assumptions</h2>

      <div className="group">
        <div className="gt">Method</div>
        <Segmented<Method>
          label="Terminal value method"
          value={controls.method}
          onChange={(method) => onControls({ ...controls, method })}
          options={[
            { value: "gordon", label: "Perpetual growth" },
            { value: "exit", label: "Exit multiple" },
          ]}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={model.settings.midYearConvention}
            onChange={(e) => onModel((d) => void (d.settings.midYearConvention = e.target.checked))}
          />
          Mid-year discounting
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={controls.rateOverride === null}
            onChange={(e) =>
              onControls({ ...controls, rateOverride: e.target.checked ? null : (waccValue ?? 0.09) })
            }
          />
          Discount at WACC{waccValue !== null ? ` (${fmtPct(waccValue, 2)})` : ""}
        </label>
        {controls.rateOverride !== null ? (
          <Field label="Discount rate (override)" prov="Entered in the interface">
            <NumInput
              label="Discount rate override, percent"
              percent
              value={controls.rateOverride}
              onCommit={(v) => onControls({ ...controls, rateOverride: v })}
            />
          </Field>
        ) : null}
      </div>

      <div className="group">
        <div className="gt">Terminal value</div>
        <Field label="Perpetual growth, %" prov={provText(model.terminal.growth)}>
          <NumInput label="Perpetual growth, percent" percent value={model.terminal.growth.value} onCommit={set((d) => d.terminal.growth)} />
        </Field>
        <Field label="Exit multiple, EV/EBITDA" prov={provText(model.terminal.exitMultiple)}>
          <NumInput label="Exit multiple" digits={1} value={model.terminal.exitMultiple.value} onCommit={set((d) => d.terminal.exitMultiple)} />
        </Field>
      </div>

      <div className="group">
        <div className="gt">Operating forecast</div>
        <div className="tablewrap">
          <table className="yeartable">
            <thead>
              <tr>
                <th className="left">FY</th>
                <th>Growth %</th>
                <th>EBIT margin %</th>
              </tr>
            </thead>
            <tbody>
              {a.revenueGrowth.map((g, i) => {
                const m = a.ebitMargin[i];
                return (
                  <tr key={i}>
                    <td className="left">{firstYear + i}</td>
                    <td>
                      <NumInput label={`Revenue growth ${firstYear + i}, percent`} percent digits={1} value={g.value} onCommit={set((d) => d.assumptions.revenueGrowth[i]!)} />
                    </td>
                    <td>
                      {m ? (
                        <NumInput label={`EBIT margin ${firstYear + i}, percent`} percent digits={1} value={m.value} onCommit={set((d) => d.assumptions.ebitMargin[i]!)} />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="note">Source of the yearly figures: {a.revenueGrowth[0] ? provText(a.revenueGrowth[0]).replace(/\.$/, "") : "n/a"}. Each edit stamps its own source and date.</p>
        <Field label="D&A, % of revenue" prov={provText(a.daPctRevenue)}>
          <NumInput label="D&A percent of revenue" percent value={a.daPctRevenue.value} onCommit={set((d) => d.assumptions.daPctRevenue)} />
        </Field>
        <Field label="Capex, % of revenue" prov={provText(a.capexPctRevenue)}>
          <NumInput label="Capex percent of revenue" percent value={a.capexPctRevenue.value} onCommit={set((d) => d.assumptions.capexPctRevenue)} />
        </Field>
        <Field label="NWC, % of revenue change" prov={provText(a.nwcPctIncrementalRevenue)}>
          <NumInput label="Working capital percent of revenue change" percent value={a.nwcPctIncrementalRevenue.value} onCommit={set((d) => d.assumptions.nwcPctIncrementalRevenue)} />
        </Field>
        <Field label="Tax rate, %" prov={provText(a.taxRate)}>
          <NumInput label="Tax rate, percent" percent value={a.taxRate.value} onCommit={set((d) => d.assumptions.taxRate)} />
        </Field>
      </div>

      <div className="group">
        <div className="gt">Cost of capital</div>
        <Field label="Risk-free rate, %" prov={provText(w.riskFree)}>
          <NumInput label="Risk-free rate, percent" percent value={w.riskFree.value} onCommit={set((d) => d.wacc.riskFree)} />
        </Field>
        <Field label="Equity risk premium, %" prov={provText(w.equityRiskPremium)}>
          <NumInput label="Equity risk premium, percent" percent value={w.equityRiskPremium.value} onCommit={set((d) => d.wacc.equityRiskPremium)} />
        </Field>
        <Field label={`Beta (${w.beta.kind})`} prov={provText(w.beta.value)}>
          <NumInput label="Beta" value={w.beta.value.value} onCommit={set((d) => d.wacc.beta.value)} />
        </Field>
        <Field label="Pre-tax cost of debt, %" prov={provText(w.preTaxCostOfDebt)}>
          <NumInput label="Pre-tax cost of debt, percent" percent value={w.preTaxCostOfDebt.value} onCommit={set((d) => d.wacc.preTaxCostOfDebt)} />
        </Field>
        <Field label="Target debt / capital, %" prov={provText(w.targetDebtToCapital)}>
          <NumInput label="Target debt to capital, percent" percent digits={1} value={w.targetDebtToCapital.value} onCommit={set((d) => d.wacc.targetDebtToCapital)} />
        </Field>
      </div>

      <div className="group">
        <div className="gt">Balance sheet</div>
        {(
          [
            ["Debt", "debt"],
            ["Leases", "leases"],
            ["Minority interest", "minorityInterest"],
            ["Preferred stock", "preferred"],
            ["Cash", "cash"],
            ["Investments", "investments"],
          ] as const
        ).map(([label, key]) => (
          <Field key={key} label={label} prov={provText(model.bridge[key])}>
            <NumInput label={label} digits={0} value={model.bridge[key].value} onCommit={set((d) => d.bridge[key])} />
          </Field>
        ))}
        <Field label="Basic shares" prov={provText(model.bridge.shares.basic)}>
          <NumInput label="Basic shares" digits={1} value={model.bridge.shares.basic.value} onCommit={set((d) => d.bridge.shares.basic)} />
        </Field>
      </div>
    </aside>
  );
}
