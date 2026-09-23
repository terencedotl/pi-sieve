import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { INSPECTION_CRITERIA, loadApprovedJson, loadObservations, validBatch, type InspectionResult, type ObservationBatch } from "./inspection.ts";

export const DIAGNOSE_TOOL = "sieve_diagnose";
const Source = Type.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$" });
export const DiagnosisParameters = Type.Object({ source: Source }, { additionalProperties: false });
export const DiagnosisPlan = Type.Object({ initial: Source, followups: Type.Array(Source, { maxItems: 2, uniqueItems: true }) }, { additionalProperties: false });
export type DiagnosisPlan = Static<typeof DiagnosisPlan>;
export type EvidenceLabel = keyof typeof INSPECTION_CRITERIA.evidence;
export type DiagnosisJudgment = { id: string; label: EvidenceLabel; confidence: number | null };
type DiagnosisEvaluation = Omit<InspectionResult, "judgments"> & { judgments: (Omit<InspectionResult["judgments"][number], "confidence"> & { confidence: number | null })[] };
export type DiagnosisJudge = (batch: ObservationBatch, signal?: AbortSignal) => Promise<DiagnosisEvaluation>;
export type DiagnosisReader = (round: number, pending: readonly string[] | undefined, signal?: AbortSignal) => Promise<ObservationBatch | undefined>;
export interface DiagnosisResult {
  status: "completed" | "needs_attention" | "cancelled";
  reason: InspectionResult["reason"] | "needs_evidence";
  objective: string;
  resolved: DiagnosisJudgment[];
  pending: ObservationBatch["observations"];
  rounds: number;
  calls: Pick<InspectionResult, "reason" | "elapsedMs" | "model" | "inputTokens" | "outputTokens">[];
}

export async function loadDiagnosis(cwd: string, source: string): Promise<DiagnosisReader | undefined> {
  const plan = await loadApprovedJson(cwd, "diagnostics", source);
  if (!Value.Check(DiagnosisPlan, plan) || plan.followups.includes(plan.initial)) return undefined;
  const sources = [plan.initial, ...plan.followups];
  return async (round, pending, signal) => {
    signal?.throwIfAborted();
    if (!sources[round]) return undefined;
    const batch = await loadObservations(cwd, sources[round]);
    signal?.throwIfAborted();
    return batch && { ...batch, observations: pending ? batch.observations.filter(item => pending.includes(item.id)) : batch.observations };
  };
}

// Only approved evidence reads are automated. No arbitrary commands or mutation callbacks.
export async function runDiagnosis(read: DiagnosisReader, judge: DiagnosisJudge, signal?: AbortSignal): Promise<DiagnosisResult> {
  const result: DiagnosisResult = { status: "needs_attention", reason: "needs_evidence", objective: "", resolved: [], pending: [], rounds: 0, calls: [] };
  try {
    for (let round = 0; round < 3; round++) {
      signal?.throwIfAborted();
      const batch = await read(round, round ? result.pending.map(item => item.id) : undefined, signal);
      signal?.throwIfAborted();
      if (!batch) { if (!round) result.reason = "invalid_input"; break; }
      if (!validBatch(batch) || (round && (batch.objective !== result.objective || batch.observations.some(item => !result.pending.some(prior => prior.id === item.id))))) {
        result.reason = "invalid_input"; break;
      }
      result.objective = batch.objective;
      if (!round) result.pending = batch.observations;
      else result.pending = result.pending.map(item => batch.observations.find(next => next.id === item.id) ?? item);
      const evaluated = await judge(batch, signal);
      signal?.throwIfAborted();
      result.rounds++;
      result.calls.push({ reason: evaluated.reason, elapsedMs: evaluated.elapsedMs, model: evaluated.model, inputTokens: evaluated.inputTokens, outputTokens: evaluated.outputTokens });
      if (!evaluated.available) { result.reason = evaluated.reason; break; }
      const judgments = evaluated.judgments;
      if (evaluated.mode !== "evidence" || judgments.length !== batch.observations.length || new Set(judgments.map(item => item.id)).size !== judgments.length ||
        judgments.some(item => !batch.observations.some(observation => observation.id === item.id) || !Object.hasOwn(INSPECTION_CRITERIA.evidence, item.label) ||
          (item.confidence !== null && (!Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1)))) {
        result.reason = "invalid_response"; break;
      }
      for (const item of judgments) if (item.label !== "insufficient") {
        result.resolved.push({ ...item, label: item.label as EvidenceLabel });
        result.pending = result.pending.filter(pending => pending.id !== item.id);
      }
      if (!result.pending.length) { result.status = "completed"; result.reason = "none"; break; }
    }
  } catch {
    result.reason = signal?.aborted ? "cancelled" : "service_error";
  }
  // A cancelled call must not publish obsolete evidence into another task.
  if (signal?.aborted || result.reason === "cancelled") return { ...result, status: "cancelled", reason: "cancelled", objective: "", resolved: [], pending: [] };
  return result;
}

export function diagnosisContent(result: DiagnosisResult) {
  return { status: result.status, reason: result.reason, objective: result.objective, resolved: result.resolved, pending: result.pending, rounds: result.rounds };
}
