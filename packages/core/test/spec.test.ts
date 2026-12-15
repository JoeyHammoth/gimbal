import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applySpecMutant,
  compareSpec,
  parseSpecMutants,
  parseSpecSnapshot,
  runSpecStrength,
  snapshotSpec,
  type SpecMutant,
} from "../src/spec.js";

test("snapshotSpec is sorted and stable, and the lock round-trips", () => {
  const left = snapshotSpec({ "b.bend": "law b", "a.bend": "law a" });
  const right = snapshotSpec({ "a.bend": "law a", "b.bend": "law b" });
  assert.equal(left.hash, right.hash);
  assert.deepEqual(
    left.files.map((file) => file.path),
    ["a.bend", "b.bend"],
  );
  assert.deepEqual(parseSpecSnapshot(JSON.parse(JSON.stringify(left))), left);
  assert.throws(() => parseSpecSnapshot({ ...left, hash: "0".repeat(64) }), /does not match/);
  assert.throws(() => parseSpecSnapshot({ ...left, files: [{ path: "a", sha256: "short" }] }), /64-character/);
});

test("compareSpec reports changed, added and removed files and refuses any edit", () => {
  const files = { "laws/a.bend": "one", "laws/b.bend": "two" };
  const lock = snapshotSpec(files);
  assert.equal(compareSpec(lock, files).ok, true);
  const dirty = compareSpec(lock, {
    "laws/a.bend": "one changed",
    "laws/c.bend": "three",
  });
  assert.equal(dirty.ok, false);
  assert.deepEqual(dirty.changed, ["laws/a.bend"]);
  assert.deepEqual(dirty.added, ["laws/c.bend"]);
  assert.deepEqual(dirty.removed, ["laws/b.bend"]);
});

test("parseSpecMutants validates shape, unique ids and flags", () => {
  const mutants = parseSpecMutants({
    mutants: [{ id: "m", find: "true", replace: "false", description: "flip" }],
  });
  assert.deepEqual(mutants, [
    { id: "m", description: "flip", find: "true", replace: "false", all: false },
  ]);
  assert.throws(() => parseSpecMutants([]), /must not be empty/);
  assert.throws(
    () => parseSpecMutants([{ id: "m", find: "a", replace: "b" }, { id: "m", find: "c", replace: "d" }]),
    /duplicate mutant id/,
  );
  assert.throws(() => parseSpecMutants([{ id: "m", find: "a", replace: 1 }]), /replace must be a string/);
});

test("applySpecMutant replaces first or all occurrences and reports a missing pattern", () => {
  const once: SpecMutant = { id: "m", description: "", find: "x", replace: "y", all: false };
  const all: SpecMutant = { ...once, all: true };
  assert.equal(applySpecMutant("x+x", once), "y+x");
  assert.equal(applySpecMutant("x+x", all), "y+y");
  assert.equal(applySpecMutant("abc", once), null);
});

test("runSpecStrength counts kills, survivors and unknowns with an honest kill rate", async () => {
  const source = "good source";
  const mutants: SpecMutant[] = [
    { id: "killed", description: "", find: "good", replace: "bad", all: false },
    { id: "survivor", description: "", find: "source", replace: "source ", all: false },
    { id: "timeout", description: "", find: "good", replace: "slow", all: false },
    { id: "missing", description: "", find: "absent", replace: "x", all: false },
  ];
  const report = await runSpecStrength(source, mutants, (mutated, mutant) => {
    if (mutant.id === "killed") return { verdict: "fail", evidence: ["proof rejected"] };
    if (mutant.id === "survivor") return { verdict: "pass" };
    if (mutant.id === "timeout") throw new Error("timed out");
    throw new Error("unexpected checker call");
  });
  assert.equal(report.total, 4);
  assert.equal(report.killed, 1);
  assert.equal(report.survived, 1);
  assert.equal(report.unknown, 2);
  assert.equal(report.killRate, 0.25);
  assert.deepEqual(report.survivors, ["survivor"]);
  assert.equal(report.results.find((entry) => entry.id === "missing")?.verdict, "unknown");
  assert.ok(report.results.find((entry) => entry.id === "timeout")?.evidence.some((line) => line.includes("timed out")));
});

test("runSpecStrength refuses an empty source or empty mutant set", async () => {
  const mutant: SpecMutant = { id: "m", description: "", find: "a", replace: "b", all: false };
  await assert.rejects(runSpecStrength("", [mutant], () => ({ verdict: "fail" })), /non-empty source/);
  await assert.rejects(runSpecStrength("a", [], () => ({ verdict: "fail" })), /at least one mutant/);
});
