/**
 * The repair loop and evidence-ledger records for the verifier workflow.
 *
 * The verifier seam answers pass, fail or unknown. This module gives the
 * surrounding workflow two honest edges:
 *
 * - A failed check can produce a deterministic repair prompt and a bounded
 *   loop. Only `fail` is repairable; `unknown` stops the loop because a
 *   checker that did not answer has not said what to repair.
 * - An accepted artifact can be recorded in an append-only evidence ledger
 *   that carries the laws hash, checker identity/version/mode/fuel and the
 *   optional mutant-kill rate. `unknown` never becomes an accepted entry.
 *
 * This file is pure. Running a checker or repair command is I/O and lives in
 * the CLI adapter.
 */
import { fail } from "./errors.js";
import type { RunVerdict } from "./run.js";
import { sha256Hex } from "./sha256.js";
import type { VerifierChecker, VerifierReport } from "./verifier.js";

export const REPAIR_PROMPT_FORMAT = "gimbal-repair-prompt-1";
export const EVIDENCE_ENTRY_FORMAT = "gimbal-evidence-1";
export const EVIDENCE_LEDGER_FORMAT = "gimbal-evidence-ledger-1";

const SHA256 = /^[0-9a-f]{64}$/;

export interface RepairDiagnostic {
  readonly id: string;
  readonly verdict: "fail" | "unknown";
  readonly evidence: readonly string[];
}

export interface RepairPrompt {
  readonly format: typeof REPAIR_PROMPT_FORMAT;
  readonly artifact: string;
  readonly artifactHash: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly remainingAttempts: number;
  readonly lawsHash: string | null;
  readonly diagnostics: readonly RepairDiagnostic[];
  readonly instructions: readonly string[];
}

export interface RepairPromptInput {
  readonly artifact: string;
  readonly source: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly lawsHash?: string | null;
  readonly reports: readonly VerifierReport[];
}

function validHash(value: string, what: string): string {
  if (!SHA256.test(value)) fail("GIMBAL_E_PARSE", `${what} must be a 64-character lowercase sha256`);
  return value;
}

function positiveInteger(value: number, what: string): number {
  if (!Number.isInteger(value) || value < 1) {
    fail("GIMBAL_E_PARSE", `${what} must be a positive integer`);
  }
  return value;
}

/** Combine verifier reports; fail dominates unknown, and no report is unknown. */
export function overallVerdict(reports: readonly VerifierReport[]): RunVerdict {
  if (reports.length === 0) return "unknown";
  if (reports.some((report) => report.verdict === "fail")) return "fail";
  if (reports.some((report) => report.verdict === "unknown")) return "unknown";
  return "pass";
}

function copyReport(report: VerifierReport): VerifierReport {
  return {
    id: report.id,
    verdict: report.verdict,
    evidence: [...report.evidence],
    ...(report.checker === undefined ? {} : { checker: { ...report.checker } }),
  };
}

/**
 * Build a repair prompt from failed checker diagnostics.
 *
 * The prompt carries the artifact hash and (when supplied) the laws hash, so a
 * model cannot silently repair against a different artifact or a moved spec.
 * It requires at least one `fail` report and at least one remaining repair
 * attempt; an unknown-only set is not repairable because nothing failed.
 */
export function buildRepairPrompt(input: RepairPromptInput): RepairPrompt {
  if (input.artifact.length === 0) fail("GIMBAL_E_PARSE", "repair prompt needs a non-empty artifact name");
  if (input.source.length === 0) fail("GIMBAL_E_PARSE", "repair prompt needs non-empty source text");
  const attempt = positiveInteger(input.attempt, "repair attempt");
  const maxAttempts = positiveInteger(input.maxAttempts, "repair maxAttempts");
  if (attempt >= maxAttempts) {
    fail("GIMBAL_E_PARSE", "repair prompt needs at least one remaining attempt");
  }
  const lawsHash =
    input.lawsHash === undefined || input.lawsHash === null
      ? null
      : validHash(input.lawsHash, "laws hash");
  if (!input.reports.some((report) => report.verdict === "fail")) {
    fail("GIMBAL_E_PARSE", "repair prompt needs at least one failed diagnostic");
  }
  const diagnostics: RepairDiagnostic[] = input.reports
    .filter((report) => report.verdict !== "pass")
    .map((report) => ({
      id: report.id,
      verdict: report.verdict === "fail" ? "fail" : "unknown",
      evidence: [...report.evidence],
    }));
  const remainingAttempts = maxAttempts - attempt;
  return {
    format: REPAIR_PROMPT_FORMAT,
    artifact: input.artifact,
    artifactHash: sha256Hex(input.source),
    attempt,
    maxAttempts,
    remainingAttempts,
    lawsHash,
    diagnostics,
    instructions: [
      `Return only a complete replacement for ${input.artifact}; do not edit frozen laws.`,
      "Address every failed diagnostic below and preserve behaviour the checker did not object to.",
      "A timeout or unknown verdict is not a pass; the loop stops unknown instead of guessing.",
      `You have ${remainingAttempts} further repair attempt(s) after this repair.`,
    ],
  };
}

/** Render a repair prompt as deterministic plain text for a repair command. */
export function formatRepairPrompt(prompt: RepairPrompt): string {
  const lines = [
    `Repair ${prompt.artifact} (sha256 ${prompt.artifactHash}).`,
    `Attempt ${prompt.attempt} of ${prompt.maxAttempts}; ${prompt.remainingAttempts} repair attempt(s) remain.`,
    `Frozen laws: ${prompt.lawsHash ?? "not supplied"}`,
    "",
    "Diagnostics:",
  ];
  for (const diagnostic of prompt.diagnostics) {
    lines.push(`- ${diagnostic.id}: ${diagnostic.verdict}`);
    for (const evidence of diagnostic.evidence) lines.push(`  ${evidence}`);
  }
  lines.push("", "Instructions:");
  for (const instruction of prompt.instructions) lines.push(`- ${instruction}`);
  lines.push("", "Return only the complete replacement file content.");
  return `${lines.join("\n")}\n`;
}

export interface RepairLoopOptions {
  readonly artifact: string;
  readonly source: string;
  readonly maxAttempts: number;
  readonly lawsHash?: string | null;
  readonly check: (
    source: string,
    attempt: number,
  ) => readonly VerifierReport[] | Promise<readonly VerifierReport[]>;
  readonly repair?: (
    prompt: RepairPrompt,
    promptText: string,
  ) => string | null | Promise<string | null>;
}

export interface RepairLoopAttempt {
  readonly attempt: number;
  readonly verdict: RunVerdict;
  readonly artifactHash: string;
  readonly reports: readonly VerifierReport[];
}

export interface RepairLoopResult {
  readonly status: "accepted" | "failed" | "unknown";
  readonly accepted: boolean;
  readonly attempts: number;
  readonly artifact: string;
  readonly artifactHash: string;
  readonly attemptsLog: readonly RepairLoopAttempt[];
  readonly repairPrompts: readonly RepairPrompt[];
  readonly acceptedAttempt: number | null;
  readonly budgetExhausted: boolean;
  readonly stopReason: string;
}

/**
 * Check, and on `fail` ask for a bounded replacement, until pass or budget.
 *
 * Guarantees:
 * - only a `pass` verdict is accepted;
 * - `unknown` (including a checker that throws or returns no reports) stops the
 *   loop immediately without calling the repair callback;
 * - the loop never repairs after the last allowed attempt;
 * - every check attempt and every prompt is logged in order.
 */
export async function runRepairLoop(options: RepairLoopOptions): Promise<RepairLoopResult> {
  if (options.artifact.length === 0) fail("GIMBAL_E_PARSE", "repair loop needs a non-empty artifact name");
  if (options.source.length === 0) fail("GIMBAL_E_PARSE", "repair loop needs non-empty source text");
  const maxAttempts = positiveInteger(options.maxAttempts, "repair maxAttempts");
  const lawsHash =
    options.lawsHash === undefined || options.lawsHash === null
      ? null
      : validHash(options.lawsHash, "laws hash");
  const attemptsLog: RepairLoopAttempt[] = [];
  const repairPrompts: RepairPrompt[] = [];
  let current = options.source;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let reports: readonly VerifierReport[];
    try {
      const checked = await options.check(current, attempt);
      reports =
        Array.isArray(checked) && checked.length > 0
          ? checked.map(copyReport)
          : [
              {
                id: "checker",
                verdict: "unknown",
                evidence: ["checker returned no reports"],
              },
            ];
    } catch (error) {
      reports = [
        {
          id: "checker",
          verdict: "unknown",
          evidence: [`threw: ${error instanceof Error ? error.message : String(error)}`],
        },
      ];
    }
    const verdict = overallVerdict(reports);
    attemptsLog.push({
      attempt,
      verdict,
      artifactHash: sha256Hex(current),
      reports,
    });

    if (verdict === "pass") {
      return {
        status: "accepted",
        accepted: true,
        attempts: attempt,
        artifact: options.artifact,
        artifactHash: sha256Hex(current),
        attemptsLog,
        repairPrompts,
        acceptedAttempt: attempt,
        budgetExhausted: false,
        stopReason: "accepted",
      };
    }
    if (verdict === "unknown") {
      return {
        status: "unknown",
        accepted: false,
        attempts: attempt,
        artifact: options.artifact,
        artifactHash: sha256Hex(current),
        attemptsLog,
        repairPrompts,
        acceptedAttempt: null,
        budgetExhausted: false,
        stopReason: "unknown",
      };
    }

    if (attempt >= maxAttempts) {
      return {
        status: "failed",
        accepted: false,
        attempts: attempt,
        artifact: options.artifact,
        artifactHash: sha256Hex(current),
        attemptsLog,
        repairPrompts,
        acceptedAttempt: null,
        budgetExhausted: true,
        stopReason: "budget-exhausted",
      };
    }

    const prompt = buildRepairPrompt({
      artifact: options.artifact,
      source: current,
      attempt,
      maxAttempts,
      lawsHash,
      reports,
    });
    repairPrompts.push(prompt);
    if (options.repair === undefined) {
      return {
        status: "failed",
        accepted: false,
        attempts: attempt,
        artifact: options.artifact,
        artifactHash: sha256Hex(current),
        attemptsLog,
        repairPrompts,
        acceptedAttempt: null,
        budgetExhausted: false,
        stopReason: "repair-not-configured",
      };
    }
    let repaired: string | null;
    try {
      repaired = await options.repair(prompt, formatRepairPrompt(prompt));
    } catch (error) {
      return {
        status: "failed",
        accepted: false,
        attempts: attempt,
        artifact: options.artifact,
        artifactHash: sha256Hex(current),
        attemptsLog,
        repairPrompts,
        acceptedAttempt: null,
        budgetExhausted: false,
        stopReason: `repair-failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (typeof repaired !== "string" || repaired.length === 0) {
      return {
        status: "failed",
        accepted: false,
        attempts: attempt,
        artifact: options.artifact,
        artifactHash: sha256Hex(current),
        attemptsLog,
        repairPrompts,
        acceptedAttempt: null,
        budgetExhausted: false,
        stopReason: "repair-produced-no-source",
      };
    }
    current = repaired;
  }

  // The loop always returns inside the attempt range; keep a fail-closed guard.
  return {
    status: "unknown",
    accepted: false,
    attempts: attemptsLog.length,
    artifact: options.artifact,
    artifactHash: sha256Hex(current),
    attemptsLog,
    repairPrompts,
    acceptedAttempt: null,
    budgetExhausted: true,
    stopReason: "unreachable",
  };
}

export interface EvidenceChecker extends VerifierChecker {
  readonly id: string;
}

export interface EvidenceEntry {
  readonly format: typeof EVIDENCE_ENTRY_FORMAT;
  readonly artifact: string;
  readonly artifactHash: string;
  readonly lawsHash: string | null;
  readonly programId: string | null;
  readonly packHash: string | null;
  readonly verdict: "pass";
  readonly checkers: readonly EvidenceChecker[];
  readonly mutantKillRate: number | null;
  readonly attempts: number;
}

export interface EvidenceEntryInput {
  readonly artifact: string;
  readonly artifactHash: string;
  readonly lawsHash?: string | null;
  readonly programId?: string | null;
  readonly packHash?: string | null;
  readonly reports: readonly VerifierReport[];
  readonly mutantKillRate?: number | null;
  readonly attempts?: number;
}

function optionalHash(value: string | null | undefined, what: string): string | null {
  if (value === undefined || value === null) return null;
  return validHash(value, what);
}

function checkerMetadata(report: VerifierReport): VerifierChecker {
  return (
    report.checker ?? {
      name: report.id,
      version: null,
      mode: "unknown",
      fuel: null,
    }
  );
}

/**
 * Create one accepted evidence record from a report set. Refuses anything that
 * is not a complete pass: a ledger is for accepted artifacts only.
 */
export function createEvidenceEntry(input: EvidenceEntryInput): EvidenceEntry {
  if (input.artifact.length === 0) fail("GIMBAL_E_PARSE", "evidence entry needs a non-empty artifact");
  const artifactHash = validHash(input.artifactHash, "artifact hash");
  const lawsHash = optionalHash(input.lawsHash, "laws hash");
  const programId = optionalHash(input.programId, "program id");
  const packHash = optionalHash(input.packHash, "pack hash");
  if (input.reports.length === 0) {
    fail("GIMBAL_E_PARSE", "evidence entry needs at least one passing verifier report");
  }
  if (input.reports.some((report) => report.verdict !== "pass")) {
    fail("GIMBAL_E_PARSE", "evidence entry refuses a non-pass verifier report");
  }
  const mutantKillRate = input.mutantKillRate ?? null;
  if (
    mutantKillRate !== null &&
    (typeof mutantKillRate !== "number" ||
      !Number.isFinite(mutantKillRate) ||
      mutantKillRate < 0 ||
      mutantKillRate > 1)
  ) {
    fail("GIMBAL_E_PARSE", "evidence mutant kill rate must be a number between 0 and 1 or null");
  }
  const attempts = positiveInteger(input.attempts ?? 1, "evidence attempts");
  const checkers: EvidenceChecker[] = input.reports.map((report) => {
    const metadata = checkerMetadata(report);
    return {
      id: report.id,
      name: metadata.name,
      version: metadata.version,
      mode: metadata.mode,
      fuel: metadata.fuel,
    };
  });
  return {
    format: EVIDENCE_ENTRY_FORMAT,
    artifact: input.artifact,
    artifactHash,
    lawsHash,
    programId,
    packHash,
    verdict: "pass",
    checkers,
    mutantKillRate,
    attempts,
  };
}

export interface EvidenceLedger {
  readonly format: typeof EVIDENCE_LEDGER_FORMAT;
  readonly entries: readonly EvidenceEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("GIMBAL_E_PARSE", `${what} must be a non-empty string`);
  }
  return value;
}

function nullableHashField(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") fail("GIMBAL_E_PARSE", `${what} must be a sha256 string or null`);
  return validHash(value, what);
}

function parseEvidenceEntry(value: unknown, index: number): EvidenceEntry {
  const at = `ledger entries[${index}]`;
  if (!isRecord(value)) fail("GIMBAL_E_PARSE", `${at} must be an object`);
  if (value.format !== EVIDENCE_ENTRY_FORMAT) {
    fail("GIMBAL_E_PARSE", `${at}.format must be ${EVIDENCE_ENTRY_FORMAT}`);
  }
  if (value.verdict !== "pass") fail("GIMBAL_E_PARSE", `${at}.verdict must be pass`);
  const artifact = stringField(value.artifact, `${at}.artifact`);
  const artifactHash = validHash(stringField(value.artifactHash, `${at}.artifactHash`), `${at}.artifactHash`);
  const lawsHash = nullableHashField(value.lawsHash, `${at}.lawsHash`);
  const programId = nullableHashField(value.programId, `${at}.programId`);
  const packHash = nullableHashField(value.packHash, `${at}.packHash`);
  if (!Array.isArray(value.checkers) || value.checkers.length === 0) {
    fail("GIMBAL_E_PARSE", `${at}.checkers must be a non-empty array`);
  }
  const checkers: EvidenceChecker[] = value.checkers.map((raw, checkerIndex) => {
    const checkerAt = `${at}.checkers[${checkerIndex}]`;
    if (!isRecord(raw)) fail("GIMBAL_E_PARSE", `${checkerAt} must be an object`);
    const id = stringField(raw.id, `${checkerAt}.id`);
    const name = stringField(raw.name, `${checkerAt}.name`);
    const version =
      raw.version === null || raw.version === undefined
        ? null
        : stringField(raw.version, `${checkerAt}.version`);
    const mode = stringField(raw.mode, `${checkerAt}.mode`);
    const fuel = raw.fuel === null || raw.fuel === undefined ? null : raw.fuel;
    if (fuel !== null && (!Number.isInteger(fuel) || (fuel as number) < 0)) {
      fail("GIMBAL_E_PARSE", `${checkerAt}.fuel must be a non-negative integer or null`);
    }
    return { id, name, version, mode, fuel: fuel as number | null };
  });
  const mutantKillRate = value.mutantKillRate;
  if (
    mutantKillRate !== null &&
    (typeof mutantKillRate !== "number" ||
      !Number.isFinite(mutantKillRate) ||
      mutantKillRate < 0 ||
      mutantKillRate > 1)
  ) {
    fail("GIMBAL_E_PARSE", `${at}.mutantKillRate must be a number between 0 and 1 or null`);
  }
  if (!Number.isInteger(value.attempts) || (value.attempts as number) < 1) {
    fail("GIMBAL_E_PARSE", `${at}.attempts must be a positive integer`);
  }
  return {
    format: EVIDENCE_ENTRY_FORMAT,
    artifact,
    artifactHash,
    lawsHash,
    programId,
    packHash,
    verdict: "pass",
    checkers,
    mutantKillRate: mutantKillRate as number | null,
    attempts: value.attempts as number,
  };
}

/** Parse an evidence ledger, refusing malformed entries. */
export function parseEvidenceLedger(value: unknown): EvidenceLedger {
  if (!isRecord(value)) fail("GIMBAL_E_PARSE", "evidence ledger must be an object");
  if (value.format !== EVIDENCE_LEDGER_FORMAT) {
    fail("GIMBAL_E_PARSE", `evidence ledger format must be ${EVIDENCE_LEDGER_FORMAT}`);
  }
  if (!Array.isArray(value.entries)) fail("GIMBAL_E_PARSE", "evidence ledger entries must be an array");
  const entries = value.entries.map((entry, index) => parseEvidenceEntry(entry, index));
  return { format: EVIDENCE_LEDGER_FORMAT, entries };
}

/** Append one accepted entry, returning a new ledger without mutating the old. */
export function appendEvidenceEntry(
  ledger: EvidenceLedger | null,
  entry: EvidenceEntry,
): EvidenceLedger {
  const parsed = parseEvidenceEntry(entry, ledger === null ? 0 : ledger.entries.length);
  const existing = ledger === null ? [] : ledger.entries;
  return {
    format: EVIDENCE_LEDGER_FORMAT,
    entries: [...existing, parsed],
  };
}
