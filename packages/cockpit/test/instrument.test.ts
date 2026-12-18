import assert from "node:assert/strict";
import { test } from "node:test";
import {
  budgetOf,
  canonicalize,
  comparePrograms,
  estimateResponse,
  gramReport,
  orthogonalize,
  packHash,
  programId,
  renderPrompt,
  term,
  type AxisPack,
} from "@gimbal-llm/core";
import {
  comparisonDiff,
  comparisonLabel,
  coverageLine,
  demoPack,
  demoSweep,
  describeTerms,
  exampleObservations,
  loadResponseMatrix,
  matrixLine,
  panelVerifierReports,
  parseRecordText,
  programFromPanel,
  readoutTargetReport,
  recordDrawer,
  sweepStrip,
  targetProgram,
  targetReport,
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

test("the targets bar reports the exact tick gap and when it is met", () => {
  const pack = demoPack();
  const current = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
  });
  const target = targetProgram(pack, new Map([["terse", 1]]));
  const report = targetReport(current, target);
  assert.equal(report.differing, 1);
  assert.equal(report.rows[0]!.axis, "terse");
  assert.equal(report.rows[0]!.target, 8);
  assert.equal(report.rows[0]!.current, 4);
  assert.equal(report.residualTicks, 4);
  assert.match(report.text, /1 axis differ/);
  assert.match(report.text, /terse/);
  assert.match(report.text, /residual 4 ticks/);

  // Meeting the target is an exact statement, not a tolerance.
  const met = targetReport(target, targetProgram(pack, new Map([["terse", 1]])));
  assert.equal(met.differing, 0);
  assert.equal(met.residualTicks, 0);
  assert.equal(met.text, "target met · residual 0 ticks");

  // An empty target is the empty program, and a program with a push differs.
  const empty = targetReport(current, targetProgram(pack, new Map()));
  assert.equal(empty.differing, 1);
  assert.equal(empty.residualTicks, 4);
});

test("a response matrix loads only for the pack's axes, in their order", () => {
  const pack = demoPack();
  const example = exampleObservations(pack);
  assert.deepEqual(
    example.axes,
    pack.axes.map((axis) => axis.id),
  );
  const loaded = loadResponseMatrix(JSON.stringify(example), pack);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  assert.equal(loaded.source, "observations");
  assert.equal(loaded.matrix.m.length, pack.axes.length);
  assert.ok(Number.isFinite(loaded.matrix.kappa));

  // The same axes in another order are a different measurement, not a file to
  // permute: solving against guessed columns would hide the mismatch.
  const reversed = loadResponseMatrix(
    JSON.stringify({ ...example, axes: [...example.axes].reverse() }),
    pack,
  );
  assert.equal(reversed.ok, false);
  if (!reversed.ok) assert.match(reversed.problem, /this pack's axes are/);

  const notJson = loadResponseMatrix("{", pack);
  assert.equal(notJson.ok, false);
  if (!notJson.ok) assert.match(notJson.problem, /^not JSON:/);

  const empty = loadResponseMatrix("   ", pack);
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.problem, /paste an observations/);
});

test("a gimbal matrix report loads as a matrix, not as a label to trust", () => {
  const pack = demoPack();
  const example = exampleObservations(pack);
  const response = estimateResponse(example.samples);
  const report = {
    axes: example.axes,
    m: response.m.map((row) => Array.from(row)),
    // Labels that disagree with M must not change the summary: the panel
    // recomputes it from the numbers rather than trusting the file.
    kappa: 1,
    deadKnobs: ["warm"],
  };
  const loaded = loadResponseMatrix(JSON.stringify(report), pack);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  assert.equal(loaded.source, "matrix");
  assert.ok(Math.abs(loaded.matrix.kappa - response.kappa) < 1e-12);
  assert.deepEqual(loaded.matrix.deadKnobs, response.deadKnobs);
  const line = matrixLine(pack, loaded.matrix, loaded.source);
  assert.match(line, /gimbal matrix report supplied/);
  assert.match(line, /no model was run/);
  // A supplied file's name travels with the line, so the note is not the only
  // record of which file the reader loaded.
  const named = matrixLine(pack, loaded.matrix, loaded.source, "cockpit-matrix.json");
  assert.match(named, /gimbal matrix report supplied from cockpit-matrix\.json/);
  // No name means no dangling `from`, so a typed matrix reads as before.
  assert.doesNotMatch(matrixLine(pack, loaded.matrix, loaded.source, ""), / from /);

  // The report is still for this pack's axes, in this pack's order.
  const reversed = loadResponseMatrix(
    JSON.stringify({ ...report, axes: [...report.axes].reverse() }),
    pack,
  );
  assert.equal(reversed.ok, false);
  if (!reversed.ok) assert.match(reversed.problem, /this pack's axes are/);

  // A square summary cannot be patched out of a ragged matrix.
  const ragged = loadResponseMatrix(JSON.stringify({ axes: example.axes, m: [[1, 2]] }), pack);
  assert.equal(ragged.ok, false);
  if (!ragged.ok) assert.match(ragged.problem, /GIMBAL_E_RESPONSE: .*square/);

  // Two shapes in one file is ambiguous, not an invitation to pick one.
  const both = loadResponseMatrix(JSON.stringify({ ...example, m: report.m }), pack);
  assert.equal(both.ok, false);
  if (!both.ok) assert.match(both.problem, /not both/);
});

test("readout targets solve against the matrix instead of copying the readout", () => {
  const axis = (id: string, direction: number[]): AxisPack["axes"][number] => ({
    id,
    label: id,
    layer: 14,
    direction: Float64Array.from(direction),
    sigma: 1,
  });
  const pack: AxisPack = {
    format: "gimbal-1",
    id: "target-test/synthetic",
    model: "toy (synthetic; no model was run)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [axis("a", [1, 0, 0]), axis("b", [0, 1, 0]), axis("c", [0, 0, 1])],
  };
  // `a` and `b` leak into each other; `c` is a dead knob.
  const matrix = estimateResponse([
    { controls: [1, 0, 0], readouts: [1, 0.2, 0] },
    { controls: [0, 1, 0], readouts: [0.2, 1, 0] },
    { controls: [0, 0, 1], readouts: [0, 0, 0.01] },
  ]);

  const report = readoutTargetReport(pack, matrix, new Map([["a", 1]]));
  assert.equal(report.reachable, true);
  assert.ok(report.residual < 1e-9);
  // A coefficient target of 1 would be the identity answer; the decoupler must
  // move `a` and `b` to cancel the leakage and hit the readout.
  const a = report.controls.get("a")!;
  const b = report.controls.get("b")!;
  assert.ok(Math.abs(a - 1) > 1e-3, `control a was ${a}`);
  assert.ok(Math.abs(b) > 1e-3, `control b was ${b}`);
  assert.match(report.text, /reachable/);
  assert.match(matrixLine(pack, matrix), /dead knobs c/);
  assert.match(matrixLine(pack, matrix), /no model was run/);

  // Reaching `c` needs a 100σ control; a zero residual does not make it usable.
  const dead = readoutTargetReport(pack, matrix, new Map([["c", 1]]));
  assert.equal(dead.reachable, false);
  assert.match(dead.text, /not reachable/);
});

test("the sweep strip counts the front the core computes and labels its data", () => {
  const points = demoSweep();
  assert.equal(points.length, 9);
  assert.ok(points.every((point) => Number.isFinite(point.realization)));

  const strip = sweepStrip(points, 1.5);
  assert.ok(strip.front.length > 0 && strip.front.length < points.length);
  assert.equal(strip.report.front.length, strip.front.length);
  assert.equal(strip.report.saturation, 1);
  assert.equal(strip.report.fluencyCliff, 1.5);
  assert.equal(strip.strength, 1.5);
  assert.equal(strip.front.length, 7);
  assert.match(strip.text, /^front 7 of 9/);
  assert.match(strip.text, /saturation 1\.00/);
  assert.match(strip.text, /fluency cliff 1\.50/);
  assert.match(strip.text, /marker 1\.50σ/);
  // The strip must never read as a measurement.
  assert.match(strip.text, /no model was run/);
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

test("a flipped axis compiles to one reflection and stays ordered", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map(),
    locks: new Set(),
    order: [],
    flips: ["sycophancy"],
  });
  assert.equal(program.terms.length, 1);
  const flip = program.terms[0];
  if (flip?.op !== "flip") throw new Error("the flip term is missing");
  assert.equal(flip.axis, "sycophancy");
  // A flip names its axis, so the file's order names it too.
  assert.deepEqual(program.order, ["sycophancy"]);
  // A reflection is not a push: it contributes nothing to the norm budget.
  assert.equal(budgetOf(program, pack, { meanNorm: 1, maxBudgetFrac: 1.5 }).worst, 0);
  // The prompt renderer can carry a flip, so the coverage line stays empty.
  assert.equal(coverageLine(renderPrompt(program, pack).inexpressible), "all terms expressible");
  assert.equal(describeTerms(program), "flip(sycophancy)");
});

test("the dial compiles a rotation at its angle, and 0° is no rotation", () => {
  const pack = demoPack();
  const rotated = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
    rotation: { a: "terse", b: "formal", angleDeg: 30 },
  });
  const rot = rotated.terms.find((entry) => entry.op === "rot");
  if (rot?.op !== "rot") throw new Error("the rotation term is missing");
  assert.equal(rot.a, "terse");
  assert.equal(rot.b, "formal");
  assert.equal(rot.angleDeg, 30);
  // Both axes are named in the order; a rotation is not a push.
  assert.deepEqual(rotated.order, ["terse", "formal"]);
  assert.equal(budgetOf(rotated, pack, { meanNorm: 1, maxBudgetFrac: 1.5 }).worst, 0.5);
  // A prompt cannot carry a rotation, and the panel must say so.
  assert.equal(
    coverageLine(renderPrompt(rotated, pack).inexpressible),
    "1 not expressible: rot(terse, formal, 30°)",
  );
  assert.match(describeTerms(rotated), /rot\(terse, formal, 30°\)/);

  // 0° is the identity, so the dial adds no term at all.
  const zero = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
    rotation: { a: "terse", b: "formal", angleDeg: 0 },
  });
  assert.equal(zero.terms.filter((entry) => entry.op === "rot").length, 0);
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

function recordJson(program: string, pack: string, params: Record<string, string> = {}): string {
  return JSON.stringify({
    runId: "run-drawer",
    ts: "2026-12-08T00:00:00.000Z",
    programId: program,
    packHash: pack,
    backend: { kind: "prompt", model: "toy", revision: "0" },
    seed: 7,
    prompt_hash: "prompt-hash",
    params,
    output: "a measured response",
    tokens: { prompt: 10, completion: 4 },
    timings: { ttft_ms: 12, tps: 40 },
    readouts: [0.5],
    client: { version: "0.1.0" },
  });
}

test("the run drawer verifies a pasted record against the program on screen", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
  });
  const parsed = parseRecordText(
    recordJson(programId(program), packHash(pack), { bench: "smoke-001", cell: "abc" }),
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const report = recordDrawer(parsed.record, program, pack);
  assert.equal(report.state, "verified");
  assert.equal(report.runId, "run-drawer");
  assert.deepEqual(report.problems, []);
  assert.equal(report.result, "matches this program and pack");
  const fields = report.rows.map((row) => `${row.label}=${row.value}`);
  assert.ok(fields.includes(`program=matches ${programId(program).slice(0, 12)}…`));
  assert.ok(fields.includes(`pack=matches sha256:${packHash(pack).slice(0, 12)}…`));
  assert.ok(fields.includes("params=bench=smoke-001, cell=abc"));
  assert.ok(fields.includes("output=19 characters"));
});

test("a record for another program is a mismatch, not a result to display", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map([["terse", 0.5]]),
    locks: new Set(),
    order: ["terse"],
  });
  const parsed = parseRecordText(recordJson("0".repeat(64), packHash(pack)));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const report = recordDrawer(parsed.record, program, pack);
  assert.equal(report.state, "mismatch");
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0]!, /does not match the program/);
  assert.match(report.result, /does not match this program and pack/);

  // A record for another pack fails on the pack, not only on the program.
  const other = parseRecordText(recordJson(programId(program), "1".repeat(64)));
  assert.equal(other.ok, true);
  if (!other.ok) return;
  const wrongPack = recordDrawer(other.record, program, pack);
  assert.equal(wrongPack.state, "mismatch");
  assert.match(wrongPack.problems.join(" "), /does not match the pack/);
});

test("the drawer refuses a pasted record before it can show a half-filled row", () => {
  const pack = demoPack();
  const program = programFromPanel({
    pack,
    coefficients: new Map(),
    locks: new Set(),
    order: [],
  });
  assert.equal(recordDrawer(null, program, pack).state, "closed");

  const empty = parseRecordText("   ");
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.problem, /paste a Run Record/);

  const notJson = parseRecordText("{");
  assert.equal(notJson.ok, false);
  if (!notJson.ok) assert.match(notJson.problem, /^not JSON:/);

  const incomplete = parseRecordText(JSON.stringify({ runId: "x" }));
  assert.equal(incomplete.ok, false);
  if (!incomplete.ok) assert.match(incomplete.problem, /^GIMBAL_E_PARSE:/);
});
