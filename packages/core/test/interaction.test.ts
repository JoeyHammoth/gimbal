import assert from "node:assert/strict";
import { test } from "node:test";
import { packHash, type Axis, type AxisPack } from "../src/axes.js";
import {
  commutatorDefect,
  interactionDefect,
  interactionMap,
  orderTest,
  type Readout,
} from "../src/interaction.js";
import {
  addPrograms,
  canonicalize,
  emptyProgram,
  term,
  type Program,
} from "../src/program.js";

function pack(): AxisPack {
  const axis = (id: string, values: number[]): Axis => ({
    id,
    label: id,
    layer: 14,
    direction: Float64Array.from(values),
    sigma: 1,
  });
  return {
    format: "gimbal-1",
    id: "interaction/test",
    model: "toy (synthetic)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [axis("a", [1, 0]), axis("b", [0, 1])],
  };
}

function program(current: AxisPack, terms: ReturnType<typeof term>[]): Program {
  return canonicalize({
    v: 1,
    pack: packHash(current),
    order: ["a", "b"],
    locks: [],
    terms,
    metric: "euclid",
  });
}

function ticksOn(current: Program, axis: string): number {
  return current.terms.reduce(
    (sum, entry) => sum + (entry.op === "add" && entry.axis === axis ? entry.c / 8 : 0),
    0,
  );
}

/** A readout that is exactly affine in the ticks on each axis. */
const linear: Readout = (current) => [ticksOn(current, "a"), ticksOn(current, "b")];

/** A deliberately non-affine readout: the product of the two ticks. */
const quadratic: Readout = (current) => {
  const [a, b] = linear(current);
  return [a!, b!, a! * b!];
};

test("an affine readout has zero interaction defect, symmetric and zero on empty", () => {
  const current = pack();
  const a = program(current, [term({ op: "add", axis: "a", c: 1 })]);
  const b = program(current, [term({ op: "add", axis: "b", c: 2 })]);
  assert.equal(interactionDefect(linear, a, b), 0);

  const report = interactionMap(linear, [a, b]);
  assert.equal(report.maxDefect, 0);
  assert.equal(report.symmetric, true);
  assert.equal(report.zeroOnEmpty, true);
});

test("a non-affine readout reports a defect and still obeys the estimator laws", () => {
  const current = pack();
  const a = program(current, [term({ op: "add", axis: "a", c: 1 })]);
  const b = program(current, [term({ op: "add", axis: "b", c: 2 })]);
  assert.ok(interactionDefect(quadratic, a, b) > 0);

  const report = interactionMap(quadratic, [a, b]);
  assert.ok(report.maxDefect > 0);
  // Symmetry and the empty-program law are properties of δ, not of B.
  assert.equal(report.symmetric, true);
  assert.equal(report.zeroOnEmpty, true);
  assert.equal(report.matrix[0]![1], report.matrix[1]![0]);
});

test("δ(p, 0) = 0 even for a non-affine readout, and δ(p, p) is not assumed zero", () => {
  const current = pack();
  const a = program(current, [term({ op: "add", axis: "a", c: 1 })]);
  assert.equal(interactionDefect(quadratic, a, emptyProgram(packHash(current))), 0);
  // δ(p, p) is a second difference too, and a non-linear readout need not
  // vanish there: with both axes in p, B(2p) - 2B(p) = 2 on the product term.
  const both = program(current, [
    term({ op: "add", axis: "a", c: 1 }),
    term({ op: "add", axis: "b", c: 1 }),
  ]);
  assert.ok(interactionDefect(quadratic, both, both) > 0);
});

test("canonical programs commute exactly, so the order test is a T1 law", () => {
  const current = pack();
  const a = program(current, [term({ op: "add", axis: "a", c: 1 })]);
  const b = program(current, [term({ op: "add", axis: "b", c: 1 })]);
  assert.equal(commutatorDefect(linear, a, b), 0);
  assert.equal(commutatorDefect(quadratic, a, b), 0);

  const report = orderTest(linear, [a, b]);
  assert.equal(report.maxCommutator, 0);
  assert.equal(report.pairs.length, 1);
  // The merge is canonical before either readout sees it.
  assert.deepEqual(addPrograms(a, b), addPrograms(b, a));
});
