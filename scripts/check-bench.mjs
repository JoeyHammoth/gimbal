// Bench smoke: build the committed plan, check its arithmetic, and execute a
// sigma plan end-to-end through the reference runner. The runner is a real
// separate process that applies the compiled program to a synthetic activation;
// it is not a model, and every record it writes says so. The committed smoke
// config keeps a raw-units condition, which execution must refuse rather than
// guess a sigma for.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const config = path.join(root, "research", "bench", "smoke.yaml");
const runner = path.join(root, "examples", "review-bot", "bench-runner.mjs");
const pack = path.join(root, "examples", "review-bot", "pack.json");
const PACK_HASH = "dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";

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

const directory = mkdtempSync(path.join(tmpdir(), "gimbal-bench-smoke-"));
try {
  // 1. A sigma plan executes: one record per cell, then coverage passes.
  const executable = path.join(directory, "bench.yaml");
  writeFileSync(
    executable,
    `id: smoke-exec
seed_set: [7]
models:
  - { id: "toy-review-2b (synthetic)", revision: "0000000" }
backend: reference
axes_pack: sha256:${PACK_HASH}
conditions:
  - { name: sigma, units: sigma, ortho: none, axis: terse }
grid:
  coeff_sigma: [-1, 1]
  layers: [14]
metrics: [fluency]
`,
    "utf8",
  );
  const runs = path.join(directory, "runs");
  const executed = spawnSync(
    process.execPath,
    [
      cli,
      "bench",
      executable,
      "--execute",
      "--runner",
      `${JSON.stringify(process.execPath)} ${JSON.stringify(runner)}`,
      "--pack",
      pack,
      "--out",
      runs,
    ],
    { encoding: "utf8" },
  );
  if (executed.status !== 0) {
    process.stderr.write(`${executed.stdout}${executed.stderr}`);
    process.exit(1);
  }
  const files = readdirSync(runs).filter((name) => name.endsWith(".json"));
  assert.equal(files.length, 3, `expected a plan and two records, got ${files.join(", ")}`);
  const recordFile = files.find((name) => name !== "plan.json");
  const record = JSON.parse(readFileSync(path.join(runs, recordFile), "utf8"));
  assert.equal(record.params.synthetic, true);
  assert.match(record.backend.model, /no model/);
  assert.match(record.output, /no model/);
  assert.equal(record.packHash, PACK_HASH);
  const axes = JSON.parse(readFileSync(pack, "utf8")).axes.length;
  assert.equal(record.readouts.length, axes, "one readout per pack axis");

  const coverage = spawnSync(process.execPath, [cli, "bench", executable, "--runs", runs], {
    encoding: "utf8",
  });
  assert.equal(coverage.status, 0, `${coverage.stdout}${coverage.stderr}`);

  // 2. The committed plan has a raw condition; executing it must refuse that
  // cell instead of inventing a sigma coefficient, and must not fake a record.
  const refusedDir = path.join(directory, "refused");
  const refused = spawnSync(
    process.execPath,
    [
      cli,
      "bench",
      config,
      "--execute",
      "--runner",
      `${JSON.stringify(process.execPath)} ${JSON.stringify(runner)}`,
      "--pack",
      pack,
      "--out",
      refusedDir,
    ],
    { encoding: "utf8" },
  );
  assert.equal(refused.status, 3, `${refused.stdout}${refused.stderr}`);
  assert.match(`${refused.stdout}${refused.stderr}`, /raw units/);
  // The plan's two sigma cells execute; the two raw cells are refused and
  // leave no record, rather than a record with an invented coefficient.
  const refusedFiles = readdirSync(refusedDir).sort();
  assert.equal(refusedFiles.length, 3, refusedFiles.join(", "));
  for (const name of refusedFiles.filter((entry) => entry !== "plan.json")) {
    const written = JSON.parse(readFileSync(path.join(refusedDir, name), "utf8"));
    assert.equal(written.params.units, "sigma");
  }

  process.stdout.write(
    `bench smoke: ${product} cells planned, ${files.length - 1} executed by ${path.basename(
      runner,
    )}, raw units refused\n`,
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
