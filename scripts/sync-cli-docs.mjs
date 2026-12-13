#!/usr/bin/env node
/**
 * Keep the product docs true to the CLI.
 *
 * Every page under `docs/product/<section>/*.md` is covered:
 *
 * 1. Where a page has the `commands:begin` / `commands:end` markers, the table
 *    between them is generated from `gimbal help`, so the page cannot list a
 *    command or a flag the CLI does not have.
 * 2. Every ```console block is executed from the repository root and compared
 *    with the transcript the page shows — combined stdout and stderr, and the
 *    exit status where the page prints `$ echo $?`. Lines that only install,
 *    build or start a server (`pnpm install|build|site|serve`, `alias`) are
 *    skipped, because they are a local recipe rather than a transcript.
 *
 *   node scripts/sync-cli-docs.mjs          rewrite the generated tables
 *   node scripts/sync-cli-docs.mjs --check  fail on table or example drift
 *
 * `--check` is what CI runs. It needs `pnpm build` first.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
const productDir = path.join(root, "docs", "product");

export const BEGIN =
  "<!-- commands:begin (generated from `gimbal help`; run `node scripts/sync-cli-docs.mjs`) -->";
export const END = "<!-- commands:end -->";

function fail(message) {
  throw new Error(message);
}

export function runHelp() {
  const result = spawnSync(process.execPath, [cli, "help"], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) fail(`\`gimbal help\` exited ${result.status}`);
  return result.stdout;
}

/**
 * The help text is a fixed two-column layout: a command at column 2, its
 * description at column 34, and option lines indented by eight spaces.
 */
export function parseHelp(text) {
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

export function renderTable(entries) {
  const rows = entries.map((entry) => {
    const options =
      entry.options.length === 0
        ? ""
        : `\`${entry.options.join(" ").replaceAll("|", "\\|")}\``;
    return `| \`${entry.command}\` | ${entry.description} | ${options} |`;
  });
  return ["| Command | What it does | Options |", "|---|---|---|", ...rows].join("\n");
}

/** The generated block, or null when the page carries no table. */
export function tableRange(markdown) {
  const begin = markdown.indexOf(BEGIN);
  const end = markdown.indexOf(END);
  if (begin === -1 && end === -1) return null;
  if (begin === -1 || end === -1 || end < begin) {
    fail(`half a generated block: found ${begin === -1 ? END : BEGIN} without its pair`);
  }
  return { begin, end, current: markdown.slice(begin + BEGIN.length, end).trim() };
}

/** Drift messages for one page; empty when its table matches `gimbal help`. */
export function docTableDrift(markdown, table) {
  const range = tableRange(markdown);
  if (range === null) return [];
  return range.current === table
    ? []
    : ["command table is stale; run `node scripts/sync-cli-docs.mjs`"];
}

export function parseConsoleBlocks(markdown) {
  return [...markdown.matchAll(/```console\n([\s\S]*?)```/g)].map((match) => match[1]);
}

/** Parse one ```console block into commands and the output each claims. */
export function parseTranscript(block) {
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

/**
 * The servers a page asks the replay to start.
 *
 * `<!-- replay: gsp-server 8787 -->` makes the docs check start `gimbal serve`
 * on that port before replaying the page, so a transcript that talks to a
 * server is checked rather than pasted. A page that compares two servers
 * carries one annotation per port. `break=<bug-id>` starts one of the seeded
 * broken servers instead (`gimbal serve --break`), so a page can replay a
 * transcript that is supposed to fail. The commands in the block still name
 * the URLs a reader would use.
 */
export function gspReplayServers(markdown) {
  const servers = [];
  for (const match of markdown.matchAll(
    /<!-- replay: gsp-server (\d+)(?: break=([a-z0-9-]+))? -->/g,
  )) {
    const port = Number(match[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      fail(`replay server port ${match[1]} is not a usable port`);
    }
    const bug = match[2] ?? null;
    const found = servers.find((server) => server.port === port);
    if (found !== undefined) {
      // One port is one process; two annotations must describe the same one.
      if (found.bug !== bug) {
        fail(`replay server port ${port} is annotated with two different servers`);
      }
      continue;
    }
    servers.push({ port, bug });
  }
  return servers;
}

/** The ports alone, which is what the drift check compares against. */
export function gspReplayPorts(markdown) {
  return gspReplayServers(markdown).map((server) => server.port);
}

/** The local URLs a page's console blocks will call with `--url` or `--compare`. */
export function replayTargets(markdown) {
  const targets = [];
  for (const block of parseConsoleBlocks(markdown)) {
    for (const step of parseTranscript(block)) {
      for (const match of step.command.matchAll(/--(?:url|compare)\s+(\S+)/g)) {
        let url;
        try {
          url = new URL(match[1]);
        } catch {
          fail(`\`${step.command}\` passes \`${match[1]}\`, which is not a URL`);
        }
        const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
        targets.push({
          raw: match[1],
          hostname: url.hostname,
          port: url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port),
          local,
          flag: match[0].startsWith("--compare") ? "--compare" : "--url",
        });
      }
    }
  }
  return targets;
}

/**
 * Drift between a page's replay annotations and the servers its blocks call.
 *
 * Both directions fail: a block that calls a server no annotation starts would
 * otherwise fail with a bare connection error (or, worse, pass because its
 * output happened to match), and an annotation no block uses would keep a
 * server alive for nothing. A remote URL cannot be replayed at all, so the
 * check says that rather than trying it.
 */
export function replayServerDrift(markdown) {
  const annotated = gspReplayPorts(markdown);
  const targets = replayTargets(markdown);
  const errors = [];
  for (const target of targets) {
    if (!target.local) {
      errors.push(
        `\`${target.flag} ${target.raw}\` is not a local server; the docs check can only replay the reference server it starts`,
      );
      continue;
    }
    if (!annotated.includes(target.port)) {
      errors.push(
        `\`${target.flag} ${target.raw}\` has no \`<!-- replay: gsp-server ${target.port} -->\` annotation, so the replay has no server to call`,
      );
    }
  }
  for (const port of annotated) {
    if (!targets.some((target) => target.local && target.port === port)) {
      errors.push(
        `\`<!-- replay: gsp-server ${port} -->\` starts a server that no console block calls`,
      );
    }
  }
  return errors;
}

/** Start `gimbal serve` and wait for it to announce the port it owns. */
async function startReferenceServer(port, bug) {
  const argv = [cli, "serve", "--port", String(port)];
  if (bug !== null) argv.push("--break", bug);
  const label = bug === null ? "reference server" : `server --break ${bug}`;
  const child = spawn(process.execPath, argv, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`the ${label} did not start on ${port}: ${output.trim()}`));
    }, 10_000);
    const collect = (chunk) => {
      output += chunk;
      if (output.includes("serving")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`the ${label} exited ${code} before it was ready: ${output.trim()}`));
    });
  });
  return child;
}

/** `gimbal` in an example means the checkout's entry point, not a binary on PATH. */
function shellCommand(command) {
  if (command === "gimbal") return `node ${JSON.stringify(cli)}`;
  if (command.startsWith("gimbal ")) {
    return `node ${JSON.stringify(cli)} ${command.slice("gimbal ".length)}`;
  }
  return command;
}

const SETUP = [/^pnpm (?:install|build|site|serve)(?:\s|$)/, /^alias\s/];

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

/**
 * Replay every console block on one page. Returns the drift messages and how
 * many commands actually ran, so the caller can tell a passing page from a
 * page that only skipped setup lines.
 */
export function checkExamples(markdown) {
  const errors = [];
  let ran = 0;

  parseConsoleBlocks(markdown).forEach((block, blockIndex) => {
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
      ran += 1;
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

  return { errors, ran };
}

/** Every page the site publishes, in a stable order. */
export async function listProductDocs() {
  if (!existsSync(productDir)) return [];
  const sections = (await readdir(productDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const docs = [];
  for (const section of sections) {
    const directory = path.join(productDir, section);
    const files = (await readdir(directory)).filter((file) => file.endsWith(".md")).sort();
    for (const file of files) docs.push(path.join(directory, file));
  }
  return docs;
}

function commandCount(table) {
  return table.split("\n").length - 2;
}

export async function main(argv = process.argv.slice(2)) {
  const check = argv.includes("--check");

  if (!existsSync(path.join(root, "packages", "cli", "dist", "src", "index.js"))) {
    fail("packages/cli/dist is missing; run `pnpm build` first");
  }
  const docs = await listProductDocs();
  if (docs.length === 0) fail("no pages under docs/product/; there is nothing to check");

  const pages = [];
  for (const docPath of docs) {
    pages.push({ docPath, markdown: await readFile(docPath, "utf8") });
  }

  let generated = null;
  const table = () => (generated ??= renderTable(parseHelp(runHelp())));

    // A page can ask for the model-free reference server(s), so its `--url`
  // example is replayed instead of only described. Each annotated port is
  // started once, with its seeded bug if the annotation names one, and all are
  // stopped however the loop ends; rewriting tables does not run examples.
  const servers = new Map();
  const errors = [];
  let ran = 0;

  // The servers start inside the try so a page that names a server the CLI
  // cannot start still stops the ones already running; leaving them alive
  // would keep this process's event loop open instead of reporting the error.
  try {
    if (check) {
      for (const { markdown } of pages) {
        for (const target of gspReplayServers(markdown)) {
          if (!servers.has(target.port)) {
            servers.set(target.port, await startReferenceServer(target.port, target.bug));
          }
        }
      }
    }

    for (const { docPath, markdown } of pages) {
      const rel = path.relative(root, docPath);

      if (check) {
        errors.push(...docTableDrift(markdown, table()).map((error) => `${rel}: ${error}`));
        errors.push(...replayServerDrift(markdown).map((error) => `${rel}: ${error}`));
        const replay = checkExamples(markdown);
        errors.push(...replay.errors.map((error) => `${rel}: ${error}`));
        ran += replay.ran;
        continue;
      }

      const range = tableRange(markdown);
      if (range === null) continue;
      if (range.current === table()) {
        console.log(
          `cli docs: ${rel}: command table already matches \`gimbal help\` (${commandCount(table())} commands)`,
        );
        continue;
      }
      const next = `${markdown.slice(0, range.begin + BEGIN.length)}\n${table()}\n${markdown.slice(range.end)}`;
      await writeFile(docPath, next, "utf8");
      console.log(`cli docs: ${rel}: wrote ${commandCount(table())} commands from \`gimbal help\``);
    }
  } finally {
    for (const server of servers.values()) {
      server.kill();
      await new Promise((resolve) => server.once("exit", resolve));
    }
  }

  if (!check) return 0;

  if (ran === 0) {
    errors.push("no console example ran on any product page; the replay check would prove nothing");
  }
  if (errors.length > 0) {
    for (const error of errors) console.error(`cli docs: ${error}`);
    return 1;
  }
  console.log(
    `cli docs: ${docs.length} page(s) match \`gimbal help\` and their ${ran} console command(s) replay`,
  );
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`cli docs: ${error.message}`);
    process.exitCode = 1;
  }
}
