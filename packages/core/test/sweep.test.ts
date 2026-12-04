import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSweep, sweepReport } from "../src/sweep.js";
import { isGimbalError } from "../src/errors.js";

const points = [
  { strength: 0.5, realization: 0.4, fluency: 0.95 },
  { strength: 1.0, realization: 0.7, fluency: 0.9 },
  { strength: 1.5, realization: 0.6, fluency: 0.6 },
];

test("the Pareto front keeps points no other point beats on both axes", () => {
  const report = sweepReport(points);
  // 0.5 and 1.0 trade realization against fluency, so neither dominates;
  // 1.5 loses on both and is the only dominated point.
  assert.deepEqual(
    report.front.map((point) => point.strength),
    [0.5, 1.0],
  );
  assert.deepEqual(
    report.dominated.map((point) => point.strength),
    [1.5],
  );
  // The front is ordered by strength, like every other sweep output.
  assert.deepEqual(
    report.points.map((point) => point.strength),
    [0.5, 1.0, 1.5],
  );
});

test("a tie is not dominance, so identical points both stay", () => {
  const report = sweepReport([
    { strength: 0.5, realization: 0.5, fluency: 0.8 },
    { strength: 1.0, realization: 0.5, fluency: 0.8 },
  ]);
  assert.equal(report.front.length, 2);
  assert.equal(report.dominated.length, 0);
});

test("a point that only trades fluency for realization stays on the front", () => {
  const report = sweepReport([
    { strength: 0.5, realization: 0.5, fluency: 1.0 },
    { strength: 1.0, realization: 0.8, fluency: 0.6 },
  ]);
  assert.equal(report.front.length, 2);
});

test("saturation and the fluency cliff come from the measured points", () => {
  const report = sweepReport(
    [
      { strength: 0.0, realization: 0.1, fluency: 1.0 },
      { strength: 1.0, realization: 0.9, fluency: 0.8 },
      { strength: 2.0, realization: 0.8, fluency: 0.4 },
    ],
    { cliffFraction: 0.5 },
  );
  assert.equal(report.saturation, 1.0);
  assert.equal(report.fluencyCliff, 2.0);
  // One late dip in realization halves the rank correlation; it is not zero.
  assert.ok(report.monotonicity >= 0.5 && report.monotonicity <= 1);
});

test("a perfectly monotone sweep has monotonicity 1", () => {
  const report = sweepReport([
    { strength: 0.0, realization: 0.1, fluency: 1.0 },
    { strength: 1.0, realization: 0.5, fluency: 0.9 },
    { strength: 2.0, realization: 0.9, fluency: 0.8 },
  ]);
  assert.equal(report.monotonicity, 1);
});

test("the formatted strip names the front and says no model ran", () => {
  const text = formatSweep(sweepReport(points));
  assert.match(text, /^strength\s+realization\s+fluency\s+pareto$/m);
  assert.match(text, /front\s+2 of 3 points/);
  assert.match(text, /no model was run/);
  assert.equal(text.match(/dominated/g)?.length, 1);
});

test("a sweep with no points is refused", () => {
  assert.throws(() => sweepReport([]), (error: unknown) => {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_RESPONSE");
    return true;
  });
});

test("a non-finite measurement is refused rather than plotted", () => {
  assert.throws(
    () => sweepReport([{ strength: 1, realization: Number.NaN, fluency: 1 }]),
    /realization must be a finite number/,
  );
});
