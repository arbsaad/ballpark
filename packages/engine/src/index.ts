export { isoDate, sourced, sourcedNumber } from "./schema/sourced";
export type { Sourced } from "./schema/sourced";
export { modelSchema, parseModel, SCHEMA_VERSION } from "./schema/model";
export type { Model, ParseResult, Scenario, ValidationIssue } from "./schema/model";

export { ok, err } from "./errors/result";
export type { Result, EngineError, EngineErrorCode } from "./errors/result";

export { TraceBuilder } from "./trace/trace";
export type { TraceLine } from "./trace/trace";

export { fiscalPosition, fiscalYearEndIn, daysBetween } from "./discounting/fiscal";
export type { FiscalPosition } from "./discounting/fiscal";
export { buildTiming, discountFactor } from "./discounting/discounting";
export type { Timing } from "./discounting/discounting";

export { project } from "./projections/projections";
export type { ProjectionRow } from "./projections/projections";

export { gordonGrowth, exitMultiple, impliedGrowth, midYearUplift } from "./terminal/terminal";
export type { TerminalInputs, TerminalOutcome } from "./terminal/terminal";

export { computeWacc, relever, unlever } from "./wacc/wacc";
export type { WaccResult } from "./wacc/wacc";

export { treasuryStockPrice } from "./bridge/treasury";
export type { OptionInput, OptionTranche, TreasuryResult } from "./bridge/treasury";
export { bridgeToEquity } from "./bridge/bridge";
export type { BridgeResult } from "./bridge/bridge";

export { computeDcf } from "./dcf";
export type { DcfResult, DcfYear } from "./dcf";

export { computeComps, impliedFromComps, summarise, percentile, MULTIPLE_KINDS } from "./comps/comps";
export type {
  CompsResult,
  ImpliedRange,
  ImpliedValuation,
  MultipleKind,
  MultipleStats,
  PeerMultiple,
  PeerRow,
} from "./comps/comps";

export { sensitivityGrid, centredAxis } from "./sensitivity/sensitivity";
export type { SensitivityCell, SensitivityGrid } from "./sensitivity/sensitivity";

export { evaluate, buildGrid, perShareFor } from "./valuation/valuation";
export type { Controls, Evaluation, FootballRow, Grid, GridCell, Method } from "./valuation/valuation";

export { impliedByPrice } from "./reverse/reverse";
export type { Implied, Lever } from "./reverse/reverse";

export { applyScenario, computeScenarios } from "./scenarios/scenarios";
export type { ScenarioOutcome } from "./scenarios/scenarios";

export { readModelText, writeModelText, modelFileName, workbookFileName, MAX_MODEL_BYTES } from "./io/model-io";
export type { LoadResult } from "./io/model-io";

