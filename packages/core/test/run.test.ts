import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRunRecord, parseRunRecordJson, runRecordToJson, verifyRunRecord } from "../src/run.js";
import { isGimbalError } from "../src/errors.js";
import { packHash, type AxisPack } from "../src/axes.js";
import { emptyProgram, programId } from "../src/program.js";

const valid = {
  runId: "synthetic/run-1",
  ts: "2026-12-05T00:00:00Z",
  programId: "a".repeat(64),
  packHash: "b".repeat(64),
  backend: { kind: "prompt", model: "toy-review-2b (synthetic)", revision: "synthetic" },
  seed: 17,
  prompt_hash: "sha256:0123456789abcdef",
  params: { temperature: 0.2, top_p: 0.95 },
  output: "One issue: the slice drops the last item.\nFix it with start + size.",
  tokens: { prompt: 148, completion: 36 },
  timings: { ttft_ms: 210, tps: 42.5 },
  readouts: [0.81, 0.77, 0.64],
  residuals: [0.05, 0.02, 0.11],
  budget: { used: 0.42, cap: 1.0 },
  verifier: [{ id: "tests", verdict: "pass", evidence: ["pnpm test"] }],
  clamps_fired: ["terse"],
  client: { version: "0.1.0" },
};

function withField(key: string, value: unknown): Record<string, unknown> {
  return { ...valid, [key]: value };
}

function refusal(value: unknown): Error {
  try {
    parseRunRecordJson(value);
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PARSE");
    return error as Error;
  }
  assert.fail("expected a coded error");
}

test("a complete record parses and formats", () => {
  const record = parseRunRecordJson(valid);
  assert.equal(record.runId, "synthetic/run-1");
  assert.equal(record.timings.ttftMs, 210);
  assert.equal(record.clampsFired?.[0], "terse");
  const text = formatRunRecord(record);
  assert.match(text, /backend     prompt/);
  assert.match(text, /verifier    tests:pass/);
  assert.match(text, /clamps      terse/);
});

test("the wire form round-trips through parse", () => {
  const record = parseRunRecordJson(valid);
  const wire = runRecordToJson(record);
  assert.equal(wire["prompt_hash"], valid.prompt_hash);
  assert.deepEqual(wire["timings"], { ttft_ms: 210, tps: 42.5 });
  assert.deepEqual(parseRunRecordJson(wire), record);
});

test("optional fields stay absent instead of becoming null", () => {
  const lean = { ...valid } as Record<string, unknown>;
  delete lean["residuals"];
  delete lean["budget"];
  delete lean["verifier"];
  delete lean["clamps_fired"];
  const wire = runRecordToJson(parseRunRecordJson(lean));
  for (const key of ["residuals", "budget", "verifier", "clamps_fired"]) {
    assert.equal(key in wire, false);
  }
});

test("an unknown backend is refused", () => {
  refusal(withField("backend", { kind: "magic", model: "m", revision: "r" }));
});

test("a negative token count is refused", () => {
  refusal(withField("tokens", { prompt: -1, completion: 2 }));
});

test("a budget above its cap is refused", () => {
  refusal(withField("budget", { used: 2, cap: 1 }));
});

test("an unknown verifier verdict is refused", () => {
  refusal(withField("verifier", [{ id: "tests", verdict: "maybe" }]));
});

test("a program id that is not a sha256 is refused", () => {
  refusal(withField("programId", "not-a-hash"));
});

test("a non-date timestamp is refused", () => {
  refusal(withField("ts", "yesterday"));
});

test("a nested parameter is refused", () => {
  refusal(withField("params", { temperature: 0.2, nested: { top_p: 0.9 } }));
});

test("an empty output is refused rather than shown as a result", () => {
  refusal(withField("output", ""));
});

const pack: AxisPack = {
  format: "gimbal-1",
  id: "test/synthetic",
  model: "toy (synthetic)",
  layer: 1,
  license: "Apache-2.0 (synthetic data)",
  axes: [],
};
const program = emptyProgram(packHash(pack));

function boundRecord(): ReturnType<typeof parseRunRecordJson> {
  return parseRunRecordJson({ ...valid, programId: programId(program), packHash: packHash(pack) });
}

test("a record verifies against its program and pack", () => {
  const report = verifyRunRecord(boundRecord(), program, pack);
  assert.equal(report.ok, true);
  assert.equal(report.programId.matches, true);
  assert.equal(report.packHash.matches, true);
  assert.equal(report.programPack.matches, true);
  assert.deepEqual(report.problems, []);
});

test("an edited program id is caught", () => {
  const record = { ...boundRecord(), programId: "0".repeat(64) };
  const report = verifyRunRecord(record, program, pack);
  assert.equal(report.ok, false);
  assert.equal(report.programId.matches, false);
  assert.match(report.problems[0] ?? "", /does not match the program/);
});

test("a record paired with a different pack is caught twice", () => {
  const otherPack: AxisPack = { ...pack, model: "toy (synthetic, other)" };
  const report = verifyRunRecord(boundRecord(), program, otherPack);
  assert.equal(report.ok, false);
  assert.equal(report.packHash.matches, false);
  assert.equal(report.programPack.matches, false);
  assert.equal(report.problems.length, 2);
});
