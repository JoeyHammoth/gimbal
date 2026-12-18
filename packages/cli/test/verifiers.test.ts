import assert from "node:assert/strict";
import { test } from "node:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { emptyProgram } from "@gimbal-llm/core";
import { bendVerifier, dafnyVerifier } from "../src/verifiers.js";

const context = { program: emptyProgram("") };

function fakeTool(dir: string, name: string, body: string): string {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`, "utf8");
  chmodSync(file, 0o755);
  return file;
}

test("bendVerifier passes check-only, fails a rejected proof, and returns unknown when missing", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bend-"));
  try {
    const source = path.join(dir, "phase0.bend");
    writeFileSync(source, "law x: {True == True : Bool}\n", "utf8");
    const pass = fakeTool(
      dir,
      "bend-pass",
      `const args = process.argv.slice(2);\n` +
        `if (args[0] === "version") { console.log("bend 2.0.40"); process.exit(0); }\n` +
        `if (args[1] !== "--check-only") { console.error("wrong mode"); process.exit(2); }\n` +
        `console.log("ALL PROOFS CHECK");`,
    );
    const fail = fakeTool(dir, "bend-fail", `console.error("law x failed"); process.exit(1);`);
    const ok = await bendVerifier(source, { timeoutMs: 2000, executable: pass }).verify(context);
    assert.equal(ok.verdict, "pass");
    assert.ok(ok.evidence.includes("mode --check-only"));
    assert.ok(ok.evidence.includes("ALL PROOFS CHECK"));
    assert.deepEqual(ok.checker, {
      name: "bend",
      version: "bend 2.0.40",
      mode: "--check-only",
      fuel: null,
    });

    const bad = await bendVerifier(source, { timeoutMs: 2000, executable: fail }).verify(context);
    assert.equal(bad.verdict, "fail");
    assert.ok(bad.evidence.some((line) => line.includes("law x failed")));

    const absent = await bendVerifier(source, {
      timeoutMs: 2000,
      executable: path.join(dir, "no-such-bend"),
    }).verify(context);
    assert.equal(absent.verdict, "unknown");

    const missingFile = await bendVerifier(path.join(dir, "missing.bend"), {
      timeoutMs: 2000,
      executable: pass,
    }).verify(context);
    assert.equal(missingFile.verdict, "unknown");
    assert.ok(missingFile.evidence.some((line) => line.includes("file not found")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bendVerifier --verdict passes the kernel flag and keeps a timeout unknown", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bend-"));
  try {
    const source = path.join(dir, "phase0.bend");
    writeFileSync(source, "law x: {True == True : Bool}\n", "utf8");
    const needsVerdict = fakeTool(
      dir,
      "bend-verdict",
      `if (process.argv.slice(2)[1] !== "--verdict") { console.error("missing --verdict"); process.exit(2); }\n` +
        `console.log("ALL PROOFS CHECK");`,
    );
    const report = await bendVerifier(source, {
      timeoutMs: 2000,
      verdict: true,
      executable: needsVerdict,
    }).verify(context);
    assert.equal(report.verdict, "pass");
    assert.ok(report.evidence.includes("mode --verdict"));
    assert.equal(report.checker?.mode, "--verdict");

    const slow = fakeTool(dir, "bend-slow", `setTimeout(() => {}, 5000);`);
    const timedOut = await bendVerifier(source, {
      timeoutMs: 150,
      executable: slow,
    }).verify(context);
    assert.equal(timedOut.verdict, "unknown");
    assert.ok(timedOut.evidence.some((line) => line.includes("timed out")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dafnyVerifier runs dafny verify on the file and maps status", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-dafny-"));
  try {
    const source = path.join(dir, "law.dfy");
    writeFileSync(source, "method M() ensures true {}\n", "utf8");
    const pass = fakeTool(
      dir,
      "dafny-pass",
      `const args = process.argv.slice(2);\n` +
        `if (args[0] === "--version") { console.log("Dafny 4.10.0"); process.exit(0); }\n` +
        `if (args[0] !== "verify" || args[1] !== ${JSON.stringify(source)}) {\n` +
        `  console.error("wrong args: " + args.join(" ")); process.exit(2);\n` +
        `}\n` +
        `console.log("Dafny program verifier finished with 1 verified, 0 errors");`,
    );
    const fail = fakeTool(dir, "dafny-fail", `console.error("1 verification error"); process.exit(1);`);
    const report = await dafnyVerifier(source, { timeoutMs: 2000, executable: pass }).verify(context);
    assert.equal(report.verdict, "pass");
    assert.ok(report.evidence.includes("mode verify"));
    assert.ok(report.evidence.some((line) => line.includes("1 verified")));
    assert.deepEqual(report.checker, {
      name: "dafny",
      version: "Dafny 4.10.0",
      mode: "verify",
      fuel: null,
    });

    const bad = await dafnyVerifier(source, { timeoutMs: 2000, executable: fail }).verify(context);
    assert.equal(bad.verdict, "fail");
    assert.ok(bad.evidence.some((line) => line.includes("verification error")));

    const absent = await dafnyVerifier(source, {
      timeoutMs: 2000,
      executable: path.join(dir, "no-such-dafny"),
    }).verify(context);
    assert.equal(absent.verdict, "unknown");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
