#!/usr/bin/env node
/**
 * Differential check: `@gimbal-llm/core` against SymPy.
 *
 * The core owns its linear algebra, so it needs an independent oracle. This
 * script generates deterministic integer matrices, asks SymPy for exact
 * pseudoinverses and singular values, and compares. It is a manual check (it
 * needs a Python with SymPy), recorded in `research/notes/math-libs-spikes.md`,
 * not a CI test: CI must stay Node-only.
 *
 * Usage: pnpm build && node scripts/check-sympy.mjs
 * Exit: 0 all comparisons within tolerance, 1 a disagreement, 2 missing oracle.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mat, pinv, singularValues } from "../packages/core/dist/src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const tolerance = 1e-9;

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function integerMatrix(random, height, width, low = -4, high = 4) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => low + Math.floor(random() * (high - low + 1))),
  );
}

const random = rng(20261205);
const cases = [
  { name: "3x3 full rank", matrix: integerMatrix(random, 3, 3) },
  { name: "4x2 tall", matrix: integerMatrix(random, 4, 2) },
  { name: "2x4 wide", matrix: integerMatrix(random, 2, 4) },
  { name: "5x3 tall", matrix: integerMatrix(random, 5, 3) },
];

// A rank-deficient case with an exactly duplicated row: both sides must drop it.
const deficient = integerMatrix(random, 3, 3);
deficient.push([...deficient[0]]);
cases.push({ name: "4x3 rank 3 (duplicated row)", matrix: deficient });

const directory = mkdtempSync(path.join(tmpdir(), "gimbal-sympy-"));
const caseFile = path.join(directory, "cases.json");
writeFileSync(caseFile, JSON.stringify({ cases }));

const python = process.env.PYTHON ?? "python3";
let references;
try {
  const stdout = execFileSync(python, [path.join(here, "sympy_oracle.py"), caseFile], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  references = JSON.parse(stdout);
} catch (error) {
  process.stderr.write(`cannot run the SymPy oracle with ${python}: ${error.message}\n`);
  process.exit(2);
}

function maxAbsDifference(left, right) {
  let worst = 0;
  for (let i = 0; i < left.length; i += 1) {
    for (let j = 0; j < left[i].length; j += 1) {
      worst = Math.max(worst, Math.abs(left[i][j] - right[i][j]));
    }
  }
  return worst;
}

function maxAbsDifferenceVector(left, right) {
  let worst = 0;
  for (let i = 0; i < left.length; i += 1) {
    worst = Math.max(worst, Math.abs(left[i] - right[i]));
  }
  return worst;
}

let failures = 0;
process.stdout.write("case                            pinv(1e-9)   sv(1e-9)\n");
for (const testCase of cases) {
  const reference = references[testCase.name];
  const matrix = mat(testCase.matrix);
  const pinvError = maxAbsDifference(pinv(matrix), reference.pinv);
  const svError = maxAbsDifferenceVector(
    singularValues(matrix),
    reference.singular_values,
  );
  const ok = pinvError <= tolerance && svError <= tolerance;
  if (!ok) failures += 1;
  process.stdout.write(
    `${testCase.name.padEnd(32)} ${pinvError.toExponential(2).padEnd(12)} ${svError.toExponential(2).padEnd(10)} ${ok ? "ok" : "FAIL"}\n`,
  );
}

if (failures > 0) {
  process.stdout.write(`\n${failures} case(s) disagree with SymPy.\n`);
  process.exit(1);
}
process.stdout.write(`\nall ${cases.length} cases agree with SymPy within ${tolerance}.\n`);
