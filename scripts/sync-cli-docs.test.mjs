import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  BEGIN,
  checkExamples,
  docTableDrift,
  gspReplayPort,
  listProductDocs,
  main,
  parseHelp,
  parseTranscript,
  renderTable,
  runHelp,
  tableRange,
} from "./sync-cli-docs.mjs";

const root = path.resolve(import.meta.dirname, "..");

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

test("gspReplayPort reads the replay directive and refuses a bad port", () => {
  assert.equal(gspReplayPort("# CLI\n\nNo server here.\n"), null);
  assert.equal(gspReplayPort("<!-- replay: gsp-server 8787 -->\n"), 8787);
  assert.throws(() => gspReplayPort("<!-- replay: gsp-server 99999 -->\n"), /usable port/);
});

test("listProductDocs covers both published sections", async () => {
  const rels = (await listProductDocs()).map((file) =>
    path.relative(root, file).split(path.sep).join("/"),
  );
  assert.deepEqual(rels, ["docs/product/cli/README.md", "docs/product/cockpit/README.md"]);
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
