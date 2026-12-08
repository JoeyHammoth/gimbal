import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { EXIT, main } from "../src/index.js";

const root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const examples = path.join(root, "examples", "review-bot");
const pack = path.join(examples, "pack.json");
const PACK_HASH = "dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");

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

function fingerprint(publicKey: string): string {
  const der = spawnSync(process.execPath, [cli, "key", "inspect", publicKey], {
    encoding: "utf8",
  });
  assert.equal(der.status, 0);
  const match = /fingerprint (sha256:[0-9a-f]{64})/.exec(der.stdout);
  assert.ok(match, `key inspect printed no fingerprint: ${der.stdout}`);
  return match[1]!;
}

test("the published release key is the one the keys README documents", () => {
  const publicKey = path.join(root, "keys", "gimbal-release.pub.pem");
  const readme = readFileSync(path.join(root, "keys", "README.md"), "utf8");
  const documented = /sha256:[0-9a-f]{64}/.exec(readme)?.[0];
  assert.ok(documented, "keys/README.md documents no fingerprint");

  const shown = spawnSync(process.execPath, [cli, "key", "inspect", publicKey], {
    encoding: "utf8",
  });
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /^type {8}ed25519$/m);
  assert.ok(
    shown.stdout.includes(documented),
    `key inspect says ${shown.stdout.trim()}, the README says ${documented}`,
  );
});

test("a Sigstore-shaped bundle binds the pack and the key it names", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-sigstore-"));
  try {
    const signer = keyPair(dir, "signer");
    const other = keyPair(dir, "other");
    const envelope = path.join(dir, "pack.sig.json");
    const bundleFile = path.join(dir, "pack.sigstore.json");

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
        envelope,
        "--sigstore",
        bundleFile,
      ]),
      EXIT.ok,
    );
    const bundle = JSON.parse(readFileSync(bundleFile, "utf8")) as {
      mediaType: string;
      verificationMaterial: { publicKey: { hint: string } };
      messageSignature: { messageDigest: { algorithm: string; digest: string }; signature: string };
    };
    assert.equal(bundle.mediaType, "application/vnd.dev.sigstore.bundle+json;version=0.3");
    assert.equal(bundle.verificationMaterial.publicKey.hint, fingerprint(signer.publicKey));
    assert.equal(bundle.messageSignature.messageDigest.algorithm, "SHA2_256");
    assert.equal(Buffer.from(bundle.messageSignature.signature, "base64").length, 64);

    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--sigstore",
        bundleFile,
        "--public-key",
        signer.publicKey,
      ]),
      EXIT.ok,
    );
    // A different key, a tampered digest and no key are each refused.
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--sigstore",
        bundleFile,
        "--public-key",
        other.publicKey,
      ]),
      EXIT.conformance,
    );
    // A bundle whose hint names another key is refused even though its
    // signature is valid under the supplied key: the hint is a claim, and a
    // claim about the key is checked.
    const wrongHint = path.join(dir, "wrong-hint.sigstore.json");
    writeFileSync(
      wrongHint,
      JSON.stringify({
        ...bundle,
        verificationMaterial: { publicKey: { hint: fingerprint(other.publicKey) } },
      }),
      "utf8",
    );
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--sigstore",
        wrongHint,
        "--public-key",
        signer.publicKey,
      ]),
      EXIT.conformance,
    );
    const tampered = path.join(dir, "tampered.sigstore.json");
    const digest = bundle.messageSignature.messageDigest.digest;
    writeFileSync(
      tampered,
      JSON.stringify({
        ...bundle,
        messageSignature: {
          ...bundle.messageSignature,
          messageDigest: {
            ...bundle.messageSignature.messageDigest,
            digest: `${digest[0] === "A" ? "B" : "A"}${digest.slice(1)}`,
          },
        },
      }),
      "utf8",
    );
    assert.equal(
      await main(["pack", "verify", pack, "--sigstore", tampered, "--public-key", signer.publicKey]),
      EXIT.conformance,
    );
    assert.equal(await main(["pack", "verify", pack, "--sigstore", bundleFile]), EXIT.usage);
    assert.equal(
      await main([
        "pack",
        "verify",
        pack,
        "--sigstore",
        bundleFile,
        "--signature",
        envelope,
        "--public-key",
        signer.publicKey,
      ]),
      EXIT.usage,
    );
    // A bundle whose media type is not Sigstore's is refused by the parser.
    const wrongType = path.join(dir, "wrong.sigstore.json");
    writeFileSync(wrongType, JSON.stringify({ ...bundle, mediaType: "gimbal-bundle-1" }), "utf8");
    assert.equal(
      await main(["pack", "verify", pack, "--sigstore", wrongType, "--public-key", signer.publicKey]),
      EXIT.failure,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function benchConfig(id: string, axis: string): string {
  return `id: ${id}
seed_set: [1]
models:
  - { id: toy-review-2b, revision: "0000000" }
backend: reference
axes_pack: sha256:${PACK_HASH}
conditions:
  - { name: sigma, units: sigma, ortho: none, axis: ${axis} }
grid:
  coeff_sigma: [1, 2]
  layers: [14]
metrics: [fluency]
`;
}

function runnerScript(dir: string, mode: "honest" | "wrong-cell"): string {
  const core = pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href;
  const file = path.join(dir, `runner-${mode}.mjs`);
  writeFileSync(
    file,
    `import { programId, runRecordToJson } from ${JSON.stringify(core)};
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const cell = job.cell;
const record = {
  runId: "run-" + cell.cellId.slice(0, 8),
  ts: "2026-12-08T00:00:00.000Z",
  programId: programId(job.program),
  packHash: job.program.pack,
  backend: { kind: "activation", model: "reference", revision: cell.revision },
  seed: cell.seed,
  promptHash: "cell",
  params: {
    bench: job.bench,
    cell: ${mode === "honest" ? "cell.cellId" : '"another-cell"'},
  },
  output: "synthetic",
  tokens: { prompt: 0, completion: 0 },
  timings: { ttftMs: 0, tps: 0 },
  readouts: [0],
  client: { version: "0.1.0" },
};
process.stdout.write(JSON.stringify(runRecordToJson(record)));
`,
    "utf8",
  );
  return file;
}

test("bench --execute runs every cell through a runner and verifies its records", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-execute-"));
  try {
    const config = path.join(dir, "bench.yaml");
    const runs = path.join(dir, "runs");
    const runner = runnerScript(dir, "honest");
    writeFileSync(config, benchConfig("execute-test", "terse"), "utf8");

    assert.equal(
      await main([
        "bench",
        config,
        "--execute",
        "--runner",
        `node ${JSON.stringify(runner)}`,
        "--pack",
        pack,
        "--out",
        runs,
      ]),
      EXIT.ok,
    );
    const written = readdirSync(runs).filter((name) => name.endsWith(".json")).sort();
    assert.equal(written.length, 3, written.join(", ")); // plan.json + two cells
    const record = JSON.parse(readFileSync(path.join(runs, written.find((name) => name !== "plan.json")!), "utf8"));
    assert.equal(record.packHash, PACK_HASH);
    assert.equal(record.params.bench, "execute-test");

    // The directory it wrote is a complete bench by the same coverage check.
    assert.equal(await main(["bench", config, "--runs", runs]), EXIT.ok);

    // A record for another cell is refused rather than written.
    const wrong = path.join(dir, "wrong");
    const wrongRunner = runnerScript(dir, "wrong-cell");
    assert.equal(
      await main([
        "bench",
        config,
        "--execute",
        "--runner",
        `node ${JSON.stringify(wrongRunner)}`,
        "--pack",
        pack,
        "--out",
        wrong,
      ]),
      EXIT.conformance,
    );
    assert.deepEqual(readdirSync(wrong), ["plan.json"]);

    // A runner that names another pack is refused too.
    const driftedRunner = path.join(dir, "drifted.mjs");
    writeFileSync(
      driftedRunner,
      `import fs from "node:fs";
let text = ""; for await (const chunk of process.stdin) text += chunk;
const job = JSON.parse(text);
job.program = { ...job.program, pack: "0".repeat(64) };
const core = await import(${JSON.stringify(pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href)});
process.stdout.write(JSON.stringify({
  runId: "drifted", ts: "2026-12-08T00:00:00.000Z",
  programId: core.programId(job.program), packHash: "0".repeat(64),
  backend: { kind: "activation", model: "reference", revision: "0" },
  seed: 1, prompt_hash: "cell",
  params: { bench: job.bench, cell: job.cell.cellId },
  output: "synthetic", tokens: { prompt: 0, completion: 0 },
  timings: { ttft_ms: 0, tps: 0 }, readouts: [0], client: { version: "0.1.0" },
}));
`,
      "utf8",
    );
    assert.equal(
      await main([
        "bench",
        config,
        "--execute",
        "--runner",
        `node ${JSON.stringify(driftedRunner)}`,
        "--pack",
        pack,
        "--out",
        path.join(dir, "drifted"),
      ]),
      EXIT.conformance,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench --execute refuses a raw-units condition instead of inventing a sigma", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-execute-raw-"));
  try {
    const config = path.join(dir, "bench.yaml");
    const runs = path.join(dir, "runs");
    const invoked = path.join(dir, "invoked.txt");
    const runner = path.join(dir, "runner.mjs");
    mkdirSync(runs);
    writeFileSync(runner, `require("node:fs").writeFileSync(${JSON.stringify(invoked)}, "x");`, "utf8");
    writeFileSync(
      config,
      benchConfig("raw-test", "terse").replace("units: sigma", "units: raw"),
      "utf8",
    );
    assert.equal(
      await main([
        "bench",
        config,
        "--execute",
        "--runner",
        `node ${JSON.stringify(runner)}`,
        "--pack",
        pack,
        "--out",
        runs,
      ]),
      EXIT.conformance,
    );
    // The refusal happens before the runner is started: no record is written.
    assert.deepEqual(readdirSync(runs), ["plan.json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench --execute needs a runner, a pack and an output directory", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-execute-usage-"));
  try {
    const config = path.join(dir, "bench.yaml");
    writeFileSync(config, benchConfig("usage-test", "terse"), "utf8");
    assert.equal(await main(["bench", config, "--execute"]), EXIT.usage);
    assert.equal(
      await main(["bench", config, "--execute", "--runner", "true", "--pack", pack]),
      EXIT.usage,
    );
    assert.equal(
      await main(["bench", config, "--execute", "--runner", "true", "--pack", pack, "--runs", dir, "--out", dir]),
      EXIT.usage,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
