import assert from "node:assert/strict";
import { test } from "node:test";
import { packHash, type AxisPack } from "../src/axes.js";
import { evaluateMetrics, requireMetric } from "../src/metrics.js";
import { emptyProgram, programId } from "../src/program.js";
import { diffRunRecords, planReplay } from "../src/replay.js";
import { parseRunRecordJson, type RunRecord } from "../src/run.js";
import { sha256Hex } from "../src/sha256.js";

const pack: AxisPack = {
  format: "gimbal-1",
  id: "test/synthetic",
  model: "toy (synthetic)",
  layer: 1,
  license: "Apache-2.0 (synthetic data)",
  axes: [],
};
const program = emptyProgram(packHash(pack));
const prompt = "Review this diff.";

function record(overrides: Record<string, unknown> = {}): RunRecord {
  return parseRunRecordJson({
    runId: "synthetic/run-1",
    ts: "2026-12-05T00:00:00Z",
    programId: programId(program),
    packHash: packHash(pack),
    backend: { kind: "prompt", model: "toy (synthetic)", revision: "synthetic" },
    seed: 17,
    prompt_hash: `sha256:${sha256Hex(prompt)}`,
    params: { temperature: 0.2 },
    output: "One issue.",
    tokens: { prompt: 10, completion: 5 },
    timings: { ttft_ms: 100, tps: 40 },
    readouts: [0.5, 0.25],
    budget: { used: 0.4, cap: 1 },
    verifier: [{ id: "tests", verdict: "pass" }],
    clamps_fired: [],
    client: { version: "0.1.0" },
    ...overrides,
  });
}

test("the registry evaluates pure record values", () => {
  const values = evaluateMetrics(record());
  assert.deepEqual(
    values.map((entry) => entry.name),
    ["timings.tps", "timings.ttft_ms", "tokens.completion", "tokens.prompt", "readouts.mean"],
  );
  const mean = values.find((entry) => entry.name === "readouts.mean");
  assert.equal(mean?.value, 0.375);
});

test("an unknown metric is a coded scope error", () => {
  assert.throws(
    () => requireMetric("does.not.exist"),
    (error: unknown) =>
      typeof error === "object" && error !== null && (error as { code?: string }).code === "GIMBAL_E_SCOPE",
  );
});

test("a record diffed against itself has zero deltas", () => {
  const diff = diffRunRecords(record(), record());
  assert.equal(diff.sameProgram, true);
  assert.equal(diff.outputChanged, false);
  assert.deepEqual(diff.tokenDelta, { prompt: 0, completion: 0 });
  assert.deepEqual(diff.readoutDelta, [0, 0]);
  assert.equal(diff.verifierChanges.length, 0);
  assert.ok(diff.metrics.every((metric) => metric.delta === 0));
});

test("a diff reports token, readout, verifier and clamp changes", () => {
  const right = record({
    runId: "synthetic/run-2",
    tokens: { prompt: 12, completion: 8 },
    readouts: [0.5, 0.5],
    verifier: [{ id: "tests", verdict: "fail" }],
    clamps_fired: ["terse"],
  });
  const diff = diffRunRecords(record(), right);
  assert.deepEqual(diff.tokenDelta, { prompt: 2, completion: 3 });
  assert.deepEqual(diff.readoutDelta, [0, 0.25]);
  assert.deepEqual(diff.verifierChanges, [{ id: "tests", left: "pass", right: "fail" }]);
  assert.deepEqual(diff.clampsAdded, ["terse"]);
});

test("a readout length mismatch is reported instead of filled", () => {
  const diff = diffRunRecords(record(), record({ readouts: [0.5] }));
  assert.equal(diff.readoutDelta, null);
  assert.deepEqual(diff.readoutLengths, { left: 2, right: 1 });
});

test("a replay plan verifies a matching prompt and is stable", () => {
  const first = planReplay(record(), program, pack, prompt);
  const second = planReplay(record(), program, pack, prompt);
  assert.equal(first.ok, true);
  assert.equal(first.promptVerified, true);
  assert.equal(first.replayId, second.replayId);
  assert.equal(first.programJson, second.programJson);
});

test("a wrong prompt fails the replay plan", () => {
  const plan = planReplay(record(), program, pack, "A different prompt.");
  assert.equal(plan.ok, false);
  assert.equal(plan.promptVerified, false);
  assert.match(plan.problems.join("\n"), /does not hash/);
});

test("replay without a prompt says it was not verified but still checks artifacts", () => {
  const plan = planReplay(record(), program, pack);
  assert.equal(plan.ok, true);
  assert.equal(plan.promptVerified, false);
});
