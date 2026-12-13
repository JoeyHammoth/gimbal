// Bench smoke: build the committed plan, check its arithmetic, and execute a
// sigma plan end-to-end through the reference runner. The runner is a real
// separate process that applies the compiled program to a synthetic activation;
// it is not a model, and every record it writes says so. The committed smoke
// config keeps a raw-units condition, which execution must refuse rather than
// guess a sigma for.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const config = path.join(root, "research", "bench", "smoke.yaml");
const gspConfig = path.join(root, "research", "bench", "gsp.yaml");
const runner = path.join(root, "examples", "review-bot", "bench-runner.mjs");
const pack = path.join(root, "examples", "review-bot", "pack.json");
const PACK_HASH = "dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";

/**
 * Start `gimbal serve` on an ephemeral port and read back the URL it owns.
 *
 * The bench must run beside the server, so this uses `spawn` rather than
 * `spawnSync`; the server prints the port it actually bound, which is how the
 * gate follows an ephemeral port instead of racing for a fixed one.
 */
function startReferenceServer(bug) {
  return new Promise((resolve, reject) => {
    const argv = [cli, "serve", "--port", "0"];
    if (bug !== undefined) argv.push("--break", bug);
    const child = spawn(process.execPath, argv, {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`the reference server did not start: ${output.trim()}`));
    }, 10_000);
    const collect = (chunk) => {
      output += chunk;
      const match = /serving\s+\S+ on (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (match !== null) {
        clearTimeout(timer);
        resolve({ child, url: match[1] });
      }
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`the reference server exited ${code}: ${output.trim()}`));
    });
  });
}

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

  // 3. CI gate on GSP grid coverage: the whole sigma grid answers over the
  // wire, every axis is named in the readout summary, and every cell's readouts
  // are printed. A cell that silently fails to answer makes the plan incomplete
  // and the command exits 3.
  const served = await startReferenceServer();
  let peer = null;
  let rounded = null;
  try {
    const gspDir = path.join(directory, "gsp");
    const answered = spawnSync(
      process.execPath,
      [cli, "bench", gspConfig, "--execute", "--url", served.url, "--pack", pack, "--out", gspDir],
      { encoding: "utf8" },
    );
    assert.equal(answered.status, 0, `${answered.stdout}${answered.stderr}`);
    const report = JSON.parse(readFileSync(path.join(gspDir, "gsp-readouts.json"), "utf8"));
    assert.equal(report.planned, 2);
    assert.equal(report.answered, 2);
    assert.equal(report.complete, true, "a cell that did not answer must not read as complete");
    assert.deepEqual(report.axes, ["caution", "formal", "hedging", "terse", "warm"]);
    assert.equal(report.summary.length, 5, "one summary row per axis");
    assert.equal(report.cells.length, 2);
    for (const cell of report.cells) {
      assert.equal(cell.readouts.length, 5, "one readout per axis in each cell");
    }
    assert.deepEqual(report.failures, []);
    assert.match(answered.stdout, /readouts {4}2 of 2 cells answered/);
    assert.match(answered.stdout, /readouts {4}per cell/);
    // The values, not only the header: a table that printed no cell would
    // otherwise pass on the summary alone.
    assert.match(
      answered.stdout,
      /sigma_gs\/seed 7\/-1σ\/L14\s+-0\.038\s+-0\.364\s+-0\.036\s+-1\.080\s+-0\.061/,
    );
    // Readouts are not Run Records: the directory holds the plan and the
    // readouts, and nothing that claims a generation.
    const wroteFiles = readdirSync(gspDir).sort();
    assert.deepEqual(wroteFiles, ["gsp-readouts.json", "plan.json"]);

    // 4. Compare two servers over one grid. Two reference servers are the
    // same transport, so every difference must be exactly zero; a non-zero
    // number here would mean the diff is not reading the second server. A
    // difference is reported, not failed: the exit status stays 0.
    peer = await startReferenceServer();
    const compareDir = path.join(directory, "gsp-compare");
    const compared = spawnSync(
      process.execPath,
      [
        cli,
        "bench",
        gspConfig,
        "--execute",
        "--url",
        served.url,
        "--compare",
        peer.url,
        "--pack",
        pack,
        "--out",
        compareDir,
      ],
      { encoding: "utf8" },
    );
    assert.equal(compared.status, 0, `${compared.stdout}${compared.stderr}`);
    const diff = JSON.parse(readFileSync(path.join(compareDir, "gsp-readouts.json"), "utf8"));
    assert.equal(diff.compare.server, peer.url);
    assert.equal(diff.compare.matched, 2, "both servers answered every cell");
    assert.equal(
      diff.compare.reportsMatched,
      2,
      "identical servers report the same clamps and budget",
    );
    assert.equal(diff.compare.cells.length, 2);
    assert.equal(diff.compare.summary.length, 5, "one delta row per axis");
    for (const entry of diff.compare.summary) {
      assert.equal(entry.maxAbs, 0, `${entry.axis} differs between two identical servers`);
    }
    for (const cell of diff.compare.cells) {
      assert.equal(cell.deltas.length, 5);
      assert.ok(cell.deltas.every((value) => value === 0));
    }
    assert.match(compared.stdout, /compare {5}\S+ · 2 of 2 cells matched/);
    assert.match(compared.stdout, /largest \|Δ\| 0\.000/);
    assert.match(compared.stdout, /sigma_gs\/seed 7\/-1σ\/L14\s+0\.000/);

    // 5. A deliberately rounded server must not compare as agreement. The
    // seeded `quantized-activation` bug rounds every activation to 1/1024, so
    // each difference is below the three decimals the delta table prints: a
    // gate that read the formatted text would pass here. With `--max-delta 0`
    // the command must exit 3, keep `complete` true (every cell answered) and
    // print the difference at six decimals.
    rounded = await startReferenceServer("quantized-activation");
    const roundedDir = path.join(directory, "gsp-rounded");
    const gated = spawnSync(
      process.execPath,
      [
        cli,
        "bench",
        gspConfig,
        "--execute",
        "--url",
        served.url,
        "--compare",
        rounded.url,
        "--max-delta",
        "0",
        "--pack",
        pack,
        "--out",
        roundedDir,
      ],
      { encoding: "utf8" },
    );
    assert.equal(gated.status, 3, `${gated.stdout}${gated.stderr}`);
    const quantized = JSON.parse(readFileSync(path.join(roundedDir, "gsp-readouts.json"), "utf8"));
    assert.equal(quantized.complete, true, "the grid was answered; the gate is about agreement");
    assert.equal(quantized.compare.maxDelta, 0);
    assert.equal(quantized.compare.within, false);
    assert.equal(
      quantized.compare.reportsMatched,
      2,
      "rounding the activation does not change the reported clamps or budget",
    );
    const differing = quantized.compare.summary.filter((entry) => entry.maxAbs > 0);
    assert.equal(differing.length, 5, "a rounded server differs on every axis");
    assert.ok(
      differing.every((entry) => entry.maxAbs < 0.001),
      `the rounding difference should be below display precision: ${JSON.stringify(differing)}`,
    );
    assert.match(gated.stdout, /largest \|Δ\| 0\.000/);
    assert.match(
      gated.stdout,
      /tolerance {3}--max-delta 0 · largest \|Δ\| 0\.000323 \(formal\) · outside/,
    );
    assert.match(gated.stdout, /RESULT {6}fail/);
  } finally {
    for (const child of [rounded, peer, served]) {
      if (child === null) continue;
      child.child.kill();
      await new Promise((resolve) => child.child.once("exit", resolve));
    }
  }

  process.stdout.write(
          `bench smoke: ${product} cells planned, ${files.length - 1} executed by ${path.basename(
        runner,
      )}, raw units refused, GSP grid complete, two servers agree, a rounded server is caught by --max-delta\n`,
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
