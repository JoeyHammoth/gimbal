import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  BEGIN,
  checkExamples,
  docTableDrift,
  gspReplayPorts,
  gspReplayServers,
  listProductDocs,
  main,
  parseHelp,
  parseTranscript,
  renderTable,
  replayServerDrift,
  runHelp,
  tableRange,
} from "./sync-cli-docs.mjs";

const root = path.resolve(import.meta.dirname, "..");

test("the seeded-server table lists exactly the servers `gimbal serve --break` accepts", async () => {
  const { seededBugs } = await import("../packages/core/dist/src/index.js");
  const page = await readFile(path.join(root, "docs", "product", "cli", "README.md"), "utf8");
  const header = "| `--break` | The guarantee it breaks |";
  const start = page.indexOf(header);
  assert.notEqual(start, -1, "the CLI page has no seeded-server table");
  const rowsStart = page.indexOf("\n", start) + 1;
  const end = page.indexOf("\n\n", rowsStart);
  assert.notEqual(end, -1, "the seeded-server table has no end");
  const listed = [...page.slice(rowsStart, end).matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map(
    (match) => match[1],
  );
  assert.deepEqual(listed.sort(), seededBugs().map((bug) => bug.id).sort());
});

function helpLine(command, description) {
  return `  ${command.padEnd(32)}${description}`;
}

const HELP = [
  "Usage: gimbal <command>",
  "",
  "COMMANDS",
  helpLine("init [dir]", "Scaffold .steer.yaml"),
  "        --force",
  helpLine("axes check <pack.json>", "Gram matrix, kappa"),
  "        --min-angle 20",
  "        --json",
  "",
  "EXIT CODES",
  "  0  ok",
  "",
].join("\n");

test("parseHelp reads commands and the options indented under them", () => {
  assert.deepEqual(parseHelp(HELP), [
    { command: "init [dir]", description: "Scaffold .steer.yaml", options: ["--force"] },
    {
      command: "axes check <pack.json>",
      description: "Gram matrix, kappa",
      options: ["--min-angle 20", "--json"],
    },
  ]);
});

test("parseHelp refuses help text without a COMMANDS section", () => {
  assert.throws(() => parseHelp("Usage: gimbal <command>\n"), /COMMANDS section/);
});

test("renderTable escapes a pipe in an option so the row keeps its shape", () => {
  const table = renderTable([
    { command: "axes ortho", description: "Orthogonalize", options: ["[--mode gs|lowdin]"] },
  ]);
  assert.equal(
    table,
    [
      "| Command | What it does | Options |",
      "|---|---|---|",
      "| `axes ortho` | Orthogonalize | `[--mode gs\\|lowdin]` |",
    ].join("\n"),
  );
});

test("tableRange returns null for a page without a generated block", () => {
  assert.equal(tableRange("# CLI\n\nNo table here.\n"), null);
});

test("tableRange refuses half a generated block", () => {
  assert.throws(() => tableRange(`${BEGIN}\n| ... |\n`), /half a generated block/);
});

test("parseTranscript keeps each command with the output below it", () => {
  const steps = parseTranscript("$ gimbal version\n0.1.0\n$ echo $?\n0\n");
  assert.deepEqual(steps, [
    { command: "gimbal version", expected: ["0.1.0"] },
    { command: "echo $?", expected: ["0"] },
  ]);
});

test("parseTranscript refuses a bare `$` line", () => {
  assert.throws(() => parseTranscript("$\n"), /bare `\$`/);
});

test("checkExamples accepts a transcript that replays", async () => {
  const pkg = JSON.parse(await readFile(path.join(root, "packages/cli/package.json"), "utf8"));
  const result = checkExamples(`\`\`\`console\n$ gimbal version\n${pkg.version}\n\`\`\`\n`);
  assert.deepEqual(result.errors, []);
  assert.equal(result.ran, 1);
});

test("checkExamples rejects output that drifted", () => {
  const result = checkExamples("```console\n$ gimbal version\n0.0.0-not-the-version\n```\n");
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /output drifted/);
});

test("checkExamples rejects a wrong exit status", () => {
  const result = checkExamples(
    "```console\n$ gimbal axes check examples/review-bot/pack.json\n$ echo $?\n0\n```\n",
  );
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /expected exit 0, .* exited 3/);
});

test("checkExamples skips setup lines instead of running them", () => {
  const result = checkExamples("```console\n$ pnpm install\n$ pnpm serve\n```\n");
  assert.deepEqual(result.errors, []);
  assert.equal(result.ran, 0);
});

test("gspReplayServers keeps the seeded bug an annotation names", () => {
  assert.deepEqual(gspReplayServers("<!-- replay: gsp-server 8787 -->\n"), [
    { port: 8787, bug: null },
  ]);
  assert.deepEqual(
    gspReplayServers("<!-- replay: gsp-server 8789 break=quantized-activation -->\n"),
    [{ port: 8789, bug: "quantized-activation" }],
  );
});

test("gspReplayServers refuses one port annotated as two different servers", () => {
  const markdown =
    "<!-- replay: gsp-server 8789 break=quantized-activation -->\n" +
    "<!-- replay: gsp-server 8789 -->\n";
  assert.throws(() => gspReplayServers(markdown), /annotated with two different servers/);
});

test("gspReplayPorts reads every replay directive and refuses a bad port", () => {
  assert.deepEqual(gspReplayPorts("# CLI\n\nNo server here.\n"), []);
  assert.deepEqual(gspReplayPorts("<!-- replay: gsp-server 8787 -->\n"), [8787]);
  assert.deepEqual(
    gspReplayPorts("<!-- replay: gsp-server 8787 -->\n<!-- replay: gsp-server 8788 -->\n"),
    [8787, 8788],
  );
  assert.throws(() => gspReplayPorts("<!-- replay: gsp-server 99999 -->\n"), /usable port/);
});

const BLOCK = (command) => "```console\n$ " + command + "\n```\n";

test("replayServerDrift accepts a block whose server is annotated", () => {
  const markdown = `<!-- replay: gsp-server 8787 -->\n${BLOCK(
    "gimbal bench plan.yaml --execute --url http://127.0.0.1:8787 --pack pack.json --out out",
  )}`;
  assert.deepEqual(replayServerDrift(markdown), []);
});

test("replayServerDrift refuses a server the page never starts, naming the port", () => {
  const markdown = BLOCK("gimbal conformance --url http://127.0.0.1:8787");
  const errors = replayServerDrift(markdown);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /:8787/);
  assert.match(errors[0], /replay: gsp-server 8787/);
});

test("replayServerDrift refuses an annotation no block calls", () => {
  const errors = replayServerDrift("<!-- replay: gsp-server 8788 -->\n");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /8788.*no console block calls/);
});

test("replayServerDrift requires an annotation for each compared server", () => {
  const command =
    "gimbal bench plan.yaml --execute --url http://127.0.0.1:8787 --compare http://127.0.0.1:8788 --pack pack.json --out out";
  const one = replayServerDrift(`<!-- replay: gsp-server 8787 -->\n${BLOCK(command)}`);
  assert.equal(one.length, 1);
  assert.match(one[0], /:8788/);

  const both = replayServerDrift(
    `<!-- replay: gsp-server 8787 -->\n<!-- replay: gsp-server 8788 -->\n${BLOCK(command)}`,
  );
  assert.deepEqual(both, []);
});

test("replayServerDrift refuses a remote URL it cannot start", () => {
  const errors = replayServerDrift(
    "<!-- replay: gsp-server 8787 -->\n" +
      BLOCK(
        "gimbal bench plan.yaml --execute --url http://127.0.0.1:8787 --compare https://steering.example.com --pack p --out o",
      ),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /not a local server/);
});

test("listProductDocs covers every published section", async () => {
  const rels = (await listProductDocs()).map((file) =>
    path.relative(root, file).split(path.sep).join("/"),
  );
  assert.deepEqual(rels, [
    "docs/product/cli/README.md",
    "docs/product/cockpit/README.md",
    "docs/product/tutorials/README.md",
  ]);
});

test("docTableDrift accepts the published table and rejects a changed cell", async () => {
  const cliDoc = (await listProductDocs()).find((file) => file.endsWith("cli/README.md"));
  const markdown = await readFile(cliDoc, "utf8");
  const table = renderTable(parseHelp(runHelp()));

  assert.deepEqual(docTableDrift(markdown, table), []);

  const drifted = markdown.replace("| `init [dir]` |", "| `init` |");
  assert.notEqual(drifted, markdown);
  assert.equal(docTableDrift(drifted, table).length, 1);
});

test("--check passes on the pages this repository publishes", async () => {
  assert.equal(await main(["--check"]), 0);
});

test("the published pages annotate every server their blocks call", async () => {
  for (const file of await listProductDocs()) {
    assert.deepEqual(replayServerDrift(await readFile(file, "utf8")), [], file);
  }
});

test("the published CLI page replays a failing comparison against a broken server", async () => {
  const cliDoc = (await listProductDocs()).find((file) => file.endsWith("cli/README.md"));
  const servers = gspReplayServers(await readFile(cliDoc, "utf8"));
  // A page that shows a comparison failing has to start the server it failed
  // against; an annotation without a break would replay as agreement.
  assert.ok(
    servers.some((server) => server.bug === "quantized-activation"),
    JSON.stringify(servers),
  );
});
