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
  programId,
  type ConformanceServer,
} from "@gimbal-llm/core";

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
        axes: string[];
        planned: number;
        answered: number;
        complete: boolean;
        summary: { axis: string; min: number; max: number; mean: number }[];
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

      // The report names its axes, so a readout column is never anonymous, and
      // a grid where every cell answered is the only thing called complete.
      assert.deepEqual(report.axes, ["caution", "formal", "hedging", "terse", "warm"]);
      assert.equal(report.planned, 2);
      assert.equal(report.answered, 2);
      assert.equal(report.complete, true);
      assert.equal(report.summary.length, 5);
      const terse = report.summary.find((entry) => entry.axis === "terse")!;
      assert.ok(terse.min < 0 && terse.max > 0, JSON.stringify(terse));
      assert.match(result.stdout, /readouts {4}2 of 2 cells answered/);

      // The range is not the only number printed: each cell's readouts are,
      // in the pack's axis order, so a reader can re-check the range.
      assert.match(result.stdout, /readouts {4}per cell/);
      assert.match(
        result.stdout,
        /sigma_gs\/seed 7\/-1σ\/L14\s+-0\.038\s+-0\.364\s+-0\.036\s+-1\.080\s+-0\.061/,
      );
    } finally {
      await served.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a grid the server only partly answers is incomplete, not a pass", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  const outDir = path.join(dir, "out");
  try {
    // The committed smoke plan mixes one sigma condition with one raw-units
    // condition; a raw cell cannot become a program, so two of four answer.
    const config = path.join(root, "research", "bench", "smoke.yaml");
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
      assert.equal(result.status, 3);
      const report = JSON.parse(readFileSync(path.join(outDir, "gsp-readouts.json"), "utf8")) as {
        planned: number;
        answered: number;
        complete: boolean;
        cells: unknown[];
        failures: string[];
      };
      assert.equal(report.planned, 4);
      assert.equal(report.answered, 2);
      assert.equal(report.complete, false);
      assert.equal(report.cells.length, 2);
      assert.equal(report.failures.length, 2);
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

test("a server whose activation is too short fails the cell instead of being projected", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const reference = await serve(createReferenceServer());
    // A dot product over three components would print a readout the server never
    // returned; the width is checked before the projection.
    const short: ConformanceServer = {
      id: "short-activation",
      apply: (request) => ({
        programId: programId(request.program),
        activation: new Float64Array(3),
        clamped: [],
        budgetUsed: 0,
        budgetCap: 1,
      }),
    };
    const served = await serve(short);
    try {
      const first = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "first"),
      ]);
      assert.equal(first.status, 3, `${first.stdout}${first.stderr}`);
      assert.match(first.stdout, /server returned 3 activations, not \d+/);
      const report = JSON.parse(
        readFileSync(path.join(dir, "first", "gsp-readouts.json"), "utf8"),
      ) as { cells: unknown[]; complete: boolean; failures: string[] };
      assert.equal(report.cells.length, 0);
      assert.equal(report.complete, false);
      assert.equal(report.failures.length, 2);

      // The second server's answer is checked the same way, and the failure
      // names the server rather than only the cell.
      const compared = await run([
        "bench",
        config,
        "--execute",
        "--url",
        reference.url,
        "--compare",
        served.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "compared"),
      ]);
      assert.equal(compared.status, 3, `${compared.stdout}${compared.stderr}`);
      assert.match(compared.stdout, /compare server \S+ returned 3 activations, not \d+/);
      const second = JSON.parse(
        readFileSync(path.join(dir, "compared", "gsp-readouts.json"), "utf8"),
      ) as { answered: number; compare: { matched: number }; failures: string[] };
      assert.equal(second.answered, 2);
      assert.equal(second.compare.matched, 0);
      assert.equal(second.failures.length, 2);
    } finally {
      // Both servers close however the assertions end: an open handle would
      // keep the test process alive instead of reporting the failure.
      await served.close();
      await reference.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench --compare diffs the same grid across two servers without failing on a difference", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  const outDir = path.join(dir, "out");
  try {
    const config = writeConfig(dir);
    const served = await serve(createReferenceServer());
    // The second server answers correctly but returns the zero activation, so
    // every readout is 0 and the difference is exactly minus the first server's
    // readout. A difference is a transport observation, not a failed cell.
    const quiet: ConformanceServer = {
      id: "zeroed",
      apply: (request) => ({
        programId: programId(request.program),
        activation: new Float64Array(request.activation.length),
        clamped: [],
        budgetUsed: 0,
        budgetCap: 1,
      }),
    };
    const peer = await serve(quiet);
    try {
      const result = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--compare",
        peer.url,
        "--pack",
        packFile,
        "--out",
        outDir,
      ]);
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
      const report = JSON.parse(readFileSync(path.join(outDir, "gsp-readouts.json"), "utf8")) as {
        cells: { readouts: number[]; overBudget: boolean }[];
        complete: boolean;
        compare: {
          server: string;
          matched: number;
          reportsMatched: number;
          cells: {
            deltas: number[];
            readouts: number[];
            clamped: string[];
            budgetUsed: number;
            budgetCap: number;
            overBudget: boolean;
            reportsMatch: boolean;
          }[];
          summary: { axis: string; maxAbs: number; mean: number }[];
        };
      };
      assert.equal(report.complete, true);
      assert.equal(report.compare.server, peer.url);
      assert.equal(report.compare.matched, 2);
      assert.equal(report.compare.cells.length, 2);
      // The zeroed server answers correctly but reports a zero budget, so the
      // readout difference and the reported budget are both observations.
      assert.equal(report.compare.reportsMatched, 0);
      // Neither server spends above its cap here, and the report says so
      // per answer rather than leaving a reader to compare the two numbers.
      assert.ok(report.cells.every((cell) => cell.overBudget === false));
      for (const cell of report.compare.cells) {
        assert.equal(cell.reportsMatch, false);
        assert.deepEqual(cell.clamped, []);
        assert.equal(cell.budgetUsed, 0);
        assert.equal(cell.budgetCap, 1);
        assert.equal(cell.overBudget, false);
      }
      assert.match(result.stdout, /reports {5}0 of 2 cells agree on clamps and budget/);
      // The clamps agree (both empty), so the line names the budget, the one
      // field that changed, rather than repeating an equal clamp set.
      assert.match(
        result.stdout,
        /report {6}.*: budget first 1\.080\/1\.500 · second 0\.000\/1\.000/,
      );
      assert.doesNotMatch(result.stdout, /report {6}.*: clamps/);
      assert.deepEqual(report.compare.summary.map((entry) => entry.axis), [
        "caution",
        "formal",
        "hedging",
        "terse",
        "warm",
      ]);
      for (const [index, cell] of report.compare.cells.entries()) {
        assert.deepEqual(cell.readouts, [0, 0, 0, 0, 0]);
        assert.deepEqual(cell.deltas, report.cells[index]!.readouts.map((value) => -value));
      }
      const terse = report.compare.summary.find((entry) => entry.axis === "terse")!;
      assert.ok(terse.maxAbs > 1, JSON.stringify(terse));
      assert.match(result.stdout, /compare {5}\S+ · 2 of 2 cells matched · largest \|Δ\| 1\.080/);
      assert.match(result.stdout, /delta {7}second server − first server per cell/);
    } finally {
      await peer.close();
      await served.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a budget over its cap is flagged on both servers, not gated", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    // Both servers spend 2.000 against the same 1.500 cap, so the reports agree
    // and no per-cell line is printed: the aggregate `over` line is the only
    // place an over-cap budget appears, and it does not change the exit status.
    const over: ConformanceServer = {
      id: "over-cap",
      apply: (request) => ({ ...createReferenceServer().apply(request), budgetUsed: 2 }),
    };
    const first = await serve(over);
    const second = await serve(over);
    try {
      const result = await run([
        "bench",
        config,
        "--execute",
        "--url",
        first.url,
        "--compare",
        second.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "out"),
      ]);
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
      assert.match(result.stdout, /reports {5}2 of 2 cells agree on clamps and budget/);
      assert.match(
        result.stdout,
        /over {8}2 of 2 cells report a budget over its cap on the first server, 2 on the second/,
      );
      assert.doesNotMatch(result.stdout, /report {6}sigma_gs/);
      const report = JSON.parse(
        readFileSync(path.join(dir, "out", "gsp-readouts.json"), "utf8"),
      ) as {
        cells: { budgetUsed: number; overBudget: boolean }[];
        compare: { reportsMatched: number; cells: { budgetUsed: number; overBudget: boolean }[] };
      };
      assert.equal(report.compare.reportsMatched, 2);
      assert.equal(report.compare.cells[0]!.budgetUsed, 2);
      // The flag is in the file as well as the terminal: both servers spent
      // 2.000 of a 1.500 cap, so both cells carry the claim.
      assert.ok(report.cells.every((cell) => cell.overBudget === true));
      assert.ok(report.compare.cells.every((cell) => cell.overBudget === true));
    } finally {
      await second.close();
      await first.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the committed over-cap report names the claim on both servers", () => {
  // The page's over-cap transcript writes this file; reading it back keeps the
  // example from drifting away from the report the command produces.
  const text = readFileSync(
    path.join(root, "examples", "review-bot", "gsp-over-cap.json"),
    "utf8",
  );
  const report = JSON.parse(text) as {
    planned: number;
    answered: number;
    complete: boolean;
    failures: string[];
    cells: { budgetUsed: number; budgetCap: number; overBudget: boolean }[];
    compare: {
      reportsMatched: number;
      cells: { budgetUsed: number; budgetCap: number; overBudget: boolean }[];
    };
  };
  assert.equal(report.complete, true);
  assert.equal(report.answered, report.planned);
  assert.deepEqual(report.failures, []);
  assert.equal(report.cells.length, 2);
  for (const cell of report.cells) {
    assert.equal(cell.budgetCap, 3);
    assert.ok(Math.abs(cell.budgetUsed - 1.08) < 1e-12, String(cell.budgetUsed));
    assert.equal(cell.overBudget, false);
  }
  assert.equal(report.compare.reportsMatched, 0);
  for (const cell of report.compare.cells) {
    assert.equal(cell.budgetCap, 1.5);
    assert.ok(Math.abs(cell.budgetUsed - 2.16) < 1e-12, String(cell.budgetUsed));
    assert.equal(cell.overBudget, true);
  }
  // Readouts, not Run Records: no generation, model revision or timing to audit.
  assert.doesNotMatch(text, /"runId"|"generation"|"timings"/);
});

test("bench --compare --max-delta fails a difference above the tolerance", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const served = await serve(createReferenceServer());
    // Every readout against this server is zero, so the difference is the
    // first server's own readouts and terse is the largest at 1.080.
    const quiet: ConformanceServer = {
      id: "zeroed",
      apply: (request) => ({
        programId: programId(request.program),
        activation: new Float64Array(request.activation.length),
        clamped: [],
        budgetUsed: 0,
        budgetCap: 1,
      }),
    };
    const peer = await serve(quiet);
    try {
      const gated = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--compare",
        peer.url,
        "--max-delta",
        "0.001",
        "--pack",
        packFile,
        "--out",
        path.join(dir, "gated"),
      ]);
      // The grid is fully answered; what failed is agreement.
      assert.equal(gated.status, 3, `${gated.stdout}${gated.stderr}`);
      assert.match(
        gated.stdout,
        /tolerance {3}--max-delta 0\.001 · largest \|Δ\| 1\.080000 \(terse\) · outside/,
      );
      assert.match(gated.stdout, /RESULT {6}fail/);
      const report = JSON.parse(
        readFileSync(path.join(dir, "gated", "gsp-readouts.json"), "utf8"),
      ) as {
        complete: boolean;
        compare: { maxDelta: number | null; within: boolean };
      };
      assert.equal(report.complete, true);
      assert.equal(report.compare.maxDelta, 0.001);
      assert.equal(report.compare.within, false);

      const allowed = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--compare",
        peer.url,
        "--max-delta",
        "2",
        "--pack",
        packFile,
        "--out",
        path.join(dir, "allowed"),
      ]);
      assert.equal(allowed.status, 0, `${allowed.stdout}${allowed.stderr}`);
      assert.match(allowed.stdout, /· within/);
      assert.match(allowed.stdout, /RESULT {6}pass/);
      const permitted = JSON.parse(
        readFileSync(path.join(dir, "allowed", "gsp-readouts.json"), "utf8"),
      ) as { compare: { maxDelta: number | null; within: boolean } };
      assert.equal(permitted.compare.maxDelta, 2);
      assert.equal(permitted.compare.within, true);
    } finally {
      await peer.close();
      await served.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a server that reports a clamp on an unknown axis fails the cell", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const reference = await serve(createReferenceServer());
    const strange: ConformanceServer = {
      id: "unknown-clamp",
      apply: (request) => ({
        ...createReferenceServer().apply(request),
        clamped: ["nonexistent"],
      }),
    };
    const served = await serve(strange);
    try {
      const first = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "first"),
      ]);
      assert.equal(first.status, 3, `${first.stdout}${first.stderr}`);
      assert.match(
        first.stdout,
        /server reported a clamp on "nonexistent", which is not in the pack/,
      );
      const report = JSON.parse(
        readFileSync(path.join(dir, "first", "gsp-readouts.json"), "utf8"),
      ) as { cells: unknown[]; failures: string[] };
      assert.equal(report.cells.length, 0);
      assert.equal(report.failures.length, 2);

      // The compare server's report is checked the same way, and the failure
      // names the transport it came from.
      const compared = await run([
        "bench",
        config,
        "--execute",
        "--url",
        reference.url,
        "--compare",
        served.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "compared"),
      ]);
      assert.equal(compared.status, 3, `${compared.stdout}${compared.stderr}`);
      assert.match(
        compared.stdout,
        /compare server \S+ reported a clamp on "nonexistent", which is not in the pack/,
      );
      const second = JSON.parse(
        readFileSync(path.join(dir, "compared", "gsp-readouts.json"), "utf8"),
      ) as { answered: number; compare: { matched: number }; failures: string[] };
      assert.equal(second.answered, 2);
      assert.equal(second.compare.matched, 0);
      assert.equal(second.failures.length, 2);
    } finally {
      await served.close();
      await reference.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a server that reports a clamp the program never asks for fails the cell", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const reference = await serve(createReferenceServer());
    // The cell's program is a push with no clamp term, so `terse` is a pack
    // axis this program never asked to clamp: the report is a guardrail the
    // cell never installed, which the unknown-name check cannot see.
    const phantom: ConformanceServer = {
      id: "phantom-clamp",
      apply: (request) => ({ ...createReferenceServer().apply(request), clamped: ["terse"] }),
    };
    const served = await serve(phantom);
    try {
      const first = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "first"),
      ]);
      assert.equal(first.status, 3, `${first.stdout}${first.stderr}`);
      assert.match(
        first.stdout,
        /server reported a clamp on "terse", but the program has no clamp term on it/,
      );
      const report = JSON.parse(
        readFileSync(path.join(dir, "first", "gsp-readouts.json"), "utf8"),
      ) as { cells: unknown[]; failures: string[] };
      assert.equal(report.cells.length, 0);
      assert.equal(report.failures.length, 2);

      // The compare server's report is held to the same rule, and the failure
      // names the transport that made the claim.
      const compared = await run([
        "bench",
        config,
        "--execute",
        "--url",
        reference.url,
        "--compare",
        served.url,
        "--pack",
        packFile,
        "--out",
        path.join(dir, "compared"),
      ]);
      assert.equal(compared.status, 3, `${compared.stdout}${compared.stderr}`);
      assert.match(
        compared.stdout,
        /compare server \S+ reported a clamp on "terse", but the program has no clamp term on it/,
      );
      const second = JSON.parse(
        readFileSync(path.join(dir, "compared", "gsp-readouts.json"), "utf8"),
      ) as { answered: number; compare: { matched: number }; failures: string[] };
      assert.equal(second.answered, 2);
      assert.equal(second.compare.matched, 0);
      assert.equal(second.failures.length, 2);
    } finally {
      await served.close();
      await reference.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench --max-delta without --compare, or without a number, is a usage error", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const alone = await run([
      "bench",
      config,
      "--execute",
      "--url",
      "http://127.0.0.1:1",
      "--max-delta",
      "0.001",
      "--pack",
      packFile,
      "--out",
      path.join(dir, "alone"),
    ]);
    assert.equal(alone.status, 2);
    assert.match(alone.stderr, /--max-delta needs --compare/);

    // A tolerance has to be a number a check can gate on; `auto` is refused
    // rather than silently treated as zero or infinity.
    const word = await run([
      "bench",
      config,
      "--execute",
      "--url",
      "http://127.0.0.1:1",
      "--compare",
      "http://127.0.0.1:2",
      "--max-delta",
      "auto",
      "--pack",
      packFile,
      "--out",
      path.join(dir, "word"),
    ]);
    assert.equal(word.status, 2);
    assert.match(word.stderr, /finite non-negative number, got "auto"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a compare server that answers for another program fails the cell", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  const outDir = path.join(dir, "out");
  try {
    const config = writeConfig(dir);
    const served = await serve(createReferenceServer());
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
    const peer = await serve(wrong);
    try {
      const result = await run([
        "bench",
        config,
        "--execute",
        "--url",
        served.url,
        "--compare",
        peer.url,
        "--pack",
        packFile,
        "--out",
        outDir,
      ]);
      assert.equal(result.status, 3);
      const report = JSON.parse(readFileSync(path.join(outDir, "gsp-readouts.json"), "utf8")) as {
        answered: number;
        complete: boolean;
        compare: { matched: number };
        failures: string[];
      };
      // The first server answered every cell, so the grid is answered but not
      // complete: the comparison cell is missing and the exit status says so.
      assert.equal(report.answered, 2);
      assert.equal(report.compare.matched, 0);
      assert.equal(report.complete, false);
      assert.equal(report.failures.length, 2);
      assert.match(report.failures[0]!, /compare server .* answered for program 000000000000/);
    } finally {
      await peer.close();
      await served.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bench --compare without --url is a usage error, not a one-server diff", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-bench-gsp-"));
  try {
    const config = writeConfig(dir);
    const result = await run([
      "bench",
      config,
      "--execute",
      "--compare",
      "http://127.0.0.1:1",
      "--pack",
      packFile,
      "--out",
      path.join(dir, "out"),
    ]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--compare needs --url/);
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
