import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canonicalize,
  comparePrograms,
  comparisonLabels,
  formatComparison,
  packHash,
  programId,
  term,
  type AxisPack,
  type Program,
} from "../src/index.js";

function pack(id = "test/pack", model = "toy-1b (synthetic)"): AxisPack {
  return {
    format: "gimbal-1",
    id,
    model,
    layer: 3,
    axes: [
      { id: "terse", label: "terse", layer: 3, direction: Float64Array.from([1, 0]), sigma: 1 },
      { id: "caution", label: "caution", layer: 3, direction: Float64Array.from([0, 1]), sigma: 1 },
    ],
  };
}

function program(source: AxisPack, terms: Program["terms"]): Program {
  return canonicalize({
    v: 1,
    pack: packHash(source),
    // Order is part of the program; fix it so these tests compare terms, not
    // the priority order the terms happened to be written in.
    order: [
      ...new Set(terms.flatMap((entry) => (entry.op === "rot" ? [entry.a, entry.b] : [entry.axis]))),
    ].sort(),
    locks: [],
    terms,
    metric: "euclid",
  });
}

test("coefficients compare exactly in ticks, and one tick is a difference", () => {
  const source = pack();
  const a = program(source, [
    term({ op: "add", axis: "terse", c: 0.5 }),
    term({ op: "add", axis: "caution", c: 0.25 }),
  ]);
  const b = program(source, [term({ op: "add", axis: "terse", c: 0.5 + 1 / 8 })]);
  const comparison = comparePrograms([a, b]);
  assert.deepEqual(comparison.programIds, [programId(a), programId(b)]);
  assert.deepEqual(comparison.differing, ["caution", "terse"]);

  const terse = comparison.axes.find((row) => row.axis === "terse");
  assert.deepEqual(terse?.ticks, [4, 5]);
  assert.ok(Math.abs((terse?.sigma[1] ?? 0) - 0.625) < 1e-12);
  const caution = comparison.axes.find((row) => row.axis === "caution");
  assert.deepEqual(caution?.ticks, [2, 0]);
  assert.equal(comparison.same, false);
});

test("equal programs compare equal whatever order the terms arrived in", () => {
  const source = pack();
  const terms = [
    term({ op: "add", axis: "terse", c: 0.5 }),
    term({ op: "add", axis: "caution", c: 0.25 }),
  ];
  const a = program(source, terms);
  const b = program(source, [...terms].reverse());
  const comparison = comparePrograms([a, b]);
  assert.equal(comparison.same, true);
  assert.deepEqual(comparison.differing, []);
});

test("a clamp is compared as an operation, never as a zero coefficient", () => {
  const source = pack();
  const plain = program(source, [term({ op: "add", axis: "terse", c: 0.5 })]);
  const guarded = program(source, [
    term({ op: "add", axis: "terse", c: 0.5 }),
    term({ op: "clamp", axis: "caution", lo: -1.5, hi: 1.5 }),
  ]);
  const comparison = comparePrograms([plain, guarded]);
  const caution = comparison.axes.find((row) => row.axis === "caution");
  if (caution === undefined) throw new Error("the clamp axis is missing from the comparison");
  assert.deepEqual(caution.ticks, [0, 0]);
  assert.deepEqual(caution.ops, [[], ["clamp(-12t..12t)"]]);
  assert.equal(caution.differing, true);
  // A clamp changes the program id even though it adds no coefficient.
  assert.notEqual(comparison.programIds[0], comparison.programIds[1]);
});

test("the CLI table names every program and never rounds a tick", () => {
  const source = pack();
  const a = program(source, [term({ op: "add", axis: "terse", c: 0.5 })]);
  const b = program(source, [
    term({ op: "add", axis: "terse", c: 0.625 }),
    term({ op: "clamp", axis: "caution", lo: -1.5, hi: 1.5 }),
  ]);
  const comparison = comparePrograms([a, b]);
  assert.deepEqual(comparisonLabels(comparison), ["A", "B"]);
  const lines = formatComparison(comparison).split("\n");
  assert.equal(lines[0], `pack        sha256:${packHash(source).slice(0, 12)}…`);
  assert.match(lines[1]!, /^programs {4}A [0-9a-f]{12}… {2}B [0-9a-f]{12}…$/);
  assert.match(lines[2]!, /^axis {8}A +B$/);
  assert.match(lines[3]!, /^caution {5}\+0t +\+0t clamp\(-12t\.\.12t\)$/);
  assert.match(lines[4]!, /^terse {7}\+4t +\+5t$/);
  assert.equal(lines[5], "RESULT      differ on caution, terse");
  // The equal case is the same table with an explicit verdict, not a blank.
  assert.match(formatComparison(comparePrograms([a, a])), /A and B are the same program$/);
});

test("programs compiled against different packs are refused, not compared", () => {
  const a = program(pack("test/a", "toy-a"), [term({ op: "add", axis: "terse", c: 0.5 })]);
  const b = program(pack("test/b", "toy-b"), [term({ op: "add", axis: "terse", c: 0.5 })]);
  assert.throws(() => comparePrograms([a, b]), /different pack|not /);
  assert.throws(() => comparePrograms([a]), /at least two/);
});
