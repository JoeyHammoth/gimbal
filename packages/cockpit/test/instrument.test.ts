import assert from "node:assert/strict";
import { test } from "node:test";
import {
  budgetOf,
  canonicalize,
  comparePrograms,
  gramReport,
  orthogonalize,
  packHash,
  programId,
  renderPrompt,
  term,
} from "@gimbal/core";
import {
  comparisonDiff,
  comparisonLabel,
  coverageLine,
  demoPack,
  describeTerms,
  panelVerifierReports,
  programFromPanel,
} from "../src/instrument.js";

test("the demo pack is deterministic and carries a real gimbal lock", () => {
  const first = demoPack();
  const second = demoPack();
  assert.deepEqual(
    first.axes.map((axis) => Array.from(axis.direction)),
    second.axes.map((axis) => Array.from(axis.direction)),
  );
  assert.match(first.model, /synthetic/);

  const report = gramReport(first);
  assert.ok(report.warning !== null, "the demo pack must warn about its lock");
  assert.ok(report.kappa > 10);
});

test("an empty panel is an empty program, not an error", () => {
  const pack = demoPack();
  const program = programFromPanel({ pack, coefficients: new Map(), locks: new Set(), order: [] });
  assert.deepEqual(program.terms, []);
  assert.equal(describeTerms(program), "no steering");
});

test("a lock is ordered even when no slider moved its axis", () => {
  // The panel starts with `caution` locked and no order; canonicalize drops a
  // lock that is not in `order`, so the export would lose it.
  const program = programFromPanel({
    pack: demoPack(),
    coefficients: new Map([["terse", 0.8]]),
    locks: new Set(["caution"]),
    order: [],
  });
  assert.deepEqual(program.locks, ["caution"]);
  assert.ok(program.order.includes("caution"));
});

test("slider values compile to ticks and a stable id", () => {
  const pack = demoPack();
  const state = {
    pack,
    coefficients: new Map([
      ["terse", 0.8],
      ["caution", 0.5],
    ]),
    locks: new Set(["caution"]),
    order: ["caution", "terse"],
  };
  const program = programFromPanel(state);
  assert.equal(program.terms.length, 2);
  assert.deepEqual(program.locks, ["caution"]);
  assert.equal(programId(program), programId(programFromPanel(state)));

  // Order in the coefficient map cannot matter; only the reported order can.
  const reordered = programFromPanel({
    ...state,
    coefficients: new Map([
      ["caution", 0.5],
      ["terse", 0.8],
    ]),
  });
  assert.equal(programId(reordered), programId(program));
  // Canonical order sorts by axis, not by the order the sliders were moved.
  assert.equal(describeTerms(program), "caution 4t  terse 6t");
});

test("the coverage line says all terms expressible for an all-add program", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
  });
  assert.deepEqual(renderPrompt(program, pack).inexpressible, []);
  assert.equal(coverageLine(renderPrompt(program, pack).inexpressible), "all terms expressible");
});

// The panel's sliders compile only `add` terms, so the page can never show the
// non-zero form. Feeding the renderer's own list for a clamp and a rotation
// through the same function the page calls is the only way that wording is
// checked at all -- and it is the branch that tells a reader their prompt
// carries less than the file does.
test("the coverage line names every term a prompt cannot carry", () => {
  const pack = demoPack();
  const program = canonicalize({
    v: 1,
    pack: packHash(pack),
    order: ["formal", "terse"],
    locks: [],
    terms: [
      term({ op: "clamp", axis: "terse", lo: -8, hi: 8 }),
      term({ op: "rot", a: "terse", b: "formal", angleDeg: 90 }),
    ],
    metric: "euclid",
  });
  const rendered = renderPrompt(program, pack);
  assert.deepEqual(rendered.inexpressible, ["clamp(terse)", "rot(terse, formal, 90°)"]);
  assert.equal(
    coverageLine(rendered.inexpressible),
    "2 not expressible: clamp(terse), rot(terse, formal, 90°)",
  );
});

test("the clamp control adds a guardrail the coverage line must report", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.75]]),
    locks: new Set(["caution"]),
    order: [],
    clampAxis: "caution",
  });
  assert.deepEqual(program.terms.map((entry) => entry.op).sort(), ["add", "clamp"]);
  // The clamp names an axis, so the file's order does too.
  assert.ok(program.order.includes("caution"));
  // A guardrail is not a push: the budget counts only the add.
  const budget = budgetOf(program, pack, { meanNorm: 1, maxBudgetFrac: 1.5 });
  assert.ok(Math.abs(budget.worst - 0.75) < 1e-12);
  assert.equal(
    coverageLine(renderPrompt(program, pack).inexpressible),
    "1 not expressible: clamp(caution)",
  );
});

test("the rail's clamp band reaches the term without changing the coverage wording", () => {
  const pack = demoPack();
  const state = {
    pack,
    coefficients: new Map([["terse", 0.75]]),
    locks: new Set(["caution"]),
    order: [],
    clampAxis: "caution",
  };
  // The default band is ±1.5σ, which the term stores as 12 ticks per side.
  const standardClamp = programFromPanel(state).terms.find((entry) => entry.op === "clamp");
  if (standardClamp?.op !== "clamp") throw new Error("the default clamp term is missing");
  assert.equal(standardClamp.lo, -12);
  assert.equal(standardClamp.hi, 12);

  // A reader-set band is a different program; the guardrail still bounds rather
  // than pushes, so the budget counts only the add.
  const wide = programFromPanel({ ...state, clampRange: 2 });
  const wideClamp = wide.terms.find((entry) => entry.op === "clamp");
  if (wideClamp?.op !== "clamp") throw new Error("the reader-set clamp term is missing");
  assert.equal(wideClamp.lo, -16);
  assert.equal(wideClamp.hi, 16);
  assert.notEqual(programId(wide), programId(programFromPanel(state)));
  assert.ok(
    Math.abs(budgetOf(wide, pack, { meanNorm: 1, maxBudgetFrac: 1.5 }).worst - 0.75) < 1e-12,
  );
  // The coverage line names the axis, not how far it is bounded, so the wording
  // a reader relies on does not depend on the band.
  assert.equal(
    coverageLine(renderPrompt(wide, pack).inexpressible),
    "1 not expressible: clamp(caution)",
  );
});

// The guardrail is a bound on one axis, and the panel lets the reader pick
// which: a control that always bounds `caution` would export a term the reader
// did not ask for, and the coverage and Applied lines would name the wrong one.
test("the guardrail bounds whichever axis the reader picks", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.75]]),
    locks: new Set(),
    order: [],
    clampAxis: "sycophancy",
    clampRange: 0.5,
  });
  const clamp = program.terms.find((entry) => entry.op === "clamp");
  if (clamp?.op !== "clamp") throw new Error("the guardrail term is missing");
  assert.equal(clamp.axis, "sycophancy");
  // 0.5σ is 4 ticks per side.
  assert.equal(clamp.lo, -4);
  assert.equal(clamp.hi, 4);
  // A clamp names its axis, so the file's order names it too.
  assert.deepEqual(program.order, ["sycophancy"]);
  assert.equal(
    coverageLine(renderPrompt(program, pack).inexpressible),
    "1 not expressible: clamp(sycophancy)",
  );
  // Bounding another axis is still a bound, not a push.
  assert.ok(
    Math.abs(budgetOf(program, pack, { meanNorm: 1, maxBudgetFrac: 1.5 }).worst - 0.75) < 1e-12,
  );
});

test("the compare lane names exact tick differences and labels pinned programs", () => {
  const pack = demoPack();
  const pinned = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
  });
  const current = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.75]]),
    locks: new Set(),
    order: ["terse"],
  });
  assert.equal(comparisonLabel(0, 2), "A");
  assert.equal(comparisonLabel(1, 2), "now");

  const comparison = comparePrograms([pinned, current]);
  assert.deepEqual(comparison.differing, ["terse"]);
  assert.equal(comparisonDiff(comparison), "terse A +4t → now +6t");

  // The same program compares equal and says so, rather than showing a diff
  // row with two identical columns.
  const same = comparePrograms([current, current]);
  assert.equal(same.same, true);
  assert.match(comparisonDiff(same), /no axis differs/);
});

// The panel's sliders add no non-add terms, so this wording is only reachable
// by comparing programs built with the core grammar. A clamp is a bound, and a
// compare lane that folded it into a coefficient would call two different
// programs equal on that axis.
test("the compare lane shows a clamp as an operation, not a coefficient", () => {
  const pack = demoPack();
  const plain = canonicalize({
    v: 1,
    pack: packHash(pack),
    order: ["caution"],
    locks: [],
    terms: [],
    metric: "euclid",
  });
  const guarded = canonicalize({
    v: 1,
    pack: packHash(pack),
    order: ["caution"],
    locks: [],
    terms: [term({ op: "clamp", axis: "caution", lo: -1.5, hi: 1.5 })],
    metric: "euclid",
  });
  const comparison = comparePrograms([plain, guarded]);
  assert.deepEqual(comparison.differing, ["caution"]);
  assert.equal(
    comparisonDiff(comparison),
    "caution A +0t → now +0t (now clamp(-12t..12t))",
  );
});

test("the verifier lane runs program laws and refuses to invent a model verdict", async () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(["caution"]),
    order: ["terse"],
  });
  const reports = await panelVerifierReports(program, pack);
  assert.deepEqual(
    reports.map((report) => report.id),
    ["program-laws", "backend-output"],
  );
  assert.equal(reports[0]!.verdict, "pass");
  assert.equal(reports[1]!.verdict, "unknown");
  assert.match(reports[1]!.evidence.join(" "), /no backend/);
});

test("the verifier lane reports a program-law failure instead of a green lane", async () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map(),
    locks: new Set(["caution"]),
    order: ["terse"],
  });
  // A lock outside `order` is dropped by canonicalization; the lane must say
  // so rather than showing the same pass it shows for a well-formed program.
  const reports = await panelVerifierReports(
    {
      ...program,
      locks: ["caution"],
      order: program.order.filter((id) => id !== "caution"),
    },
    pack,
  );
  assert.equal(reports[0]!.verdict, "fail");
  assert.ok(reports[0]!.evidence.some((line) => line.includes("would be dropped")));
});

test("the panel's numbers agree with the core's budget and prompt render", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
  });
  const budget = budgetOf(program, pack, { meanNorm: 1, maxBudgetFrac: 1.5 });
  assert.ok(Math.abs(budget.worst - 0.5) < 1e-12);
  assert.equal(budget.over, false);
  assert.match(renderPrompt(program, pack).text, /terse: \+0.5/);
});

test("orthogonalizing the panel's pack reduces the lock and reports the cost", () => {
  const pack = demoPack();
  const before = gramReport(pack);
  const result = orthogonalize(pack, { order: ["caution", "terse"], locks: ["caution"] });
  assert.ok(result.kappaBefore > result.kappaAfter);
  const warm = result.reports.find((entry) => entry.id === "warm");
  assert.ok(warm !== undefined);
  assert.ok(warm.removedFraction > 0.2, "warm must lose a large share, visibly");
  assert.ok(result.reports.every((entry) => entry.collateral <= 1 && entry.collateral >= 0));
  assert.ok(before.warning !== null);
});
