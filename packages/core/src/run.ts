/**
 * Run Records: one generation, with everything needed to audit it.
 *
 * A Run Record is the unit of evidence (`docs/04`). It is data, not a log line:
 * the program id, pack hash, backend revision and seed are what make a claim
 * checkable, and a record missing any of them is refused rather than shown
 * with blanks. Nothing here runs a model; this only parses and formats what a
 * backend wrote.
 *
 * Validation is strict on purpose. A record with negative tokens, an unknown
 * verifier verdict or a budget above its cap is a bug in the writer, and
 * accepting it would let a broken run look like a result.
 */
import { packHash, type AxisPack } from "./axes.js";
import { fail } from "./errors.js";
import { programId, type Program } from "./program.js";

export type RunBackendKind = "prompt" | "activation" | "unsteered" | "random";
export type RunVerdict = "pass" | "fail" | "unknown";

export interface RunBackend {
  readonly kind: RunBackendKind;
  readonly model: string;
  readonly revision: string;
}

export interface RunTokens {
  readonly prompt: number;
  readonly completion: number;
}

export interface RunTimings {
  /** Time to first token, milliseconds. */
  readonly ttftMs: number;
  /** Tokens per second after the first. */
  readonly tps: number;
}

export interface RunBudget {
  readonly used: number;
  readonly cap: number;
}

export interface RunVerifier {
  readonly id: string;
  readonly verdict: RunVerdict;
  readonly evidence?: readonly string[];
}

export type RunParam = string | number | boolean;

export interface RunRecord {
  readonly runId: string;
  /** ISO-8601 timestamp. */
  readonly ts: string;
  readonly programId: string;
  readonly packHash: string;
  readonly backend: RunBackend;
  readonly seed: number;
  readonly promptHash: string;
  readonly params: Readonly<Record<string, RunParam>>;
  readonly output: string;
  readonly tokens: RunTokens;
  readonly timings: RunTimings;
  readonly readouts: readonly number[];
  readonly residuals?: readonly number[];
  readonly budget?: RunBudget;
  readonly verifier?: readonly RunVerifier[];
  readonly clampsFired?: readonly string[];
  readonly client: { readonly version: string };
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredMap(value: unknown, where: string): Record<string, unknown> {
  if (!isMap(value)) fail("GIMBAL_E_PARSE", `run record: ${where} must be an object`);
  return value;
}

function requiredString(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("GIMBAL_E_PARSE", `run record: ${where} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail("GIMBAL_E_PARSE", `run record: ${where} must be a finite number`);
  }
  return value;
}

function nonNegative(value: unknown, where: string): number {
  const number = finiteNumber(value, where);
  if (number < 0) fail("GIMBAL_E_PARSE", `run record: ${where} cannot be negative`);
  return number;
}

function integer(value: unknown, where: string): number {
  const number = finiteNumber(value, where);
  if (!Number.isInteger(number)) fail("GIMBAL_E_PARSE", `run record: ${where} must be an integer`);
  return number;
}

function nonNegativeInteger(value: unknown, where: string): number {
  const number = nonNegative(value, where);
  if (!Number.isInteger(number)) fail("GIMBAL_E_PARSE", `run record: ${where} must be an integer`);
  return number;
}

function hexAddress(value: unknown, where: string): string {
  const text = requiredString(value, where);
  if (!/^[0-9a-f]{64}$/.test(text)) {
    fail("GIMBAL_E_PARSE", `run record: ${where} must be a 64-character lowercase sha256`);
  }
  return text;
}

function numberList(value: unknown, where: string): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    fail("GIMBAL_E_PARSE", `run record: ${where} must be a non-empty list of numbers`);
  }
  return value.map((entry, index) => finiteNumber(entry, `${where}[${index}]`));
}

const BACKENDS: readonly RunBackendKind[] = ["prompt", "activation", "unsteered", "random"];
const VERDICTS: readonly RunVerdict[] = ["pass", "fail", "unknown"];

function backendOf(value: unknown): RunBackend {
  const map = requiredMap(value, "backend");
  const kind = requiredString(map["kind"], "backend.kind") as RunBackendKind;
  if (!BACKENDS.includes(kind)) {
    fail("GIMBAL_E_PARSE", `run record: backend.kind "${kind}" is not one of ${BACKENDS.join(", ")}`);
  }
  return {
    kind,
    model: requiredString(map["model"], "backend.model"),
    revision: requiredString(map["revision"], "backend.revision"),
  };
}

function paramsOf(value: unknown): Record<string, RunParam> {
  if (value === undefined) return {};
  const map = requiredMap(value, "params");
  const out: Record<string, RunParam> = {};
  for (const [key, entry] of Object.entries(map)) {
    if (typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean") {
      out[key] = entry;
    } else {
      fail("GIMBAL_E_PARSE", `run record: params.${key} must be a string, number or boolean`);
    }
  }
  return out;
}

function verifierOf(value: unknown): RunVerifier[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) fail("GIMBAL_E_PARSE", "run record: verifier must be a list");
  return value.map((entry, index) => {
    const map = requiredMap(entry, `verifier[${index}]`);
    const verdict = requiredString(map["verdict"], `verifier[${index}].verdict`) as RunVerdict;
    if (!VERDICTS.includes(verdict)) {
      fail("GIMBAL_E_PARSE", `run record: verifier[${index}].verdict "${verdict}" is not pass, fail or unknown`);
    }
    const evidence = map["evidence"];
    if (evidence !== undefined && (!Array.isArray(evidence) || evidence.some((item) => typeof item !== "string"))) {
      fail("GIMBAL_E_PARSE", `run record: verifier[${index}].evidence must be a list of strings`);
    }
    return {
      id: requiredString(map["id"], `verifier[${index}].id`),
      verdict,
      ...(evidence === undefined ? {} : { evidence: evidence as string[] }),
    };
  });
}

function clampsOf(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    fail("GIMBAL_E_PARSE", "run record: clamps_fired must be a list of axis ids");
  }
  return value as string[];
}

function budgetOf(value: unknown): RunBudget | undefined {
  if (value === undefined) return undefined;
  const map = requiredMap(value, "budget");
  const used = nonNegative(map["used"], "budget.used");
  const cap = finiteNumber(map["cap"], "budget.cap");
  if (!(cap > 0)) fail("GIMBAL_E_PARSE", "run record: budget.cap must be positive");
  if (used > cap + 1e-12) {
    fail("GIMBAL_E_PARSE", `run record: budget.used ${used} exceeds cap ${cap}; the run was not enforced`);
  }
  return { used, cap };
}

/** Parse the JSON wire form described in `docs/04`. Unknown keys are ignored. */
export function parseRunRecordJson(value: unknown): RunRecord {
  const map = requiredMap(value, "record");
  const ts = requiredString(map["ts"], "ts");
  if (Number.isNaN(Date.parse(ts))) fail("GIMBAL_E_PARSE", `run record: ts "${ts}" is not a date`);

  const tokens = requiredMap(map["tokens"], "tokens");
  const timings = requiredMap(map["timings"], "timings");
  const budget = budgetOf(map["budget"]);
  const verifier = verifierOf(map["verifier"]);
  const clampsFired = clampsOf(map["clamps_fired"]);
  const residuals = map["residuals"] === undefined ? undefined : numberList(map["residuals"], "residuals");

  return {
    runId: requiredString(map["runId"], "runId"),
    ts,
    programId: hexAddress(map["programId"], "programId"),
    packHash: hexAddress(map["packHash"], "packHash"),
    backend: backendOf(map["backend"]),
    seed: integer(map["seed"], "seed"),
    promptHash: requiredString(map["prompt_hash"], "prompt_hash"),
    params: paramsOf(map["params"]),
    output: requiredString(map["output"], "output"),
    tokens: {
      prompt: nonNegativeInteger(tokens["prompt"], "tokens.prompt"),
      completion: nonNegativeInteger(tokens["completion"], "tokens.completion"),
    },
    timings: {
      ttftMs: nonNegative(timings["ttft_ms"], "timings.ttft_ms"),
      tps: nonNegative(timings["tps"], "timings.tps"),
    },
    readouts: numberList(map["readouts"], "readouts"),
    ...(residuals === undefined ? {} : { residuals }),
    ...(budget === undefined ? {} : { budget }),
    ...(verifier === undefined ? {} : { verifier }),
    ...(clampsFired === undefined ? {} : { clampsFired }),
    client: { version: requiredString(requiredMap(map["client"], "client")["version"], "client.version") },
  };
}

/** Serialize to the documented wire keys (`prompt_hash`, `ttft_ms`, `clamps_fired`). */
export function runRecordToJson(record: RunRecord): Record<string, unknown> {
  return {
    runId: record.runId,
    ts: record.ts,
    programId: record.programId,
    packHash: record.packHash,
    backend: { ...record.backend },
    seed: record.seed,
    prompt_hash: record.promptHash,
    params: { ...record.params },
    output: record.output,
    tokens: { ...record.tokens },
    timings: { ttft_ms: record.timings.ttftMs, tps: record.timings.tps },
    readouts: [...record.readouts],
    ...(record.residuals === undefined ? {} : { residuals: [...record.residuals] }),
    ...(record.budget === undefined ? {} : { budget: { ...record.budget } }),
    ...(record.verifier === undefined
      ? {}
      : { verifier: record.verifier.map((entry) => ({ ...entry })) }),
    ...(record.clampsFired === undefined ? {} : { clamps_fired: [...record.clampsFired] }),
    client: { ...record.client },
  };
}

export interface FieldCheck {
  readonly recorded: string;
  readonly computed: string;
  readonly matches: boolean;
}

export interface RunVerification {
  readonly ok: boolean;
  readonly programId: FieldCheck;
  readonly packHash: FieldCheck;
  /** The program carries the pack it was compiled against; it must be the same pack. */
  readonly programPack: FieldCheck;
  readonly problems: readonly string[];
}

/**
 * Check a record against the artifacts it claims: the program (content-addressed
 * by `programId`) and the pack (content-addressed by `packHash`). This cannot
 * prove the output came from the backend, but it does catch a record edited,
 * recycled, or paired with the wrong program or pack.
 */
export function verifyRunRecord(record: RunRecord, program: Program, pack: AxisPack): RunVerification {
  const computedProgram = programId(program);
  const computedPack = packHash(pack);
  const programMatches = computedProgram === record.programId;
  const packMatches = computedPack === record.packHash;
  const programPackMatches = program.pack === computedPack;
  const problems: string[] = [];
  if (!programMatches) {
    problems.push(`record programId ${record.programId.slice(0, 12)}… does not match the program (${computedProgram.slice(0, 12)}…)`);
  }
  if (!packMatches) {
    problems.push(`record packHash ${record.packHash.slice(0, 12)}… does not match the pack (${computedPack.slice(0, 12)}…)`);
  }
  if (!programPackMatches) {
    problems.push(`the program was compiled against pack ${program.pack.slice(0, 12)}…, not ${computedPack.slice(0, 12)}…`);
  }
  return {
    ok: programMatches && packMatches && programPackMatches,
    programId: { recorded: record.programId, computed: computedProgram, matches: programMatches },
    packHash: { recorded: record.packHash, computed: computedPack, matches: packMatches },
    programPack: { recorded: program.pack, computed: computedPack, matches: programPackMatches },
    problems,
  };
}

/** Human-readable summary for `gimbal run show`. */
export function formatRunRecord(record: RunRecord): string {
  const lines = [
    `run         ${record.runId}`,
    `when        ${record.ts}`,
    `program     ${record.programId.slice(0, 12)}…`,
    `pack        sha256:${record.packHash.slice(0, 12)}…`,
    `backend     ${record.backend.kind} · ${record.backend.model} @ ${record.backend.revision}`,
    `seed        ${record.seed}`,
    `prompt      ${record.promptHash.slice(0, 12)}…`,
    `tokens      ${record.tokens.prompt} prompt + ${record.tokens.completion} completion`,
    `timings     ttft ${record.timings.ttftMs.toFixed(1)} ms · ${record.timings.tps.toFixed(1)} tok/s`,
  ];
  if (record.budget !== undefined) {
    lines.push(`budget      ${record.budget.used.toFixed(3)} of ${record.budget.cap.toFixed(3)}`);
  }
  lines.push(`readouts    ${record.readouts.map((value) => value.toFixed(3)).join(", ")}`);
  if (record.residuals !== undefined) {
    lines.push(`residuals   ${record.residuals.map((value) => value.toFixed(3)).join(", ")}`);
  }
  if (record.verifier !== undefined && record.verifier.length > 0) {
    lines.push(
      `verifier    ${record.verifier.map((entry) => `${entry.id}:${entry.verdict}`).join(", ")}`,
    );
  }
  lines.push(`clamps      ${record.clampsFired === undefined || record.clampsFired.length === 0 ? "(none)" : record.clampsFired.join(", ")}`);
  lines.push(`client      ${record.client.version}`);
  const firstLine = record.output.split("\n")[0] ?? "";
  lines.push(`output      ${firstLine.length > 100 ? `${firstLine.slice(0, 97)}…` : firstLine}`);
  return lines.join("\n");
}
