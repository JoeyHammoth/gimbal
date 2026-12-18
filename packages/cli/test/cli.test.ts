import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sha256Hex } from "@gimbal-llm/core";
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
const safePack = path.join(examples, "pack.safetensors");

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

test("a safetensors pack is a pack: the same check, same hash", async () => {
  // The fixture is written by the Python writer from the JSON pack, so this
  // also checks the two implementations agree on the bytes and the address.
  assert.equal(await main(["axes", "check", safePack, "--max-kappa", "1000"]), EXIT.ok);
  assert.equal(await main(["axes", "check", safePack]), EXIT.conformance);
});

test("axes ortho writes a safetensors pack when the name says so", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-binary-"));
  try {
    const output = path.join(dir, "ortho.safetensors");
    assert.equal(
      await main([
        "axes",
        "ortho",
        pack,
        "--order",
        "caution,terse,formal",
        "--lock",
        "caution",
        "--out",
        output,
      ]),
      EXIT.ok,
    );
    assert.equal(await main(["axes", "check", output]), EXIT.ok);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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

test("run verify writes an evidence ledger only for accepted checks and appends", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-run-ledger-"));
  try {
    const laws = path.join(dir, "laws");
    mkdirSync(laws);
    writeFileSync(path.join(laws, "laws.bend"), "law x: {True == True : Bool}\n", "utf8");
    const pass = path.join(dir, "pass.mjs");
    const fail = path.join(dir, "fail.mjs");
    const slow = path.join(dir, "slow.mjs");
    writeFileSync(pass, "process.stdin.resume(); process.exit(0);\n", "utf8");
    writeFileSync(fail, "process.stderr.write('nope'); process.exit(1);\n", "utf8");
    writeFileSync(slow, "setTimeout(() => {}, 5000);\n", "utf8");
    const ledger = path.join(dir, "evidence.json");
    const base = [
      "run",
      "verify",
      runFile,
      "--steer",
      steerFile,
      "--pack",
      pack,
      "--laws",
      laws,
      "--ledger",
      ledger,
    ];
    assert.equal(await main([...base, "--verifier", `node ${pass}`]), EXIT.ok);
    const record = JSON.parse(readFileSync(runFile, "utf8")) as {
      runId: string;
      output: string;
      programId: string;
      packHash: string;
    };
    const stored = JSON.parse(readFileSync(ledger, "utf8")) as {
      format: string;
      entries: {
        artifact: string;
        artifactHash: string;
        lawsHash: string;
        programId: string;
        packHash: string;
        verdict: string;
        mutantKillRate: null;
        attempts: number;
        checkers: { id: string; name: string; version: null; mode: string; fuel: null }[];
      }[];
    };
    assert.equal(stored.format, "gimbal-evidence-ledger-1");
    assert.equal(stored.entries.length, 1);
    const entry = stored.entries[0]!;
    assert.equal(entry.artifact, `run:${record.runId}`);
    assert.equal(entry.artifactHash, sha256Hex(record.output));
    assert.match(entry.lawsHash, /^[0-9a-f]{64}$/);
    assert.equal(entry.programId, record.programId);
    assert.equal(entry.packHash, record.packHash);
    assert.equal(entry.verdict, "pass");
    assert.equal(entry.mutantKillRate, null);
    assert.equal(entry.attempts, 1);
    assert.deepEqual(entry.checkers, [
      { id: "command", name: "command", version: null, mode: "stdin", fuel: null },
    ]);

    // A failing verifier does not append; a timeout is unknown and also does not append.
    assert.equal(await main([...base, "--verifier", `node ${fail}`]), EXIT.conformance);
    assert.equal(await main([...base, "--verifier", `node ${slow}`, "--timeout", "150"]), EXIT.ok);
    const unchanged = JSON.parse(readFileSync(ledger, "utf8")) as { entries: unknown[] };
    assert.equal(unchanged.entries.length, 1);

    // A second accepted check appends.
    assert.equal(await main([...base, "--verifier", `node ${pass}`]), EXIT.ok);
    const appended = JSON.parse(readFileSync(ledger, "utf8")) as { entries: unknown[] };
    assert.equal(appended.entries.length, 2);

    assert.equal(
      await main(["run", "verify", runFile, "--steer", steerFile, "--pack", pack, "--ledger", ledger]),
      EXIT.usage,
    );
    assert.equal(await main(base), EXIT.usage);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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

test("run verify runs a command verifier and maps its exit status", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-verifier-"));
  try {
    const pass = path.join(dir, "pass.mjs");
    const fail = path.join(dir, "fail.mjs");
    const slow = path.join(dir, "slow.mjs");
    writeFileSync(pass, "process.stdin.resume(); process.exit(0);\n", "utf8");
    writeFileSync(fail, "process.stderr.write('nope'); process.exit(1);\n", "utf8");
    writeFileSync(slow, "setTimeout(() => {}, 10000);\n", "utf8");
    const base = ["run", "verify", runFile, "--steer", steerFile, "--pack", pack];
    assert.equal(await main([...base, "--verifier", `node ${pass}`]), EXIT.ok);
    assert.equal(await main([...base, "--verifier", `node ${fail}`]), EXIT.conformance);
    // A command that never answers is `unknown`, which is not a failure verdict.
    const chunks: string[] = [];
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: unknown) => {
      chunks.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    let code: number = EXIT.failure;
    try {
      code = await main([
        ...base,
        "--verifier",
        `node ${slow}`,
        "--timeout",
        "200",
        "--json",
      ]);
    } finally {
      process.stdout.write = original;
    }
    assert.equal(code, EXIT.ok);
    const parsed = JSON.parse(chunks.join("")) as {
      verifiers?: { verdict?: string }[];
    };
    assert.equal(parsed.verifiers?.[0]?.verdict, "unknown");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("run verify runs the Bend and Dafny adapters and maps an unavailable checker to unknown", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-checkers-"));
  const repoRoot = path.resolve(examples, "..", "..");
  const cliBin = path.join(repoRoot, "packages", "cli", "bin", "gimbal.mjs");
  const originalPath = process.env.PATH ?? "";
  // Run the CLI as a child process so PATH decides which checker is found and
  // the test runner's own stdout is not part of the captured JSON.
  const runCli = (argv: string[], pathValue: string) =>
    spawnSync(process.execPath, [cliBin, ...argv], {
      cwd: repoRoot,
      env: { ...process.env, PATH: pathValue },
      encoding: "utf8",
    });
  try {
    const bendSource = path.join(dir, "law.bend");
    const dafnySource = path.join(dir, "law.dfy");
    writeFileSync(bendSource, "law x: {True == True : Bool}\n", "utf8");
    writeFileSync(dafnySource, "method M() ensures true {}\n", "utf8");
    const passBin = path.join(dir, "pass-bin");
    const failBin = path.join(dir, "fail-bin");
    const emptyBin = path.join(dir, "empty-bin");
    for (const bin of [passBin, failBin, emptyBin]) mkdirSync(bin);
    writeFileSync(
      path.join(passBin, "bend"),
      "#!/bin/sh\ncase \"$*\" in *--verdict*|*--check-only*) echo \"ALL PROOFS CHECK\"; exit 0;; esac\n" +
        "echo bad mode >&2; exit 2\n",
      "utf8",
    );
    writeFileSync(
      path.join(passBin, "dafny"),
      "#!/bin/sh\n[ \"$1\" = \"verify\" ] || { echo bad args >&2; exit 2; }\n" +
        "echo \"Dafny program verifier finished with 1 verified, 0 errors\"\nexit 0\n",
      "utf8",
    );
    writeFileSync(
      path.join(failBin, "bend"),
      "#!/bin/sh\necho \"law x failed\" >&2\nexit 1\n",
      "utf8",
    );
    for (const file of [
      path.join(passBin, "bend"),
      path.join(passBin, "dafny"),
      path.join(failBin, "bend"),
    ]) {
      chmodSync(file, 0o755);
    }
    const base = ["run", "verify", runFile, "--steer", steerFile, "--pack", pack];

    const passed = runCli(
      [...base, "--bend", bendSource, "--verdict", "--dafny", dafnySource, "--json"],
      `${passBin}${path.delimiter}${originalPath}`,
    );
    assert.equal(passed.status, EXIT.ok, passed.stderr);
    const parsed = JSON.parse(passed.stdout) as {
      verifiers?: { id?: string; verdict?: string; evidence?: string[] }[];
    };
    assert.deepEqual(
      parsed.verifiers?.map((entry) => [entry.id, entry.verdict]),
      [
        ["bend", "pass"],
        ["dafny", "pass"],
      ],
    );
    assert.ok(parsed.verifiers?.[0]?.evidence?.some((line) => line.includes("ALL PROOFS CHECK")));

    const failed = runCli(
      [...base, "--bend", bendSource],
      `${failBin}${path.delimiter}${originalPath}`,
    );
    assert.equal(failed.status, EXIT.conformance, failed.stderr);

    // A checker that is not installed did not answer: unknown, not fail.
    const unknown = runCli([...base, "--dafny", dafnySource, "--json"], emptyBin);
    assert.equal(unknown.status, EXIT.ok, unknown.stderr);
    const unknownParsed = JSON.parse(unknown.stdout) as { verifiers?: { verdict?: string }[] };
    assert.equal(unknownParsed.verifiers?.[0]?.verdict, "unknown");

    assert.equal(runCli([...base, "--verdict"], originalPath).status, EXIT.usage);
    assert.equal(
      runCli([...base, "--bend", path.join(dir, "missing.bend")], originalPath).status,
      EXIT.usage,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
