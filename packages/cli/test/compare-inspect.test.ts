import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EXIT } from "../src/index.js";

const root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const examples = path.join(root, "examples", "review-bot");
const pack = path.join(examples, "pack.json");
const PACK_HASH = "dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";

/** Run the real entry point and collect what it wrote to stdout. */
function capture(argv: string[]): { status: number; output: string } {
  const result = spawnSync(process.execPath, [cli, ...argv], { cwd: root, encoding: "utf8" });
  return { status: result.status ?? 1, output: result.stdout };
}

function steerFile(packHash: string, coeff: string): string {
  return `version: 1
backend: { kind: prompt }
pack: ${packHash}
metric: euclid
order: [terse]
locks: []
terms:
  - { op: add, axis: terse, coeff: +${coeff}t }
`;
}

test("compare compiles steer files and names the exact axis that moved", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-compare-"));
  try {
    const a = path.join(dir, "a.steer.yaml");
    const b = path.join(dir, "b.steer.yaml");
    const same = path.join(dir, "same.steer.yaml");
    const other = path.join(dir, "other.steer.yaml");
    writeFileSync(a, steerFile(PACK_HASH, "6"), "utf8");
    writeFileSync(b, steerFile(PACK_HASH, "7"), "utf8");
    writeFileSync(same, steerFile(PACK_HASH, "6"), "utf8");
    writeFileSync(other, steerFile("0".repeat(64), "6"), "utf8");

    const different = await capture(["compare", a, b]);
    assert.equal(different.status, EXIT.ok);
    assert.match(different.output, /^pack {8}sha256:dcbb729c6863…$/m);
    assert.match(different.output, /^axis {8}A +B$/m);
    // One tick is a difference, printed exactly, with no float in sight.
    assert.match(different.output, /^terse {7}\+6t +\+7t$/m);
    assert.equal(
      different.output.split("\n").find((line) => line.startsWith("RESULT")),
      "RESULT      differ on terse",
    );

    const equal = await capture(["compare", a, same]);
    assert.equal(equal.status, EXIT.ok);
    assert.match(equal.output, /A and B are the same program\n$/);

    const json = await capture(["compare", a, b, "--json"]);
    assert.equal(json.status, EXIT.ok);
    const parsed = JSON.parse(json.output) as {
      differing: string[];
      axes: { axis: string; ticks: number[] }[];
    };
    assert.deepEqual(parsed.differing, ["terse"]);
    assert.deepEqual(parsed.axes.find((row) => row.axis === "terse")?.ticks, [6, 7]);

    // A comparison needs two programs, and two packs are not comparable: a
    // coefficient in σ has no common unit across packs.
    assert.equal((await capture(["compare", a])).status, EXIT.usage);
    assert.equal((await capture(["compare", a, other])).status, EXIT.failure);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function keyPair(dir: string): { privateKey: string; publicKey: string } {
  const pair = generateKeyPairSync("ed25519");
  const privateKey = path.join(dir, "private.pem");
  const publicKey = path.join(dir, "public.pem");
  writeFileSync(
    privateKey,
    pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    "utf8",
  );
  writeFileSync(
    publicKey,
    pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
    "utf8",
  );
  return { privateKey, publicKey };
}

const GEOMETRY_OK = ["--max-kappa", "1000", "--min-angle", "0"];

test("axes check reports a supplied signature and refuses a broken one", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-axes-signature-"));
  try {
    const keys = keyPair(dir);
    const bundle = path.join(dir, "pack.sig.json");
    assert.equal(
      capture([
        "pack",
        "sign",
        pack,
        "--key",
        keys.privateKey,
        "--key-id",
        "docs",
        "--out",
        bundle,
      ]).status,
      EXIT.ok,
    );

    const verified = await capture([
      "axes",
      "check",
      pack,
      ...GEOMETRY_OK,
      "--signature",
      bundle,
      "--public-key",
      keys.publicKey,
    ]);
    assert.equal(verified.status, EXIT.ok);
    assert.match(verified.output, /^signature {3}ed25519 · key docs · verified$/m);
    assert.match(verified.output, /^RESULT {6}pass$/m);

    const json = await capture([
      "axes",
      "check",
      pack,
      ...GEOMETRY_OK,
      "--signature",
      bundle,
      "--public-key",
      keys.publicKey,
      "--json",
    ]);
    const report = JSON.parse(json.output) as {
      signature: { state: string; ok: boolean; keyMatches: boolean; signatureValid: boolean };
      pass: boolean;
    };
    assert.equal(report.signature.state, "verified");
    assert.equal(report.signature.keyMatches, true);
    assert.equal(report.signature.signatureValid, true);
    assert.equal(report.pass, true);

    // A bundle without a key is an envelope check, not authenticity: it passes,
    // and the line says it was not verified rather than calling it signed.
    const envelope = await capture([
      "axes",
      "check",
      pack,
      ...GEOMETRY_OK,
      "--signature",
      bundle,
    ]);
    assert.equal(envelope.status, EXIT.ok);
    assert.match(envelope.output, /binding ok · not verified \(no --public-key\)/);
    const envelopeJson = await capture([
      "axes",
      "check",
      pack,
      ...GEOMETRY_OK,
      "--signature",
      bundle,
      "--json",
    ]);
    assert.equal(
      (JSON.parse(envelopeJson.output) as { signature: { state: string } }).signature.state,
      "binding-only",
    );

    // A damaged signature fails the crypto check with exit 3.
    const parsed = JSON.parse(readFileSync(bundle, "utf8")) as Record<string, unknown>;
    const signature = String(parsed["signature"]);
    const damaged = path.join(dir, "damaged.sig.json");
    writeFileSync(
      damaged,
      JSON.stringify({
        ...parsed,
        signature: `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`,
      }),
      "utf8",
    );
    const broken = await capture([
      "axes",
      "check",
      pack,
      ...GEOMETRY_OK,
      "--signature",
      damaged,
      "--public-key",
      keys.publicKey,
    ]);
    assert.equal(broken.status, EXIT.conformance);
    assert.match(broken.output, /^problem {5}signature does not verify/m);
    assert.match(broken.output, /^RESULT {6}fail$/m);

    // A bundle for another pack fails the binding even if the crypto is intact.
    const moved = path.join(dir, "moved.sig.json");
    writeFileSync(moved, JSON.stringify({ ...parsed, packHash: "0".repeat(64) }), "utf8");
    assert.equal(
      (
        await capture([
          "axes",
          "check",
          pack,
          ...GEOMETRY_OK,
          "--signature",
          moved,
          "--public-key",
          keys.publicKey,
        ])
      ).status,
      EXIT.conformance,
    );

    // A key with no bundle cannot check anything; that is a usage error, not a
    // silent pass.
    assert.equal(
      (await capture(["axes", "check", pack, ...GEOMETRY_OK, "--public-key", keys.publicKey]))
        .status,
      EXIT.usage,
    );
    // With no --signature the command does not look, so it must not claim the
    // pack is unsigned: the exit status is the geometry's alone.
    const untouched = await capture(["axes", "check", pack, ...GEOMETRY_OK, "--json"]);
    assert.equal(untouched.status, EXIT.ok);
    assert.equal((JSON.parse(untouched.output) as { signature: unknown }).signature, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
