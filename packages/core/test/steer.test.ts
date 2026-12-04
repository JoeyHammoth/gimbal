import assert from "node:assert/strict";
import { test } from "node:test";
import { dot, norm, vec } from "../src/linalg.js";
import { applyProgram, projectOut } from "../src/steer.js";
import { budgetOf, enforceBudget } from "../src/budget.js";
import { term, type Program } from "../src/program.js";
import { parseScopeAtom } from "../src/grammar.js";
import { isGimbalError } from "../src/errors.js";
import type { Axis, AxisPack } from "../src/axes.js";

const terse: Axis = { id: "terse", label: "terse", layer: 20, direction: vec([1, 0]), sigma: 1 };
const formal: Axis = { id: "formal", label: "formal", layer: 20, direction: vec([0, 1]), sigma: 2 };
const pack: AxisPack = {
  format: "gimbal-1",
  id: "test",
  model: "toy",
  layer: 20,
  axes: [terse, formal],
};

const position = { index: 0, phase: "decode" as const, role: "assistant" as const };

function program(terms: Program["terms"]): Program {
  return { v: 1, pack: "sha256:test", order: [], locks: [], terms, metric: "euclid" };
}

test("an addition moves by c/8 sigma and nothing else", () => {
  // `term` quantizes to ticks: 0.8σ is 6 ticks, so the applied coefficient is
  // 0.75σ. Quantization is a feature (cache-friendly, reproducible); the
  // report shows the resolved value.
  const result = applyProgram(vec([0, 3]), program([term({ op: "add", axis: "terse", c: 0.8 })]), pack, position);
  assert.ok(Math.abs(result.h[0]! - 0.75) < 1e-12);
  assert.equal(result.h[1], 3);
  assert.equal(result.applied[0]?.sigma, 0.75);
});

test("ablation removes the component and is idempotent", () => {
  const once = projectOut(vec([0.6, 0.8]), vec([1, 0]));
  const twice = projectOut(once, vec([1, 0]));
  assert.ok(Math.abs(once[0]!) < 1e-12);
  assert.deepEqual(Array.from(once), Array.from(twice));
});

test("flip is an involution and preserves the norm", () => {
  const flipped = applyProgram(vec([0.6, 0.8]), program([term({ op: "flip", axis: "terse" })]), pack, position);
  assert.ok(Math.abs(norm(flipped.h) - 1) < 1e-12);
  const twice = applyProgram(flipped.h, program([term({ op: "flip", axis: "terse" })]), pack, position);
  assert.ok(Math.abs(twice.h[0]! - 0.6) < 1e-12);
  assert.ok(Math.abs(twice.h[1]! - 0.8) < 1e-12);
});

test("rotation preserves the norm and adds angles", () => {
  const rotated = applyProgram(
    vec([1, 0]),
    program([term({ op: "rot", a: "terse", b: "formal", angleDeg: 90 })]),
    pack,
    position,
  );
  assert.ok(Math.abs(norm(rotated.h) - 1) < 1e-12);
  assert.ok(Math.abs(rotated.h[0]!) < 1e-12);
  assert.ok(Math.abs(rotated.h[1]! - 1) < 1e-12);
});

test("a clamp keeps the projection inside its bounds", () => {
  const result = applyProgram(
    vec([3, 0]),
    program([term({ op: "clamp", axis: "terse", lo: -0.5, hi: 0.5 })]),
    pack,
    position,
  );
  assert.ok(Math.abs(result.h[0]! - 0.5) < 1e-12);
  assert.equal(result.clamped.length, 1);
});

test("a clamp on an uncalibrated axis refuses rather than guesses", () => {
  const uncalibrated: AxisPack = {
    ...pack,
    axes: [terse, { ...formal, sigma: undefined }],
  };
  try {
    applyProgram(
      vec([0, 3]),
      program([term({ op: "clamp", axis: "formal", lo: -0.5, hi: 0.5 })]),
      uncalibrated,
      position,
    );
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PACK");
  }
});

test("a term fires only where its scope matches", () => {
  const decodeOnly = program([
    term({ op: "add", axis: "terse", c: 0.8, scope: parseScopeAtom("decode") }),
  ]);
  const inDecode = applyProgram(vec([0, 0]), decodeOnly, pack, position);
  assert.ok(Math.abs(inDecode.h[0]! - 0.75) < 1e-12);
  const inPrefill = applyProgram(
    vec([0, 0]),
    decodeOnly,
    pack,
    { ...position, phase: "prefill" },
  );
  assert.equal(inPrefill.h[0], 0);
});

test("the budget sums pushes by the triangle inequality and caps them", () => {
  const programTwo = program([
    term({ op: "add", axis: "terse", c: 0.25 }),
    term({ op: "add", axis: "formal", c: 0.5 }),
  ]);
  const report = budgetOf(programTwo, pack, { meanNorm: 1, maxBudgetFrac: 1 });
  // 0.25σ * 1 + 0.5σ * 2 = 1.25, an upper bound on the combined norm.
  assert.ok(Math.abs(report.worst - 1.25) < 1e-12);
  assert.ok(Math.abs((report.fracUsed ?? 0) - 1.25) < 1e-12);
  assert.equal(report.over, true);
  assert.throws(() => enforceBudget(report), /exceeds cap/);
});

test("clamps do not count against the push budget", () => {
  const clamped = budgetOf(
    program([term({ op: "clamp", axis: "terse", lo: -1, hi: 1 })]),
    pack,
    { meanNorm: 1 },
  );
  assert.equal(clamped.worst, 0);
  assert.equal(clamped.over, false);
});

test("an uncalibrated axis is named, not silently assumed", () => {
  const uncalibrated: AxisPack = { ...pack, axes: [terse, { ...formal, sigma: undefined }] };
  const report = budgetOf(program([term({ op: "add", axis: "formal", c: 1 })]), uncalibrated, {
    meanNorm: 1,
  });
  assert.deepEqual(report.uncalibrated, ["formal"]);
});

test("an unknown axis is a coded error, not a zero vector", () => {
  try {
    applyProgram(vec([0, 0]), program([term({ op: "add", axis: "nope", c: 1 })]), pack, position);
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PACK");
  }
});

test("applying a program never mutates its input", () => {
  const input = vec([0.6, 0.8]);
  applyProgram(input, program([term({ op: "add", axis: "terse", c: 1 })]), pack, position);
  assert.deepEqual(Array.from(input), [0.6, 0.8]);
  assert.ok(Math.abs(dot(input, vec([1, 0])) - 0.6) < 1e-12);
});
