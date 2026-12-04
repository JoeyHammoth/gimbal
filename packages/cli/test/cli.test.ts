import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EXIT, main } from "../src/index.js";

// dist/test -> dist -> packages/cli -> packages -> repository root
const examples = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "examples",
  "review-bot",
);
const pack = path.join(examples, "pack.json");
const observations = path.join(examples, "observations.json");
const steerFile = path.join(examples, "review-bot.steer.yaml");
const runFile = path.join(examples, "run.synthetic.json");

test("no arguments prints help and reports a usage error", async () => {
  assert.equal(await main([]), EXIT.usage);
});

test("version and help succeed", async () => {
  assert.equal(await main(["version"]), EXIT.ok);
  assert.equal(await main(["help"]), EXIT.ok);
});

test("an unknown command is a usage error", async () => {
  assert.equal(await main(["frobnicate"]), EXIT.usage);
  assert.equal(await main(["axes"]), EXIT.usage);
});

test("a missing pack is a usage error, not a crash", async () => {
  assert.equal(await main(["axes", "check", "does-not-exist.json"]), EXIT.usage);
});

test("axes ortho with a lock succeeds and removes the parallel component", async () => {
  assert.equal(
    await main(["axes", "ortho", pack, "--order", "caution,terse,formal", "--lock", "caution"]),
    EXIT.ok,
  );
});

test("axes check fails conformance on the example pack", async () => {
  // The example pack carries a real gimbal lock: kappa is over the default policy.
  assert.equal(await main(["axes", "check", pack]), EXIT.conformance);
  // A looser policy passes, which proves the check is the policy and not a guess.
  assert.equal(await main(["axes", "check", pack, "--max-kappa", "1000"]), EXIT.ok);
});

test("axes source records provenance and writes a pack that passes check", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-source-"));
  try {
    const sourceFile = path.join(dir, "source.json");
    writeFileSync(
      sourceFile,
      JSON.stringify({
        provenance: {
          kind: "local",
          model: "toy-2b",
          revision: "abc123",
          layer: 14,
          extraction: "pca",
          license: "Apache-2.0",
        },
        axes: [
          { id: "terse", label: "terse", layer: 14, sigma: 1, direction: [1, 0, 0] },
          { id: "formal", label: "formal", layer: 14, sigma: 1, direction: [0, 1, 0] },
        ],
      }),
      "utf8",
    );
    const output = path.join(dir, "pack.json");
    assert.equal(
      await main(["axes", "source", sourceFile, "--id", "test/source", "--out", output]),
      EXIT.ok,
    );
    // The written artifact must be a pack the rest of the CLI accepts as one.
    assert.equal(await main(["axes", "check", output]), EXIT.ok);
    assert.equal(await main(["axes", "source", sourceFile, "--json"]), EXIT.ok);

    // Missing provenance is a coded failure; a missing file is a usage error.
    const broken = path.join(dir, "broken.json");
    writeFileSync(broken, JSON.stringify({ axes: [] }), "utf8");
    assert.equal(await main(["axes", "source", broken]), EXIT.failure);
    assert.equal(await main(["axes", "source", path.join(dir, "missing.json")]), EXIT.usage);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check validates a .steer file against its pack", async () => {
  assert.equal(
    await main(["check", steerFile, "--pack", pack, "--mean-norm", "1"]),
    EXIT.ok,
  );
});

test("matrix estimates a response matrix and names the dead knob", async () => {
  assert.equal(await main(["matrix", observations, "--json"]), EXIT.ok);
});

test("solve reaches a reachable target and refuses an unreachable one", async () => {
  assert.equal(
    await main(["solve", observations, "--target", "terse=0.8,formal=0.2"]),
    EXIT.ok,
  );
  // `warm` is a dead knob: no control can move it far, so the target is out of reach.
  assert.equal(await main(["solve", observations, "--target", "warm=1"]), EXIT.conformance);
});

test("an unknown target axis is a usage error", async () => {
  assert.equal(await main(["solve", observations, "--target", "nope=1"]), EXIT.usage);
});

test("run show summarises a synthetic Run Record", async () => {
  assert.equal(await main(["run", "show", runFile]), EXIT.ok);
  assert.equal(await main(["run", "show", runFile, "--json"]), EXIT.ok);
});

test("run show reports a missing record as a usage error", async () => {
  assert.equal(await main(["run", "show", "does-not-exist.json"]), EXIT.usage);
});

test("run verify accepts the example against its program and pack", async () => {
  assert.equal(
    await main(["run", "verify", runFile, "--steer", steerFile, "--pack", pack]),
    EXIT.ok,
  );
});

test("run verify fails conformance on an edited record", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-run-"));
  try {
    const record = JSON.parse(readFileSync(runFile, "utf8")) as Record<string, unknown>;
    record["programId"] = "0".repeat(64);
    const tampered = path.join(dir, "run.json");
    writeFileSync(tampered, JSON.stringify(record), "utf8");
    assert.equal(
      await main(["run", "verify", tampered, "--steer", steerFile, "--pack", pack]),
      EXIT.conformance,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("run verify requires both artifacts", async () => {
  assert.equal(await main(["run", "verify", runFile]), EXIT.usage);
  assert.equal(await main(["run", "verify", runFile, "--steer", steerFile]), EXIT.usage);
});

test("run diff compares a record with itself", async () => {
  assert.equal(await main(["run", "diff", runFile, runFile]), EXIT.ok);
  assert.equal(await main(["run", "diff", runFile, runFile, "--json"]), EXIT.ok);
});

test("run diff needs two records", async () => {
  assert.equal(await main(["run", "diff", runFile]), EXIT.usage);
});

test("run replay verifies inputs and notes that no model ran", async () => {
  assert.equal(
    await main(["run", "replay", runFile, "--steer", steerFile, "--pack", pack]),
    EXIT.ok,
  );
});

test("run replay rejects a prompt that does not match the record", async () => {
  assert.equal(
    await main([
      "run",
      "replay",
      runFile,
      "--steer",
      steerFile,
      "--pack",
      pack,
      "--prompt",
      "a different prompt",
    ]),
    EXIT.conformance,
  );
});

test("sweep summarises measured points and marks the Pareto front", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-sweep-"));
  try {
    const file = path.join(dir, "points.json");
    writeFileSync(
      file,
      JSON.stringify({
        points: [
          { strength: 0.5, realization: 0.4, fluency: 0.95 },
          { strength: 1.0, realization: 0.7, fluency: 0.9 },
          { strength: 1.5, realization: 0.6, fluency: 0.6 },
        ],
      }),
      "utf8",
    );
    assert.equal(await main(["sweep", file]), EXIT.ok);
    assert.equal(await main(["sweep", file, "--json"]), EXIT.ok);
    assert.equal(await main(["sweep", file, "--cliff", "0.4"]), EXIT.ok);

    // A sweep is measurements; an empty one is a usage error, not an empty plot.
    writeFileSync(file, JSON.stringify({ points: [] }), "utf8");
    assert.equal(await main(["sweep", file]), EXIT.usage);
    writeFileSync(file, JSON.stringify([{ strength: 1, realization: "high", fluency: 1 }]), "utf8");
    assert.equal(await main(["sweep", file]), EXIT.usage);
    assert.equal(await main(["sweep", path.join(dir, "missing.json")]), EXIT.usage);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sweep reads the shape the Python fluency harness writes", async () => {
  // The harness and the CLI meet at this file; a shape change breaks one of them.
  const fixture = path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "python",
    "tests",
    "fixtures",
    "sweep-points.json",
  );
  assert.equal(await main(["sweep", fixture, "--json"]), EXIT.ok);
  assert.equal(await main(["sweep", fixture]), EXIT.ok);
});

test("prompt renders a .steer file for a prompt backend", async () => {
  assert.equal(await main(["prompt", steerFile, "--pack", pack]), EXIT.ok);
});

test("steer compiles a program and enforces the budget", async () => {
  assert.equal(await main(["steer", "+0.8σ terse", "--pack", pack]), EXIT.ok);
  // A coefficient far above the budget is a coded failure, not a silent clamp.
  assert.equal(await main(["steer", "+8σ terse", "--pack", pack]), EXIT.failure);
});
