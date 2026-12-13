import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const pack = path.join(root, "examples", "review-bot", "pack.json");

/**
 * A synthetic runner: it computes its own readouts from the program's ticks, so
 * the test measures the plumbing (job in, Run Record out, readouts used) and not
 * a model. The readout is deliberately quadratic, which makes δ non-zero.
 */
function runnerScript(dir: string, mode: "honest" | "wrong-program"): string {
  const core = pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href;
  const file = path.join(dir, `runner-${mode}.mjs`);
  writeFileSync(
    file,
    `import { programId, runRecordToJson } from ${JSON.stringify(core)};
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const totals = {};
for (const entry of job.program.terms) {
  if (entry.op === "add") totals[entry.axis] = (totals[entry.axis] ?? 0) + entry.c / 8;
}
const total = Object.values(totals).reduce((sum, value) => sum + value, 0);
const readouts = job.pack.axes.map((axis) => (totals[axis.id] ?? 0) + 0.1 * total * total);
const record = {
  runId: "run-interaction",
  ts: "2026-12-10T00:00:00.000Z",
  programId: ${mode === "honest" ? "programId(job.program)" : '"0".repeat(64)'},
  packHash: job.program.pack,
  backend: { kind: "activation", model: "synthetic-runner", revision: "0" },
  seed: 1,
  promptHash: "probe",
  params: {},
  output: "synthetic",
  tokens: { prompt: 0, completion: 0 },
  timings: { ttftMs: 0, tps: 0 },
  readouts,
  client: { version: "0.1.0" },
};
process.stdout.write(JSON.stringify(runRecordToJson(record)));
`,
    "utf8",
  );
  return file;
}

function run(argv: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cli, ...argv], { cwd: root, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("interaction --runner measures the runner's readouts and labels their source", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-interaction-"));
  try {
    const runner = runnerScript(dir, "honest");
    const result = run([
      "interaction",
      pack,
      "--runner",
      `node ${JSON.stringify(runner)}`,
      "--json",
    ]);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout) as {
      source?: string;
      probe?: string;
      maxDefect?: number;
      matrix?: number[][];
      symmetric?: boolean;
      zeroOnEmpty?: boolean;
      order?: { measured?: boolean };
      note?: string;
    };
    assert.equal(report.source, "runner");
    assert.match(report.probe ?? "", /runner-supplied readouts/);
    assert.match(report.note ?? "", /gimbal ran no model/);
    // The runner's quadratic readout makes δ non-zero, so a matrix of zeros
    // would mean the readouts never reached the estimator. The diagonal is
    // B(2p), not B(p): it must be measured rather than left at zero.
    assert.ok((report.maxDefect ?? 0) > 0);
    assert.ok((report.matrix ?? []).every((row, index) => (row[index] ?? 0) > 0));
    assert.equal(report.symmetric, true);
    assert.equal(report.zeroOnEmpty, true);
    // G5 needs a readout for p ⊕ q; this runner answered for the probe programs
    // only, so the report must say it was not measured rather than claim 0.
    assert.deepEqual(report.order, { measured: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("interaction --runner refuses a record that names another program", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gimbal-interaction-wrong-"));
  try {
    const runner = runnerScript(dir, "wrong-program");
    const result = run(["interaction", pack, "--runner", `node ${JSON.stringify(runner)}`]);
    assert.equal(result.status, 3);
    assert.match(result.stdout, /record is for program/);
    assert.match(result.stdout, /RESULT\s+fail/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the default interaction probe is still the exact core, not the runner", () => {
  const result = run(["interaction", pack, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout) as { source?: string; probe?: string };
  assert.equal(report.source, "synthetic");
  assert.match(report.probe ?? "", /no model was run/);
});

interface GspTestServer {
  readonly url: string;
  close(): Promise<void>;
}

/**
 * A real HTTP server over the GSP codec, not a mock of the client. `reference`
 * answers from the exact core; `broken` adds a shift that grows with the term
 * count so a merge is not the sum of its parts; `wrong-program` names another
 * program in every answer.
 */
async function gspServer(
  mode: "reference" | "broken" | "wrong-program" | "report-only" | "silent-clamps",
): Promise<GspTestServer> {
  const core = await import(
    pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href
  );
  const reference = core.createReferenceServer();
  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/gsp/v0/apply") {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "no route" }));
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const decoded = core.decodeGspRequest(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      const answer = await reference.apply(decoded);
      const result =
        mode === "broken"
          ? (() => {
              // The answer depends on the declared order, so `p ⊕ q` and `q ⊕ p`
              // differ and δ's symmetry law must fail. The reference server is
              // deterministic and order-independent, so this is the bug.
              const order = decoded.program.order as readonly string[];
              const last = order[order.length - 1];
              const rank =
                last === undefined
                  ? 0
                  : decoded.pack.axes.findIndex((axis: { id: string }) => axis.id === last);
              return {
                ...answer,
                activation: answer.activation.map(
                  (value: number) => value + 0.001 * Math.max(0, rank),
                ),
              };
            })()
          : mode === "wrong-program"
            ? { ...answer, programId: "0".repeat(64) }
            : mode === "report-only"
              // Same activation, different budget: a report disagreement that
              // the readout comparison cannot see.
              ? { ...answer, budgetUsed: 0 }
              : mode === "silent-clamps"
                // The activation is the reference's, but the report drops every
                // clamp: a disagreement only in the clamp field.
                ? { ...answer, clamped: [] }
                : answer;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(core.encodeGspResponse(result)));
    } catch (error) {
      // A refusal, not a hang: a test server bug must fail the test quickly.
      response.statusCode = 500;
      response.end(JSON.stringify({ error: String(error) }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** `spawnSync` would block the in-process server, so the CLI runs asynchronously. */
function runAsync(
  argv: readonly string[],
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...argv], { cwd: root });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("interaction --url measures G4 over a GSP server and labels the source", async () => {
  const server = await gspServer("reference");
  try {
    const result = await runAsync(["interaction", pack, "--url", server.url, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout) as {
      source?: string;
      probe?: string;
      note?: string;
      maxDefect?: number;
      matrix?: number[][];
      symmetric?: boolean;
      zeroOnEmpty?: boolean;
      order?: { measured?: boolean };
    };
    assert.equal(report.source, "server");
    assert.match(report.probe ?? "", /activations from the server/);
    assert.match(report.note ?? "", /gimbal ran no model/);
    assert.equal(report.symmetric, true);
    assert.equal(report.zeroOnEmpty, true);
    // The reference server runs the same exact core, so the whole map is the
    // synthetic one: this checks the transport, not a model. A missing self-merge
    // would leave the diagonal at zero and fail this comparison.
    const synthetic = run(["interaction", pack, "--json"]);
    assert.equal(synthetic.status, 0, synthetic.stderr);
    const same = JSON.parse(synthetic.stdout) as { maxDefect?: number; matrix?: number[][] };
    assert.ok(Math.abs((report.maxDefect ?? 0) - (same.maxDefect ?? 0)) < 1e-12);
    assert.deepEqual(report.matrix, same.matrix);
    assert.deepEqual(report.order, { measured: false });

    // A runner and a server are alternatives, not a combination.
    const both = run(["interaction", pack, "--runner", "node nope.mjs", "--url", server.url]);
    assert.equal(both.status, 2);
    assert.match(both.stderr, /not both/);
  } finally {
    await server.close();
  }
});

test("interaction --url --compare diffs two servers' maps without failing on agreement", async () => {
  const first = await gspServer("reference");
  const second = await gspServer("reference");
  try {
    const result = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--max-delta",
      "0",
      "--json",
    ]);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout) as {
      compare: {
        server: string;
        maxDelta: number | null;
        within: boolean;
        largest: number;
        worst: { row: string; col: string };
        deltas: number[][];
      } | null;
    };
    assert.notEqual(report.compare, null);
    assert.equal(report.compare!.server, second.url);
    assert.equal(report.compare!.maxDelta, 0);
    assert.equal(report.compare!.within, true);
    assert.equal(report.compare!.largest, 0);
    assert.equal(report.compare!.deltas.length, 5);
    assert.ok(report.compare!.deltas.every((row) => row.every((value) => value === 0)));

    const terminal = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--max-delta",
      "0",
    ]);
    assert.equal(terminal.status, 0, terminal.stderr);
    assert.match(terminal.stdout, /tolerance {3}--max-delta 0 · largest \|Δ\| 0\.000000 \(\w+\/\w+\) · within/);
    assert.match(terminal.stdout, /RESULT {6}pass/);
  } finally {
    await second.close();
    await first.close();
  }
});

test("interaction --compare --max-delta fails when the second server's map differs", async () => {
  const first = await gspServer("reference");
  const second = await gspServer("broken");
  try {
    const result = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--max-delta",
      "0",
    ]);
    // The first server's laws still hold; what failed is agreement with the
    // second, and the report has to say that rather than blaming symmetry.
    assert.equal(result.status, 3, result.stderr);
    assert.match(result.stdout, /symmetric {3}yes/);
    assert.match(result.stdout, /compare {5}\S+ · largest \|Δ\|/);
    assert.match(result.stdout, /tolerance {3}--max-delta 0 · largest \|Δ\| \d\.\d{6} \(\w+\/\w+\) · outside/);
    assert.match(result.stdout, /RESULT {6}fail/);

    const json = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--max-delta",
      "0",
      "--json",
    ]);
    const report = JSON.parse(json.stdout) as {
      laws: boolean;
      compare: { within: boolean; largest: number; maxDelta: number | null } | null;
    };
    assert.equal(report.laws, true);
    assert.equal(report.compare!.within, false);
    assert.equal(report.compare!.maxDelta, 0);
    assert.ok(report.compare!.largest > 0);
  } finally {
    await second.close();
    await first.close();
  }
});

test("interaction --compare reports clamp and budget differences without gating on them", async () => {
  const first = await gspServer("reference");
  const second = await gspServer("report-only");
  try {
    const result = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--max-delta",
      "0",
    ]);
    // The activations agree exactly, so the tolerance gate passes; the second
    // server's budget does not, and that is reported rather than gated.
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /tolerance {3}--max-delta 0 · largest \|Δ\| 0\.000000 \(\w+\/\w+\) · within/);
    // The empty program uses no budget on either server, so it is the one
    // program that agrees; every other program is reported and none is gated.
    assert.match(result.stdout, /reports {5}1 of 31 programs agree on clamps and budget/);
    // The clamp sets agree on both servers, so the line names the budget and
    // marks the first server's spend above its own cap.
    assert.match(
      result.stdout,
      /report {6}(caution|formal|hedging|terse|warm): budget first \d\.\d{3}\/\d\.\d{3} \(over cap\) · second 0\.000\/\d\.\d{3}/,
    );
    assert.doesNotMatch(result.stdout, /report {6}.*: clamps/);
    assert.match(
      result.stdout,
      /over {8}29 of 31 programs report a budget over its cap on the first server, 0 on the second/,
    );
    assert.match(result.stdout, /RESULT {6}pass/);

    const json = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--max-delta",
      "0",
      "--json",
    ]);
    const report = JSON.parse(json.stdout) as {
      compare: {
        within: boolean;
        reportsMatched: number;
        reports: {
          program: string;
          match: boolean;
          first: { clamped: string[]; budgetUsed: number; budgetCap: number; overBudget: boolean };
          second: { clamped: string[]; budgetUsed: number; overBudget: boolean };
        }[];
      } | null;
    };
    assert.equal(report.compare!.within, true);
    assert.equal(report.compare!.reportsMatched, 1);
    // Every program both servers answered is in the comparison, so a program
    // missing from it cannot silently count as agreeing.
    assert.equal(report.compare!.reports.length, 31);
    const mismatched = report.compare!.reports.filter((entry) => entry.program !== "empty");
    assert.equal(mismatched.length, 30);
    for (const entry of mismatched) {
      assert.equal(entry.match, false, entry.program);
      assert.equal(entry.second.budgetUsed, 0, entry.program);
      assert.notEqual(entry.first.budgetUsed, 0, entry.program);
      // The zeroed server spends nothing, so no program is over its cap there.
      assert.equal(entry.second.overBudget, false, entry.program);
    }
    // The flag follows the numbers, not the mismatch: the probe is above the
    // 1.500 cap on most axes, but `hedging` spends 1.480 and the empty program
    // spends nothing, so both are reported as under cap on the first server.
    const overOnFirst = new Map(
      report.compare!.reports.map((entry) => [entry.program, entry.first.overBudget]),
    );
    assert.equal(overOnFirst.get("caution"), true);
    assert.equal(overOnFirst.get("hedging"), false);
    assert.equal(overOnFirst.get("empty"), false);
    assert.deepEqual(
      report.compare!.reports.slice(0, 5).map((entry) => entry.program),
      ["caution", "formal", "hedging", "terse", "warm"],
    );
  } finally {
    await second.close();
    await first.close();
  }
});

test("interaction --compare names the clamp field when only the clamps differ", async () => {
  const first = await gspServer("reference");
  const second = await gspServer("silent-clamps");
  try {
    const result = await runAsync(["interaction", pack, "--url", first.url, "--compare", second.url]);
    // Every probe program clamps its own axis on the reference server and the
    // second reports none, so the empty program is the one that agrees.
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /reports {5}1 of 31 programs agree on clamps and budget/);
    // Every clamp-only difference is one fact, so it is counted on one line
    // rather than repeated as a `report` row per program.
    assert.match(
      result.stdout,
      /clamps {6}30 of 31 programs report a different clamp set and the same budget/,
    );
    assert.doesNotMatch(result.stdout, /report {6}/);
    // The per-program pairs are not lost, only moved: --json still carries each
    // program's clamp set on both servers.
    const json = await runAsync([
      "interaction",
      pack,
      "--url",
      first.url,
      "--compare",
      second.url,
      "--json",
    ]);
    const report = JSON.parse(json.stdout) as {
      compare: {
        reports: { program: string; first: { clamped: string[] }; second: { clamped: string[] } }[];
      };
    };
    assert.equal(report.compare.reports.length, 31);
    const caution = report.compare.reports.find((entry) => entry.program === "caution")!;
    assert.deepEqual(caution.first.clamped, ["caution"]);
    assert.deepEqual(caution.second.clamped, []);
    // The flag is about spend against the cap, not about the clamp difference.
    assert.match(
      result.stdout,
      /over {8}29 of 31 programs report a budget over its cap on the first server, 29 on the second/,
    );
  } finally {
    await second.close();
    await first.close();
  }
});

/** An answer that reports a pack axis the program has no clamp term on. */
test("interaction --url refuses a clamp the program never asked for", async () => {
  const core = await import(
    pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href
  );
  const reference = core.createReferenceServer();
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const decoded = core.decodeGspRequest(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    const answer = reference.apply(decoded);
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify(core.encodeGspResponse({ ...answer, clamped: ["caution"] })),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  try {
    const result = await runAsync([
      "interaction",
      pack,
      "--url",
      `http://127.0.0.1:${address.port}`,
    ]);
    assert.equal(result.status, 3, result.stderr);
    assert.match(
      result.stdout,
      /server reported a clamp on "caution", but the program has no clamp term on it/,
    );
    assert.match(result.stdout, /RESULT\s+fail/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("interaction --compare without --url, and --max-delta without --compare, are usage errors", () => {
  const noUrl = run(["interaction", pack, "--compare", "http://127.0.0.1:1"]);
  assert.equal(noUrl.status, 2);
  assert.match(noUrl.stderr, /--compare needs --url/);

  const noCompare = run([
    "interaction",
    pack,
    "--url",
    "http://127.0.0.1:1",
    "--max-delta",
    "0.1",
  ]);
  assert.equal(noCompare.status, 2);
  assert.match(noCompare.stderr, /--max-delta needs --compare/);
});

test("interaction --url refuses a clamp on an axis the pack does not have", async () => {
  const core = await import(
    pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href
  );
  const reference = core.createReferenceServer();
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const decoded = core.decodeGspRequest(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    const answer = reference.apply(decoded);
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify(
        core.encodeGspResponse({ ...answer, clamped: ["nonexistent"] }),
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  try {
    const result = await runAsync([
      "interaction",
      pack,
      "--url",
      `http://127.0.0.1:${address.port}`,
    ]);
    assert.equal(result.status, 3, result.stderr);
    assert.match(
      result.stdout,
      /server reported a clamp on "nonexistent", which is not in the pack/,
    );
    assert.match(result.stdout, /RESULT\s+fail/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("interaction --url fails on an order-dependent server and refuses another program", async () => {
  const broken = await gspServer("broken");
  try {
    const result = await runAsync(["interaction", pack, "--url", broken.url, "--json"]);
    assert.equal(result.status, 3, result.stderr);
    const report = JSON.parse(result.stdout) as {
      symmetric?: boolean;
      laws?: boolean;
      matrix?: number[][];
    };
    assert.equal(report.symmetric, false);
    assert.equal(report.laws, false);
    assert.notEqual(report.matrix?.[0]?.[1], report.matrix?.[1]?.[0]);
  } finally {
    await broken.close();
  }

  const wrong = await gspServer("wrong-program");
  try {
    const result = await runAsync(["interaction", pack, "--url", wrong.url]);
    assert.equal(result.status, 3, result.stderr);
    assert.match(result.stdout, /server answered for program/);
    assert.match(result.stdout, /RESULT\s+fail/);
  } finally {
    await wrong.close();
  }
});
