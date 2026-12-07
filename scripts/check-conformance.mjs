#!/usr/bin/env node
/**
 * The GSP conformance suite over the reference server and its seeded bugs.
 *
 * A suite that the reference passes and that catches every deliberately broken
 * server is evidence the checks measure something. It is not evidence that a
 * hosted backend passes: that needs the backend.
 *
 * Exit 0 only when the reference passes every check and every seeded bug is
 * caught by at least one check.
 */
import {
  createReferenceServer,
  resetSeededBugState,
  runConformance,
  seededBugs,
} from "../packages/core/dist/src/index.js";

resetSeededBugState();
const reference = runConformance(createReferenceServer());
console.log(
  `reference   ${reference.ok ? "pass" : "FAIL"} (${reference.checks.length} checks)`,
);
for (const check of reference.checks) {
  if (!check.ok) console.log(`  ${check.id}: ${check.detail}`);
}

const results = seededBugs().map((bug) => ({ bug, report: runConformance(bug.server) }));
const caught = results.filter((entry) => !entry.report.ok);
console.log(
  `seeded bugs ${caught.length} of ${results.length} caught (${Math.round(
    (caught.length / results.length) * 100,
  )}%)`,
);
for (const { bug, report } of results) {
  console.log(
    `  ${report.ok ? "MISSED" : "caught"}  ${bug.id}${
      report.ok ? ` — ${bug.description}` : `  (${report.failed.join(", ")})`
    }`,
  );
}

const ok = reference.ok && caught.length === results.length;
console.log(`RESULT      ${ok ? "pass" : "fail"}`);
process.exitCode = ok ? 0 : 1;
