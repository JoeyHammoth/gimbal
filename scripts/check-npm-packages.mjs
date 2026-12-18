#!/usr/bin/env node
/**
 * Pack the publishable npm packages, install the tarballs into a clean
 * directory, and run the installed CLI and library. This checks what a user
 * actually gets from the registry, not the workspace checkout.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tmp = await mkdtemp(path.join(tmpdir(), "gimbal-npm-"));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    env: { ...process.env, ...options.env },
  });
  if (result.error !== undefined) throw result.error;
  if (options.status !== undefined) {
    assert.equal(
      result.status,
      options.status,
      `${command} ${args.join(" ")} exited ${result.status}, expected ${options.status}\n${result.stdout}\n${result.stderr}`,
    );
  } else if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} exited ${result.status}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result;
}

try {
  const tarballs = [];
  for (const [name, dir] of [
    ["@gimbal-llm/core", "packages/core"],
    ["@gimbal-llm/cli", "packages/cli"],
  ]) {
    run("pnpm", ["pack", "--pack-destination", tmp], { cwd: path.join(root, dir) });
    const files = (await readdir(tmp)).filter((file) => file.endsWith(".tgz"));
    const prefix = name === "@gimbal-llm/core" ? "gimbal-llm-core-" : "gimbal-llm-cli-";
    const tarball = files.find((file) => file.startsWith(prefix));
    assert.ok(tarball !== undefined, `no tarball for ${name} in ${tmp}`);
    tarballs.push(path.join(tmp, tarball));
  }

  const consumer = path.join(tmp, "consumer");
  await writeFile(
    path.join(tmp, "package.json"),
    JSON.stringify({ name: "gimbal-npm-check", private: true, type: "module" }),
  );
  run(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", ...tarballs],
    { cwd: tmp },
  );

  const core = run(
    "node",
    [
      "--input-type=module",
      "-e",
      'import { emptyProgram, sha256Hex } from "@gimbal-llm/core"; if (typeof emptyProgram !== "function") throw new Error("emptyProgram missing"); if (!/^[0-9a-f]{64}$/.test(sha256Hex("gimbal"))) throw new Error("sha256Hex wrong"); console.log("core ok");',
    ],
    { cwd: tmp },
  );
  assert.match(core.stdout, /core ok/);

  const help = run(path.join(tmp, "node_modules", ".bin", "gimbal"), ["help"], { cwd: tmp });
  assert.match(help.stdout, /gimbal/);

  const pack = path.join(root, "examples", "review-bot", "pack.json");
  const check = run(
    path.join(tmp, "node_modules", ".bin", "gimbal"),
    ["axes", "check", pack],
    { cwd: tmp, status: 3 },
  );
  assert.match(check.stdout, /RESULT\s+fail/);

  console.log("npm packages: packed, installed, core import and CLI contract pass");
} finally {
  await rm(tmp, { recursive: true, force: true });
}
