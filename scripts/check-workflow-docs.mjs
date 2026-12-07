#!/usr/bin/env node
/**
 * Keeps docs/08's workflow inventory honest: every workflow file must have a
 * row in the table, and every row must name a file that exists. The inventory
 * claimed eight workflows while ten existed, and nothing failed, so this
 * compares the two lists instead of trusting a reader to notice.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DOC = "docs/08-open-source-governance-ci-docs-site.md";
export const DIR = ".github/workflows";
const HEADING = "### 9.2 Workflow inventory";

/** Workflow files in a directory listing, sorted. */
export function workflowFiles(entries) {
  return entries.filter((name) => name.endsWith(".yml") || name.endsWith(".yaml")).sort();
}

/** The `name:` a workflow declares, falling back to its file name. */
export function workflowName(text, file) {
  const match = /^name:\s*(.+)$/m.exec(text);
  if (match === null) return file;
  return match[1].trim().replace(/^["']|["']$/g, "");
}

/** The `.yml` names the inventory table lists under its heading. */
export function docRows(markdown) {
  const section = markdown.split(HEADING)[1];
  if (section === undefined) return [];
  const body = section.split(/^#{2,3} /m)[0];
  return [...body.matchAll(/^\|\s*`([^`]+\.ya?ml)`/gm)].map((match) => match[1]);
}

/** Files with no row, and rows with no file. */
export function compare(files, rows) {
  return {
    missing: files.filter((file) => !rows.includes(file)),
    stale: rows.filter((file) => !files.includes(file)),
  };
}

async function main() {
  const files = workflowFiles(await readdir(DIR));
  const rows = docRows(await readFile(DOC, "utf8"));
  const { missing, stale } = compare(files, rows);
  const problems = [];
  if (missing.length > 0) problems.push(`no row in ${DOC} for: ${missing.join(", ")}`);
  if (stale.length > 0) problems.push(`a row in ${DOC} names no workflow file: ${stale.join(", ")}`);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`workflow docs: ${problem}`);
    process.exit(1);
  }
  console.log(`workflow docs: ${files.length} workflow(s) match ${DOC}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
