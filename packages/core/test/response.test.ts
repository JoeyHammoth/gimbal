import assert from "node:assert/strict";
import { test } from "node:test";
import { mat } from "../src/linalg.js";
import {
  closedLoopStep,
  doseResponse,
  estimateResponse,
  matrixScale,
  responseFromMatrix,
  solveTargets,
} from "../src/response.js";
import { isGimbalError } from "../src/errors.js";

function samplesFrom(
  m: readonly ArrayLike<number>[],
  controls: readonly (readonly number[])[],
): { controls: number[]; readouts: number[] }[] {
  return controls.map((control) => ({
    controls: [...control],
    readouts: m.map((row) => {
      let sum = 0;
      for (let j = 0; j < row.length; j += 1) sum += (row[j] ?? 0) * (control[j] ?? 0);
      return sum;
    }),
  }));
}

test("the response matrix is recovered exactly from noiseless data", () => {
  const m = [
    [1, 0.2],
    [0.1, 1],
  ];
  const controls = [
    [1, 0],
    [0, 1],
    [1, 1],
    [2, -1],
  ];
  const response = estimateResponse(samplesFrom(m, controls));
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      assert.ok(Math.abs(response.m[i]![j]! - m[i]![j]!) < 1e-9);
    }
  }
  // Singular values of [[1, 0.2], [0.1, 1]]: ratio 1.3524.
  assert.ok(Math.abs(response.kappa - 1.3524) < 1e-3);
  assert.ok(response.leakage > 0);
  assert.deepEqual(response.deadKnobs, []);
  assert.equal(response.effectiveRank, 2);
});

test("a nearly silent axis is reported as a dead knob", () => {
  const response = estimateResponse(
    samplesFrom(
      [
        [1, 0],
        [0, 0.01],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ),
  );
  assert.deepEqual(response.deadKnobs, [1]);
});

test("a target outside the column space is reported as unreachable", () => {
  const response = estimateResponse(
    samplesFrom(
      [
        [1, 0],
        [0, 0],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ),
  );
  assert.equal(response.effectiveRank, 1);
  assert.equal(response.kappa, Number.POSITIVE_INFINITY);
  const reachable = solveTargets(response, [0.5, 0]);
  assert.equal(reachable.reachable, true);
  const unreachable = solveTargets(response, [0, 1]);
  assert.equal(unreachable.reachable, false);
  assert.ok(Math.abs(unreachable.residual - 1) < 1e-9);
});

test("the decoupler inverts a well-conditioned matrix", () => {
  const response = estimateResponse(
    samplesFrom(
      [
        [2, 0],
        [0, 3],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ),
  );
  const solved = solveTargets(response, [1, 1]);
  assert.ok(Math.abs(solved.controls[0]! - 0.5) < 1e-9);
  assert.ok(Math.abs(solved.controls[1]! - 1 / 3) < 1e-9);
  assert.ok(solved.residual < 1e-9);
});

test("the closed loop approaches the target and clips", () => {
  const m = mat([
    [1, 0],
    [0, 1],
  ]);
  const response = estimateResponse(samplesFrom(m, [[1, 0], [0, 1]]));
  let controls = [0, 0];
  for (let i = 0; i < 12; i += 1) {
    const measured = response.m.map((row) => row.reduce((sum, value, j) => sum + value * controls[j]!, 0));
    const step = closedLoopStep(response, controls, [1, 1], measured, { eta: 0.6 });
    controls = Array.from(step.controls);
  }
  assert.ok(Math.abs(controls[0]! - 1) < 1e-3);
  assert.ok(Math.abs(controls[1]! - 1) < 1e-3);

  const clipped = closedLoopStep(response, [0, 0], [10, 10], [0, 0], { eta: 1, clip: 2 });
  assert.ok(clipped.controls[0]! <= 2);
});

test("dose–response finds the saturation point and the fluency cliff", () => {
  const report = doseResponse([
    { strength: 0, realization: 0, fluency: 1 },
    { strength: 0.5, realization: 0.5, fluency: 0.95 },
    { strength: 1, realization: 0.8, fluency: 0.9 },
    { strength: 1.5, realization: 0.78, fluency: 0.4 },
    { strength: 2, realization: 0.7, fluency: 0.1 },
  ]);
  assert.equal(report.saturation, 1);
  assert.equal(report.fluencyCliff, 1.5);
  // Realization gains early, peaks at 1.0, then decays: strongly but not
  // perfectly monotone. The metric must show the decay rather than hide it.
  assert.ok(report.monotonicity > 0.5 && report.monotonicity < 1);
});

test("an empty response estimate is refused", () => {
  try {
    estimateResponse([]);
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_RESPONSE");
  }
  assert.throws(() => estimateResponse([{ controls: [1], readouts: [1, 2] }]), /one control/);
});

test("a response matrix report rebuilds the same summary from M alone", () => {
  const m = [
    [1, 0.2],
    [0.1, 1],
  ];
  const response = estimateResponse(
    samplesFrom(m, [
      [1, 0],
      [0, 1],
      [1, 1],
    ]),
  );
  const rebuilt = responseFromMatrix(response.m.map((row) => Array.from(row)));
  assert.ok(Math.abs(rebuilt.kappa - response.kappa) < 1e-12);
  assert.ok(Math.abs(rebuilt.leakage - response.leakage) < 1e-12);
  assert.deepEqual(rebuilt.deadKnobs, response.deadKnobs);
  assert.deepEqual(rebuilt.unreachableTargets, response.unreachableTargets);
  assert.equal(rebuilt.effectiveRank, response.effectiveRank);

  // The summary is recomputed from the numbers: a dead knob in M is a dead knob
  // in the report, whatever a pasted label says.
  const dead = responseFromMatrix([
    [1, 0],
    [0, 0.01],
  ]);
  assert.deepEqual(dead.deadKnobs, [1]);
});

test("a matrix report that is not square or not finite is refused", () => {
  for (const bad of [[[1, 0]], [[1, Number.NaN]], [[1], [0, 1]]]) {
    try {
      responseFromMatrix(bad);
      assert.fail("expected a coded error");
    } catch (error) {
      assert.ok(isGimbalError(error));
      assert.equal(error.code, "GIMBAL_E_RESPONSE");
    }
  }
});

test("matrixScale is the median diagonal effect", () => {
  const response = estimateResponse(
    samplesFrom(
      [
        [1, 0],
        [0, 4],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ),
  );
  assert.equal(matrixScale(response), 2.5);
});
