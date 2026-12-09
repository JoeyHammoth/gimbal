import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createReferenceServer,
  resetSeededBugState,
  runConformance,
  seededBugs,
} from "../src/conformance.js";

test("the reference server passes every conformance check", async () => {
  const report = await runConformance(createReferenceServer());
  assert.deepEqual(report.failed, []);
  assert.equal(report.ok, true);
  assert.ok(report.checks.length >= 9);
});

test("every seeded bug is caught, and the rate is reported as n of n", async () => {
  resetSeededBugState();
  const bugs = seededBugs();
  const results = [];
  for (const bug of bugs) results.push({ bug, report: await runConformance(bug.server) });
  const uncaught = results.filter((entry) => entry.report.ok).map((entry) => entry.bug.id);
  assert.deepEqual(uncaught, [], "a seeded bug passed the suite, so its law is unmeasured");
  assert.equal(results.length, 9);
  assert.ok(results.every((entry) => entry.report.failed.length > 0));
});

test("each seeded bug is caught by the check that names its law", async () => {
  resetSeededBugState();
  const byId = new Map<string, Awaited<ReturnType<typeof runConformance>>>();
  for (const bug of seededBugs()) byId.set(bug.id, await runConformance(bug.server));
  assert.ok(byId.get("silent-clamp")?.failed.includes("clamp-bounds-and-reports"));
  assert.ok(byId.get("half-budget")?.failed.includes("budget-matches-core"));
  assert.ok(byId.get("stale-program-id")?.failed.includes("program-id"));
  assert.ok(byId.get("drops-last-term")?.failed.includes("add-moves-by-sigma"));
  assert.ok(byId.get("ignores-scope")?.failed.includes("scope-selects-positions"));
  assert.ok(byId.get("half-ablation")?.failed.includes("ablation-is-idempotent"));
  assert.ok(byId.get("jitter")?.failed.includes("deterministic"));
  assert.ok(byId.get("bias-axis")?.failed.includes("empty-is-identity"));
  assert.ok(byId.get("inflated-cap")?.failed.includes("budget-matches-core"));
});

test("an asynchronous server is checked by the same laws", async () => {
  const reference = createReferenceServer();
  const asyncServer = {
    id: "async-reference",
    async apply(request: Parameters<typeof reference.apply>[0]) {
      await Promise.resolve();
      return reference.apply(request) as ReturnType<typeof reference.apply>;
    },
  };
  const report = await runConformance(asyncServer);
  assert.equal(report.ok, true, report.failed.join(", "));
});
