import assert from "node:assert/strict";
import { test } from "node:test";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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
