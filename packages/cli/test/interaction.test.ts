import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const pack = path.join(root, "examples", "review-bot", "pack.json");

/**
 * A synthetic runner: it computes its own readouts from the program's ticks, so
 * the test measures the plumbing (job in, Run Record out, readouts used) and not
 * a model. The readout is deliberately quadratic, which makes δ non-zero.
 */
function runnerScript(dir: string, mode: "honest" | "wrong-program"): string {
  const core = pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href;
  const file = path.join(dir, `runner-${mode}.mjs`);
  writeFileSync(
    file,
    `import { programId, runRecordToJson } from ${JSON.stringify(core)};
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const totals = {};
for (const entry of job.program.terms) {
  if (entry.op === "add") totals[entry.axis] = (totals[entry.axis] ?? 0) + entry.c / 8;
}
const total = Object.values(totals).reduce((sum, value) => sum + value, 0);
const readouts = job.pack.axes.map((axis) => (totals[axis.id] ?? 0) + 0.1 * total * total);
const record = {
  runId: "run-interaction",
  ts: "2026-12-10T00:00:00.000Z",
  programId: ${mode === "honest" ? "programId(job.program)" : '"0".repeat(64)'},
  packHash: job.program.pack,
  backend: { kind: "activation", model: "synthetic-runner", revision: "0" },
  seed: 1,
  promptHash: "probe",
  params: {},
  output: "synthetic",
  tokens: { prompt: 0, completion: 0 },
  timings: { ttftMs: 0, tps: 0 },
  readouts,
  client: { version: "0.1.0" },
};
process.stdout.write(JSON.stringify(runRecordToJson(record)));
`,
    "utf8",
  );
  return file;
}

function run(argv: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cli, ...argv], { cwd: root, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("interaction --runner measures the runner's readouts and labels their source", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-interaction-"));
  try {
    const runner = runnerScript(dir, "honest");
    const result = run([
      "interaction",
      pack,
      "--runner",
      `node ${JSON.stringify(runner)}`,
      "--json",
    ]);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout) as {
      source?: string;
      probe?: string;
      maxDefect?: number;
      symmetric?: boolean;
      zeroOnEmpty?: boolean;
      order?: { measured?: boolean };
      note?: string;
    };
    assert.equal(report.source, "runner");
    assert.match(report.probe ?? "", /runner-supplied readouts/);
    assert.match(report.note ?? "", /gimbal ran no model/);
    // The runner's quadratic readout makes δ non-zero, so a matrix of zeros
    // would mean the readouts never reached the estimator.
    assert.ok((report.maxDefect ?? 0) > 0);
    assert.equal(report.symmetric, true);
    assert.equal(report.zeroOnEmpty, true);
    // G5 needs a readout for p ⊕ q; this runner answered for the probe programs
    // only, so the report must say it was not measured rather than claim 0.
    assert.deepEqual(report.order, { measured: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("interaction --runner refuses a record that names another program", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-interaction-wrong-"));
  try {
    const runner = runnerScript(dir, "wrong-program");
    const result = run(["interaction", pack, "--runner", `node ${JSON.stringify(runner)}`]);
    assert.equal(result.status, 3);
    assert.match(result.stdout, /record is for program/);
    assert.match(result.stdout, /RESULT\s+fail/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the default interaction probe is still the exact core, not the runner", () => {
  const result = run(["interaction", pack, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout) as { source?: string; probe?: string };
  assert.equal(report.source, "synthetic");
  assert.match(report.probe ?? "", /no model was run/);
});
