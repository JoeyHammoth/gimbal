import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createReferenceServer,
  decodeGspRequest,
  encodeGspResponse,
  gspHealth,
  type ConformanceServer,
} from "@gimbal/core";

const root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const packFile = path.join(root, "examples", "review-bot", "pack.json");
const PACK_HASH = "sha256:dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";

/** A sigma-only plan: two cells, so the test is about the transport, not the grid. */
function writeConfig(dir: string): string {
  const file = path.join(dir, "gsp.yaml");
  writeFileSync(
    file,
    `id: gsp-smoke
seed_set: [7]
models:
  - { id: "toy-review-2b (synthetic)", revision: "0000000" }
backend: prompt
axes_pack: ${PACK_HASH}
conditions:
  - { name: sigma_gs, units: sigma, ortho: gs, order: [caution, terse, formal], axis: terse }
grid:
  coeff_sigma: [-1, 1]
  layers: [14]
metrics: [fluency, instruction_following]
`,
    "utf8",
  );
  return file;
}

/** Serve one GSP server over HTTP on a free port. */
async function serve(server: ConformanceServer): Promise<{ url: string; close: () => Promise<void> }> {
  const http = createServer(async (request, response) => {
    const url = request.url ?? "/";
    if (request.method === "GET" && url === "/gsp/v0/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(gspHealth(server.id, "reference", "no model is run")));
      return;
    }
    if (request.method === "POST" && url === "/gsp/v0/apply") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      try {
        const decoded = decodeGspRequest(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(encodeGspResponse(await server.apply(decoded))));
      } catch {
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "invalid request" }));
      }
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const port = await new Promise<number>((resolve) => {
    http.listen(0, "127.0.0.1", () => resolve((http.address() as AddressInfo).port));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => http.close(() => resolve())),
  };
}

/** The server runs in this process, so the CLI must run beside it, not block it. */
function run(argv: readonly string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...argv], { cwd: root });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("bench --execute --url writes the server's readouts, not Run Records", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  const outDir = path.join(dir, "out");
  try {
    const config = writeConfig(dir);
    const served = await serve(createReferenceServer());
    try {
      const result = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--pack",
        packFile,
        "--out",
        outDir,
      ]);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /executed {4}2 of 2 cells/);
      assert.match(result.stdout, /not Run Records/);

      const files = readdirSync(outDir).sort();
      assert.deepEqual(files, ["gsp-readouts.json", "plan.json"]);
      const report = JSON.parse(readFileSync(path.join(outDir, "gsp-readouts.json"), "utf8")) as {
        format: string;
        server: string;
        note: string;
        cells: { cell: string; programId: string; readouts: number[] }[];
        failures: string[];
      };
      assert.equal(report.format, "gimbal-gsp-readouts/1");
      assert.equal(report.server, served.url);
      assert.match(report.note, /not Run Records/);
      assert.deepEqual(report.failures, []);
      assert.equal(report.cells.length, 2);
      for (const cell of report.cells) {
        // One readout per axis (the example pack has five), and the cell names
        // the program it was for.
        assert.equal(cell.readouts.length, 5);
        assert.match(cell.programId, /^[0-9a-f]{64}$/);
      }
      assert.notEqual(report.cells[0]!.programId, report.cells[1]!.programId);
    } finally {
      await served.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a server that answers for another program fails the cell", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  const outDir = path.join(dir, "out");
  try {
    const config = writeConfig(dir);
    const wrong: ConformanceServer = {
      id: "wrong-program",
      apply: (request) => ({
        programId: "0".repeat(64),
        activation: request.activation,
        clamped: [],
        budgetUsed: 0,
        budgetCap: 1,
      }),
    };
    const served = await serve(wrong);
    try {
      const result = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--pack",
        packFile,
        "--out",
        outDir,
      ]);
      assert.equal(result.status, 3);
      assert.match(result.stdout, /answered for program 000000000000/);
      const report = JSON.parse(readFileSync(path.join(outDir, "gsp-readouts.json"), "utf8")) as {
        cells: unknown[];
        failures: string[];
      };
      assert.equal(report.cells.length, 0);
      assert.equal(report.failures.length, 2);
    } finally {
      await served.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench --url without --execute is a usage error, not a silent plan", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const result = await run(["bench", config, "--url", "http://127.0.0.1:1"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /only makes sense with --execute/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
