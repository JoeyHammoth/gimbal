/**
 * The specification guard and the spec-strength meter.
 *
 * A proof is only as strong as the laws it checks. The frozen-spec guard makes
 * an edit to the human-owned spec visible and refuses it; the spec-strength
 * meter mutates a known-good implementation and reports which mutants the
 * checker still accepts (survivors). Both are pure: hashing, comparison and
 * mutation application take values and return values. Running a proof checker
 * is I/O and lives in the CLI.
 */
import { fail } from "./errors.js";
import type { RunVerdict } from "./run.js";
import { sha256Hex } from "./sha256.js";

export const SPEC_LOCK_FORMAT = "gimbal-spec-lock-1";

export interface SpecFileHash {
  readonly path: string;
  readonly sha256: string;
}

export interface SpecSnapshot {
  readonly format: typeof SPEC_LOCK_FORMAT;
  readonly algorithm: "sha256";
  readonly files: readonly SpecFileHash[];
  /** Overall digest over the sorted file entries. */
  readonly hash: string;
}

export interface SpecDiff {
  readonly changed: readonly string[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

export interface SpecGuardReport extends SpecDiff {
  readonly ok: boolean;
  readonly snapshotHash: string;
  readonly currentHash: string;
}

export interface SpecMutant {
  readonly id: string;
  readonly description: string;
  readonly find: string;
  readonly replace: string;
  /** Replace every occurrence instead of the first one. */
  readonly all: boolean;
}

export interface SpecMutationCheck {
  readonly verdict: RunVerdict;
  readonly evidence?: readonly string[];
}

export type SpecChecker = (
  source: string,
  mutant: SpecMutant,
) => SpecMutationCheck | Promise<SpecMutationCheck>;

export interface SpecMutantResult {
  readonly id: string;
  readonly description: string;
  readonly verdict: "killed" | "survived" | "unknown";
  readonly evidence: readonly string[];
}

export interface SpecStrengthReport {
  readonly total: number;
  readonly killed: number;
  readonly survived: number;
  readonly unknown: number;
  /** `killed / total`; unknown is not a kill and stays in the denominator. */
  readonly killRate: number | null;
  readonly survivors: readonly string[];
  readonly results: readonly SpecMutantResult[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("GIMBAL_E_PARSE", `${what} must be a non-empty string`);
  }
  return value;
}

function fileDigest(files: Readonly<Record<string, string>>): SpecFileHash[] {
  return Object.keys(files)
    .sort()
    .map((path) => {
      if (path.length === 0) fail("GIMBAL_E_PARSE", "spec file path cannot be empty");
      const content = files[path];
      if (typeof content !== "string") {
        fail("GIMBAL_E_PARSE", `spec file "${path}" must be text`);
      }
      return { path, sha256: sha256Hex(content) };
    });
}

function snapshotHash(files: readonly SpecFileHash[]): string {
  const body = files.map((file) => `${file.path}\u0000${file.sha256}`).join("\n");
  return sha256Hex(`${SPEC_LOCK_FORMAT}\nsha256\n${body}`);
}

/** Freeze a map of `relative path -> file content` into a snapshot. */
export function snapshotSpec(files: Readonly<Record<string, string>>): SpecSnapshot {
  const entries = fileDigest(files);
  return {
    format: SPEC_LOCK_FORMAT,
    algorithm: "sha256",
    files: entries,
    hash: snapshotHash(entries),
  };
}

/** Parse a stored lock, refusing malformed paths, digests or a bad address. */
export function parseSpecSnapshot(value: unknown): SpecSnapshot {
  if (!isRecord(value)) fail("GIMBAL_E_PARSE", "spec lock must be an object");
  if (value.format !== SPEC_LOCK_FORMAT) {
    fail("GIMBAL_E_PARSE", `spec lock format must be ${SPEC_LOCK_FORMAT}`);
  }
  if (value.algorithm !== "sha256") fail("GIMBAL_E_PARSE", "spec lock algorithm must be sha256");
  if (!Array.isArray(value.files)) fail("GIMBAL_E_PARSE", "spec lock files must be an array");
  const seen = new Set<string>();
  const files: SpecFileHash[] = value.files.map((entry, index) => {
    if (!isRecord(entry)) fail("GIMBAL_E_PARSE", `spec lock files[${index}] must be an object`);
    const path = nonEmpty(entry.path, `spec lock files[${index}].path`);
    if (seen.has(path)) fail("GIMBAL_E_PARSE", `spec lock repeats path "${path}"`);
    seen.add(path);
    const sha256 = nonEmpty(entry.sha256, `spec lock files[${index}].sha256`);
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      fail("GIMBAL_E_PARSE", `spec lock files[${index}].sha256 must be a 64-character sha256`);
    }
    return { path, sha256 };
  });
  files.sort((left, right) => left.path.localeCompare(right.path));
  const expected = snapshotHash(files);
  if (value.hash !== expected) {
    fail("GIMBAL_E_PARSE", "spec lock hash does not match its file entries");
  }
  return { format: SPEC_LOCK_FORMAT, algorithm: "sha256", files, hash: expected };
}

/** Compare current spec files against a frozen snapshot. Any edit is refused. */
export function compareSpec(
  snapshot: SpecSnapshot,
  currentFiles: Readonly<Record<string, string>>,
): SpecGuardReport {
  const current = snapshotSpec(currentFiles);
  const before = new Map(snapshot.files.map((file) => [file.path, file.sha256]));
  const after = new Map(current.files.map((file) => [file.path, file.sha256]));
  const changed = [...before.keys()]
    .filter((path) => after.has(path) && after.get(path) !== before.get(path))
    .sort();
  const removed = [...before.keys()].filter((path) => !after.has(path)).sort();
  const added = [...after.keys()].filter((path) => !before.has(path)).sort();
  return {
    ok: changed.length === 0 && removed.length === 0 && added.length === 0,
    snapshotHash: snapshot.hash,
    currentHash: current.hash,
    changed,
    removed,
    added,
  };
}

/** Parse a mutant set: an array or `{ mutants: [...] }`, with unique ids. */
export function parseSpecMutants(value: unknown): SpecMutant[] {
  const list = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.mutants)
      ? value.mutants
      : null;
  if (list === null) fail("GIMBAL_E_PARSE", "mutants must be an array or an object with a mutants array");
  if (list.length === 0) fail("GIMBAL_E_PARSE", "mutants must not be empty");
  const seen = new Set<string>();
  return list.map((entry, index) => {
    if (!isRecord(entry)) fail("GIMBAL_E_PARSE", `mutants[${index}] must be an object`);
    const id = nonEmpty(entry.id, `mutants[${index}].id`);
    if (seen.has(id)) fail("GIMBAL_E_PARSE", `duplicate mutant id "${id}"`);
    seen.add(id);
    const description =
      entry.description === undefined ? "" : nonEmpty(entry.description, `mutants[${index}].description`);
    const find = nonEmpty(entry.find, `mutants[${index}].find`);
    if (typeof entry.replace !== "string") {
      fail("GIMBAL_E_PARSE", `mutants[${index}].replace must be a string`);
    }
    if (entry.all !== undefined && typeof entry.all !== "boolean") {
      fail("GIMBAL_E_PARSE", `mutants[${index}].all must be a boolean`);
    }
    return {
      id,
      description,
      find,
      replace: entry.replace,
      all: entry.all === true,
    };
  });
}

/** Apply one find/replace mutant; null means the pattern was not present. */
export function applySpecMutant(source: string, mutant: SpecMutant): string | null {
  if (!source.includes(mutant.find)) return null;
  return mutant.all
    ? source.split(mutant.find).join(mutant.replace)
    : source.replace(mutant.find, mutant.replace);
}

/**
 * Run every mutant through a checker.
 *
 * A checker verdict of `fail` kills the mutant; `pass` means the mutant
 * survived (the laws accepted a broken implementation); `unknown` stays
 * unknown and is never counted as a kill. A mutant whose pattern is absent or
 * that leaves the source unchanged is reported `unknown` so a broken fixture
 * cannot inflate the kill rate.
 */
export async function runSpecStrength(
  source: string,
  mutants: readonly SpecMutant[],
  check: SpecChecker,
): Promise<SpecStrengthReport> {
  if (source.length === 0) fail("GIMBAL_E_PARSE", "spec strength needs a non-empty source");
  if (mutants.length === 0) fail("GIMBAL_E_PARSE", "spec strength needs at least one mutant");
  const results: SpecMutantResult[] = [];
  for (const mutant of mutants) {
    const mutated = applySpecMutant(source, mutant);
    if (mutated === null) {
      results.push({
        id: mutant.id,
        description: mutant.description,
        verdict: "unknown",
        evidence: ["pattern not found in source"],
      });
      continue;
    }
    if (mutated === source) {
      results.push({
        id: mutant.id,
        description: mutant.description,
        verdict: "unknown",
        evidence: ["mutation did not change the source"],
      });
      continue;
    }
    try {
      const report = await check(mutated, mutant);
      const verdict: SpecMutantResult["verdict"] =
        report.verdict === "fail" ? "killed" : report.verdict === "pass" ? "survived" : "unknown";
      results.push({
        id: mutant.id,
        description: mutant.description,
        verdict,
        evidence: [`checker ${report.verdict}`, ...(report.evidence ?? [])],
      });
    } catch (error) {
      results.push({
        id: mutant.id,
        description: mutant.description,
        verdict: "unknown",
        evidence: [`checker threw: ${error instanceof Error ? error.message : String(error)}`],
      });
    }
  }
  const killed = results.filter((entry) => entry.verdict === "killed").length;
  const survived = results.filter((entry) => entry.verdict === "survived").length;
  const unknown = results.filter((entry) => entry.verdict === "unknown").length;
  return {
    total: results.length,
    killed,
    survived,
    unknown,
    killRate: killed / results.length,
    survivors: results.filter((entry) => entry.verdict === "survived").map((entry) => entry.id),
    results,
  };
}
