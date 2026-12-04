import assert from "node:assert/strict";
import { test } from "node:test";
import { mat, vec } from "../src/linalg.js";
import type { Axis, AxisPack } from "../src/axes.js";
import {
  calibrate,
  gramReport,
  normalizePack,
  packHash,
  requireAxis,
  validatePack,
} from "../src/axes.js";
import { orthogonalize } from "../src/orthogonalize.js";
import { isGimbalError } from "../src/errors.js";

function axis(id: string, direction: number[], sigma?: number): Axis {
  return {
    id,
    label: id,
    layer: 20,
    direction: vec(direction),
    ...(sigma === undefined ? {} : { sigma }),
  };
}

function pack(axes: Axis[]): AxisPack {
  return { format: "gimbal-1", id: "test", model: "toy", layer: 20, axes };
}

test("packHash ignores axis order and calibration changes it", () => {
  const one = pack([axis("a", [1, 0]), axis("b", [0, 1])]);
  const reordered = pack([axis("b", [0, 1]), axis("a", [1, 0])]);
  assert.equal(packHash(one), packHash(reordered));
  const calibrated = pack([axis("a", [1, 0], 1.2), axis("b", [0, 1])]);
  assert.notEqual(packHash(one), packHash(calibrated));
});

test("validatePack rejects non-unit directions and duplicate ids", () => {
  assert.throws(() => validatePack(pack([axis("a", [2, 0])])), /not a unit vector/);
  assert.throws(() => validatePack(pack([axis("a", [1, 0]), axis("a", [0, 1])])), /duplicate/);
  assert.throws(() => validatePack(pack([axis("a", [0, 0])])), /zero vector/);
  assert.equal(validatePack(pack([axis("a", [1, 0])])).length, 1);
});

test("requireAxis names the axes it has", () => {
  const subject = pack([axis("a", [1, 0])]);
  assert.equal(requireAxis(subject, "a").id, "a");
  try {
    requireAxis(subject, "missing");
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PACK");
    assert.match(String(error.hint), /a/);
  }
});

test("normalizePack makes directions unit length", () => {
  const normalized = normalizePack(pack([axis("a", [3, 4])]));
  assert.ok(Math.abs(normalized.axes[0]!.direction[0]! - 0.6) < 1e-12);
});

test("calibrate measures sigma from the corpus spread", () => {
  const [calibrated] = calibrate(
    [axis("a", [1, 0])],
    [vec([2, 1]), vec([4, 1])],
  );
  // Projections are 2 and 4; sample standard deviation is sqrt(2).
  assert.ok(Math.abs((calibrated?.sigma ?? 0) - Math.SQRT2) < 1e-12);
  assert.throws(
    () => calibrate([axis("a", [1, 0])], [vec([3, 1]), vec([3, 1])]),
    /zero spread/,
  );
});

test("gramReport detects near-parallel axes and reports kappa", () => {
  const parallel = pack([axis("a", [1, 0]), axis("b", [Math.cos(0.05), Math.sin(0.05)])]);
  const report = gramReport(parallel);
  assert.ok(report.warning !== null);
  assert.ok(report.minAngleDeg < 20);
  assert.ok(report.kappa > 100);

  const orthogonal = pack([axis("a", [1, 0]), axis("b", [0, 1])]);
  const clean = gramReport(orthogonal);
  assert.equal(clean.warning, null);
  assert.ok(Math.abs(clean.kappa - 1) < 1e-9);
});

test("orthogonalize honours locks and reports collateral", () => {
  const subject = pack([axis("lock", [1, 0]), axis("free", [1, 1])]);
  const result = orthogonalize(subject, { order: ["lock", "free"], locks: ["lock"], mode: "gs" });
  const locked = result.pack.axes.find((candidate) => candidate.id === "lock")!;
  const free = result.pack.axes.find((candidate) => candidate.id === "free")!;
  assert.deepEqual(Array.from(locked.direction), [1, 0]);
  assert.ok(Math.abs(free.direction[0]!) < 1e-12);
  const report = result.reports.find((candidate) => candidate.id === "free")!;
  assert.ok(Math.abs(report.collateral - Math.SQRT1_2) < 1e-9);
  assert.ok(result.kappaAfter < result.kappaBefore);
});

test("orthogonalize flags an axis that lies inside the locked span", () => {
  const subject = pack([axis("lock", [1, 0]), axis("redundant", [1, 0.0000001])]);
  const result = orthogonalize(subject, { order: ["lock", "redundant"], locks: ["lock"] });
  assert.deepEqual(result.dropped, ["redundant"]);
  assert.equal(result.pack.axes.length, 1);
});

test("löwdin is order-independent and preserves locks", () => {
  const axes = [axis("a", [1, 0]), axis("b", [1, 1]), axis("c", [0, 2])];
  const first = orthogonalize(pack(axes), { mode: "lowdin", order: ["a", "b", "c"] });
  const second = orthogonalize(pack(axes), { mode: "lowdin", order: ["c", "b", "a"] });
  for (const candidate of first.pack.axes) {
    const other = second.pack.axes.find((entry) => entry.id === candidate.id)!;
    const a = Array.from(candidate.direction);
    const b = Array.from(other.direction).map((value) => Math.abs(value));
    const absolute = a.map((value) => Math.abs(value));
    for (let i = 0; i < a.length; i += 1) {
      assert.ok(Math.abs(absolute[i]! - b[i]!) < 1e-8);
    }
  }
  const locked = orthogonalize(pack(axes), { mode: "lowdin", locks: ["b"] });
  const b = locked.pack.axes.find((entry) => entry.id === "b")!;
  assert.deepEqual(Array.from(b.direction), Array.from(axes[1]!.direction.map((value) => value / Math.SQRT2)));
});

test("löwdin output is orthonormal up to numerical precision", () => {
  const result = orthogonalize(pack([axis("a", [1, 0, 0]), axis("b", [1, 1, 0]), axis("c", [1, 1, 1])]), {
    mode: "lowdin",
  });
  const directions = result.pack.axes.map((entry) => entry.direction);
  for (let i = 0; i < directions.length; i += 1) {
    for (let j = 0; j < directions.length; j += 1) {
      const expected = i === j ? 1 : 0;
      const value = directions[i]!.reduce((sum, entry, k) => sum + entry * directions[j]![k]!, 0);
      assert.ok(Math.abs(value - expected) < 1e-8);
    }
  }
  assert.ok(result.reports.every((report) => report.collateral > 0));
  const matrix = mat([Array.from(directions[0]!)]);
  assert.equal(matrix.length, 1);
});
