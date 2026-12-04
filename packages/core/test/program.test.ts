import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DELTA_DIVISOR,
  addPrograms,
  canonicalJson,
  canonicalize,
  diffPrograms,
  emptyProgram,
  negateProgram,
  programId,
  term,
} from "../src/program.js";
import { parseScopeAtom } from "../src/grammar.js";
import type { Program } from "../src/program.js";

function program(overrides: Partial<Program> = {}): Program {
  return {
    v: 1,
    pack: "sha256:abc",
    order: ["terse"],
    locks: [],
    metric: "euclid",
    terms: [term({ op: "add", axis: "terse", c: 0.8 })],
    ...overrides,
  };
}

test("a σ coefficient is stored as an integer number of ticks", () => {
  const built = term({ op: "add", axis: "terse", c: 0.8 });
  assert.equal(built.op, "add");
  // Quantized to the nearest tick: 0.8σ is 6 ticks (0.75σ), not a float 6.4.
  assert.equal(built.op === "add" ? built.c : 0, 6);
  assert.equal(Number.isInteger(built.op === "add" ? built.c : 0), true);
  assert.equal(term({ op: "add", axis: "terse", c: 1 }).op === "add" ? 1 : 0, 1);
  assert.equal(DELTA_DIVISOR, 8);
});

test("canonicalize merges equal terms by adding ticks and is idempotent", () => {
  const left = program({ terms: [term({ op: "add", axis: "terse", c: 0.5 })] });
  const right = program({ terms: [term({ op: "add", axis: "terse", c: 0.25 })] });
  const merged = canonicalize(addPrograms(left, right));
  assert.equal(merged.terms.length, 1);
  const only = merged.terms[0]!;
  assert.equal(only.op === "add" ? only.c : 0, Math.round(0.75 * DELTA_DIVISOR));
  assert.equal(programId(merged), programId(canonicalize(merged)));
});

test("term order in the input does not change the canonical id", () => {
  const a = term({ op: "add", axis: "terse", c: 0.5 });
  const b = term({ op: "add", axis: "formal", c: -0.25 });
  const first = canonicalize(program({ terms: [a, b] }));
  const second = canonicalize(program({ terms: [b, a] }));
  assert.equal(programId(first), programId(second));
  assert.equal(canonicalJson(first), canonicalJson(second));
});

test("ablation on the same site wins over addition", () => {
  const merged = canonicalize(
    program({
      terms: [
        term({ op: "add", axis: "terse", c: 0.8 }),
        term({ op: "ablate", axis: "terse" }),
      ],
    }),
  );
  assert.equal(merged.terms.length, 1);
  assert.equal(merged.terms[0]!.op, "ablate");
});

test("a zero coefficient is dropped, and an empty program is a no-op", () => {
  const dropped = canonicalize(
    program({
      terms: [term({ op: "add", axis: "terse", c: 0 }), term({ op: "ablate", axis: "formal" })],
    }),
  );
  assert.equal(dropped.terms.length, 1);
  // Undo lands here, so an empty program must be legal.
  assert.deepEqual(canonicalize(program({ terms: [] })).terms, []);
});

test("undo is the group inverse: adding the negation is a no-op", () => {
  const original = program({ terms: [term({ op: "add", axis: "terse", c: 0.8 })] });
  const cancelled = addPrograms(original, negateProgram(original));
  assert.deepEqual(cancelled.terms, []);
  // Merging two identical programs is doubling, and is commutative.
  const doubled = addPrograms(original, original);
  assert.equal(doubled.terms[0]!.op === "add" ? doubled.terms[0]!.c : 0, 12);
  assert.equal(programId(doubled), programId(addPrograms(original, original)));
});

test("locks are kept only when they appear in the order", () => {
  const withLocks = canonicalize(program({ order: ["terse"], locks: ["caution", "terse"] }));
  assert.deepEqual(withLocks.locks, ["terse"]);
});

test("diffPrograms reports additions and removals", () => {
  const left = program({ terms: [term({ op: "add", axis: "terse", c: 0.8 })] });
  const right = program({
    terms: [term({ op: "add", axis: "terse", c: 0.8 }), term({ op: "add", axis: "formal", c: 0.3 })],
  });
  const difference = diffPrograms(left, right);
  assert.equal(difference.added.length, 1);
  assert.equal(difference.removed.length, 0);
  const reverse = diffPrograms(right, left);
  assert.equal(reverse.removed.length, 1);
});

test("scopes are part of the identity of a term", () => {
  const all = term({ op: "add", axis: "terse", c: 0.8 });
  const decode = term({ op: "add", axis: "terse", c: 0.8, scope: parseScopeAtom("decode") });
  const merged = canonicalize(program({ terms: [all, decode] }));
  assert.equal(merged.terms.length, 2);
});

test("an empty program is representable and canonical", () => {
  assert.equal(emptyProgram("sha256:abc").terms.length, 0);
  assert.deepEqual(canonicalize(emptyProgram("sha256:abc")).terms, []);
});
