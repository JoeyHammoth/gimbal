// Smoke-bench: build the committed plan and check its arithmetic. This does not
// run a model (none is available), so it can only catch a broken product, a
// duplicated cell or a lost warning — which is exactly the metrics plumbing the
// plan owns. A full bench is a manual dispatch that produces Run Records.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const config = path.join(root, "research", "bench", "smoke.yaml");

const run = spawnSync(process.execPath, [cli, "bench", config, "--json"], {
  encoding: "utf8",
});
if (run.status !== 0) {
  process.stderr.write(`${run.stdout}${run.stderr}`);
  process.exit(1);
}

const plan = JSON.parse(run.stdout);
const product =
  plan.counts.models *
  plan.counts.conditions *
  plan.counts.seeds *
  plan.counts.coefficients *
  plan.counts.layers;

assert.equal(plan.counts.cells, product);
assert.equal(plan.cells.length, product);
assert.equal(new Set(plan.cells.map((cell) => cell.cellId)).size, product);
assert.equal(plan.cells.length, 4);
assert.ok(plan.cells.some((cell) => cell.units === "raw"));
assert.ok(plan.warnings.some((warning) => warning.includes("raw units")));
// A plan is not a result: the output must not claim a measurement.
assert.match(plan.id, /^smoke-001$/);

process.stdout.write(
  `bench smoke: ${product} cells, ${product} unique ids, raw units labelled\n`,
);
