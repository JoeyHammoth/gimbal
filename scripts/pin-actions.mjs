#!/usr/bin/env node
/**
 * Pin every `uses:` in `.github/workflows/` to a commit SHA, keeping the tag in a
 * trailing comment so the diff stays readable and Dependabot can still bump it.
 *
 * Run with a token that can read public repositories:
 *   GITHUB_TOKEN=$(gh auth token) node scripts/pin-actions.mjs
 *
 * Idempotent: an already-pinned line is left alone.
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const workflows = path.join(root, ".github", "workflows");
const token = process.env.GITHUB_TOKEN ?? process.env.project_token ?? "";

const headers = token.length > 0 ? { authorization: `Bearer ${token}` } : {};
const cache = new Map();

async function resolve(repo, ref) {
  const key = `${repo}@${ref}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const response = await fetch(`https://api.github.com/repos/${repo}/commits/${ref}`, { headers });
  if (!response.ok) {
    console.warn(`pin-actions: cannot resolve ${key} (${response.status}); leaving it`);
    cache.set(key, null);
    return null;
  }
  const body = await response.json();
  cache.set(key, body.sha);
  return body.sha;
}

const files = (await readdir(workflows)).filter((file) => file.endsWith(".yml"));
let changed = 0;

for (const file of files) {
  const target = path.join(workflows, file);
  const text = await readFile(target, "utf8");
  const lines = text.split("\n");
  let touched = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    // A `uses:` path can carry a subdirectory, e.g. `github/codeql-action/init`.
    const match = /^(\s*(?:- )?uses:\s*)([\w.-]+\/[\w.-]+(?:\/[\w.-]+)*)@([\w.-]+)\s*(#.*)?$/.exec(
      line ?? "",
    );
    if (match === null) continue;
    const [, lead, target, ref, comment] = match;
    if (/^[0-9a-f]{40}$/.test(ref)) continue;
    const repo = target.split("/").slice(0, 2).join("/");
    const sha = await resolve(repo, ref);
    if (sha === null) continue;
    lines[index] = `${lead}${target}@${sha}${comment === undefined ? ` # ${ref}` : comment}`;
    touched = true;
  }

  if (touched) {
    await writeFile(target, lines.join("\n"), "utf8");
    changed += 1;
    console.log(`pin-actions: pinned ${file}`);
  }
}

console.log(`pin-actions: ${changed} file(s) changed`);
