/**
 * Comparing and replaying Run Records.
 *
 * `diffRunRecords` is pure: it reports what differs, never decides whether a
 * difference is good. `planReplay` collects the content-addressed inputs a
 * backend needs to reproduce a record and gives them a stable `replayId`; it
 * does not run a model, and says so rather than pretending the output was
 * replayed.
 */
import type { AxisPack } from "./axes.js";
import { evaluateMetrics } from "./metrics.js";
import { canonicalize, canonicalJson, programId, type Program } from "./program.js";
import {
  verifyRunRecord,
  type RunBackend,
  type RunParam,
  type RunRecord,
  type RunVerification,
} from "./run.js";
import { sha256Hex } from "./sha256.js";

export interface RunDiff {
  readonly left: string;
  readonly right: string;
  readonly sameProgram: boolean;
  readonly samePack: boolean;
  readonly sameBackend: boolean;
  readonly sameSeed: boolean;
  readonly samePrompt: boolean;
  readonly outputChanged: boolean;
  readonly tokenDelta: { readonly prompt: number; readonly completion: number };
  readonly timingsDelta: { readonly ttftMs: number; readonly tps: number };
  readonly budgetDelta: number | null;
  readonly readoutDelta: readonly number[] | null;
  readonly readoutLengths: { readonly left: number; readonly right: number };
  readonly verifierChanges: readonly { readonly id: string; readonly left: string | null; readonly right: string | null }[];
  readonly clampsAdded: readonly string[];
  readonly clampsRemoved: readonly string[];
  readonly metrics: readonly { readonly name: string; readonly unit: string; readonly left: number; readonly right: number; readonly delta: number }[];
}

function sameBackend(left: RunBackend, right: RunBackend): boolean {
  return left.kind === right.kind && left.model === right.model && left.revision === right.revision;
}

function verifierMap(record: RunRecord): Map<string, string> {
  return new Map((record.verifier ?? []).map((entry) => [entry.id, entry.verdict]));
}

export function diffRunRecords(left: RunRecord, right: RunRecord): RunDiff {
  const leftReadouts = left.readouts;
  const rightReadouts = right.readouts;
  const sameLength = leftReadouts.length === rightReadouts.length;
  const verifierChanges: { id: string; left: string | null; right: string | null }[] = [];
  const leftVerifiers = verifierMap(left);
  const rightVerifiers = verifierMap(right);
  for (const id of [...new Set([...leftVerifiers.keys(), ...rightVerifiers.keys()])].sort()) {
    const before = leftVerifiers.get(id) ?? null;
    const after = rightVerifiers.get(id) ?? null;
    if (before !== after) verifierChanges.push({ id, left: before, right: after });
  }
  const leftClamps = new Set(left.clampsFired ?? []);
  const rightClamps = new Set(right.clampsFired ?? []);
  const rightMetrics = evaluateMetrics(right);

  return {
    left: left.runId,
    right: right.runId,
    sameProgram: left.programId === right.programId,
    samePack: left.packHash === right.packHash,
    sameBackend: sameBackend(left.backend, right.backend),
    sameSeed: left.seed === right.seed,
    samePrompt: left.promptHash === right.promptHash,
    outputChanged: left.output !== right.output,
    tokenDelta: {
      prompt: right.tokens.prompt - left.tokens.prompt,
      completion: right.tokens.completion - left.tokens.completion,
    },
    timingsDelta: {
      ttftMs: right.timings.ttftMs - left.timings.ttftMs,
      tps: right.timings.tps - left.timings.tps,
    },
    budgetDelta:
      left.budget === undefined || right.budget === undefined
        ? null
        : right.budget.used - left.budget.used,
    readoutDelta: sameLength ? rightReadouts.map((value, index) => value - leftReadouts[index]!) : null,
    readoutLengths: { left: leftReadouts.length, right: rightReadouts.length },
    verifierChanges,
    clampsAdded: [...rightClamps].filter((id) => !leftClamps.has(id)).sort(),
    clampsRemoved: [...leftClamps].filter((id) => !rightClamps.has(id)).sort(),
    metrics: evaluateMetrics(left).map((before, index) => {
      const after = rightMetrics[index]!;
      return {
        name: before.name,
        unit: before.unit,
        left: before.value,
        right: after.value,
        delta: after.value - before.value,
      };
    }),
  };
}

export function formatRunDiff(diff: RunDiff): string {
  const yesNo = (value: boolean): string => (value ? "yes" : "no");
  const signed = (value: number, digits = 3): string =>
    `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
  const lines = [
    `left        ${diff.left}`,
    `right       ${diff.right}`,
    `same        program ${yesNo(diff.sameProgram)} · pack ${yesNo(diff.samePack)} · backend ${yesNo(diff.sameBackend)} · seed ${yesNo(diff.sameSeed)} · prompt ${yesNo(diff.samePrompt)}`,
    `output      ${diff.outputChanged ? "changed" : "identical"}`,
    `tokens      prompt ${signed(diff.tokenDelta.prompt, 0)} · completion ${signed(diff.tokenDelta.completion, 0)}`,
    `timings     ttft ${signed(diff.timingsDelta.ttftMs, 1)} ms · ${signed(diff.timingsDelta.tps, 1)} tok/s`,
  ];
  if (diff.budgetDelta !== null) lines.push(`budget      ${signed(diff.budgetDelta)}`);
  if (diff.readoutDelta === null) {
    lines.push(`readouts    length differs: ${diff.readoutLengths.left} vs ${diff.readoutLengths.right}`);
  } else {
    lines.push(`readouts    ${diff.readoutDelta.map((value) => signed(value)).join(", ")}`);
  }
  if (diff.verifierChanges.length > 0) {
    lines.push(
      `verifier    ${diff.verifierChanges
        .map((entry) => `${entry.id}: ${entry.left ?? "absent"} → ${entry.right ?? "absent"}`)
        .join(", ")}`,
    );
  }
  if (diff.clampsAdded.length > 0) lines.push(`clamps +    ${diff.clampsAdded.join(", ")}`);
  if (diff.clampsRemoved.length > 0) lines.push(`clamps -    ${diff.clampsRemoved.join(", ")}`);
  lines.push("metrics");
  for (const metric of diff.metrics) {
    lines.push(
      `  ${metric.name.padEnd(18)} ${metric.left.toFixed(3)} → ${metric.right.toFixed(3)}  (${signed(metric.delta)}) ${metric.unit}`,
    );
  }
  return lines.join("\n");
}

export interface ReplayPlan {
  readonly recordId: string;
  readonly replayId: string;
  readonly programJson: string;
  readonly packHash: string;
  readonly backend: RunBackend;
  readonly seed: number;
  readonly promptHash: string;
  readonly promptVerified: boolean;
  readonly params: Readonly<Record<string, RunParam>>;
  readonly verification: RunVerification;
  readonly ok: boolean;
  readonly problems: readonly string[];
}

function normalizePromptHash(value: string): string {
  return value.startsWith("sha256:") ? value.slice("sha256:".length) : value;
}

/**
 * Build the deterministic inputs for a replay. When `prompt` is supplied its
 * hash is checked; without it the plan says the prompt was not verified rather
 * than accepting the record's claim.
 */
export function planReplay(
  record: RunRecord,
  program: Program,
  pack: AxisPack,
  prompt?: string,
): ReplayPlan {
  const verification = verifyRunRecord(record, program, pack);
  const problems = [...verification.problems];
  let promptVerified = false;
  if (prompt !== undefined) {
    promptVerified = sha256Hex(prompt) === normalizePromptHash(record.promptHash) || `sha256:${sha256Hex(prompt)}` === record.promptHash;
    if (!promptVerified) problems.push("the supplied prompt does not hash to the record's prompt_hash");
  }
  const canonicalProgram = canonicalJson(canonicalize(program));
  const replayId = sha256Hex(
    JSON.stringify({
      v: 1,
      programId: programId(program),
      program: canonicalProgram,
      packHash: verification.packHash.computed,
      backend: record.backend,
      seed: record.seed,
      promptHash: record.promptHash,
      params: Object.fromEntries(Object.entries(record.params).sort(([a], [b]) => a.localeCompare(b))),
    }),
  );
  return {
    recordId: record.runId,
    replayId,
    programJson: canonicalProgram,
    packHash: verification.packHash.computed,
    backend: record.backend,
    seed: record.seed,
    promptHash: record.promptHash,
    promptVerified,
    params: record.params,
    verification,
    ok: verification.ok && (prompt === undefined || promptVerified),
    problems,
  };
}
