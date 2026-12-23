import { bridgeToEquity } from "../bridge/bridge";
import { computeDcf } from "../dcf";
import { err, ok, type Result } from "../errors/result";
import type { Model, Scenario } from "../schema/model";
import type { Method } from "../valuation/valuation";

export type ScenarioOutcome = {
  scenario: Scenario;
  result: Result<{ rate: number; enterpriseValue: number; perShare: number }>;
};

/** The model with the same number of points added to every year's growth and margin. */
export function shiftForecast(model: Model, change: { growth?: number; margin?: number }): Model {
  const { growth = 0, margin = 0 } = change;
  const a = model.assumptions;
  return {
    ...model,
    assumptions: {
      ...a,
      revenueGrowth: a.revenueGrowth.map((s) => ({ ...s, value: s.value + growth })),
      ebitMargin: a.ebitMargin.map((s) => ({ ...s, value: s.value + margin })),
    },
  };
}

/** The base model and discount rate with a scenario's changes added. */
export function applyScenario(model: Model, rate: number, s: Scenario): Result<{ model: Model; rate: number }> {
  const exitMultiple = model.terminal.exitMultiple.value + (s.exitMultiple?.value ?? 0);
  if (exitMultiple <= 0) {
    return err("INVALID_SCENARIO", `${s.name} takes the exit multiple to ${exitMultiple.toFixed(1)}x; it must stay above zero`);
  }
  const { scenarios: _, ...base } = shiftForecast(model, { growth: s.revenueGrowth?.value ?? 0, margin: s.ebitMargin?.value ?? 0 });
  return ok({
    model: {
      ...base,
      terminal: {
        growth: { ...model.terminal.growth, value: model.terminal.growth.value + (s.terminalGrowth?.value ?? 0) },
        exitMultiple: { ...model.terminal.exitMultiple, value: exitMultiple },
      },
    },
    rate: rate + (s.discountRate?.value ?? 0),
  });
}

/** Values every scenario in the model. One that cannot be valued carries its error; the others are still returned. */
export function computeScenarios(model: Model, method: Method, rate: number): ScenarioOutcome[] {
  const value = (s: Scenario): ScenarioOutcome["result"] => {
    const applied = applyScenario(model, rate, s);
    if (!applied.ok) return applied;
    const dcf = computeDcf(applied.value.model, applied.value.rate);
    if (!dcf.ok) return dcf;
    const terminal = dcf.value[method];
    if (!terminal.ok) return terminal;
    const { enterpriseValue } = terminal.value;
    const bridge = bridgeToEquity(applied.value.model, enterpriseValue);
    if (!bridge.ok) return bridge;
    const { perShare } = bridge.value;
    return perShare.ok ? ok({ rate: applied.value.rate, enterpriseValue, perShare: perShare.value.price }) : perShare;
  };
  return (model.scenarios ?? []).map((scenario) => ({ scenario, result: value(scenario) }));
}
