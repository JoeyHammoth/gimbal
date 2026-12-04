#!/usr/bin/env node
/**
 * Verify committed dataset manifests against their files.
 *
 * A frozen hash in a pre-registration is only worth something if drift fails a
 * check. This reads each manifest under `research/datasets/`, recomputes the
 * sha256 of the file it names, and checks the declared prompt count and ids.
 *
 * Run after `pnpm build` (it uses the core's YAML subset) and in CI.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseYaml } from "../packages/core/dist/src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const datasetsDir = path.join(root, "research", "datasets");

function fail(message) {
  process.stderr.write(`dataset check: ${message}\n`);
  process.exit(1);
}

const entries = readdirSync(datasetsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
if (entries.length === 0) fail("no dataset directories found");

let checked = 0;
for (const entry of entries) {
  const directory = path.join(datasetsDir, entry.name);
  const manifestPath = path.join(directory, "MANIFEST.yaml");
  let manifest;
  try {
    manifest = parseYaml(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    fail(`${entry.name}: cannot read MANIFEST.yaml (${error.message})`);
  }
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    fail(`${entry.name}: manifest is not a mapping`);
  }

  const declaredPath = manifest["path"];
  const declaredHash = manifest["sha256"];
  if (typeof declaredPath !== "string" || typeof declaredHash !== "string") {
    fail(`${entry.name}: manifest needs path and sha256`);
  }
  const file = path.resolve(directory, declaredPath);
  if (!file.startsWith(`${directory}${path.sep}`)) {
    fail(`${entry.name}: path escapes its directory`);
  }

  const bytes = readFileSync(file);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== declaredHash) {
    fail(`${entry.name}: sha256 is ${digest}, manifest says ${declaredHash}`);
  }

  let document;
  try {
    document = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    fail(`${entry.name}: prompts file is not JSON (${error.message})`);
  }
  const prompts = document.prompts;
  if (!Array.isArray(prompts)) fail(`${entry.name}: prompts must be an array`);
  if (prompts.length !== manifest["prompts"]) {
    fail(`${entry.name}: manifest declares ${manifest["prompts"]} prompts, file has ${prompts.length}`);
  }
  const ids = prompts.map((prompt) => prompt.id);
  if (new Set(ids).size !== ids.length) fail(`${entry.name}: duplicate prompt ids`);
  for (const prompt of prompts) {
    if (typeof prompt.prompt !== "string" || typeof prompt.code !== "string") {
      fail(`${entry.name}: prompt ${prompt.id} is missing prompt or code`);
    }
    if (typeof prompt.rubric !== "object" || prompt.rubric === null) {
      fail(`${entry.name}: prompt ${prompt.id} is missing a rubric`);
    }
  }

  checked += 1;
  process.stdout.write(`dataset: ${entry.name} ok (${prompts.length} prompts, sha256 ${digest.slice(0, 12)}…)\n`);
}

process.stdout.write(`dataset: ${checked} manifest(s) verified\n`);
