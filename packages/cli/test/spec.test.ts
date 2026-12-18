import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sha256Hex } from "@gimbal-llm/core";
import { EXIT, main } from "../src/index.js";

function fake(dir: string, name: string, body: string): string {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`, "utf8");
  chmodSync(file, 0o755);
  return file;
}

test("spec freeze and check accept an unchanged tree and refuse every change", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-spec-"));
  try {
    const laws = path.join(dir, "laws");
    mkdirSync(laws);
    writeFileSync(path.join(laws, "a.bend"), "law a: {True == True : Bool}\n", "utf8");
    writeFileSync(path.join(laws, "b.bend"), "law b: {True == True : Bool}\n", "utf8");
    const lock = path.join(dir, "spec.lock.json");
    assert.equal(await main(["spec", "freeze", laws, "--out", lock]), EXIT.ok);
    assert.equal(await main(["spec", "check", laws, "--lock", lock]), EXIT.ok);

    writeFileSync(path.join(laws, "a.bend"), "law a: {False == True : Bool}\n", "utf8");
    assert.equal(await main(["spec", "check", laws, "--lock", lock]), EXIT.conformance);

    writeFileSync(path.join(laws, "a.bend"), "law a: {True == True : Bool}\n", "utf8");
    writeFileSync(path.join(laws, "extra.bend"), "law c: {True == True : Bool}\n", "utf8");
    assert.equal(await main(["spec", "check", laws, "--lock", lock]), EXIT.conformance);

    rmSync(path.join(laws, "extra.bend"));
    rmSync(path.join(laws, "b.bend"));
    assert.equal(await main(["spec", "check", laws, "--lock", lock]), EXIT.conformance);
    assert.equal(await main(["spec", "check", laws]), EXIT.usage);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec strength kills a mutant through a file-placeholder checker and reports survivors", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-strength-"));
  try {
    const source = path.join(dir, "good.bend");
    writeFileSync(source, "good implementation\n", "utf8");
    const mutants = path.join(dir, "mutants.json");
    writeFileSync(
      mutants,
      JSON.stringify({
        mutants: [
          {
            id: "broken",
            description: "turn good into bad",
            find: "good",
            replace: "bad",
          },
          {
            id: "cosmetic",
            description: "trailing space survives",
            find: "implementation",
            replace: "implementation ",
          },
          {
            id: "absent",
            find: "missing",
            replace: "x",
          },
        ],
      }),
      "utf8",
    );
    const checker = fake(
      dir,
      "checker.mjs",
      [
        "import { readFileSync } from 'node:fs';",
        "const file = process.argv[2];",
        "const text = readFileSync(file, 'utf8');",
        "if (text.includes('bad')) { console.error('pattern rejected'); process.exit(1); }",
        "console.log('accepted');",
      ].join("\n"),
    );
    assert.equal(
      await main([
        "spec",
        "strength",
        source,
        "--mutants",
        mutants,
        "--checker",
        `node ${checker} {file}`,
      ]),
      EXIT.ok,
    );
    assert.equal(
      await main(["spec", "strength", source, "--mutants", mutants, "--checker", "true", "--timeout", "200"]),
      EXIT.ok,
    );
    assert.equal(await main(["spec", "strength", source]), EXIT.usage);
    assert.equal(await main(["spec", "bogus"]), EXIT.usage);
    assert.equal(await main(["spec", "coverage"]), EXIT.usage);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec repair loops fail to pass, writes a ledger record and records the prompt", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-repair-"));
  try {
    const artifact = path.join(dir, "candidate.bend");
    writeFileSync(artifact, "BROKEN\n", "utf8");
    const laws = path.join(dir, "laws");
    mkdirSync(laws);
    writeFileSync(path.join(laws, "laws.bend"), "law x: {True == True : Bool}\n", "utf8");
    const mutants = path.join(dir, "mutants.json");
    writeFileSync(
      mutants,
      JSON.stringify({ mutants: [{ id: "break", find: "FIXED", replace: "BROKEN" }] }),
      "utf8",
    );
    const checker = fake(
      dir,
      "checker.mjs",
      [
        "import { readFileSync } from 'node:fs';",
        "const text = readFileSync(process.argv[2], 'utf8');",
        "if (!text.includes('FIXED')) { console.error('missing FIXED'); process.exit(1); }",
        "console.log('ALL PROOFS CHECK');",
      ].join("\n"),
    );
    const repair = fake(
      dir,
      "repair.mjs",
      [
        "let input = '';",
        "process.stdin.on('data', (chunk) => { input += chunk; });",
        "process.stdin.on('end', () => {",
        "  if (!input.includes('missing FIXED') || !input.includes('Frozen laws:')) {",
        "    process.stderr.write('bad prompt'); process.exit(2);",
        "  }",
        "  process.stdout.write('FIXED\\n');",
        "});",
      ].join("\n"),
    );
    const ledger = path.join(dir, "evidence.json");
    const promptOut = path.join(dir, "prompt.json");
    const argv = [
      "spec",
      "repair",
      artifact,
      "--checker",
      `node ${checker} {file}`,
      "--repair",
      `node ${repair}`,
      "--max-attempts",
      "3",
      "--laws",
      laws,
      "--mutants",
      mutants,
      "--ledger",
      ledger,
      "--prompt-out",
      promptOut,
      "--checker-name",
      "bend",
      "--checker-version",
      "bend 9.9.9",
    ];
    assert.equal(await main(argv), EXIT.ok);
    const stored = JSON.parse(readFileSync(ledger, "utf8")) as {
      format: string;
      entries: {
        format: string;
        artifact: string;
        artifactHash: string;
        lawsHash: string;
        verdict: string;
        attempts: number;
        mutantKillRate: number;
        checkers: { id: string; name: string; version: string; mode: string; fuel: null }[];
      }[];
    };
    assert.equal(stored.format, "gimbal-evidence-ledger-1");
    assert.equal(stored.entries.length, 1);
    const entry = stored.entries[0]!;
    assert.equal(entry.format, "gimbal-evidence-1");
    assert.equal(entry.artifact, artifact);
    assert.equal(entry.artifactHash, sha256Hex("FIXED\n"));
    assert.match(entry.lawsHash, /^[0-9a-f]{64}$/);
    assert.equal(entry.verdict, "pass");
    assert.equal(entry.attempts, 2);
    assert.equal(entry.mutantKillRate, 1);
    assert.deepEqual(entry.checkers, [
      { id: "checker", name: "bend", version: "bend 9.9.9", mode: "file", fuel: null },
    ]);
    const prompt = JSON.parse(readFileSync(promptOut, "utf8")) as {
      format: string;
      attempt: number;
      diagnostics: { id: string; verdict: string }[];
    };
    assert.equal(prompt.format, "gimbal-repair-prompt-1");
    assert.equal(prompt.attempt, 1);
    assert.deepEqual(
      prompt.diagnostics.map((entry) => ({ id: entry.id, verdict: entry.verdict })),
      [{ id: "checker", verdict: "fail" }],
    );

    // A second accepted run appends rather than replacing the ledger.
    assert.equal(await main(argv), EXIT.ok);
    const appended = JSON.parse(readFileSync(ledger, "utf8")) as { entries: unknown[] };
    assert.equal(appended.entries.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec repair refuses unknown and exhausted budgets without writing a ledger", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-repair-"));
  try {
    const artifact = path.join(dir, "candidate.bend");
    writeFileSync(artifact, "SOURCE\n", "utf8");
    const laws = path.join(dir, "laws");
    mkdirSync(laws);
    writeFileSync(path.join(laws, "laws.bend"), "law x: {True == True : Bool}\n", "utf8");
    const marker = path.join(dir, "repair-ran");
    const repair = fake(
      dir,
      "repair-marker.mjs",
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'yes');`,
    );
    const slow = fake(dir, "slow.mjs", "setTimeout(() => {}, 5000);");
    const ledger = path.join(dir, "ledger.json");
    const promptOut = path.join(dir, "prompt.json");
    assert.equal(
      await main([
        "spec",
        "repair",
        artifact,
        "--checker",
        `node ${slow} {file}`,
        "--repair",
        `node ${repair}`,
        "--max-attempts",
        "2",
        "--timeout",
        "150",
        "--laws",
        laws,
        "--ledger",
        ledger,
        "--prompt-out",
        promptOut,
      ]),
      EXIT.ok,
    );
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(ledger), false);
    assert.equal(existsSync(promptOut), false);

    const failing = fake(dir, "reject.mjs", "console.error('reject'); process.exit(1);");
    const keep = fake(
      dir,
      "keep.mjs",
      "let input = ''; process.stdin.on('data', (c) => { input += c; }); process.stdin.on('end', () => { process.stdout.write('STILL BAD\\n'); });",
    );
    assert.equal(
      await main([
        "spec",
        "repair",
        artifact,
        "--checker",
        `node ${failing} {file}`,
        "--repair",
        `node ${keep}`,
        "--max-attempts",
        "2",
        "--laws",
        laws,
        "--ledger",
        ledger,
      ]),
      EXIT.conformance,
    );
    assert.equal(existsSync(ledger), false);

    assert.equal(await main(["spec", "repair", artifact]), EXIT.usage);
    assert.equal(
      await main(["spec", "repair", artifact, "--checker", "true", "--ledger", ledger]),
      EXIT.usage,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec coverage reports a spec tree and its gaps without failing the command", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-coverage-"));
  try {
    writeFileSync(
      path.join(dir, "laws.bend"),
      [
        "def good(a: Nat) -> Nat:",
        "  a",
        "def missing(a: Nat) -> Nat:",
        "  a",
        "law good_refl:",
        "  for a: Nat",
        "  {good(a) == a : Nat}",
        "def good_refl(a):",
        "  {==}",
      ].join("\n"),
      "utf8",
    );
    assert.equal(await main(["spec", "coverage", dir]), EXIT.ok);
    assert.equal(await main(["spec", "coverage", dir, "--json"]), EXIT.ok);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
