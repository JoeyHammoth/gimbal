import assert from "node:assert/strict";
import { test } from "node:test";
import { sha256Hex } from "../src/sha256.js";
import {
  appendEvidenceEntry,
  buildRepairPrompt,
  createEvidenceEntry,
  formatRepairPrompt,
  overallVerdict,
  parseEvidenceLedger,
  runRepairLoop,
  type EvidenceEntry,
} from "../src/verification.js";
import type { VerifierReport } from "../src/verifier.js";

const failReport: VerifierReport = {
  id: "checker",
  verdict: "fail",
  evidence: ["proof rejected"],
  checker: { name: "bend", version: "bend 2.0.40", mode: "--check-only", fuel: null },
};

const passReport: VerifierReport = {
  id: "checker",
  verdict: "pass",
  evidence: ["ALL PROOFS CHECK"],
  checker: { name: "bend", version: "bend 2.0.40", mode: "--check-only", fuel: null },
};

test("overallVerdict fails closed on unknown and empty reports", () => {
  assert.equal(overallVerdict([]), "unknown");
  assert.equal(overallVerdict([passReport]), "pass");
  assert.equal(overallVerdict([passReport, { id: "x", verdict: "unknown", evidence: [] }]), "unknown");
  assert.equal(
    overallVerdict([passReport, { id: "x", verdict: "unknown", evidence: [] }, failReport]),
    "fail",
  );
});

test("buildRepairPrompt carries hashes, remaining budget and non-pass diagnostics", () => {
  const prompt = buildRepairPrompt({
    artifact: "candidate.bend",
    source: "broken source",
    attempt: 1,
    maxAttempts: 3,
    lawsHash: "a".repeat(64),
    reports: [passReport, failReport, { id: "mystery", verdict: "unknown", evidence: ["no answer"] }],
  });
  assert.equal(prompt.format, "gimbal-repair-prompt-1");
  assert.equal(prompt.artifactHash, sha256Hex("broken source"));
  assert.equal(prompt.remainingAttempts, 2);
  assert.deepEqual(
    prompt.diagnostics.map((entry) => [entry.id, entry.verdict]),
    [
      ["checker", "fail"],
      ["mystery", "unknown"],
    ],
  );
  const text = formatRepairPrompt(prompt);
  assert.match(text, /candidate\.bend/);
  assert.match(text, /Attempt 1 of 3; 2 repair attempt\(s\) remain/);
  assert.match(text, /- checker: fail/);
  assert.match(text, /proof rejected/);
  assert.match(text, /unknown verdict is not a pass/);
});

test("buildRepairPrompt refuses an unknown-only report set or an exhausted budget", () => {
  assert.throws(
    () =>
      buildRepairPrompt({
        artifact: "candidate.bend",
        source: "source",
        attempt: 1,
        maxAttempts: 3,
        reports: [{ id: "checker", verdict: "unknown", evidence: ["timeout"] }],
      }),
    /at least one failed/,
  );
  assert.throws(
    () =>
      buildRepairPrompt({
        artifact: "candidate.bend",
        source: "source",
        attempt: 3,
        maxAttempts: 3,
        reports: [failReport],
      }),
    /remaining attempt/,
  );
});

test("runRepairLoop repairs a fail and accepts only the passing replacement", async () => {
  const checked: string[] = [];
  const prompts: string[] = [];
  const result = await runRepairLoop({
    artifact: "candidate.bend",
    source: "broken",
    maxAttempts: 3,
    lawsHash: "b".repeat(64),
    check: (source) => {
      checked.push(source);
      return source === "fixed" ? [passReport] : [failReport];
    },
    repair: (prompt, promptText) => {
      prompts.push(formatRepairPrompt(prompt));
      assert.match(promptText, /proof rejected/);
      return "fixed";
    },
  });
  assert.equal(result.status, "accepted");
  assert.equal(result.accepted, true);
  assert.equal(result.attempts, 2);
  assert.equal(result.acceptedAttempt, 2);
  assert.equal(result.artifactHash, sha256Hex("fixed"));
  assert.deepEqual(checked, ["broken", "fixed"]);
  assert.equal(prompts.length, 1);
  assert.deepEqual(
    result.attemptsLog.map((entry) => entry.verdict),
    ["fail", "pass"],
  );
  assert.equal(result.attemptsLog[1]?.reports[0]?.checker?.version, "bend 2.0.40");
});

test("runRepairLoop stops on unknown without calling repair", async () => {
  let repairs = 0;
  const result = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 4,
    check: () => [{ id: "checker", verdict: "unknown", evidence: ["timed out"] }],
    repair: () => {
      repairs += 1;
      return "repaired";
    },
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.accepted, false);
  assert.equal(result.attempts, 1);
  assert.equal(result.budgetExhausted, false);
  assert.equal(repairs, 0);
  assert.equal(result.repairPrompts.length, 0);
});

test("runRepairLoop exhausts the attempt budget after repeated failures", async () => {
  let repairs = 0;
  const result = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 2,
    check: () => [failReport],
    repair: () => {
      repairs += 1;
      return `still broken ${repairs}`;
    },
  });
  assert.equal(result.status, "failed");
  assert.equal(result.accepted, false);
  assert.equal(result.attempts, 2);
  assert.equal(result.budgetExhausted, true);
  assert.equal(result.stopReason, "budget-exhausted");
  assert.equal(repairs, 1);
  assert.equal(result.repairPrompts.length, 1);
});

test("runRepairLoop turns a throwing or empty checker into unknown", async () => {
  const thrown = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 2,
    check: () => {
      throw new Error("checker crashed");
    },
  });
  assert.equal(thrown.status, "unknown");
  assert.match(thrown.attemptsLog[0]?.reports[0]?.evidence[0] ?? "", /checker crashed/);

  const empty = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 2,
    check: () => [],
  });
  assert.equal(empty.status, "unknown");
  assert.ok(empty.attemptsLog[0]?.reports[0]?.evidence.some((line) => line.includes("no reports")));
});

test("runRepairLoop reports missing and failing repair commands without accepting", async () => {
  const noRepair = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 3,
    check: () => [failReport],
  });
  assert.equal(noRepair.status, "failed");
  assert.equal(noRepair.stopReason, "repair-not-configured");
  assert.equal(noRepair.repairPrompts.length, 1);

  const badRepair = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 3,
    check: () => [failReport],
    repair: () => {
      throw new Error("repairer exited 1");
    },
  });
  assert.equal(badRepair.status, "failed");
  assert.match(badRepair.stopReason, /repairer exited 1/);

  const emptyRepair = await runRepairLoop({
    artifact: "candidate.bend",
    source: "source",
    maxAttempts: 3,
    check: () => [failReport],
    repair: () => "",
  });
  assert.equal(emptyRepair.status, "failed");
  assert.equal(emptyRepair.stopReason, "repair-produced-no-source");
});

test("evidence entries record checker metadata and append without mutating the ledger", () => {
  const entry = createEvidenceEntry({
    artifact: "candidate.bend",
    artifactHash: sha256Hex("fixed"),
    lawsHash: "c".repeat(64),
    programId: "d".repeat(64),
    packHash: "e".repeat(64),
    reports: [passReport],
    mutantKillRate: 1,
    attempts: 2,
  });
  assert.equal(entry.format, "gimbal-evidence-1");
  assert.deepEqual(entry.checkers, [
    {
      id: "checker",
      name: "bend",
      version: "bend 2.0.40",
      mode: "--check-only",
      fuel: null,
    },
  ]);
  assert.equal(entry.mutantKillRate, 1);

  const first = appendEvidenceEntry(null, entry);
  const second = appendEvidenceEntry(first, { ...entry, artifact: "second.bend" });
  assert.equal(first.entries.length, 1);
  assert.equal(second.entries.length, 2);
  assert.deepEqual(parseEvidenceLedger(JSON.parse(JSON.stringify(second))), second);
});

test("evidence entries and ledgers refuse non-pass reports and malformed records", () => {
  const base = {
    artifact: "candidate.bend",
    artifactHash: sha256Hex("fixed"),
    reports: [passReport],
  };
  assert.throws(
    () => createEvidenceEntry({ ...base, reports: [failReport] }),
    /refuses a non-pass/,
  );
  assert.throws(() => createEvidenceEntry({ ...base, reports: [] }), /at least one passing/);
  assert.throws(() => createEvidenceEntry({ ...base, artifactHash: "short" }), /64-character/);
  assert.throws(() => createEvidenceEntry({ ...base, mutantKillRate: 1.5 }), /between 0 and 1/);
  const entry = createEvidenceEntry(base) as EvidenceEntry;
  assert.throws(() => parseEvidenceLedger({ format: "wrong", entries: [] }), /format/);
  assert.throws(
    () => parseEvidenceLedger({ format: "gimbal-evidence-ledger-1", entries: [{ ...entry, verdict: "unknown" }] }),
    /must be pass/,
  );
  assert.throws(
    () =>
      parseEvidenceLedger({
        format: "gimbal-evidence-ledger-1",
        entries: [{ ...entry, artifactHash: "0".repeat(63) }],
      }),
    /64-character/,
  );
  assert.throws(
    () =>
      parseEvidenceLedger({
        format: "gimbal-evidence-ledger-1",
        entries: [{ ...entry, checkers: [] }],
      }),
    /non-empty array/,
  );
});
