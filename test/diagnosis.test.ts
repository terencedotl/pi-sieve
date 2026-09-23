import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadDiagnosis, runDiagnosis, type DiagnosisJudge } from "../src/diagnosis.ts";
import type { ObservationBatch } from "../src/inspection.ts";

const batch: ObservationBatch = { objective: "The current worker repeats permanent failures.", observations: [{ id: "a", text: "Confirmed repeated sends." }, { id: "b", text: "Dispatch identities are missing." }] };
const judge: DiagnosisJudge = async input => ({ available: true, reason: "none", mode: "evidence", objective: input.objective, observations: [],
  judgments: input.observations.map(item => ({ id: item.id, label: item.text.includes("missing") ? "insufficient" : "supports", confidence: 0.9 })),
  evaluated: input.observations.length, elapsedMs: 1, model: "fixture", inputTokens: 10, outputTokens: 5 });

test("diagnosis follows only unresolved IDs and keeps completed work on service failure", async () => {
  const reads: (readonly string[] | undefined)[] = [];
  const read = async (round: number, pending: readonly string[] | undefined) => {
    reads.push(pending);
    return round ? { ...batch, observations: [{ id: "b", text: "Confirmed repeated sends in authoritative followup." }] } : batch;
  };
  const result = await runDiagnosis(read, judge);
  assert.equal(result.status, "completed");
  assert.deepEqual(reads, [undefined, ["b"]]);
  assert.deepEqual(result.resolved.map(item => item.id), ["a", "b"]);
  assert.equal(result.rounds, 2);
  const failure = await runDiagnosis(read, async (input, signal) => input.observations.length === 2 ? judge(input, signal) : { ...await judge(input), available: false, reason: "timeout", judgments: [] });
  assert.equal(failure.status, "needs_attention");
  assert.equal(failure.reason, "timeout");
  assert.deepEqual(failure.resolved.map(item => item.id), ["a"]);
  assert.deepEqual(failure.pending.map(item => item.id), ["b"]);
});

test("bounded rounds, objective scope, response IDs, and cancellation fail closed", async () => {
  const unknown = { ...batch, observations: [batch.observations[1]] };
  const exhausted = await runDiagnosis(async () => unknown, judge);
  assert.equal(exhausted.rounds, 3);
  assert.equal(exhausted.reason, "needs_evidence");
  const changed = await runDiagnosis(async round => ({ ...unknown, objective: round ? "Another system" : batch.objective }), judge);
  assert.equal(changed.reason, "invalid_input");
  assert.equal(changed.rounds, 1);
  const invented = await runDiagnosis(async () => batch, async input => ({ ...await judge(input), judgments: [{ id: "invented", label: "supports", confidence: 1 }] }));
  assert.equal(invented.reason, "invalid_response");
  assert.deepEqual(invented.resolved, []);
  const controller = new AbortController();
  const cancelled = await runDiagnosis(async () => batch, async input => { controller.abort(); return judge(input); }, controller.signal);
  assert.equal(cancelled.status, "cancelled");
  assert.deepEqual(cancelled.pending, []);
  assert.deepEqual(cancelled.resolved, []);
});

test("approved plans read bounded sources, filter irrelevant IDs, and reject invalid plans", async t => {
  const cwd = await mkdtemp(join(tmpdir(), "sieve-diagnosis-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const dir of ["diagnostics", "observations"]) await mkdir(join(cwd, ".pi/sieve", dir), { recursive: true });
  const path = join(cwd, ".pi/sieve/diagnostics/queue.json");
  await writeFile(path, JSON.stringify({ initial: "initial", followups: ["trace"] }));
  await writeFile(join(cwd, ".pi/sieve/observations/initial.json"), JSON.stringify(batch));
  await writeFile(join(cwd, ".pi/sieve/observations/trace.json"), JSON.stringify({ ...batch, observations: batch.observations.map(item => ({ ...item, text: "Confirmed repeated sends." })) }));
  const read = await loadDiagnosis(cwd, "queue");
  assert(read);
  assert.equal((await runDiagnosis(read, judge)).status, "completed");
  assert.deepEqual((await read(1, ["b"]))?.observations.map(item => item.id), ["b"]);
  for (const plan of [{ initial: "../outside", followups: [] }, { initial: "initial", followups: ["initial"] }, { initial: "initial", followups: [], command: "arbitrary" }]) {
    await writeFile(path, JSON.stringify(plan));
    assert.equal(await loadDiagnosis(cwd, "queue"), undefined);
  }
});
