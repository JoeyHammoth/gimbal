import assert from "node:assert/strict";
import { test } from "node:test";
import { packHash, type Axis, type AxisPack } from "../src/axes.js";
import { budgetOf } from "../src/budget.js";
import { canonicalize, term, type Program } from "../src/program.js";
import { programLawVerifier, runVerifiers, type Verifier } from "../src/verifier.js";

function pack(): AxisPack {
  const axis = (id: string): Axis => ({
    id,
    label: id,
    layer: 14,
    direction: Float64Array.from(id === "terse" ? [1, 0, 0] : [0, 1, 0]),
    sigma: 1,
  });
  return {
    format: "gimbal-1",
    id: "verifier/test",
    model: "toy (synthetic; no model was run)",
    layer: 14,
    axes: [axis("terse"), axis("caution")],
  };
}

function program(current: AxisPack, overrides: Partial<Program> = {}): Program {
  const base: Program = canonicalize({
    v: 1,
    pack: packHash(current),
    order: ["terse"],
    locks: [],
    terms: [term({ op: "add", axis: "terse", c: 1 })],
    metric: "euclid",
  });
  return { ...base, ...overrides };
}

test("runVerifiers preserves order and turns a throw into unknown", async () => {
  const verifiers: Verifier[] = [
    { id: "a", verify: () => ({ id: "a", verdict: "pass", evidence: ["ok"] }) },
    {
      id: "b",
      verify: () => {
        throw new Error("model not loaded");
      },
    },
    { id: "c", verify: async () => ({ id: "c", verdict: "fail", evidence: ["bad"] }) },
  ];
  const reports = await runVerifiers(verifiers, { program: program(pack()) });
  assert.deepEqual(
    reports.map((entry) => entry.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    reports.map((entry) => entry.verdict),
    ["pass", "unknown", "fail"],
  );
  assert.match(reports[1]!.evidence[0]!, /model not loaded/);
});

test("runVerifiers preserves checker metadata and copies evidence", async () => {
  const checker = { name: "bend", version: "bend 2.0.40", mode: "--check-only", fuel: null };
  const reports = await runVerifiers(
    [
      {
        id: "bend",
        verify: () => ({ id: "bend", verdict: "pass", evidence: ["ok"], checker }),
      },
    ],
    { program: program(pack()) },
  );
  assert.deepEqual(reports[0]?.checker, checker);
  assert.notEqual(reports[0]?.checker, checker);
});

test("an empty verifier list is an empty report, not a pass", async () => {
  assert.deepEqual(await runVerifiers([], { program: program(pack()) }), []);
});

test("the program-law verifier passes a well-formed program", () => {
  const current = pack();
  const report = programLawVerifier().verify({ program: program(current), pack: current });
  assert.equal(report.verdict, "pass");
  assert.ok(report.evidence.some((line) => line.includes("every term axis")));
});

test("the program-law verifier fails a lock that would be dropped", () => {
  const current = pack();
  const broken = program(current, { locks: ["caution"], order: ["terse"] });
  const report = programLawVerifier().verify({ program: broken, pack: current });
  assert.equal(report.verdict, "fail");
  assert.ok(report.evidence.some((line) => line.includes("would be dropped")));
});

test("the program-law verifier fails an unknown axis and an inverted clamp", () => {
  const current = pack();
  const broken = program(current, {
    terms: [
      term({ op: "add", axis: "missing", c: 1 }),
      term({ op: "clamp", axis: "terse", lo: 1, hi: -1 }),
    ],
  });
  const report = programLawVerifier().verify({ program: broken, pack: current });
  assert.equal(report.verdict, "fail");
  assert.ok(report.evidence.some((line) => line.includes("does not have")));
  assert.ok(report.evidence.some((line) => line.includes("lo 8 > hi -8")));
});

test("the program-law verifier is unknown without a pack, never a free pass", () => {
  const report = programLawVerifier().verify({ program: program(pack()) });
  assert.equal(report.verdict, "unknown");
});

test("the program-law verifier reports an over-budget program", () => {
  const current = pack();
  const currentProgram = program(current);
  const budget = budgetOf(currentProgram, current, { meanNorm: 0.1, maxBudgetFrac: 1 });
  assert.equal(budget.over, true);
  const report = programLawVerifier().verify({ program: currentProgram, pack: current, budget });
  assert.equal(report.verdict, "fail");
  assert.ok(report.evidence.some((line) => line.includes("over its norm budget")));
});
