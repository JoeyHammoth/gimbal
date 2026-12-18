/**
 * `gimbal` — the command line.
 *
 * Unix-shaped: reads files, writes stdin/stdout, exits with a code CI can
 * branch on. `gimbal` is the stable contract; the Cockpit is a projection of
 * the same files.
 */
import { mkdtemp, readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as signBytes,
  verify as verifyBytes,
} from "node:crypto";
import path from "node:path";
import {
  budgetOf,
  addPrograms,
  canonicalize,
  emptyProgram,
  emptySteerFile,
  enforceBudget,
  estimateResponse,
  fail,
  gramReport,
  isGimbalError,
  orthogonalize,
  packHash,
  packToJson,
  packToSafetensors,
  parsePackSafetensors,
  isSafetensorsContainer,
  runVerifiers,
  runRepairLoop,
  createEvidenceEntry,
  parseEvidenceLedger,
  appendEvidenceEntry,
  sha256Hex,
  snapshotSpec,
  parseSpecSnapshot,
  compareSpec,
  parseSpecMutants,
  runSpecStrength,
  analyzeLawCoverage,
  applyProgram,
  createReferenceServer,
  seededBugs,
  runConformance,
  interactionMap,
  orderTest,
  encodeGspRequest,
  decodeGspRequest,
  encodeGspResponse,
  decodeGspResponse,
  dot,
  gspHealth,
  GSP_PROTOCOL,
  unit,
  type ConformanceServer,
  type ConformanceRequest,
  type ConformanceResponse,
  type Vec,
  axisPackFromSource,
  parseAxisSourceJson,
  parseGrammar,
  term,
  parseObservationsJson,
  parsePackJson,
  parsePackSignature,
  parseSigstoreBundle,
  parseSteerFile,
  parseYaml,
  programFromSteerFile,
  programId,
  renderPrompt,
  signaturePayload,
  signaturePolicyReport,
  sigstoreBundle,
  verifySigstoreStatement,
  packSignatureBinding,
  type SignatureBinding,
  type SignaturePolicyReport,
  parseBenchConfig,
  planBench,
  benchProgram,
  benchCoverage,
  formatBenchPlan,
  formatBenchCoverage,
  comparePrograms,
  formatComparison,
  diffRunRecords,
  type PackSignature,
  formatRunDiff,
  formatRunRecord,
  formatSweep,
  sweepReport,
  parseRunRecordJson,
  planReplay,
  runRecordToJson,
  verifyRunRecord,
  serializeSteerFile,
  solveTargets,
  validatePack,
  scopeText,
  type AxisPack,
  type RunRecord,
  type OrthoMode,
  type Program,
  type Verifier,
  type EvidenceLedger,
} from "@gimbal-llm/core";
import {
  bendVerifier,
  commandVerifier,
  dafnyVerifier,
  probeVersion,
  runShellCapture,
  runShellCommand,
} from "./verifiers.js";

export const EXIT = { ok: 0, usage: 2, conformance: 3, failure: 4 } as const;

const VERSION = "0.1.1";

interface Args {
  readonly positionals: string[];
  readonly flags: Map<string, string | true>;
}

function parseArgs(argv: readonly string[]): Args {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const [name, inline] = token.slice(2).split("=");
    if (inline !== undefined) {
      flags.set(name!, inline);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(name!, next);
      index += 1;
    } else {
      flags.set(name!, true);
    }
  }
  return { positionals, flags };
}

function flag(args: Args, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

function has(args: Args, name: string): boolean {
  return args.flags.has(name);
}

function numberFlag(args: Args, name: string, fallback: number): number {
  const raw = flag(args, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new UsageError(`--${name} needs a number, got "${raw}"`);
  }
  return value;
}

class UsageError extends Error {}

function out(text: string): void {
  process.stdout.write(`${text}\n`);
}

async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch {
    throw new UsageError(`cannot read "${file}"`);
  }
}

async function readPack(file: string): Promise<AxisPack> {
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch {
    throw new UsageError(`cannot read "${file}"`);
  }
  // The extension is the explicit signal; the byte sniff catches a binary pack
  // handed over with a .json name. JSON starts with `{` after whitespace.
  if (/\.safetensors$/i.test(file) || isSafetensorsContainer(bytes)) {
    return parsePackSafetensors(
      new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new UsageError(`"${file}" is neither JSON nor a safetensors pack`);
  }
  return parsePackJson(parsed);
}

const HELP = `gimbal ${VERSION} — steer by laws, not by vibes

USAGE
  gimbal <command> [options]

COMMANDS
  init [dir]                      Scaffold .steer.yaml
        [--force]
  axes check <pack.json>          Gram matrix, kappa, principal angles
        [--min-angle 20] [--max-kappa 10]
        [--signature pack.sig.json] [--public-key key.pem] [--json]
  axes ortho <pack.json>          Orthogonalize with locks (pure preview)
        [--order a,b] [--lock a] [--mode gs|modified-gs|lowdin]
        [--out orthogonalized.json|.safetensors] [--json]
  axes source <source.json>       Record a source's provenance into a pack
        [--id name] [--out pack.json] [--json]
  steer "<grammar>"               Compile a steering program
        [--pack pack.json] [--prompt "text"] [--json]
  matrix <observations.json>      Estimate the response matrix M
        [--json]
  solve <observations.json>       Solve for controls that hit a target
        --target terse=0.8,formal=0.2 [--json]
  check <file.steer.yaml>         Validate a program without generating
        [--pack pack.json] [--mean-norm 1] [--max-budget-frac 1.5] [--json]
  prompt <file.steer.yaml>        Render the program for a prompt backend
        [--pack pack.json]
  run show <record.json>          Summarise a Run Record
        [--json]
  run verify <record.json>        Check a record against its program and pack
        --steer <file.steer.yaml> --pack <pack.json>
        [--verifier "cmd"] [--bend <file.bend> [--verdict]] [--dafny <file.dfy>]
        [--laws <dir>] [--ledger <file>] [--timeout 10000] [--json]
  run diff <a.json> <b.json>      Compare two Run Records and their metrics
        [--json]
  run replay <record.json>        Print the deterministic replay inputs
        --steer <file.steer.yaml> --pack <pack.json>
        [--prompt "text"] [--json]
  spec freeze <dir>               Write a frozen-spec lock over a spec tree
        [--out spec.lock.json]
  spec check <dir>                Refuse any change to a frozen spec tree
        --lock spec.lock.json [--json]
  spec strength <file>            Measure how many seeded mutants a checker kills
        --mutants mutants.json --checker "cmd with {file}" [--timeout 10000] [--json]
  spec coverage <dir>             Report which Bend behaviours have no law
        [--json]
  spec repair <artifact>          Check and repair an artifact within a budget
        --checker "cmd with {file}" [--repair "cmd"] [--max-attempts 3]
        [--laws <dir>] [--mutants <json>] [--ledger <file>] [--prompt-out <file>]
        [--checker-name name] [--checker-version version] [--timeout 10000] [--json]
  sweep <points.json>             Dose–response summary and Pareto front
        [--cliff 0.5] [--json]
  compare <a> <b> [<c>…]           Compare compiled programs by exact ticks
        [--json]
  interaction <pack.json>         G4 interaction map and G5 order defect
        [--runner "cmd"] [--url <gsp-server>] [--timeout 10000] [--json]
        [--compare <gsp-server> [--max-delta <n>]]
  serve                           Run the model-free GSP reference server
        [--port 8787] [--break bug-id]
  conformance --url <url>         Run the GSP suite against an HTTP server
        [--tolerance 1e-9] [--timeout 10000] [--json]
  key inspect <key.pem>           Print a public key's type and fingerprint
  pack sign <pack>                Sign a pack with an Ed25519 key
        --key <key.pem> [--key-id name] [--out pack.sig.json]
        [--sigstore bundle.json]
  pack verify <pack>              Check a pack's signature against a key
        --public-key <key.pem> [--signature pack.sig.json]
        [--sigstore bundle.json] [--allow-unsigned] [--json]
  bench <config.yaml>             Plan an experiment from a prereg config
        [--runs dir] [--out plan.json] [--json]
        [--execute (--runner "cmd" | --url <gsp-server>) --pack pack.json --out dir]
        [--compare <gsp-server> [--max-delta <n>]]

EXIT CODES
  0 ok · 2 usage error · 3 conformance failure · 4 coded Gimbal error

Every check is exact or measured; nothing is inferred.`;

function fixed(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return "∞";
  return value.toFixed(digits);
}

async function commandInit(args: Args): Promise<number> {
  const directory = args.positionals[1] ?? ".";
  const target = path.resolve(directory);
  await mkdir(target, { recursive: true });
  const file = path.join(target, ".steer.yaml");
  if (existsSync(file) && !has(args, "force")) {
    throw new UsageError(`${file} exists; pass --force to overwrite`);
  }
  await writeFile(
    file,
    serializeSteerFile(
      emptySteerFile(""),
    ).replace("terms:\n", "terms:\n  - { axis: terse, coeff: +6t, scope: decode }\n"),
    "utf8",
  );
  out(`wrote ${file}`);
  out("next: build an Axis Pack with gimbal_lab, then `gimbal axes check pack.json`");
  return EXIT.ok;
}

async function commandAxesCheck(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("axes check needs a pack.json");
  const pack = await readPack(file);
  const reports = validatePack(pack);
  const gram = gramReport(pack, { minAngleDeg: numberFlag(args, "min-angle", 20) });
  const maxKappa = numberFlag(args, "max-kappa", 10);
  const uncalibrated = reports.filter((report) => !report.calibrated).map((report) => report.id);
  const overKappa = gram.kappa > maxKappa;

  // A signature is checked only when one is named. A pack with no bundle is not
  // reported as unsigned here: `axes check` did not look, and silence must not
  // read as a verdict. `--public-key` alone cannot verify anything, because the
  // bundle is what carries the statement.
  const signatureFile = flag(args, "signature");
  const publicKeyFile = flag(args, "public-key");
  if (publicKeyFile !== undefined && signatureFile === undefined) {
    throw new UsageError("axes check needs --signature <bundle.json> to use --public-key");
  }
  const signatureReport =
    signatureFile === undefined
      ? null
      : await inspectSignature(pack, signatureFile, publicKeyFile);
  const signatureOk = signatureReport === null || signatureReport.problems.length === 0;
  const signatureVerified =
    signatureReport !== null &&
    signatureReport.binding.ok &&
    signatureReport.keyMatches === true &&
    signatureReport.signatureValid === true;
  const signatureState =
    signatureReport === null
      ? null
      : signatureVerified
        ? "verified"
        : signatureReport.problems.length > 0
          ? "failed"
          : "binding-only";

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          pack: pack.id,
          model: pack.model,
          layer: pack.layer,
          hash: packHash(pack),
          axes: reports,
          kappa: gram.kappa,
          minAngleDeg: gram.minAngleDeg,
          warning: gram.warning,
          uncalibrated,
          signature:
            signatureReport === null
              ? null
              : {
                  state: signatureState,
                  ok: signatureOk,
                  keyId: signatureReport.signature.keyId,
                  keyFingerprint: signatureReport.signature.keyFingerprint,
                  keyMatches: signatureReport.keyMatches,
                  signatureValid: signatureReport.signatureValid,
                  problems: signatureReport.problems,
                },
          pass: !overKappa && gram.warning === null && signatureOk,
        },
        null,
        2,
      ),
    );
    return overKappa || gram.warning !== null || !signatureOk ? EXIT.conformance : EXIT.ok;
  }

  out(`pack        ${pack.id}  (${pack.model} L${pack.layer})`);
  out(`hash        sha256:${packHash(pack).slice(0, 12)}…`);
  if (signatureReport !== null) {
    const note =
      signatureState === "verified"
        ? "verified"
        : signatureState === "failed"
          ? "FAILED"
          : "binding ok · not verified (no --public-key)";
    out(
      `signature   ${signatureReport.signature.algorithm} · key ${signatureReport.signature.keyId} · ${note}`,
    );
    for (const problem of signatureReport.problems) out(`problem     ${problem}`);
  }
  out(`axes        ${reports.length} (${reports.length - uncalibrated.length} calibrated)`);
  out(`kappa       ${fixed(gram.kappa)}   closest pair ${fixed(gram.minAngleDeg, 1)}°`);
  out(`policy      max kappa ${fixed(maxKappa, 1)} · min angle ${fixed(numberFlag(args, "min-angle", 20), 0)}°`);
  if (gram.warning !== null) out(`warning     ${gram.warning}`);
  if (uncalibrated.length > 0) {
    out(`uncalibrated ${uncalibrated.join(", ")} — σ-units are not comparable there`);
  }
  out(`RESULT      ${overKappa || gram.warning !== null || !signatureOk ? "fail" : "pass"}`);
  return overKappa || gram.warning !== null || !signatureOk ? EXIT.conformance : EXIT.ok;
}

async function commandAxesOrtho(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("axes ortho needs a pack.json");
  const pack = await readPack(file);
  validatePack(pack);
  const order = (flag(args, "order") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  const locks = (flag(args, "lock") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  const mode = (flag(args, "mode") ?? "modified-gs") as OrthoMode;
  const result = orthogonalize(pack, { order, locks, mode });

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          mode,
          order: result.pack.axes.map((axis) => axis.id),
          reports: result.reports,
          dropped: result.dropped,
          kappaBefore: result.kappaBefore,
          kappaAfter: result.kappaAfter,
          minAngleBeforeDeg: result.minAngleBeforeDeg,
          minAngleAfterDeg: result.minAngleAfterDeg,
          warnings: result.warnings,
        },
        null,
        2,
      ),
    );
  } else {
    out(`mode        ${mode}`);
    out(`order       ${result.pack.axes.map((axis) => axis.id).join(", ")}`);
    out(`kappa       ${fixed(result.kappaBefore)} -> ${fixed(result.kappaAfter)}`);
    out(`min angle   ${fixed(result.minAngleBeforeDeg, 1)}° -> ${fixed(result.minAngleAfterDeg, 1)}°`);
    out("");
    out("axis        collateral  removed  note");
    for (const report of result.reports) {
      const note = report.locked
        ? "locked"
        : report.redundant
          ? "redundant given higher-priority axes"
          : `loses ${(report.removedFraction * 100).toFixed(1)}%`;
      out(
        `${report.id.padEnd(11)} ${fixed(report.collateral).padStart(10)} ${fixed(
          report.removedFraction,
        ).padStart(8)}  ${note}`,
      );
    }
    for (const warning of result.warnings) out(`warning     ${warning}`);
  }

  const output = flag(args, "out");
  if (output !== undefined) {
    const written = { ...result.pack, hash: packHash(result.pack) };
    if (/\.safetensors$/i.test(output)) {
      await writeFile(output, packToSafetensors(written));
    } else {
      await writeFile(output, packToJson(written), "utf8");
    }
    out(`wrote ${output}`);
  }
  return EXIT.ok;
}

async function commandAxesSource(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("axes source needs a source.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readText(file));
  } catch {
    throw new UsageError(`"${file}" is not JSON`);
  }

  const source = parseAxisSourceJson(parsed);
  const slug = `${source.provenance.model}@L${source.provenance.layer}`
    .toLowerCase()
    .replace(/[^a-z0-9.@-]+/g, "-");
  const pack = await axisPackFromSource(source, { id: flag(args, "id") ?? slug });
  const hash = packHash(pack);
  const output = flag(args, "out");
  if (output !== undefined) {
    await writeFile(output, packToJson({ ...pack, hash }), "utf8");
  }

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          pack: pack.id,
          model: pack.model,
          layer: pack.layer,
          license: pack.license,
          provenance: source.provenance,
          axes: pack.axes.map((axis) => axis.id),
          hash,
          out: output ?? null,
        },
        null,
        2,
      ),
    );
    return EXIT.ok;
  }

  out(`source      ${source.provenance.kind} · ${source.provenance.model}`);
  out(`revision    ${source.provenance.revision.slice(0, 12)}…`);
  out(`extraction  ${source.provenance.extraction} at L${source.provenance.layer}`);
  out(`license     ${source.provenance.license}`);
  out(`pack        ${pack.id}`);
  out(`axes        ${pack.axes.length}: ${pack.axes.map((axis) => axis.id).join(", ")}`);
  out(`hash        sha256:${hash.slice(0, 12)}…`);
  if (output !== undefined) {
    out(`wrote       ${output}`);
    out(`next        gimbal axes check ${output}`);
  } else {
    out("note        no --out: nothing was written");
  }
  return EXIT.ok;
}

async function commandSteer(args: Args): Promise<number> {
  const grammar = args.positionals[1];
  if (grammar === undefined) {
    throw new UsageError('steer needs a program, e.g. gimbal steer "+0.8σ terse"');
  }
  const packFile = flag(args, "pack");
  const pack = packFile === undefined ? null : await readPack(packFile);
  if (pack !== null) validatePack(pack);

  const program = canonicalize(
    parseGrammar(grammar, {
      pack: pack === null ? "" : packHash(pack),
    }),
  );
  const budget =
    pack === null
      ? null
      : budgetOf(program, pack, {
          meanNorm: numberFlag(args, "mean-norm", 1),
          maxBudgetFrac: numberFlag(args, "max-budget-frac", 1.5),
        });

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          programId: programId(program),
          pack: program.pack,
          metric: program.metric,
          order: program.order,
          locks: program.locks,
          terms: program.terms,
          budget,
        },
        null,
        2,
      ),
    );
    return EXIT.ok;
  }

  out(`program     ${programId(program).slice(0, 12)}…`);
  out(`pack        ${pack === null ? "(none: prompt backend)" : `sha256:${program.pack.slice(0, 12)}…`}`);
  out(`order       ${program.order.join(" -> ") || "(none)"}`);
  out(`locks       ${program.locks.join(", ") || "(none)"}`);
  out("");
  for (const current of program.terms) {
    out(`term        ${describeTerm(current)}`);
  }

  if (budget !== null) {
    out("");
    out(`budget      ${fixed(budget.worst)} of ${fixed(budget.cap ?? 0)} (${fixed((budget.fracUsed ?? 0) * 100, 0)}%)`);
    if (budget.uncalibrated.length > 0) out(`uncalibrated ${budget.uncalibrated.join(", ")}`);
  }

  const prompt = flag(args, "prompt");
  if (prompt !== undefined) {
    const rendered = renderPrompt(program, pack);
    out("");
    out(rendered.text);
    out("");
    out(`--- prompt ---\n${prompt}`);
    if (rendered.inexpressible.length > 0) {
      out(`not expressible as text: ${rendered.inexpressible.join(", ")}`);
    }
  }

  if (budget !== null && budget.over) {
    enforceBudget(budget);
  }
  return EXIT.ok;
}

function describeTerm(current: Program["terms"][number]): string {
  const where =
    current.layers.from === 0 && current.layers.to >= 1_000_000
      ? "all layers"
      : current.layers.from === current.layers.to
        ? `L${current.layers.from}`
        : `L${current.layers.from}..${current.layers.to}`;
  const scope = current.scope.k === "all" ? "" : ` @${scopeText(current.scope)}`;
  switch (current.op) {
    case "add":
      return `${current.axis} ${current.c > 0 ? "+" : ""}${current.c}t (${fixed(current.c / 8)}σ) ${where}${scope}`;
    case "ablate":
      return `!${current.axis} ${where}${scope}`;
    case "flip":
      return `flip(${current.axis}) ${where}${scope}`;
    case "clamp":
      return `clamp(${current.axis}, ${current.lo}t, ${current.hi}t) ${where}${scope}`;
    case "rot":
      return `rot(${current.a}, ${current.b}, ${current.angleDeg}°) ${where}${scope}`;
  }
}

async function commandMatrix(args: Args): Promise<number> {
  const file = args.positionals[1];
  if (file === undefined) throw new UsageError("matrix needs an observations.json");
  const parsed = parseObservationsJson(JSON.parse(await readText(file)));
  const response = estimateResponse(parsed.observations);

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          axes: parsed.axes,
          m: response.m.map((row) => Array.from(row)),
          kappa: response.kappa,
          leakage: response.leakage,
          deadKnobs: response.deadKnobs.map((index) => parsed.axes[index] ?? String(index)),
          unreachableTargets: response.unreachableTargets.map(
            (index) => parsed.axes[index] ?? String(index),
          ),
          effectiveRank: response.effectiveRank,
        },
        null,
        2,
      ),
    );
    return EXIT.ok;
  }

  out(`axes        ${parsed.axes.join(", ")}`);
  out("");
  out(`M           (readout per unit of control)`);
  for (let i = 0; i < response.m.length; i += 1) {
    out(`  ${(parsed.axes[i] ?? String(i)).padEnd(10)} ${Array.from(response.m[i]!)
      .map((value) => fixed(value, 2).padStart(8))
      .join(" ")}`);
  }
  out("");
  out(`kappa       ${fixed(response.kappa)}`);
  out(`leakage     ${fixed(response.leakage, 3)} (behavioural interference)`);
  out(`effective   ${response.effectiveRank} degrees of freedom`);
  if (response.deadKnobs.length > 0) {
    out(`dead knobs  ${response.deadKnobs.map((index) => parsed.axes[index]).join(", ")}`);
  }
  if (response.unreachableTargets.length > 0) {
    out(`unreachable ${response.unreachableTargets.map((index) => parsed.axes[index]).join(", ")}`);
  }
  return EXIT.ok;
}

async function commandSolve(args: Args): Promise<number> {
  const file = args.positionals[1];
  const target = flag(args, "target");
  if (file === undefined || target === undefined) {
    throw new UsageError("solve needs observations.json and --target a=0.8,b=0.2");
  }
  const parsed = parseObservationsJson(JSON.parse(await readText(file)));
  const response = estimateResponse(parsed.observations);
  const values = new Array<number>(parsed.axes.length).fill(0);
  for (const pair of target.split(",")) {
    const [name, raw] = pair.split("=");
    const index = parsed.axes.indexOf((name ?? "").trim());
    if (index === -1) throw new UsageError(`target axis "${name}" is not in the observations`);
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new UsageError(`target ${name} needs a number`);
    values[index] = value;
  }
  const solved = solveTargets(response, values, {
    maxControl: numberFlag(args, "max-control", 4),
  });

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          controls: Array.from(solved.controls),
          predicted: Array.from(solved.predicted),
          residual: solved.residual,
          controlMagnitude: solved.controlMagnitude,
          maxControl: solved.maxControl,
          reachable: solved.reachable,
        },
        null,
        2,
      ),
    );
  } else {
    out("axis        control   predicted   target");
    for (let i = 0; i < parsed.axes.length; i += 1) {
      out(
        `${(parsed.axes[i] ?? String(i)).padEnd(11)} ${fixed(solved.controls[i] ?? 0).padStart(7)} ${fixed(
          solved.predicted[i] ?? 0,
        ).padStart(11)} ${fixed(values[i] ?? 0).padStart(8)}`,
      );
    }
    out("");
    out(`residual    ${fixed(solved.residual)}`);
    out(
      `control     max ${fixed(solved.controlMagnitude)} of ${fixed(solved.maxControl)} allowed`,
    );
    out(
      `RESULT      ${
        solved.reachable
          ? "reachable"
          : solved.residual > 1e-6
            ? "unreachable target"
            : "target needs a control outside the allowed range"
      }`,
    );
  }
  return solved.reachable ? EXIT.ok : EXIT.conformance;
}

async function commandCheck(args: Args): Promise<number> {
  const file = args.positionals[1];
  if (file === undefined) throw new UsageError("check needs a .steer.yaml");
  const steerFile = parseSteerFile(await readText(file));
  const program = programFromSteerFile(steerFile);
  const packFile = flag(args, "pack");

  let budgetNote = "not checked (no --pack or no --mean-norm)";
  let budgetOver = false;
  const pack = packFile === undefined ? null : await readPack(packFile);
  if (pack !== null) {
    validatePack(pack);
    const expected = packHash(pack);
    if (steerFile.pack.length > 0 && steerFile.pack !== expected) {
      out(`pack hash mismatch: file says ${steerFile.pack}, pack is ${expected}`);
      return EXIT.conformance;
    }
    if (has(args, "mean-norm")) {
      const budget = budgetOf(program, pack, {
        meanNorm: numberFlag(args, "mean-norm", 1),
        maxBudgetFrac: numberFlag(args, "max-budget-frac", 1.5),
      });
      budgetOver = budget.over;
      budgetNote = `${fixed(budget.worst)} of ${fixed(budget.cap ?? 0)} (${fixed(
        (budget.fracUsed ?? 0) * 100,
        0,
      )}%)`;
    }
  }

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          programId: programId(program),
          terms: program.terms.length,
          order: program.order,
          locks: program.locks,
          metric: program.metric,
          budgetOver,
          pass: !budgetOver,
        },
        null,
        2,
      ),
    );
    return budgetOver ? EXIT.conformance : EXIT.ok;
  }

  out(`file        ${file}`);
  out(`program     ${programId(program).slice(0, 12)}…`);
  out(`terms       ${program.terms.length}`);
  out(`metric      ${program.metric}`);
  out(`order       ${program.order.join(" -> ") || "(none)"}`);
  out(`locks       ${program.locks.join(", ") || "(none)"}`);
  out(`budget      ${budgetNote}`);
  out(`RESULT      ${budgetOver ? "fail" : "pass"}`);
  return budgetOver ? EXIT.conformance : EXIT.ok;
}

function firstLine(text: string): string {
  return text.split(/\r?\n/, 1)[0]?.trim() ?? "";
}

async function readRunRecord(file: string): Promise<ReturnType<typeof parseRunRecordJson>> {
  const text = await readText(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new UsageError(`"${file}" is not JSON`);
  }
  return parseRunRecordJson(parsed);
}

async function commandRunShow(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("run show needs a Run Record JSON file");
  const record = await readRunRecord(file);
  if (has(args, "json")) {
    out(JSON.stringify(runRecordToJson(record), null, 2));
  } else {
    out(formatRunRecord(record));
  }
  return EXIT.ok;
}

async function commandRunDiff(args: Args): Promise<number> {
  const leftFile = args.positionals[2];
  const rightFile = args.positionals[3];
  if (leftFile === undefined || rightFile === undefined) {
    throw new UsageError("run diff needs two Run Record JSON files");
  }
  const diff = diffRunRecords(await readRunRecord(leftFile), await readRunRecord(rightFile));
  out(has(args, "json") ? JSON.stringify(diff, null, 2) : formatRunDiff(diff));
  return EXIT.ok;
}

async function commandRunReplay(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("run replay needs a Run Record JSON file");
  const steerFile = flag(args, "steer");
  const packFile = flag(args, "pack");
  if (steerFile === undefined || packFile === undefined) {
    throw new UsageError("run replay needs --steer <file.steer.yaml> and --pack <pack.json>");
  }
  const record = await readRunRecord(file);
  const program = programFromSteerFile(parseSteerFile(await readText(steerFile)));
  const pack = await readPack(packFile);
  const prompt = flag(args, "prompt");
  const plan = planReplay(record, program, pack, prompt);

  if (has(args, "json")) {
    out(JSON.stringify(plan, null, 2));
  } else {
    out(`record      ${plan.recordId}`);
    out(`replay id   sha256:${plan.replayId.slice(0, 16)}…`);
    out(`program     ${programId(program).slice(0, 12)}…`);
    out(`pack        sha256:${plan.packHash.slice(0, 12)}…`);
    out(`backend     ${plan.backend.kind} · ${plan.backend.model} @ ${plan.backend.revision}`);
    out(`seed        ${plan.seed}`);
    out(`prompt      ${plan.promptVerified ? "verified" : "not supplied; record hash only"}`);
    for (const problem of plan.problems) out(`  ${problem}`);
    out(`result      ${plan.ok ? "replayable inputs verified" : "MISMATCH"}`);
    out("note        this prints the inputs; no model was run");
  }
  return plan.ok ? EXIT.ok : EXIT.conformance;
}

async function collectSpecTree(dir: string): Promise<Record<string, string>> {
  const root = path.resolve(dir);
  const files: Record<string, string> = {};
  const visit = async (current: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      throw new UsageError(`cannot read spec directory "${dir}"`);
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(full);
      } else if (entry.isFile()) {
        const relative = path.relative(root, full).split(path.sep).join("/");
        files[relative] = await readFile(full, "utf8");
      }
    }
  };
  await visit(root);
  return files;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

async function readEvidenceLedgerFile(file: string): Promise<EvidenceLedger | null> {
  if (!existsSync(file)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readText(file));
  } catch {
    throw new UsageError(`"${file}" is not JSON`);
  }
  return parseEvidenceLedger(parsed);
}

async function writeEvidenceLedgerFile(file: string, ledger: EvidenceLedger): Promise<void> {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
}

/**
 * Frozen-spec guard and spec-strength meter (docs/05 §6.3). The guard hashes a
 * human-owned spec tree; any edit, addition or deletion is refused. The meter
 * runs seeded source mutations through a checker (or through stdin when the
 * command has no `{file}` placeholder) and reports kills, survivors and
 * unknowns without treating an unanswered check as a kill.
 */
async function commandSpec(args: Args): Promise<number> {
  const subcommand = args.positionals[1];
  const target = args.positionals[2];
  if (subcommand === "freeze") {
    if (target === undefined) throw new UsageError("spec freeze needs a spec directory");
    const snapshot = snapshotSpec(await collectSpecTree(target));
    const outFile = flag(args, "out");
    const document = `${JSON.stringify(snapshot, null, 2)}\n`;
    if (outFile === undefined) {
      out(document);
    } else {
      await mkdir(path.dirname(path.resolve(outFile)), { recursive: true });
      await writeFile(outFile, document, "utf8");
      out(`lock        ${outFile}`);
      out(`files       ${snapshot.files.length}`);
      out(`sha256      ${snapshot.hash}`);
    }
    return EXIT.ok;
  }
  if (subcommand === "check") {
    if (target === undefined) throw new UsageError("spec check needs a spec directory");
    const lockFile = flag(args, "lock");
    if (lockFile === undefined) throw new UsageError("spec check needs --lock <spec.lock.json>");
    let parsedLock: unknown;
    try {
      parsedLock = JSON.parse(await readText(lockFile));
    } catch {
      throw new UsageError(`"${lockFile}" is not JSON`);
    }
    const snapshot = parseSpecSnapshot(parsedLock);
    const report = compareSpec(snapshot, await collectSpecTree(target));
    if (has(args, "json")) {
      out(JSON.stringify(report, null, 2));
    } else {
      out(`lock        ${report.snapshotHash}`);
      out(`current     ${report.currentHash}`);
      for (const file of report.changed) out(`changed     ${file}`);
      for (const file of report.added) out(`added       ${file}`);
      for (const file of report.removed) out(`removed     ${file}`);
      out(`RESULT      ${report.ok ? "pass" : "fail"}`);
    }
    return report.ok ? EXIT.ok : EXIT.conformance;
  }
  if (subcommand === "strength") {
    if (target === undefined) throw new UsageError("spec strength needs a source file");
    const mutantsFile = flag(args, "mutants");
    const checker = flag(args, "checker");
    if (mutantsFile === undefined) {
      throw new UsageError("spec strength needs --mutants <mutants.json>");
    }
    if (checker === undefined) {
      throw new UsageError("spec strength needs --checker \"cmd with {file}\"");
    }
    let parsedMutants: unknown;
    try {
      parsedMutants = JSON.parse(await readText(mutantsFile));
    } catch {
      throw new UsageError(`"${mutantsFile}" is not JSON`);
    }
    const mutants = parseSpecMutants(parsedMutants);
    const source = await readText(target);
    const timeoutMs = Math.max(1, numberFlag(args, "timeout", 10_000));
    const scratch = await mkdtemp(path.join(tmpdir(), "gimbal-spec-strength-"));
    const mutantFile = path.join(scratch, `mutant${path.extname(target)}`);
    try {
      const report = await runSpecStrength(source, mutants, async (mutated) => {
        let result;
        if (checker.includes("{file}")) {
          await writeFile(mutantFile, mutated, "utf8");
          result = await runShellCommand(
            checker.replaceAll("{file}", shellQuote(mutantFile)),
            timeoutMs,
            { id: "spec-checker" },
          );
        } else {
          result = await runShellCommand(checker, timeoutMs, {
            id: "spec-checker",
            stdin: mutated,
          });
        }
        return { verdict: result.verdict, evidence: result.evidence };
      });
      if (has(args, "json")) {
        out(JSON.stringify(report, null, 2));
      } else {
        out(`mutants     ${report.total}`);
        out(`killed      ${report.killed}`);
        out(`survived    ${report.survived}`);
        out(`unknown     ${report.unknown}`);
        out(
          `kill rate   ${report.killRate === null ? "n/a" : `${(report.killRate * 100).toFixed(0)}%`}`,
        );
        for (const id of report.survivors) out(`survivor    ${id}`);
        for (const entry of report.results.filter((result) => result.verdict === "unknown")) {
          out(`unknown     ${entry.id}: ${entry.evidence.join(" · ")}`);
        }
      }
      return EXIT.ok;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
  if (subcommand === "coverage") {
    if (target === undefined) throw new UsageError("spec coverage needs a spec directory");
    const report = analyzeLawCoverage(await collectSpecTree(target));
    if (has(args, "json")) {
      out(JSON.stringify(report, null, 2));
    } else {
      out(`spec        ${target}`);
      out(`files       ${report.files.length}`);
      out(`laws        ${report.laws.length}`);
      out(`proofs      ${report.proofDefs}`);
      out(`behaviours  ${report.behaviours.length}`);
      out(`covered     ${report.covered}`);
      out(
        `coverage    ${report.coverageRate === null ? "n/a" : `${(report.coverageRate * 100).toFixed(0)}%`}`,
      );
      for (const gap of report.uncovered) out(`uncovered   ${gap.file}:${gap.name}`);
      out(`RESULT      ${report.ok ? "pass" : "gaps"}`);
    }
    return EXIT.ok;
  }
  if (subcommand === "repair") {
    if (target === undefined) throw new UsageError("spec repair needs an artifact file");
    const checker = flag(args, "checker");
    if (checker === undefined) {
      throw new UsageError("spec repair needs --checker \"cmd with {file}\"");
    }
    const repairCommand = flag(args, "repair");
    if (has(args, "repair") && repairCommand === undefined) {
      throw new UsageError("spec repair needs --repair \"cmd\"");
    }
    const maxAttemptsRaw = flag(args, "max-attempts");
    const maxAttempts = maxAttemptsRaw === undefined ? 3 : Number(maxAttemptsRaw);
    if (!Number.isFinite(maxAttempts)) {
      throw new UsageError(`--max-attempts needs a number, got \"${maxAttemptsRaw}\"`);
    }
    const timeoutMs = Math.max(1, numberFlag(args, "timeout", 10_000));
    const lawsDir = flag(args, "laws");
    if (has(args, "laws") && lawsDir === undefined) {
      throw new UsageError("spec repair needs --laws <dir>");
    }
    const ledgerFile = flag(args, "ledger");
    if (has(args, "ledger") && ledgerFile === undefined) {
      throw new UsageError("spec repair needs --ledger <file>");
    }
    if (ledgerFile !== undefined && lawsDir === undefined) {
      throw new UsageError("spec repair --ledger needs --laws <dir>");
    }
    const promptOut = flag(args, "prompt-out");
    if (has(args, "prompt-out") && promptOut === undefined) {
      throw new UsageError("spec repair needs --prompt-out <file>");
    }
    const mutantsFile = flag(args, "mutants");
    if (has(args, "mutants") && mutantsFile === undefined) {
      throw new UsageError("spec repair needs --mutants <file>");
    }
    let mutants = null;
    if (mutantsFile !== undefined) {
      let parsedMutants: unknown;
      try {
        parsedMutants = JSON.parse(await readText(mutantsFile));
      } catch {
        throw new UsageError(`"${mutantsFile}" is not JSON`);
      }
      mutants = parseSpecMutants(parsedMutants);
    }
    let lawsHash: string | null = null;
    if (lawsDir !== undefined) {
      lawsHash = snapshotSpec(await collectSpecTree(lawsDir)).hash;
    }
    const existingLedger =
      ledgerFile === undefined ? null : await readEvidenceLedgerFile(ledgerFile);
    const source = await readText(target);
    const checkerToken = checker.trim().split(/\s+/)[0] ?? "command";
    const checkerNameFlag = flag(args, "checker-name");
    const checkerName = checkerNameFlag ?? (path.basename(checkerToken) || "command");
    const checkerVersionFlag = flag(args, "checker-version");
    if (has(args, "checker-version") && checkerVersionFlag === undefined) {
      throw new UsageError("spec repair needs --checker-version <version>");
    }
    let checkerVersion = checkerVersionFlag ?? null;
    if (checkerVersion === null && checkerName.toLowerCase() === "bend") {
      checkerVersion = await probeVersion(checkerToken, ["version"], timeoutMs < 1000 ? timeoutMs : 5000);
    }
    const checkerMetadata = {
      name: checkerName,
      version: checkerVersion,
      mode: checker.includes("{file}") ? "file" : "stdin",
      fuel: null,
    };
    const scratch = await mkdtemp(path.join(tmpdir(), "gimbal-spec-repair-"));
    const candidate = path.join(scratch, `candidate${path.extname(target) || ".txt"}`);
    try {
      let lastCheckedSource = source;
      const checkSource = async (text: string) => {
        lastCheckedSource = text;
        let result;
        if (checker.includes("{file}")) {
          await writeFile(candidate, text, "utf8");
          result = await runShellCommand(
            checker.replaceAll("{file}", shellQuote(candidate)),
            timeoutMs,
            { id: "checker" },
          );
        } else {
          result = await runShellCommand(checker, timeoutMs, {
            id: "checker",
            stdin: text,
          });
        }
        return { ...result, checker: { ...checkerMetadata } };
      };
      const result = await runRepairLoop({
        artifact: target,
        source,
        maxAttempts,
        lawsHash,
        check: async (text) => [await checkSource(text)],
        ...(repairCommand === undefined
          ? {}
          : {
              repair: async (_prompt: unknown, promptText: string) => {
                const captured = await runShellCapture(repairCommand, timeoutMs, promptText);
                if (captured.verdict !== "pass") {
                  throw new Error(
                    `repair command ${captured.verdict}: ${captured.evidence.join(" · ")}`,
                  );
                }
                return captured.stdout;
              },
            }),
      });
      let strengthReport = null;
      let mutantKillRate: number | null = null;
      if (result.accepted && mutants !== null) {
        strengthReport = await runSpecStrength(lastCheckedSource, mutants, async (mutated) => {
          const checked = await checkSource(mutated);
          return { verdict: checked.verdict, evidence: checked.evidence };
        });
        mutantKillRate = strengthReport.killRate;
      }
      let ledgerEntry = null;
      let updatedLedger: EvidenceLedger | null = null;
      if (ledgerFile !== undefined && result.accepted) {
        const finalReports = result.attemptsLog[result.attemptsLog.length - 1]?.reports ?? [];
        ledgerEntry = createEvidenceEntry({
          artifact: target,
          artifactHash: result.artifactHash,
          lawsHash,
          reports: finalReports,
          mutantKillRate,
          attempts: result.attempts,
        });
        updatedLedger = appendEvidenceEntry(existingLedger, ledgerEntry);
        await writeEvidenceLedgerFile(ledgerFile, updatedLedger);
      }
      const lastPrompt = result.repairPrompts[result.repairPrompts.length - 1];
      if (promptOut !== undefined && lastPrompt !== undefined) {
        await mkdir(path.dirname(path.resolve(promptOut)), { recursive: true });
        await writeFile(promptOut, `${JSON.stringify(lastPrompt, null, 2)}\n`, "utf8");
      }
      const ledgerInfo =
        ledgerFile === undefined
          ? undefined
          : {
              file: ledgerFile,
              written: ledgerEntry !== null,
              ...(ledgerEntry === null || updatedLedger === null
                ? {}
                : { entry: ledgerEntry, entries: updatedLedger.entries.length }),
            };
      const promptInfo =
        promptOut === undefined
          ? undefined
          : {
              file: promptOut,
              written: lastPrompt !== undefined,
              ...(lastPrompt === undefined ? {} : { attempt: lastPrompt.attempt }),
            };
      if (has(args, "json")) {
        out(
          JSON.stringify(
            {
              ...result,
              checker: checkerMetadata,
              mutantKillRate,
              ...(strengthReport === null ? {} : { mutants: strengthReport }),
              ...(promptInfo === undefined ? {} : { prompt: promptInfo }),
              ...(ledgerInfo === undefined ? {} : { ledger: ledgerInfo }),
            },
            null,
            2,
          ),
        );
      } else {
        out(`artifact    ${target}`);
        out(
          `checker     ${checkerName}${checkerVersion === null ? "" : ` ${checkerVersion}`}  ${checkerMetadata.mode}`,
        );
        out(`status      ${result.status}`);
        out(`attempts    ${result.attempts} of ${maxAttempts}`);
        out(`repairs     ${result.repairPrompts.length}`);
        out(`stop        ${result.stopReason}`);
        out(
          `mutants     ${
            strengthReport === null
              ? "not measured"
              : `${strengthReport.killed}/${strengthReport.total} killed (${strengthReport.killRate === null ? "n/a" : `${(strengthReport.killRate * 100).toFixed(0)}%`})${
                  strengthReport.unknown > 0 ? ` · ${strengthReport.unknown} unknown` : ""
                }`
          }`,
        );
        if (promptOut !== undefined) {
          out(
            `prompt      ${promptOut}${
              lastPrompt === undefined ? " (no prompt generated)" : ` (attempt ${lastPrompt.attempt})`
            }`,
          );
        }
        if (ledgerFile !== undefined) {
          out(
            `ledger      ${ledgerFile}${
              ledgerEntry === null
                ? " (not written)"
                : ` (${updatedLedger?.entries.length ?? 0} entries)`
            }`,
          );
        }
        out(`RESULT      ${result.accepted ? "pass" : result.status}`);
      }
      return result.accepted ? EXIT.ok : result.status === "unknown" ? EXIT.ok : EXIT.conformance;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
  throw new UsageError("spec needs a subcommand: freeze, check, strength, coverage or repair");
}

async function commandRunVerify(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("run verify needs a Run Record JSON file");
  const steerFile = flag(args, "steer");
  const packFile = flag(args, "pack");
  if (steerFile === undefined || packFile === undefined) {
    throw new UsageError("run verify needs --steer <file.steer.yaml> and --pack <pack.json>");
  }
  const record = await readRunRecord(file);
  const program = programFromSteerFile(parseSteerFile(await readText(steerFile)));
  const pack = await readPack(packFile);
  const report = verifyRunRecord(record, program, pack);

  // Test-runner and proof-checker adapters for the verifier seam. The command
  // gets the recorded output on stdin; the Bend and Dafny adapters check the
  // named file. A command or checker that cannot be started or times out is
  // `unknown`, not `fail`: the check did not run, so it has not decided
  // anything.
  const timeoutMs = Math.max(1, numberFlag(args, "timeout", 10_000));
  const verifierCommand = flag(args, "verifier");
  const bendFile = flag(args, "bend");
  const dafnyFile = flag(args, "dafny");
  if (has(args, "bend") && bendFile === undefined) {
    throw new UsageError("run verify needs --bend <file.bend>");
  }
  if (has(args, "verdict") && bendFile === undefined) {
    throw new UsageError("run verify needs --bend <file.bend> to use --verdict");
  }
  if (has(args, "dafny") && dafnyFile === undefined) {
    throw new UsageError("run verify needs --dafny <file.dfy>");
  }
  const lawsDir = flag(args, "laws");
  if (has(args, "laws") && lawsDir === undefined) {
    throw new UsageError("run verify needs --laws <dir>");
  }
  const ledgerFile = flag(args, "ledger");
  if (has(args, "ledger") && ledgerFile === undefined) {
    throw new UsageError("run verify needs --ledger <file>");
  }
  if (ledgerFile !== undefined && lawsDir === undefined) {
    throw new UsageError("run verify --ledger needs --laws <dir>");
  }
  for (const checkerFile of [bendFile, dafnyFile]) {
    if (checkerFile !== undefined && !existsSync(checkerFile)) {
      throw new UsageError(`cannot read "${checkerFile}"`);
    }
  }
  const verifiers: Verifier[] = [];
  if (verifierCommand !== undefined) verifiers.push(commandVerifier(verifierCommand, timeoutMs));
  if (bendFile !== undefined) {
    verifiers.push(bendVerifier(bendFile, { timeoutMs, verdict: has(args, "verdict") }));
  }
  if (dafnyFile !== undefined) verifiers.push(dafnyVerifier(dafnyFile, { timeoutMs }));
  if (ledgerFile !== undefined && verifiers.length === 0) {
    throw new UsageError("run verify --ledger needs at least one verifier");
  }
  const lawsHash = lawsDir === undefined ? null : snapshotSpec(await collectSpecTree(lawsDir)).hash;
  const existingLedger =
    ledgerFile === undefined ? null : await readEvidenceLedgerFile(ledgerFile);
  const verifierReports =
    verifiers.length === 0
      ? []
      : await runVerifiers(verifiers, { program, pack, output: record.output });
  const verifiersAllPass =
    verifierReports.length > 0 && verifierReports.every((entry) => entry.verdict === "pass");
  let ledgerEntry = null;
  let updatedLedger: EvidenceLedger | null = null;
  if (ledgerFile !== undefined && report.ok && verifiersAllPass) {
    ledgerEntry = createEvidenceEntry({
      artifact: `run:${record.runId}`,
      artifactHash: sha256Hex(record.output),
      lawsHash,
      programId: record.programId,
      packHash: record.packHash,
      reports: verifierReports,
      mutantKillRate: null,
      attempts: 1,
    });
    updatedLedger = appendEvidenceEntry(existingLedger, ledgerEntry);
    await writeEvidenceLedgerFile(ledgerFile, updatedLedger);
  }
  const ledgerInfo =
    ledgerFile === undefined
      ? undefined
      : {
          file: ledgerFile,
          written: ledgerEntry !== null,
          ...(ledgerEntry === null || updatedLedger === null
            ? {}
            : { entry: ledgerEntry, entries: updatedLedger.entries.length }),
        };

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          ...report,
          ...(verifierReports.length === 0 ? {} : { verifiers: verifierReports }),
          ...(ledgerInfo === undefined ? {} : { ledger: ledgerInfo }),
        },
        null,
        2,
      ),
    );
  } else {
    out(`program     ${report.programId.matches ? "ok" : "MISMATCH"}  ${report.programId.recorded.slice(0, 12)}…`);
    out(`pack        ${report.packHash.matches ? "ok" : "MISMATCH"}  sha256:${report.packHash.recorded.slice(0, 12)}…`);
    out(`program→pack ${report.programPack.matches ? "ok" : "MISMATCH"}  ${report.programPack.recorded.slice(0, 12)}…`);
    for (const entry of verifierReports) {
      out(`verifier    ${entry.id}:${entry.verdict}  ${entry.evidence.join(" · ")}`);
    }
    for (const problem of report.problems) out(`  ${problem}`);
    if (ledgerFile !== undefined) {
      out(
        `ledger      ${ledgerFile}${
          ledgerEntry === null
            ? " (not written: record or verifiers did not all pass)"
            : ` (${updatedLedger?.entries.length ?? 0} entries)`
        }`,
      );
    }
  }
  const verifierFailed = verifierReports.some((entry) => entry.verdict === "fail");
  return report.ok && !verifierFailed ? EXIT.ok : EXIT.conformance;
}

async function commandSweep(args: Args): Promise<number> {
  const file = args.positionals[1];
  if (file === undefined) throw new UsageError("sweep needs a points.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readText(file));
  } catch {
    throw new UsageError(`"${file}" is not JSON`);
  }
  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null
      ? (parsed as { points?: unknown }).points
      : undefined;
  if (!Array.isArray(list) || list.length === 0) {
    throw new UsageError(`"${file}" needs a non-empty \"points\" list`);
  }
  const points = list.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new UsageError(`points[${index}] must be an object`);
    }
    const record = entry as Record<string, unknown>;
    const value = (key: string): number => {
      const raw = record[key];
      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        throw new UsageError(`points[${index}].${key} must be a finite number`);
      }
      return raw;
    };
    return { strength: value("strength"), realization: value("realization"), fluency: value("fluency") };
  });

  const report = sweepReport(points, { cliffFraction: numberFlag(args, "cliff", 0.5) });
  out(has(args, "json") ? JSON.stringify(report, null, 2) : formatSweep(report));
  return EXIT.ok;
}

/**
 * Compare two or more compiled programs. The files are the programs: each is
 * parsed and canonicalized by the same path `check` uses, so the table cannot
 * describe something the rest of the tool would not accept.
 */
async function commandCompare(args: Args): Promise<number> {
  const files = args.positionals.slice(1);
  if (files.length < 2) {
    throw new UsageError("compare needs at least two .steer.yaml files");
  }
  const programs: Program[] = [];
  for (const file of files) {
    programs.push(programFromSteerFile(parseSteerFile(await readText(file))));
  }
  const comparison = comparePrograms(programs);
  out(has(args, "json") ? JSON.stringify(comparison, null, 2) : formatComparison(comparison));
  // A difference is the answer, not a failure: comparing is not a check.
  return EXIT.ok;
}

async function readEd25519PublicKey(file: string): Promise<ReturnType<typeof createPublicKey>> {
  let publicKey: ReturnType<typeof createPublicKey>;
  try {
    publicKey = createPublicKey(await readText(file));
  } catch {
    throw new UsageError(`"${file}" is not a readable public key`);
  }
  if (publicKey.asymmetricKeyType !== "ed25519") {
    throw new UsageError(`"${file}" is not an Ed25519 key`);
  }
  return publicKey;
}

async function commandKeyInspect(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("key inspect needs a public key");
  const publicKey = await readEd25519PublicKey(file);
  out(`type        ${publicKey.asymmetricKeyType}`);
  out(`fingerprint ${keyFingerprint(publicKey)}`);
  return EXIT.ok;
}

function keyFingerprint(publicKey: ReturnType<typeof createPublicKey>): string {
  const der = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  return `sha256:${createHash("sha256").update(der).digest("hex")}`;
}

interface SignatureInspection {
  readonly signature: PackSignature;
  readonly policy: SignaturePolicyReport;
  readonly binding: SignatureBinding;
  readonly keyMatches: boolean | null;
  readonly signatureValid: boolean | null;
  readonly problems: readonly string[];
}

/**
 * Read a bundle, bind it to the pack, and verify the key and signature when a
 * public key is supplied. Without a key the envelope is still checked — a
 * bundle for another pack never passes — but authenticity is `null`, not true.
 */
async function inspectSignature(
  pack: AxisPack,
  signatureFile: string,
  keyFile: string | undefined,
  options: { readonly allowUnsigned?: boolean } = {},
): Promise<SignatureInspection> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readText(signatureFile));
  } catch {
    throw new UsageError(`"${signatureFile}" is not JSON`);
  }
  const signature = parsePackSignature(parsed);
  const policy = signaturePolicyReport(signature, pack, options);
  const binding = packSignatureBinding(signature, pack);
  const problems = [...policy.problems];

  let keyMatches: boolean | null = null;
  let signatureValid: boolean | null = null;
  if (keyFile !== undefined) {
    const publicKey = await readEd25519PublicKey(keyFile);
    const fingerprint = keyFingerprint(publicKey);
    keyMatches = fingerprint === signature.keyFingerprint;
    try {
      signatureValid = verifyBytes(
        null,
        Buffer.from(signaturePayload(pack), "utf8"),
        publicKey,
        Buffer.from(signature.signature, "base64url"),
      );
    } catch {
      signatureValid = false;
    }
    if (!keyMatches) {
      problems.push(
        `bundle names key ${signature.keyFingerprint.slice(0, 22)}…, the supplied key is ${fingerprint.slice(0, 22)}…`,
      );
    }
    if (!signatureValid) problems.push("signature does not verify against the supplied key");
  }

  return { signature, policy, binding, keyMatches, signatureValid, problems };
}

async function commandPackSign(args: Args): Promise<number> {
  const file = args.positionals[2];
  const keyFile = flag(args, "key");
  if (file === undefined) throw new UsageError("pack sign needs a pack");
  if (keyFile === undefined) throw new UsageError("pack sign needs --key <private-key.pem>");

  const pack = await readPack(file);
  let privateKey: ReturnType<typeof createPrivateKey>;
  try {
    privateKey = createPrivateKey(await readText(keyFile));
  } catch {
    throw new UsageError(`"${keyFile}" is not a readable private key`);
  }
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new UsageError(`"${keyFile}" is not an Ed25519 key`);
  }

  const publicKey = createPublicKey(privateKey);
  const fingerprint = keyFingerprint(publicKey);
  const signatureBytes = signBytes(
    null,
    Buffer.from(signaturePayload(pack), "utf8"),
    privateKey,
  );
  const bundle: PackSignature = {
    format: "gimbal-signature-1",
    algorithm: "ed25519",
    packHash: packHash(pack),
    packId: pack.id,
    keyId: flag(args, "key-id") ?? `sha256:${fingerprint.slice(7, 23)}`,
    keyFingerprint: fingerprint,
    signature: signatureBytes.toString("base64url"),
  };
  const output = flag(args, "out") ?? `${file}.sig.json`;
  await writeFile(output, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");

  const sigstoreFile = flag(args, "sigstore");
  if (sigstoreFile !== undefined) {
    const sigstore = sigstoreBundle(pack, new Uint8Array(signatureBytes), fingerprint);
    await writeFile(sigstoreFile, `${JSON.stringify(sigstore, null, 2)}\n`, "utf8");
  }

  out(`pack        sha256:${bundle.packHash.slice(0, 12)}… (${bundle.packId})`);
  out(`key         ${bundle.keyId} · ${bundle.keyFingerprint.slice(0, 22)}…`);
  out(`signature   ed25519 · ${bundle.signature.length} base64url characters`);
  out(`wrote       ${output}`);
  if (sigstoreFile !== undefined) out(`sigstore    ${sigstoreFile} (bundle media type, not checked by cosign here)`);
  out("note        the bundle carries the key fingerprint, not the key; verify with --public-key");
  return EXIT.ok;
}

async function commandPackVerify(args: Args): Promise<number> {
  const file = args.positionals[2];
  if (file === undefined) throw new UsageError("pack verify needs a pack");
  const pack = await readPack(file);
  const sigstoreFile = flag(args, "sigstore");
  if (sigstoreFile !== undefined) {
    if (has(args, "signature")) {
      throw new UsageError("pack verify takes --signature or --sigstore, not both");
    }
    const keyFile = flag(args, "public-key");
    if (keyFile === undefined) {
      throw new UsageError(
        "pack verify --sigstore needs --public-key <public-key.pem>; the bundle carries a hint, not the key",
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readText(sigstoreFile));
    } catch {
      throw new UsageError(`"${sigstoreFile}" is not JSON`);
    }
    const bundle = parseSigstoreBundle(parsed);
    const statement = verifySigstoreStatement(bundle, pack);
    const publicKey = await readEd25519PublicKey(keyFile);
    const fingerprint = keyFingerprint(publicKey);
    const hint = bundle.verificationMaterial.publicKey.hint;
    const hintMatches = hint === fingerprint;
    let signatureValid = false;
    if (statement.signature.length === 64) {
      try {
        signatureValid = verifyBytes(
          null,
          Buffer.from(statement.payload, "utf8"),
          publicKey,
          Buffer.from(statement.signature),
        );
      } catch {
        signatureValid = false;
      }
    }
    const problems = [...statement.problems];
    if (!hintMatches) {
      problems.push(
        `bundle names key ${hint.slice(0, 22)}…, the supplied key is ${fingerprint.slice(0, 22)}…`,
      );
    }
    if (!signatureValid) problems.push("statement signature does not verify against the supplied key");
    const ok = statement.ok && hintMatches && signatureValid;

    if (has(args, "json")) {
      out(
        JSON.stringify(
          {
            state: ok ? "signed" : "failed",
            ok,
            packHash: packHash(pack),
            keyFingerprint: fingerprint,
            keyHint: hint,
            keyMatches: hintMatches,
            signatureValid,
            problems,
          },
          null,
          2,
        ),
      );
    } else {
      out(`pack        sha256:${packHash(pack).slice(0, 12)}…`);
      out(`bundle      sigstore v0.3 · key hint ${hint.slice(0, 22)}…`);
      out(`statement   ${statement.ok ? "ok" : "MISMATCH"}`);
      out(`key         ${hintMatches ? "ok" : "MISMATCH"}  ${fingerprint.slice(0, 22)}…`);
      out(`crypto      ${signatureValid ? "valid" : "INVALID"}`);
      for (const problem of problems) out(`problem     ${problem}`);
      out(`RESULT      ${ok ? "pass" : "fail"}`);
    }
    return ok ? EXIT.ok : EXIT.conformance;
  }

  const signatureFile = flag(args, "signature") ?? `${file}.sig.json`;
  const allowUnsigned = has(args, "allow-unsigned");

  if (!existsSync(signatureFile)) {
    const policy = signaturePolicyReport(null, pack, { allowUnsigned });
    if (has(args, "json")) {
      out(
        JSON.stringify(
          {
            state: policy.state,
            ok: policy.ok,
            allowUnsigned,
            problems: policy.problems,
          },
          null,
          2,
        ),
      );
    } else {
      out(`pack        sha256:${packHash(pack).slice(0, 12)}…`);
      out(`signature   none at ${signatureFile}`);
      for (const problem of policy.problems) out(`problem     ${problem}`);
      out(`RESULT      ${policy.ok ? "unsigned (allowed)" : "unsigned (refused)"}`);
    }
    return policy.ok ? EXIT.ok : EXIT.conformance;
  }

  const keyFile = flag(args, "public-key");
  if (keyFile === undefined) {
    throw new UsageError(
      "pack verify needs --public-key <public-key.pem>; a bundle does not carry the key it claims",
    );
  }
  const inspection = await inspectSignature(pack, signatureFile, keyFile, { allowUnsigned });
  const { signature, policy, binding, keyMatches, signatureValid, problems } = inspection;
  const ok = policy.ok && keyMatches === true && signatureValid === true;

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          state: policy.state,
          ok,
          packHash: binding.packHash,
          keyId: signature.keyId,
          keyFingerprint: signature.keyFingerprint,
          keyMatches,
          signatureValid,
          problems,
        },
        null,
        2,
      ),
    );
  } else {
    out(`pack        sha256:${binding.packHash.slice(0, 12)}…`);
    out(`signature   ed25519 · key ${signature.keyId}`);
    out(`binding     ${binding.ok ? "ok" : "MISMATCH"}`);
    out(`key         ${keyMatches ? "ok" : "MISMATCH"}  ${signature.keyFingerprint.slice(0, 22)}…`);
    out(`crypto      ${signatureValid ? "valid" : "INVALID"}`);
    for (const problem of problems) out(`problem     ${problem}`);
    out(`RESULT      ${ok ? "pass" : "fail"}`);
  }
  return ok ? EXIT.ok : EXIT.conformance;
}

interface BenchCellOutcome {
  readonly ok: boolean;
  readonly record?: RunRecord;
  readonly problem?: string;
}

/** One cell's answer from a GSP server: readouts, not a Run Record. */
interface BenchGspCell {
  readonly cell: string;
  readonly label: string;
  readonly programId: string;
  readonly readouts: readonly number[];
  readonly clamped: readonly string[];
  readonly budgetUsed: number;
  readonly budgetCap: number;
  /** The server says it spent more than its own cap; reported, not gated. */
  readonly overBudget: boolean;
}

/**
 * One axis's readouts across the answered cells. Each cell is its own program,
 * so this describes the transport, not an effect: it is not a measurement of a
 * model.
 */
interface BenchGspAxisSummary {
  readonly axis: string;
  readonly min: number;
  readonly max: number;
  readonly mean: number;
}

/** One cell's answer from the second server, and its signed difference from the first. */
interface BenchGspCompareCell {
  readonly cell: string;
  readonly label: string;
  readonly readouts: readonly number[];
  readonly deltas: readonly number[];
  /** What the second server reported beside its activation. */
  readonly clamped: readonly string[];
  readonly budgetUsed: number;
  readonly budgetCap: number;
  /** The second server says it spent more than its own cap. */
  readonly overBudget: boolean;
  /** The second server's clamp set and budget match the first server's. */
  readonly reportsMatch: boolean;
}

/** One axis's spread of differences between two servers, over the cells both answered. */
interface BenchGspAxisDelta {
  readonly axis: string;
  readonly maxAbs: number;
  readonly mean: number;
}

interface BenchGspCompare {
  readonly server: string;
  readonly matched: number;
  /** The declared tolerance, or null when the comparison only reports. */
  readonly maxDelta: number | null;
  /** Whether every axis's largest difference is within `maxDelta`. */
  readonly within: boolean;
  /** Cells whose clamp set and budget agree between the two servers. */
  readonly reportsMatched: number;
  readonly cells: readonly BenchGspCompareCell[];
  readonly summary: readonly BenchGspAxisDelta[];
}

interface BenchGspReport {
  readonly server: string;
  readonly axes: readonly string[];
  readonly planned: number;
  readonly answered: number;
  readonly complete: boolean;
  readonly cells: readonly BenchGspCell[];
  readonly summary: readonly BenchGspAxisSummary[];
  readonly compare: BenchGspCompare | null;
  readonly failures: readonly string[];
}

/**
 * A table of readouts: one row per cell, one column per axis. `corner` labels
 * the row header, so a printed table cannot have an anonymous value column.
 */
function readoutTable(
  axes: readonly string[],
  rows: readonly { readonly label: string; readonly values: readonly number[] }[],
  corner: string,
): string[] {
  const labelWidth = Math.max(corner.length, ...rows.map((row) => row.label.length));
  const widths = axes.map((axis, index) =>
    Math.max(axis.length, ...rows.map((row) => fixed(row.values[index] ?? 0).length)),
  );
  // The header names each column; only the data rows carry values, so a header
  // can never print a readout that no cell answered.
  const line = (label: string, values: readonly (string | number)[]): string =>
    [
      label.padEnd(labelWidth),
      ...axes.map((axis, index) => {
        const value = values[index];
        const text = typeof value === "number" ? fixed(value) : String(value ?? "");
        return text.padStart(widths[index]!);
      }),
    ].join("  ");
  return [line(corner, axes), ...rows.map((row) => line(row.label, row.values))];
}

/**
 * Why an activation cannot be projected onto the pack's axes, or undefined.
 * The GSP codec already refuses a non-finite number; the width is what a server
 * can get wrong, and a dot product over a short activation would print a
 * readout no cell actually answered.
 */
function activationProblem(activation: Float64Array, width: number): string | undefined {
  if (activation.length !== width) return `returned ${activation.length} activations, not ${width}`;
  if (Array.from(activation).some((value) => !Number.isFinite(value))) {
    return "activations are not all finite numbers";
  }
  return undefined;
}

/**
 * The first clamp axis a server names that the pack does not have, or
 * undefined. A name the pack cannot resolve would otherwise enter the report
 * as if it were an axis the cell clamped.
 */
function unknownClampAxis(
  pack: { readonly axes: readonly { readonly id: string }[] },
  clamped: readonly string[],
): string | undefined {
  return clamped.find((axis) => !pack.axes.some((entry) => entry.id === axis));
}

/**
 * The first clamp axis a server names that the program never asked to clamp, or
 * undefined. `unknownClampAxis` asks whether the pack has the axis at all; this
 * is the narrower question, and the one a report has to answer: a clamp on an
 * axis with no clamp term is a guardrail the cell never installed.
 */
function unrequestedClampAxis(program: Program, clamped: readonly string[]): string | undefined {
  return clamped.find(
    (axis) => !program.terms.some((entry) => entry.op === "clamp" && entry.axis === axis),
  );
}

/** The fields of an answer that a comparison reports beside the readouts. */
interface ReportFields {
  readonly clamped: readonly string[];
  readonly budgetUsed: number;
  readonly budgetCap: number;
}

/** The clamp set as order-insensitive: how a report is compared, not printed. */
function sameClampSet(first: readonly string[], second: readonly string[]): boolean {
  const left = [...first].sort();
  const right = [...second].sort();
  return left.length === right.length && left.every((axis, index) => axis === right[index]);
}

/**
 * Whether two reports agree on the budget numbers, whatever their clamps say.
 * Compared exactly: both servers report the same protocol field, so a
 * difference is the observation, not a rounding tolerance to hide.
 */
function sameBudget(first: ReportFields, second: ReportFields): boolean {
  return first.budgetUsed === second.budgetUsed && first.budgetCap === second.budgetCap;
}

/**
 * Whether two servers reported the same clamp set and budget for a cell.
 * The clamp set is order-insensitive; the budget numbers are compared exactly.
 */
function sameReports(first: ReportFields, second: ReportFields): boolean {
  return sameBudget(first, second) && sameClampSet(first.clamped, second.clamped);
}

/**
 * Whether a server says it spent more than its own cap. The reference core can
 * answer a synthetic probe above the pack's budget, so this is a claim to mark,
 * not a gate: a budget over its cap is reported as the server gave it.
 */
function budgetOverrun(entry: { readonly budgetUsed: number; readonly budgetCap: number }): boolean {
  return entry.budgetUsed > entry.budgetCap;
}

/** One budget as a report line writes it, with an over-cap spend marked. */
function budgetText(entry: { readonly budgetUsed: number; readonly budgetCap: number }): string {
  return `${fixed(entry.budgetUsed)}/${fixed(entry.budgetCap)}${budgetOverrun(entry) ? " (over cap)" : ""}`;
}

/**
 * The fields two reports disagree on, each named with both values. A field
 * they agree on is left out: the line exists because something changed, and
 * printing equal values beside the change invites reading them as the
 * observation.
 */
function changedReportFields(first: ReportFields, second: ReportFields): string[] {
  const fields: string[] = [];
  if (!sameClampSet(first.clamped, second.clamped)) {
    fields.push(
      `clamps first [${first.clamped.join(", ")}] · second [${second.clamped.join(", ")}]`,
    );
  }
  if (!sameBudget(first, second)) {
    fields.push(`budget first ${budgetText(first)} · second ${budgetText(second)}`);
  }
  return fields;
}

/** Run one cell through a runner command, with the job on stdin. */
function runBenchCell(command: string, job: unknown, timeoutMs: number): Promise<BenchCellOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timer: ReturnType<typeof setTimeout>;
    const child = spawn(command, { shell: true, stdio: ["pipe", "pipe", "pipe"] });
    const finish = (outcome: BenchCellOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ ok: false, problem: `timed out after ${timeoutMs} ms` });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout = (stdout + String(chunk)).slice(0, 1_048_576);
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(0, 65_536);
    });
    child.on("error", (error) => finish({ ok: false, problem: `could not start: ${error.message}` }));
    child.on("close", (code, signal) => {
      if (signal !== null) {
        finish({ ok: false, problem: `killed by ${signal}` });
        return;
      }
      if (code !== 0) {
        finish({
          ok: false,
          problem: `runner exited ${code ?? "unknown"}: ${firstLine(stderr) || firstLine(stdout)}`,
        });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        finish({ ok: false, problem: "runner output is not JSON" });
        return;
      }
      try {
        finish({ ok: true, record: parseRunRecordJson(parsed) });
      } catch (error) {
        finish({
          ok: false,
          problem: `runner wrote no Run Record: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    });
    child.stdin.end(JSON.stringify(job));
  });
}

async function commandBench(args: Args): Promise<number> {
  const file = args.positionals[1];
  if (file === undefined) throw new UsageError("bench needs a config.yaml");
  const config = parseBenchConfig(parseYaml(await readText(file)));
  const plan = planBench(config);
  const execute = has(args, "execute");
  const runsDir = flag(args, "runs");
  const gspUrl = flag(args, "url");
  const compareUrl = flag(args, "compare");
  if (gspUrl !== undefined && !execute) {
    throw new UsageError("bench --url only makes sense with --execute");
  }
  // A comparison is between the two servers the same cells went to; without
  // --url there is no first server to differ from.
  if (compareUrl !== undefined && gspUrl === undefined) {
    throw new UsageError("bench --compare needs --url <gsp-server>");
  }
  const maxDeltaFlag = flag(args, "max-delta");
  if (has(args, "max-delta") && maxDeltaFlag === undefined) {
    throw new UsageError("bench --max-delta needs a value, for example --max-delta 1e-9");
  }
  let maxDelta: number | null = null;
  if (maxDeltaFlag !== undefined) {
    // The gate is about a comparison; on its own it has nothing to measure.
    if (compareUrl === undefined) {
      throw new UsageError("bench --max-delta needs --compare <gsp-server>");
    }
    maxDelta = maxDeltaFlag.trim() === "" ? Number.NaN : Number(maxDeltaFlag);
    if (!Number.isFinite(maxDelta) || maxDelta < 0) {
      throw new UsageError(`--max-delta needs a finite non-negative number, got "${maxDeltaFlag}"`);
    }
  }


  let coverage = null;
  let gsp: BenchGspReport | null = null;
  let failures: string[] = [];
  let executed = 0;

  if (execute) {
    const runner = flag(args, "runner");
    const packFile = flag(args, "pack");
    const outDir = flag(args, "out");
    if (runner !== undefined && gspUrl !== undefined) {
      throw new UsageError("bench --execute takes --runner or --url, not both");
    }
    if (runner === undefined && gspUrl === undefined) {
      throw new UsageError('bench --execute needs --runner "cmd" or --url <gsp-server>');
    }
    if (packFile === undefined) throw new UsageError("bench --execute needs --pack <pack.json>");
    if (outDir === undefined) {
      throw new UsageError("bench --execute needs --out <dir> for the Run Records");
    }
    if (runsDir !== undefined) {
      throw new UsageError("bench cannot combine --execute and --runs; run it again on what it wrote");
    }
    const pack = await readPack(packFile);
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`, "utf8");
    const timeoutMs = Math.max(1, numberFlag(args, "timeout", 60_000));
    const records: RunRecord[] = [];

    const gspCells: BenchGspCell[] = [];
    const comparedCells: BenchGspCompareCell[] = [];
    // A GSP server applies a program to an activation; it generates nothing.
    // The grid's question here is whether the transport takes every cell's
    // program, so the probe is the zero activation and the answer is the
    // program's steering vector, projected onto the pack's axes.
    const gspProbe: Vec = new Float64Array(pack.axes[0]?.direction.length ?? 0);
    for (const cell of plan.cells) {
      const label = `${cell.condition}/seed ${cell.seed}/${cell.coeffSigma}σ/L${cell.layer}`;
      let program: Program;
      try {
        program = benchProgram(pack, cell);
      } catch (error) {
        failures.push(`${label}: ${isGimbalError(error) ? error.message : String(error)}`);
        continue;
      }
      if (gspUrl !== undefined) {
        const base = trimSlashes(gspUrl);
        let answer: ConformanceResponse;
        try {
          answer = await postGspApply(base, timeoutMs, {
            program,
            pack,
            activation: gspProbe,
            position: { index: 0, phase: "decode", role: "user" },
            meanNorm: 1,
          });
        } catch (error) {
          failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        if (answer.programId !== programId(program)) {
          failures.push(
            `${label}: the server answered for program ${answer.programId.slice(0, 12)}…, not ${programId(program).slice(0, 12)}…`,
          );
          continue;
        }
        const wrongWidth = activationProblem(answer.activation, gspProbe.length);
        if (wrongWidth !== undefined) {
          failures.push(`${label}: server ${wrongWidth}`);
          continue;
        }
        const unknownClamp = unknownClampAxis(pack, answer.clamped);
        if (unknownClamp !== undefined) {
          failures.push(
            `${label}: server reported a clamp on "${unknownClamp}", which is not in the pack`,
          );
          continue;
        }
        // A bench cell's program is a push with no clamp term, so any clamp it
        // reports is a guardrail the cell never installed.
        const unrequestedClamp = unrequestedClampAxis(program, answer.clamped);
        if (unrequestedClamp !== undefined) {
          failures.push(
            `${label}: server reported a clamp on "${unrequestedClamp}", but the program has no clamp term on it`,
          );
          continue;
        }
        const readouts = pack.axes.map((axis) => {
          const direction = unit(axis.direction);
          return direction === undefined ? 0 : dot(answer.activation, direction);
        });
        gspCells.push({
          cell: cell.cellId,
          label,
          programId: programId(program),
          readouts,
          clamped: [...answer.clamped],
          budgetUsed: answer.budgetUsed,
          budgetCap: answer.budgetCap,
          overBudget: budgetOverrun(answer),
        });
        executed += 1;
        if (!has(args, "json")) out(`cell        ${label} → readouts from ${base}`);
        if (compareUrl !== undefined) {
          // The second server gets the same program and probe. A difference is
          // an observation about the two transports; a cell only one server
          // answers leaves the grid incomplete rather than reading as equal.
          const otherBase = trimSlashes(compareUrl);
          let other: ConformanceResponse;
          try {
            other = await postGspApply(otherBase, timeoutMs, {
              program,
              pack,
              activation: gspProbe,
              position: { index: 0, phase: "decode", role: "user" },
              meanNorm: 1,
            });
          } catch (error) {
            failures.push(
              `${label}: compare server ${otherBase}: ${error instanceof Error ? error.message : String(error)}`,
            );
            continue;
          }
          if (other.programId !== programId(program)) {
            failures.push(
              `${label}: compare server ${otherBase} answered for program ${other.programId.slice(0, 12)}…, not ${programId(program).slice(0, 12)}…`,
            );
            continue;
          }
          const otherWrongWidth = activationProblem(other.activation, gspProbe.length);
          if (otherWrongWidth !== undefined) {
            failures.push(`${label}: compare server ${otherBase} ${otherWrongWidth}`);
            continue;
          }
          const otherUnknownClamp = unknownClampAxis(pack, other.clamped);
          if (otherUnknownClamp !== undefined) {
            failures.push(
              `${label}: compare server ${otherBase} reported a clamp on "${otherUnknownClamp}", which is not in the pack`,
            );
            continue;
          }
          const otherUnrequestedClamp = unrequestedClampAxis(program, other.clamped);
          if (otherUnrequestedClamp !== undefined) {
            failures.push(
              `${label}: compare server ${otherBase} reported a clamp on "${otherUnrequestedClamp}", but the program has no clamp term on it`,
            );
            continue;
          }
          const otherReadouts = pack.axes.map((axis) => {
            const direction = unit(axis.direction);
            return direction === undefined ? 0 : dot(other.activation, direction);
          });
          comparedCells.push({
            cell: cell.cellId,
            label,
            readouts: otherReadouts,
            deltas: otherReadouts.map((value, index) => value - (readouts[index] ?? 0)),
            clamped: [...other.clamped],
            budgetUsed: other.budgetUsed,
            budgetCap: other.budgetCap,
            overBudget: budgetOverrun(other),
            reportsMatch: sameReports(
              {
                clamped: answer.clamped,
                budgetUsed: answer.budgetUsed,
                budgetCap: answer.budgetCap,
              },
              other,
            ),
          });
        }
        continue;
      }
      // The guard above refuses --execute with neither, and the GSP branch
      // continues before this line, so a runner is present here.
      const outcome = await runBenchCell(
        runner!,
        { bench: plan.id, cell, program, pack: JSON.parse(packToJson(pack)) },
        timeoutMs,
      );
      if (!outcome.ok || outcome.record === undefined) {
        failures.push(`${label}: ${outcome.problem ?? "no Run Record"}`);
        continue;
      }
      const record = outcome.record;
      const problems: string[] = [];
      if (record.params["bench"] !== plan.id) {
        problems.push(`params.bench is "${String(record.params["bench"])}", not "${plan.id}"`);
      }
      if (record.params["cell"] !== cell.cellId) {
        problems.push(
          `params.cell is "${String(record.params["cell"])}", not ${cell.cellId.slice(0, 12)}…`,
        );
      }
      if (record.programId !== programId(program)) {
        problems.push(
          `programId ${record.programId.slice(0, 12)}… is not the cell's program (${programId(program).slice(0, 12)}…)`,
        );
      }
      if (record.packHash !== program.pack) {
        problems.push(
          `packHash ${record.packHash.slice(0, 12)}… is not the program's pack (${program.pack.slice(0, 12)}…)`,
        );
      }
      if (problems.length > 0) {
        failures.push(`${label}: ${problems.join("; ")}`);
        continue;
      }
      await writeFile(
        path.join(outDir, `${cell.cellId}.json`),
        `${JSON.stringify(runRecordToJson(record), null, 2)}\n`,
        "utf8",
      );
      records.push(record);
      executed += 1;
      if (!has(args, "json")) out(`cell        ${label} → ${record.runId}`);
    }
    if (gspUrl !== undefined) {
      const server = trimSlashes(gspUrl);
      const axes = pack.axes.map((axis) => axis.id);
      // A readout is per axis; the summary says where each axis moved across
      // the cells that answered. It is a range over different programs, so it
      // describes the transport, not a behavioural effect.
      const summary = axes.map((axis, index): BenchGspAxisSummary => {
        const values = gspCells.map((cell) => cell.readouts[index] ?? 0);
        return {
          axis,
          min: values.length === 0 ? 0 : Math.min(...values),
          max: values.length === 0 ? 0 : Math.max(...values),
          mean: values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length,
        };
      });
      // One definition of complete, used by the printed report, the file and
      // the exit status: a grid with a cell that did not answer is not finished,
      // whatever the report is read from.
      const compare: BenchGspCompare | null =
        compareUrl === undefined
          ? null
          : (() => {
              // A cell both servers answered is what the difference is over.
              // The per-axis row is the largest absolute difference (where the
              // two transports disagree most) and the mean signed difference.
              const deltaSummary = axes.map((axis, index): BenchGspAxisDelta => {
                const values = comparedCells.map((cell) => cell.deltas[index] ?? 0);
                return {
                  axis,
                  maxAbs:
                    values.length === 0 ? 0 : Math.max(...values.map((value) => Math.abs(value))),
                  mean:
                    values.length === 0
                      ? 0
                      : values.reduce((sum, value) => sum + value, 0) / values.length,
                };
              });
              // A declared tolerance gates the comparison without changing
              // what was measured: `within` is about agreement, `complete` is
              // about the grid having been answered.
              const largest = deltaSummary.reduce((max, entry) => Math.max(max, entry.maxAbs), 0);
              return {
                server: trimSlashes(compareUrl),
                matched: comparedCells.length,
                maxDelta,
                within: maxDelta === null || largest <= maxDelta,
                reportsMatched: comparedCells.filter((entry) => entry.reportsMatch).length,
                cells: comparedCells,
                summary: deltaSummary,
              };
            })();
      const complete = gspCells.length === plan.counts.cells && failures.length === 0;
      const report: BenchGspReport = {
        server,
        axes,
        planned: plan.counts.cells,
        answered: gspCells.length,
        complete,
        cells: gspCells,
        summary,
        compare,
        failures,
      };
      gsp = report;
      await writeFile(
        path.join(outDir, "gsp-readouts.json"),
        `${JSON.stringify(
          {
            format: "gimbal-gsp-readouts/1",
            server,
            note: "readouts the server returned for each cell's program: not Run Records, and gimbal ran no model",
            axes,
            planned: plan.counts.cells,
            answered: gspCells.length,
            complete,
            summary,
            compare,
            cells: gspCells,
            failures,
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      if (!has(args, "json")) out(`wrote       ${path.join(outDir, "gsp-readouts.json")}`);
    }
    coverage = gspUrl === undefined ? benchCoverage(plan, records) : null;
  } else if (runsDir !== undefined) {
    let names: string[];
    try {
      // `--execute` writes its resolved plan beside the records; it is not a
      // record, and refusing to read the directory it just wrote would make
      // the two halves of the command unusable together.
      names = (await readdir(runsDir))
        .filter((name) => name.endsWith(".json") && name !== "plan.json")
        .sort();
    } catch {
      throw new UsageError(`cannot read run directory "${runsDir}"`);
    }
    if (names.length === 0) {
      throw new UsageError(`"${runsDir}" has no .json Run Records`);
    }
    const records: RunRecord[] = [];
    for (const name of names) {
      const recordFile = path.join(runsDir, name);
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readText(recordFile));
      } catch {
        throw new UsageError(`"${recordFile}" is not JSON`);
      }
      try {
        records.push(parseRunRecordJson(parsed));
      } catch (error) {
        throw new UsageError(
          `"${recordFile}" is not a Run Record: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    coverage = benchCoverage(plan, records);
  }

  const output = execute ? undefined : flag(args, "out");
  if (output !== undefined) {
    await writeFile(output, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  }

  if (has(args, "json")) {
    out(
      JSON.stringify(
        coverage === null && gsp === null
          ? plan
          : { plan, coverage, ...(gsp === null ? {} : { gsp }), executed, failures },
        null,
        2,
      ),
    );
  } else {
    out(formatBenchPlan(plan));
    if (output !== undefined) out(`wrote       ${output}`);
    if (execute) {
      out("");
      out(`executed    ${executed} of ${plan.counts.cells} cells`);
      for (const failure of failures) out(`problem     ${failure}`);
      out(
        gsp === null
          ? "note        a reference runner produces these records; no model is run"
          : "note        the server returned readouts for each program; these are not Run Records, and no model was run",
      );
      if (gsp !== null) {
        out("");
        out(`readouts    ${gsp.answered} of ${gsp.planned} cells answered`);
        if (gsp.answered > 0) {
          // A range across different programs is a transport summary; it is not
          // an effect size and the header says so.
          out("axis         min       max      mean   (across the answered cells; each is its own program)");
          for (const entry of gsp.summary) {
            out(
              `${entry.axis.padEnd(10)} ${fixed(entry.min).padStart(9)} ${fixed(entry.max).padStart(9)} ${fixed(entry.mean).padStart(9)}`,
            );
          }
          // The range says where an axis travelled; the per-cell values say
          // what each program answered, so a range is not the only number a
          // reader can see and re-check.
          out("");
          out("readouts    per cell (each row is its own program, each column is one axis)");
          for (const line of readoutTable(
            gsp.axes,
            gsp.cells.map((cell) => ({ label: cell.label, values: cell.readouts })),
            "cell",
          )) {
            out(line);
          }
        }
        if (gsp.compare !== null) {
          const largest =
            gsp.compare.summary.length === 0
              ? 0
              : Math.max(...gsp.compare.summary.map((entry) => entry.maxAbs));
          out("");
          out(
            `compare     ${gsp.compare.server} · ${gsp.compare.matched} of ${gsp.planned} cells matched · largest |Δ| ${fixed(largest)}`,
          );
          if (gsp.compare.maxDelta !== null) {
            const worst = gsp.compare.summary.reduce<BenchGspAxisDelta | null>(
              (found, entry) => (found === null || entry.maxAbs > found.maxAbs ? entry : found),
              null,
            );
            // The delta table prints three decimals, so the tolerance line
            // prints the number it gates on at six: a difference too small for
            // the table is still named rather than rounded away.
            out(
              `tolerance   --max-delta ${maxDeltaFlag} · largest |Δ| ${fixed(largest, 6)}${worst === null ? "" : ` (${worst.axis})`} · ${gsp.compare.within ? "within" : "outside"}`,
            );
          }
          if (gsp.compare.cells.length > 0) {
            out(
              "delta       second server − first server per cell (each row is its own program; a difference is not an effect)",
            );
            for (const line of readoutTable(
              gsp.axes,
              gsp.compare.cells.map((cell) => ({ label: cell.label, values: cell.deltas })),
              "cell",
            )) {
              out(line);
            }
          }
          // The readouts are not the whole answer: a server also reports which
          // clamps fired and what budget it used. Those are reported beside the
          // difference, not folded into it or gated by --max-delta. With no
          // matched cell there is nothing to compare, and the failures already
          // say why.
          if (gsp.compare.cells.length > 0) {
            out(
              `reports     ${gsp.compare.reportsMatched} of ${gsp.compare.cells.length} cells agree on clamps and budget`,
            );
            // An over-cap budget is one server's claim about itself, so it is
            // counted even where the two servers agree: nothing else would
            // print a number above the cap both of them reported.
            let overFirst = 0;
            let overSecond = 0;
            for (const cell of gsp.compare.cells) {
              const first = gsp.cells.find((entry) => entry.cell === cell.cell);
              if (first !== undefined && budgetOverrun(first)) overFirst += 1;
              if (budgetOverrun(cell)) overSecond += 1;
            }
            if (overFirst > 0 || overSecond > 0) {
              out(
                `over        ${overFirst} of ${gsp.compare.cells.length} cells report a budget over its cap on the first server, ${overSecond} on the second`,
              );
            }
            for (const cell of gsp.compare.cells) {
              if (cell.reportsMatch) continue;
              const first = gsp.cells.find((entry) => entry.cell === cell.cell);
              if (first === undefined) continue;
              out(`report      ${cell.label}: ${changedReportFields(first, cell).join(" · ")}`);
            }
          }
          if (gsp.compare.maxDelta !== null) {
            out(`RESULT      ${gsp.compare.within ? "pass" : "fail"}`);
          }
        }
      }
    }
    if (coverage !== null) {
      out("");
      out(formatBenchCoverage(coverage, plan));
    }
  }
  if (failures.length > 0) return EXIT.conformance;
  if (gsp !== null && !gsp.complete) return EXIT.conformance;
  // A declared tolerance is a gate: the grid is answered, but the two servers
  // did not agree closely enough for this run to pass.
  if (gsp !== null && gsp.compare !== null && !gsp.compare.within) return EXIT.conformance;
  return coverage !== null && !coverage.complete ? EXIT.conformance : EXIT.ok;
}

/** How two servers' interaction maps differ, entry by entry. */
interface InteractionReport {
  readonly clamped: readonly string[];
  readonly budgetUsed: number;
  readonly budgetCap: number;
  /** The server says it spent more than its own cap; reported, not gated. */
  readonly overBudget: boolean;
}

/** One program's answer from a server, readout and report together. */
interface InteractionAnswer extends InteractionReport {
  readonly activation: number[];
}

/** One program's clamps and budget on each server, and whether they agree. */
interface InteractionReportDiff {
  readonly program: string;
  readonly match: boolean;
  readonly first: InteractionReport;
  readonly second: InteractionReport;
}

interface InteractionCompare {
  readonly server: string;
  readonly maxDelta: number | null;
  readonly within: boolean;
  readonly largest: number;
  readonly worst: { readonly row: string; readonly col: string };
  /** `deltas[i][j]` = second server's δ(programs[i], programs[j]) − the first's. */
  readonly deltas: readonly (readonly number[])[];
  /** Programs whose clamps and budget agreed, and every program's pair. */
  readonly reportsMatched: number;
  readonly reports: readonly InteractionReportDiff[];
}

async function commandInteraction(args: Args): Promise<number> {
  const file = args.positionals[1];
  if (file === undefined) throw new UsageError("interaction needs a pack.json");
  const pack = await readPack(file);
  validatePack(pack);
  const hash = packHash(pack);
  const runner = flag(args, "runner");
  const url = flag(args, "url");
  if (runner !== undefined && url !== undefined) {
    throw new UsageError("interaction takes --runner or --url, not both");
  }
  const compareUrl = flag(args, "compare");
  // A comparison is between two transports; a runner and a server are not the
  // same kind of answer, and one runner is not compared with itself.
  if (compareUrl !== undefined && url === undefined) {
    throw new UsageError("interaction --compare needs --url <gsp-server>");
  }
  const maxDeltaFlag = flag(args, "max-delta");
  if (has(args, "max-delta") && maxDeltaFlag === undefined) {
    throw new UsageError("interaction --max-delta needs a value, for example --max-delta 0");
  }
  let maxDelta: number | null = null;
  if (maxDeltaFlag !== undefined) {
    if (compareUrl === undefined) {
      throw new UsageError("interaction --max-delta needs --compare <gsp-server>");
    }
    maxDelta = maxDeltaFlag.trim() === "" ? Number.NaN : Number(maxDeltaFlag);
    if (!Number.isFinite(maxDelta) || maxDelta < 0) {
      throw new UsageError(`--max-delta needs a finite non-negative number, got "${maxDeltaFlag}"`);
    }
  }

  // The default probe is synthetic and says so: one activation per axis, scaled
  // so a clamp at ±1σ actually fires. `--runner` replaces it with readouts the
  // runner supplies, which are measurements by the runner, not by this command.
  const dimension = pack.axes[0]?.direction.length ?? 0;
  const probe: Vec = new Float64Array(dimension);
  for (const axis of pack.axes) {
    const direction = unit(axis.direction);
    if (direction === undefined) throw new UsageError(`axis "${axis.id}" has a zero direction`);
    const scale = axis.sigma ?? 1;
    for (let i = 0; i < dimension; i += 1) probe[i]! += scale * direction[i]!;
  }
  const position = { index: 0, phase: "decode" as const, role: "user" as const };
  const syntheticReadout = (program: Program): number[] =>
    Array.from(applyProgram(probe, program, pack, position, { meanNorm: 1 }).h);

  // One program per axis: a push past the band and a guardrail on the same
  // axis. The add is affine in ticks; the clamp is where non-additivity can
  // enter, and this reports it instead of assuming it away.
  const programs = pack.axes.map((axis) =>
    canonicalize({
      v: 1,
      pack: hash,
      order: [axis.id],
      locks: [],
      terms: [
        term({ op: "add", axis: axis.id, c: 2 }),
        term({ op: "clamp", axis: axis.id, lo: -1, hi: 1 }),
      ],
      metric: "euclid",
    }),
  );
  let readout = syntheticReadout;
  let source = "synthetic · sum of σ-scaled axis directions (no model was run)";
  let note = "exact core over a synthetic probe; no model was run";
  // A second server's answers, when --compare asks for them. They are kept
  // beside the first so both maps are built from the same programs.
  let comparedBase: string | null = null;
  let comparedAnswers: Map<string, InteractionAnswer> | null = null;
  // Clamps and budget for each program both servers answered, built where the
  // program labels are in scope; empty until a comparison asks both.
  let comparedReports: readonly InteractionReportDiff[] = [];
  if (runner !== undefined || url !== undefined) {
    const empty = emptyProgram(hash);
    // δ needs B(p ⊕ q) as well as B(p) and B(q), so the runner or server is
    // asked for every pairwise merge too. A merge is one program whichever
    // order it was built in, so G5 is reported as not measured rather than as
    // a zero.
    const needed = new Map<string, Program>();
    for (const program of [...programs, empty]) needed.set(programId(program), program);
    for (let i = 0; i < programs.length; i += 1) {
      // δ(p_i, p_i) needs B(p_i ⊕ p_i), which is not B(p_i); without it the
      // diagonal would silently read zero.
      const doubled = addPrograms(programs[i]!, programs[i]!);
      needed.set(programId(doubled), doubled);
      for (let j = i + 1; j < programs.length; j += 1) {
        // Both argument orders are asked for: the terms are the same, but the
        // reported `order` need not be, so the two ids can differ. δ is checked
        // in both directions, and a missing readout would look like zero.
        for (const merged of [
          addPrograms(programs[i]!, programs[j]!),
          addPrograms(programs[j]!, programs[i]!),
        ]) {
          needed.set(programId(merged), merged);
        }
      }
    }
    const supplied = new Map<string, number[]>();
    const problems: string[] = [];
    const labelOf = (program: Program): string => {
      const probeAxis = programs.find(
        (entry) => programId(entry) === programId(program),
      )?.order[0];
      return (
        probeAxis ??
        (program.terms.length === 0 ? "empty" : `merge ${programId(program).slice(0, 8)}`)
      );
    };
    if (runner !== undefined) {
      const timeoutMs = Math.max(1, numberFlag(args, "timeout", 60_000));
      for (const program of needed.values()) {
        const label = labelOf(program);
        const outcome = await runBenchCell(
          runner,
          { kind: "interaction", pack: JSON.parse(packToJson(pack)), position, program },
          timeoutMs,
        );
        if (!outcome.ok || outcome.record === undefined) {
          problems.push(`${label}: ${outcome.problem ?? "no Run Record"}`);
          continue;
        }
        const record = outcome.record;
        // A record for another program or pack is not a readout for this probe.
        if (record.programId !== programId(program)) {
          problems.push(
            `${label}: record is for program ${record.programId.slice(0, 12)}…, not ${programId(program).slice(0, 12)}…`,
          );
        } else if (record.packHash !== program.pack) {
          problems.push(
            `${label}: record names pack ${record.packHash.slice(0, 12)}…, not ${program.pack.slice(0, 12)}…`,
          );
        } else if (record.readouts.length !== pack.axes.length) {
          problems.push(
            `${label}: record has ${record.readouts.length} readouts, not ${pack.axes.length}`,
          );
        } else if (record.readouts.some((value) => !Number.isFinite(value))) {
          problems.push(`${label}: record readouts are not all finite numbers`);
        } else {
          supplied.set(programId(program), [...record.readouts]);
        }
      }
    } else {
      const timeoutMs = Math.max(1, numberFlag(args, "timeout", 10_000));
      // The same questions may go to two servers; each answer is labelled by
      // the transport that gave it, so a refusal names where it came from.
      const ask = async (target: string, prefix: string): Promise<Map<string, InteractionAnswer>> => {
        const answers = new Map<string, InteractionAnswer>();
        for (const program of needed.values()) {
          const label = prefix === "" ? labelOf(program) : `${prefix} ${labelOf(program)}`;
          let response: ConformanceResponse;
          try {
            response = await postGspApply(target, timeoutMs, {
              program,
              pack,
              activation: probe,
              position,
              meanNorm: 1,
            });
          } catch (error) {
            problems.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
            continue;
          }
          // An answer for another program is not a readout for this probe; the
          // conformance suite makes the same check for the same reason.
          if (response.programId !== programId(program)) {
            problems.push(
              `${label}: server answered for program ${response.programId.slice(0, 12)}…, not ${programId(program).slice(0, 12)}…`,
            );
            continue;
          }
          // A short or non-finite activation would make δ a function of a
          // readout the server never returned.
          const wrongWidth = activationProblem(response.activation, dimension);
          if (wrongWidth !== undefined) {
            problems.push(`${label}: server ${wrongWidth}`);
            continue;
          }
          const unknownClamp = unknownClampAxis(pack, response.clamped);
          if (unknownClamp !== undefined) {
            problems.push(
              `${label}: server reported a clamp on "${unknownClamp}", which is not in the pack`,
            );
            continue;
          }
          // Each probe program clamps its own axis; a clamp on any other axis
          // is a guardrail this program never asked for.
          const unrequestedClamp = unrequestedClampAxis(program, response.clamped);
          if (unrequestedClamp !== undefined) {
            problems.push(
              `${label}: server reported a clamp on "${unrequestedClamp}", but the program has no clamp term on it`,
            );
            continue;
          }
          answers.set(programId(program), {
            activation: Array.from(response.activation),
            clamped: [...response.clamped],
            budgetUsed: response.budgetUsed,
            budgetCap: response.budgetCap,
            overBudget: budgetOverrun(response),
          });
        }
        return answers;
      };
      const firstMap = await ask(trimSlashes(url!), "");
      for (const [id, answer] of firstMap) supplied.set(id, answer.activation);
      if (compareUrl !== undefined) {
        comparedBase = trimSlashes(compareUrl);
        const secondMap = await ask(comparedBase, `compare server ${comparedBase}:`);
        comparedAnswers = secondMap;
        // A program is compared only where both servers answered it; a program
        // one server refused already failed above, so its absence here is not
        // read as agreement.
        comparedReports = [...needed.values()].flatMap((program) => {
          const first = firstMap.get(programId(program));
          const second = secondMap.get(programId(program));
          if (first === undefined || second === undefined) return [];
          return [
            {
              program: labelOf(program),
              match: sameReports(first, second),
              first: {
                clamped: first.clamped,
                budgetUsed: first.budgetUsed,
                budgetCap: first.budgetCap,
                overBudget: first.overBudget,
              },
              second: {
                clamped: second.clamped,
                budgetUsed: second.budgetUsed,
                budgetCap: second.budgetCap,
                overBudget: second.overBudget,
              },
            },
          ];
        });
      }
    }
    if (problems.length > 0) {
      for (const problem of problems) out(`problem     ${problem}`);
      out("RESULT      fail");
      return EXIT.conformance;
    }
    // A missing readout is a broken probe, not a zero defect: say which program
    // was never answered instead of letting the estimator print 0.000.
    readout = (program) => {
      const values = supplied.get(programId(program));
      if (values === undefined) {
        fail("GIMBAL_E_RESPONSE", `no readout was supplied for program ${programId(program)}`);
      }
      return values;
    };
    if (runner !== undefined) {
      source = `runner · ${runner} (runner-supplied readouts; gimbal ran no model)`;
      note = "readouts supplied by the runner; gimbal ran no model";
    } else {
      const base = trimSlashes(url!);
      source = `server · ${base} (activations from the server; gimbal ran no model)`;
      note = `activations returned by ${base}; gimbal ran no model`;
    }
  }

  const map = interactionMap(readout, programs);
  // G5 compares two declared orders. The runner and server modes are asked for
  // the merges δ needs, not for a pair of orders as a separate measurement, so
  // G5 is reported as not measured rather than assumed to be zero.
  const order = runner === undefined && url === undefined ? orderTest(readout, programs) : null;
  const axes = pack.axes.map((axis) => axis.id);
  // The second server is asked the same programs, so the comparison is of two
  // maps over one sample. A difference is a transport observation; the first
  // server's laws are checked exactly as they were.
  let compare: InteractionCompare | null = null;
  if (comparedAnswers !== null && comparedBase !== null) {
    const answers = comparedAnswers;
    const otherReadout = (program: Program): number[] => {
      const answer = answers.get(programId(program));
      if (answer === undefined) {
        fail("GIMBAL_E_RESPONSE", `no readout was supplied for program ${programId(program)}`);
      }
      return answer.activation;
    };
    const other = interactionMap(otherReadout, programs);
    const deltas = map.matrix.map((row, i) =>
      row.map((value, j) => (other.matrix[i]?.[j] ?? 0) - value),
    );
    let largest = 0;
    let worstRow = 0;
    let worstCol = 0;
    for (let i = 0; i < deltas.length; i += 1) {
      for (let j = 0; j < deltas[i]!.length; j += 1) {
        const magnitude = Math.abs(deltas[i]![j]!);
        if (magnitude > largest) {
          largest = magnitude;
          worstRow = i;
          worstCol = j;
        }
      }
    }
    compare = {
      server: comparedBase,
      maxDelta,
      within: maxDelta === null || largest <= maxDelta,
      largest,
      worst: { row: axes[worstRow] ?? "", col: axes[worstCol] ?? "" },
      deltas,
      reportsMatched: comparedReports.filter((entry) => entry.match).length,
      reports: comparedReports,
    };
  }
  const laws =
    order === null
      ? map.symmetric && map.zeroOnEmpty
      : map.symmetric && map.zeroOnEmpty && order.maxCommutator <= 1e-9;
  // A declared tolerance is a gate on agreement; the laws remain their own
  // gate, so a report can fail for either reason and the line says which.
  const pass = laws && (compare === null || compare.within);

  if (has(args, "json")) {
    out(
      JSON.stringify(
        {
          pack: pack.id,
          axes,
          source:
            runner !== undefined ? "runner" : url !== undefined ? "server" : "synthetic",
          probe: source,
          matrix: map.matrix.map((row) => [...row]),
          maxDefect: map.maxDefect,
          symmetric: map.symmetric,
          zeroOnEmpty: map.zeroOnEmpty,
          order:
            order === null
              ? { measured: false }
              : { measured: true, maxCommutator: order.maxCommutator },
          laws,
          compare:
            compare === null
              ? null
              : {
                  server: compare.server,
                  maxDelta: compare.maxDelta,
                  within: compare.within,
                  largest: compare.largest,
                  worst: compare.worst,
                  deltas: compare.deltas.map((row) => [...row]),
                  reportsMatched: compare.reportsMatched,
                  reports: compare.reports.map((entry) => ({
                    program: entry.program,
                    match: entry.match,
                    first: { ...entry.first, clamped: [...entry.first.clamped] },
                    second: { ...entry.second, clamped: [...entry.second.clamped] },
                  })),
                },
          note,
        },
        null,
        2,
      ),
    );
    return pass ? EXIT.ok : EXIT.conformance;
  }

  out(`axes        ${axes.join(", ")}`);
  out(`probe       ${source}`);
  out("matrix      δ(p_i, p_j) = ||B(p_i + p_j) - B(p_i) - B(p_j) + B(0)||");
  out(`            ${axes.map((axis) => axis.slice(0, 8).padStart(8)).join(" ")}`);
  for (let i = 0; i < map.matrix.length; i += 1) {
    out(
      `  ${axes[i]!.slice(0, 9).padEnd(9)} ${map.matrix[i]!
        .map((value) => fixed(value, 3).padStart(8))
        .join(" ")}`,
    );
  }
  out("");
  out(`max defect  ${fixed(map.maxDefect, 3)}`);
  out(`symmetric   ${map.symmetric ? "yes" : "NO (the estimator is wrong)"}`);
  out(`zero        ${map.zeroOnEmpty ? "yes" : "NO (δ(p, 0) must be 0)"}`);
  out(
    order === null
      ? "order       not measured: the merges are for δ, not a comparison of declared orders"
      : `order       max commutator ${fixed(order.maxCommutator, 3)} (same-site programs commute exactly)`,
  );
  if (compare !== null) {
    out("");
    out(`compare     ${compare.server} · largest |Δ| ${fixed(compare.largest, 3)}`);
    if (compare.maxDelta !== null) {
      out(
        `tolerance   --max-delta ${maxDeltaFlag} · largest |Δ| ${fixed(compare.largest, 6)} (${compare.worst.row}/${compare.worst.col}) · ${compare.within ? "within" : "outside"}`,
      );
    }
    out(
      "delta       second server − first server per matrix entry (each entry is δ for its own pair; a difference is not an effect)",
    );
    out(`            ${axes.map((axis) => axis.slice(0, 8).padStart(8)).join(" ")}`);
    for (let i = 0; i < compare.deltas.length; i += 1) {
      out(
        `  ${axes[i]!.slice(0, 9).padEnd(9)} ${compare.deltas[i]!
          .map((value) => fixed(value, 3).padStart(8))
          .join(" ")}`,
      );
    }
    // The maps are not the whole answer: each server also says which clamps
    // fired and what budget it used. Those are reported per program, not gated
    // by --max-delta, which is about δ.
    out(
      `reports     ${compare.reportsMatched} of ${compare.reports.length} programs agree on clamps and budget`,
    );
    // A clamp-only difference is one fact, not one line per program: the clamp
    // sets differ from program to program, so printing each pair would be a
    // page of rows for the same observation. The per-program pairs stay in
    // --json. A budget difference still gets its own `report` line, with the
    // clamps named only when they changed too.
    const clampOnly = compare.reports.filter(
      (entry) => !entry.match && sameBudget(entry.first, entry.second),
    );
    if (clampOnly.length > 0) {
      out(
        `clamps      ${clampOnly.length} of ${compare.reports.length} programs report a different clamp set and the same budget`,
      );
    }
    // A budget over its own cap is a claim about one server, so it is counted
    // on an `over` line rather than folded into the difference or gated: the
    // synthetic probe can legitimately ask for more than the pack's cap.
    const overFirst = compare.reports.filter((entry) => budgetOverrun(entry.first)).length;
    const overSecond = compare.reports.filter((entry) => budgetOverrun(entry.second)).length;
    if (overFirst > 0 || overSecond > 0) {
      out(
        `over        ${overFirst} of ${compare.reports.length} programs report a budget over its cap on the first server, ${overSecond} on the second`,
      );
    }
    for (const entry of compare.reports) {
      if (entry.match) continue;
      if (sameBudget(entry.first, entry.second)) continue;
      out(
        `report      ${entry.program}: ${changedReportFields(entry.first, entry.second).join(" · ")}`,
      );
    }
  }
  out(`note        ${note}`);
  out(`RESULT      ${pass ? "pass" : "fail"}`);
  return pass ? EXIT.ok : EXIT.conformance;
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > 2_000_000) throw new Error("request body exceeds 2 MB");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function reply(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(body));
}

/**
 * The model-free GSP reference server.
 *
 * It is a transport over the exact core, not a model backend: the request
 * carries the pack and the activation, and the answer is the same one
 * `createReferenceServer` gives in-process. `--break` serves one of the seeded
 * bugs, so the HTTP conformance path is tested against a server that must fail.
 */
async function commandServe(args: Args): Promise<number> {
  const port = numberFlag(args, "port", 8787);
  const broken = flag(args, "break");
  let server: ConformanceServer;
  if (broken === undefined) {
    server = createReferenceServer();
  } else {
    const found = seededBugs().find((bug) => bug.id === broken);
    if (found === undefined) {
      throw new UsageError(
        `unknown --break "${broken}"; try one of: ${seededBugs()
          .map((bug) => bug.id)
          .join(", ")}`,
      );
    }
    server = found.server;
  }
  const model =
    broken === undefined
      ? "none (deterministic core; no model is run)"
      : `none (deliberately broken server: ${broken})`;

  const http = createServer(async (request, response) => {
    try {
      const url = request.url ?? "/";
      if (request.method === "GET" && url === "/gsp/v0/health") {
        reply(
          response,
          200,
          gspHealth(server.id, model, "no model is run; the answer is the exact core"),
        );
        return;
      }
      if (request.method === "POST" && url === "/gsp/v0/apply") {
        const body = await readJsonBody(request);
        const decoded = decodeGspRequest(body);
        reply(response, 200, encodeGspResponse(await server.apply(decoded)));
        return;
      }
      reply(response, 404, { error: `no route ${request.method ?? "?"} ${url}` });
    } catch (error) {
      // The operator gets the detail on stderr; the client gets a refusal that
      // does not echo a stack trace or an internal path back over the wire.
      process.stderr.write(
        `gimbal serve: refused a request: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      reply(response, 400, { error: "invalid request" });
    }
  });

  const actualPort = await new Promise<number>((resolve, reject) => {
    http.once("error", reject);
    http.listen(port, "127.0.0.1", () => resolve((http.address() as AddressInfo).port));
  }).catch((error: unknown) => {
    throw new UsageError(
      `cannot listen on 127.0.0.1:${port}: ${error instanceof Error ? error.message : String(error)}`,
    );
  });

  out(`serving     ${server.id} on http://127.0.0.1:${actualPort}`);
  out(`protocol    ${GSP_PROTOCOL}`);
  out(`model       ${model}`);
  out("routes      GET /gsp/v0/health · POST /gsp/v0/apply");

  return await new Promise<number>((resolve) => {
    const stop = (): void => {
      http.close(() => resolve(EXIT.ok));
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

/**
 * Strip trailing slashes one at a time: a regex over a long run of them is
 * quadratic, and the URL comes from the caller.
 */
function trimSlashes(raw: string): string {
  let base = raw;
  while (base.endsWith("/")) base = base.slice(0, -1);
  return base;
}

/**
 * One GSP `apply` over the wire.
 *
 * Both the conformance client and `interaction --url` go through this, so a
 * transport problem reads the same in either command. The core codec decodes
 * the answer and refuses a malformed document instead of coercing it.
 */
async function postGspApply(
  base: string,
  timeout: number,
  request: ConformanceRequest,
): Promise<ConformanceResponse> {
  let response: Response;
  try {
    response = await fetch(`${base}/gsp/v0/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(encodeGspRequest(request)),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new Error(
      `request to ${base} failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${base}: ${body.slice(0, 200)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error(`${base} answered with something that is not JSON`);
  }
  return decodeGspResponse(parsed);
}

async function commandConformance(args: Args): Promise<number> {
  const raw = flag(args, "url");
  if (raw === undefined) {
    throw new UsageError("conformance needs --url http://host:port (start one with `gimbal serve`)");
  }
  const base = trimSlashes(raw);
  const timeout = numberFlag(args, "timeout", 10000);
  const tolerance = numberFlag(args, "tolerance", 1e-9);
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new UsageError("--tolerance must be a positive finite number");
  }
  const server: ConformanceServer = {
    id: base,
    apply: (request) => postGspApply(base, timeout, request),
  };

  let health: { protocol?: string; model?: string } | null = null;
  try {
    const response = await fetch(`${base}/gsp/v0/health`, {
      signal: AbortSignal.timeout(timeout),
    });
    if (response.ok) health = (await response.json()) as { protocol?: string; model?: string };
  } catch {
    health = null;
  }

  const report = await runConformance(server, { tolerance });
  if (has(args, "json")) {
    out(JSON.stringify({ ...report, health }, null, 2));
  } else {
    out(`server      ${base}`);
    out(
      health === null
        ? "protocol    health route unavailable; the suite still checked every law"
        : `protocol    ${health.protocol ?? "unstated"}${
            health.protocol === GSP_PROTOCOL ? " · gsp/0" : " · NOT gsp/0"
          } · ${health.model ?? "model unstated"}`,
    );
    out(`tolerance   ${report.tolerance}`);
    out(
      `checks      ${report.checks.filter((check) => check.ok).length} of ${
        report.checks.length
      } passed`,
    );
    for (const check of report.checks) {
      if (!check.ok) out(`fail        ${check.id}: ${check.detail}`);
    }
    out(`RESULT      ${report.ok ? "pass" : "fail"}`);
    out("note        the suite checks the wire and the laws; it runs no model");
  }
  return report.ok ? EXIT.ok : EXIT.conformance;
}

async function commandPrompt(args: Args): Promise<number> {
  const file = args.positionals[1];
  if (file === undefined) throw new UsageError("prompt needs a .steer.yaml");
  const steerFile = parseSteerFile(await readText(file));
  const program = programFromSteerFile(steerFile);
  const packFile = flag(args, "pack");
  const pack = packFile === undefined ? null : await readPack(packFile);
  const rendered = renderPrompt(program, pack);
  out(rendered.text);
  if (rendered.inexpressible.length > 0) {
    out("");
    out(`not expressible as text: ${rendered.inexpressible.join(", ")}`);
  }
  return EXIT.ok;
}

export async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  const [command, subcommand] = args.positionals;
  if (command === undefined || command === "help" || has(args, "help")) {
    out(HELP);
    return command === undefined ? EXIT.usage : EXIT.ok;
  }
  if (command === "version" || has(args, "version")) {
    out(VERSION);
    return EXIT.ok;
  }

  try {
    switch (command) {
      case "init":
        return await commandInit(args);
      case "axes":
        if (subcommand === "check") return await commandAxesCheck(args);
        if (subcommand === "ortho") return await commandAxesOrtho(args);
        if (subcommand === "source") return await commandAxesSource(args);
        throw new UsageError("axes needs a subcommand: check, ortho or source");
      case "steer":
        return await commandSteer(args);
      case "matrix":
        return await commandMatrix(args);
      case "solve":
        return await commandSolve(args);
      case "check":
        return await commandCheck(args);
      case "prompt":
        return await commandPrompt(args);
      case "sweep":
        return await commandSweep(args);
      case "compare":
        return await commandCompare(args);
      case "interaction":
        return await commandInteraction(args);
      case "serve":
        return await commandServe(args);
      case "conformance":
        return await commandConformance(args);
      case "spec":
        return await commandSpec(args);
      case "key":
        if (subcommand === "inspect") return await commandKeyInspect(args);
        throw new UsageError("key needs a subcommand: inspect");
      case "pack":
        if (subcommand === "sign") return await commandPackSign(args);
        if (subcommand === "verify") return await commandPackVerify(args);
        throw new UsageError("pack needs a subcommand: sign or verify");
      case "bench":
        return await commandBench(args);
      case "run":
        if (subcommand === "show") return await commandRunShow(args);
        if (subcommand === "verify") return await commandRunVerify(args);
        if (subcommand === "diff") return await commandRunDiff(args);
        if (subcommand === "replay") return await commandRunReplay(args);
        throw new UsageError("run needs a subcommand: show, verify, diff or replay");
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`gimbal: ${error.message}\n`);
      process.stderr.write(`run \`gimbal help\` for usage\n`);
      return EXIT.usage;
    }
    if (isGimbalError(error)) {
      process.stderr.write(`gimbal: ${error.code}: ${error.message}\n`);
      if (error.hint !== undefined) process.stderr.write(`        ${error.hint}\n`);
      return EXIT.failure;
    }
    throw error;
  }
}
