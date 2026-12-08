import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EXIT, main } from "../src/index.js";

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
const PACK_HASH = "dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";

function keyPair(dir: string, name: string): { privateKey: string; publicKey: string } {
  const pair = generateKeyPairSync("ed25519");
  const privateKey = path.join(dir, `${name}-private.pem`);
  const publicKey = path.join(dir, `${name}-public.pem`);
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

test("a signed pack verifies only with the key that signed it", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-sign-"));
  try {
    const signer = keyPair(dir, "signer");
    const other = keyPair(dir, "other");
    const bundle = path.join(dir, "pack.sig.json");

    assert.equal(
      await main([
        "pack",
        "sign",
        pack,
        "--key",
        signer.privateKey,
        "--key-id",
        "release-test",
        "--out",
        bundle,
      ]),
      EXIT.ok,
    );
    const parsed = JSON.parse(readFileSync(bundle, "utf8")) as Record<string, unknown>;
    assert.equal(parsed["packHash"], PACK_HASH);
    assert.equal(parsed["keyId"], "release-test");

    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--signature",
        bundle,
        "--public-key",
        signer.publicKey,
      ]),
      EXIT.ok,
    );
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--signature",
        bundle,
        "--public-key",
        signer.publicKey,
        "--json",
      ]),
      EXIT.ok,
    );

    // A different key does not verify the signature, even though the bundle is
    // well formed and names the right pack.
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--signature",
        bundle,
        "--public-key",
        other.publicKey,
      ]),
      EXIT.conformance,
    );

    // A bundle that names the right key but carries a damaged signature fails
    // the crypto check even though the fingerprint matches.
    const damaged = path.join(dir, "damaged.sig.json");
    const signature = String(parsed["signature"]);
    writeFileSync(
      damaged,
      JSON.stringify({
        ...parsed,
        signature: `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`,
      }),
      "utf8",
    );
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--signature",
        damaged,
        "--public-key",
        signer.publicKey,
      ]),
      EXIT.conformance,
    );

    // Moving the bundle to another pack fails the binding before the crypto.
    const moved = path.join(dir, "moved.sig.json");
    writeFileSync(
      moved,
      JSON.stringify({ ...parsed, packHash: "0".repeat(64) }),
      "utf8",
    );
    assert.equal(
      await main(["pack", "verify", pack, "--signature", moved, "--public-key", signer.publicKey]),
      EXIT.conformance,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an unsigned pack is refused unless the policy allows it", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-unsigned-"));
  try {
    assert.equal(
      await main(["pack", "verify", pack, "--signature", path.join(dir, "missing.sig.json")]),
      EXIT.conformance,
    );
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--signature",
        path.join(dir, "missing.sig.json"),
        "--allow-unsigned",
      ]),
      EXIT.ok,
    );
    // A bundle that exists but does not bind is not "unsigned"; allowing
    // unsigned packs must not turn that into a pass.
    const bundle = path.join(dir, "other.sig.json");
    writeFileSync(
      bundle,
      JSON.stringify({
        format: "gimbal-signature-1",
        algorithm: "ed25519",
        packHash: "0".repeat(64),
        packId: "other/pack",
        keyId: "k",
        keyFingerprint: `sha256:${"a".repeat(64)}`,
        signature: "A".repeat(86),
      }),
      "utf8",
    );
    const signer = keyPair(dir, "signer");
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--signature",
        bundle,
        "--public-key",
        signer.publicKey,
        "--allow-unsigned",
      ]),
      EXIT.conformance,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function configText(id: string, coefficients: number[]): string {
  return `id: ${id}
seed_set: [1]
models:
  - { id: toy-2b, revision: "abc123" }
backend: prompt
axes_pack: sha256:${PACK_HASH}
conditions:
  - { name: raw, units: raw, ortho: none }
grid:
  coeff_sigma: [${coefficients.join(", ")}]
  layers: [14]
metrics: [fluency]
`;
}

function record(params: Record<string, string>): string {
  return JSON.stringify({
    runId: "run-1",
    ts: "2026-12-08T00:00:00.000Z",
    programId: "0".repeat(64),
    packHash: PACK_HASH,
    backend: { kind: "prompt", model: "toy", revision: "abc123" },
    seed: 1,
    prompt_hash: "prompt",
    params,
    output: "x",
    tokens: { prompt: 1, completion: 1 },
    timings: { ttft_ms: 1, tps: 1 },
    readouts: [0],
    client: { version: "0.1.0" },
  });
}

test("bench plans every cell and requires a record for each one", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-"));
  try {
    const config = path.join(dir, "bench.yaml");
    const planFile = path.join(dir, "plan.json");
    const runs = path.join(dir, "runs");
    mkdirSync(runs);
    writeFileSync(config, configText("smoke-test", [1, 2]), "utf8");

    // A plan is not a result: writing it succeeds, and no model was run.
    assert.equal(await main(["bench", config, "--out", planFile]), EXIT.ok);
    const plan = JSON.parse(readFileSync(planFile, "utf8")) as {
      cells: { cellId: string }[];
      counts: { cells: number };
    };
    assert.equal(plan.counts.cells, 2);
    assert.equal(await main(["bench", config, "--json"]), EXIT.ok);

    // A run directory with no records is a usage error, not an empty pass.
    assert.equal(await main(["bench", config, "--runs", runs]), EXIT.usage);

    writeFileSync(
      path.join(runs, "run-1.json"),
      record({ bench: "smoke-test", cell: plan.cells[0]!.cellId }),
      "utf8",
    );
    // One of two cells recorded: incomplete, exit 3.
    assert.equal(await main(["bench", config, "--runs", runs]), EXIT.conformance);

    writeFileSync(
      path.join(runs, "run-2.json"),
      record({ bench: "smoke-test", cell: plan.cells[1]!.cellId }),
      "utf8",
    );
    assert.equal(await main(["bench", config, "--runs", runs]), EXIT.ok);
    assert.equal(await main(["bench", config, "--runs", runs, "--json"]), EXIT.ok);

    // A record whose params name another bench is reported, not counted.
    writeFileSync(
      path.join(runs, "run-3.json"),
      record({ bench: "other-bench", cell: plan.cells[0]!.cellId }),
      "utf8",
    );
    assert.equal(await main(["bench", config, "--runs", runs]), EXIT.ok);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench refuses a config that cannot name a pack", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-bad-"));
  try {
    const config = path.join(dir, "bench.yaml");
    writeFileSync(config, configText("bad", [1]).replace(PACK_HASH, "…"), "utf8");
    assert.equal(await main(["bench", config]), EXIT.failure);
    writeFileSync(config, "id: [unclosed\n", "utf8");
    assert.equal(await main(["bench", config]), EXIT.failure);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
