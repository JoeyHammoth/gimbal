#!/usr/bin/env node
/**
 * Keep the CLI reference true to the CLI.
 *
 * Two jobs, both against `docs/product/cli/README.md`:
 *
 * 1. The command table between the `commands:begin` / `commands:end` markers is
 *    generated from `gimbal help`, so the page cannot list a command or a flag
 *    the CLI does not have.
 * 2. Every ```console block is executed from the repository root and compared
 *    with the transcript the page shows — combined stdout and stderr, and the
 *    exit status where the page prints `$ echo $?`.
 *
 *   node scripts/sync-cli-docs.mjs          rewrite the table
 *   node scripts/sync-cli-docs.mjs --check  fail on table or example drift
 *
 * `--check` is what CI runs. It needs `pnpm build` first.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const docPath = path.join(root, "docs", "product", "cli", "README.md");
const check = process.argv.includes("--check");

const BEGIN =
  "<!-- commands:begin (generated from `gimbal help`; run `node scripts/sync-cli-docs.mjs`) -->";
const END = "<!-- commands:end -->";

if (!existsSync(path.join(root, "packages", "cli", "dist", "src", "index.js"))) {
  console.error("cli docs: packages/cli/dist is missing; run `pnpm build` first");
  process.exit(1);
}

function fail(message) {
  console.error(`cli docs: ${message}`);
  process.exit(1);
}

function runHelp() {
  const result = spawnSync(process.execPath, [cli, "help"], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) fail(`\`gimbal help\` exited ${result.status}`);
  return result.stdout;
}

/**
 * The help text is a fixed two-column layout: a command at column 2, its
 * description at column 34, and option lines indented by eight spaces.
 */
function parseHelp(text) {
  const afterHeading = text.indexOf("\nCOMMANDS\n");
  const beforeExit = text.indexOf("\nEXIT CODES\n");
  if (afterHeading === -1 || beforeExit === -1 || beforeExit < afterHeading) {
    fail("could not find the COMMANDS section in `gimbal help`");
  }
  const body = text.slice(afterHeading + "\nCOMMANDS\n".length, beforeExit);
  const entries = [];
  for (const line of body.split("\n")) {
    if (line.trim() === "") continue;
    if (/^ {8}\S/.test(line)) {
      if (entries.length === 0) fail(`option line before any command: ${line.trim()}`);
      entries[entries.length - 1].options.push(line.trim());
      continue;
    }
    const command = line.slice(2, 34).trim();
    const description = line.slice(34).trim();
    if (command === "" || description === "") fail(`cannot parse help line: ${line}`);
    entries.push({ command, description, options: [] });
  }
  if (entries.length === 0) fail("`gimbal help` listed no commands");
  return entries;
}

function renderTable(entries) {
  const rows = entries.map((entry) => {
    const options =
      entry.options.length === 0
        ? ""
        : `\`${entry.options.join(" ").replaceAll("|", "\\|")}\``;
    return `| \`${entry.command}\` | ${entry.description} | ${options} |`;
  });
  return ["| Command | What it does | Options |", "|---|---|---|", ...rows].join("\n");
}

function tableRange(markdown) {
  const begin = markdown.indexOf(BEGIN);
  const end = markdown.indexOf(END);
  if (begin === -1 || end === -1 || end < begin) {
    fail(`missing ${BEGIN} / ${END} markers in ${path.relative(root, docPath)}`);
  }
  return { begin, end, current: markdown.slice(begin + BEGIN.length, end).trim() };
}

/** Parse one ```console block into commands and the output each claims. */
function parseTranscript(block) {
  const steps = [];
  let current = null;
  for (const raw of block.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (line.startsWith("$ ")) {
      current = { command: line.slice(2), expected: [] };
      steps.push(current);
    } else if (line === "$") {
      fail("a console line is a bare `$`; write the command after it");
    } else if (current !== null) {
      if (line === "" && current.expected.length === 0) continue;
      current.expected.push(line);
    } else if (line.trim() !== "") {
      fail(`console output with no command above it: ${line.trim()}`);
    }
  }
  for (const step of steps) {
    while (step.expected.length > 0 && step.expected[step.expected.length - 1].trim() === "") {
      step.expected.pop();
    }
  }
  return steps;
}

/** `gimbal` in an example means the checkout's entry point, not a binary on PATH. */
function shellCommand(command) {
  if (command === "gimbal") return `node ${JSON.stringify(cli)}`;
  if (command.startsWith("gimbal ")) {
    return `node ${JSON.stringify(cli)} ${command.slice("gimbal ".length)}`;
  }
  return command;
}

const SETUP = [/^pnpm (?:install|build)(?:\s|$)/, /^alias\s/];

function diff(expected, actual) {
  const want = expected.split("\n");
  const got = actual.split("\n");
  const lines = [];
  for (let i = 0; i < Math.max(want.length, got.length); i += 1) {
    if (want[i] === got[i]) continue;
    if (want[i] !== undefined) lines.push(`    expected: ${want[i]}`);
    if (got[i] !== undefined) lines.push(`    actual:   ${got[i]}`);
    break;
  }
  return lines.join("\n");
}

function checkExamples(markdown, errors) {
  const blocks = [...markdown.matchAll(/```console\n([\s\S]*?)```/g)].map((match) => match[1]);
  if (blocks.length === 0) {
    errors.push("no ```console examples found; the drift check would prove nothing");
    return;
  }

  blocks.forEach((block, blockIndex) => {
    const steps = parseTranscript(block);
    for (let i = 0; i < steps.length; i += 1) {
      if (steps[i].command === "echo $?" && i > 0) steps[i - 1].statusIsEchoed = true;
    }

    let last = null;
    for (const step of steps) {
      const label = `block ${blockIndex + 1}, \`${step.command}\``;

      if (step.command === "echo $?") {
        if (last === null) {
          errors.push(`${label}: nothing ran before it`);
          continue;
        }
        const expected = step.expected.join("\n").trim();
        if (expected !== String(last.status)) {
          errors.push(`${label}: expected exit ${expected}, \`${last.command}\` exited ${last.status}`);
        }
        continue;
      }

      if (SETUP.some((pattern) => pattern.test(step.command))) continue;

      const result = spawnSync("bash", ["-c", shellCommand(step.command)], {
        cwd: root,
        encoding: "utf8",
      });
      const status = result.status ?? 1;
      const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trimEnd();
      const expected = step.expected.join("\n").trimEnd();

      if (expected !== "" && output !== expected) {
        errors.push(`${label}: output drifted\n${diff(expected, output)}`);
      } else if (expected === "" && !step.statusIsEchoed && status !== 0) {
        errors.push(`${label}: exited ${status}`);
      }

      last = { command: step.command, status };
    }
  });
}

const markdown = await readFile(docPath, "utf8");
const table = renderTable(parseHelp(runHelp()));
const { begin, end, current } = tableRange(markdown);

if (!check) {
  if (current === table) {
    console.log(`cli docs: command table already matches \`gimbal help\` (${table.split("\n").length - 2} commands)`);
  } else {
    const next = `${markdown.slice(0, begin + BEGIN.length)}\n${table}\n${markdown.slice(end)}`;
    await writeFile(docPath, next, "utf8");
    console.log(`cli docs: wrote ${table.split("\n").length - 2} commands from \`gimbal help\``);
  }
  process.exit(0);
}

const errors = [];
if (current !== table) {
  errors.push("command table is stale; run `node scripts/sync-cli-docs.mjs`");
}
checkExamples(markdown, errors);

if (errors.length > 0) {
  for (const error of errors) console.error(`cli docs: ${error}`);
  process.exit(1);
}
console.log("cli docs: command table and console examples match the CLI");
