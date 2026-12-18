/**
 * The Cockpit's instrument logic, kept free of the DOM.
 *
 * A seam for testability: the pack, the program compiled from slider values and
 * the one-line description are pure functions, so they can be checked in Node
 * without a browser. `app.ts` only touches the document.
 */
import {
  applyProgram,
  canonicalize,
  dot,
  estimateResponse,
  isGimbalError,
  packHash,
  parseObservationsJson,
  parseRunRecordJson,
  comparePrograms,
  programLawVerifier,
  responseFromMatrix,
  runVerifiers,
  solveTargets,
  sweepReport,
  term,
  unit,
  verifyRunRecord,
  type AxisComparison,
  type Axis,
  type AxisPack,
  type DosePoint,
  type Observation,
  type Program,
  type ResponseMatrix,
  type ProgramComparison,
  type RunRecord,
  type SweepPoint,
  type SweepReport,
  type Verifier,
  type VerifierReport,
} from "@gimbal-llm/core";

/** Deterministic demo pack: a synthetic stand-in, labelled as such in the UI. */
export function demoPack(): AxisPack {
  let seed = 0x9e3779b9;
  const random = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };

  const make = (id: string, sigma: number, blend: number[]): Axis => {
    const direction = new Float64Array(8);
    for (let i = 0; i < 8; i += 1) direction[i] = random() - 0.5 + (blend[i] ?? 0);
    const length = Math.sqrt(Array.from(direction).reduce((sum, value) => sum + value * value, 0));
    for (let i = 0; i < 8; i += 1) direction[i]! /= length;
    return { id, label: id, layer: 20, direction, sigma };
  };

  const axes: Axis[] = [
    make("terse", 1.0, [0, 0, 0, 0, 0, 0, 0, 0]),
    make("caution", 0.85, [0, 1, 0, 0, 0, 0, 0, 0]),
    make("formal", 1.25, [0, 0, 0, 1, 0, 0, 0, 0]),
    make("sycophancy", 0.6, [0, 0, 0, 0, 1, 0, 0, 0]),
    make("warm", 0.9, [1.2, -0.6, 0.9, 0.3, -0.2, 0.5, 0.1, -0.4]),
  ];

  // `hedging` is built from `warm` plus a small perturbation, so the panel
  // shows a real gimbal lock (about 10°) instead of a flattering one.
  const warm = axes.find((axis) => axis.id === "warm")!;
  const hedging = new Float64Array(8);
  for (let i = 0; i < 8; i += 1) hedging[i] = warm.direction[i]! + 0.2 * (random() - 0.5);
  const hedgingLength = Math.sqrt(
    Array.from(hedging).reduce((sum, value) => sum + value * value, 0),
  );
  for (let i = 0; i < 8; i += 1) hedging[i]! /= hedgingLength;
  axes.push({ id: "hedging", label: "hedging", layer: 20, direction: hedging, sigma: 0.7 });

  return {
    format: "gimbal-1",
    id: "demo/synthetic",
    model: "demo-pack (synthetic, no model)",
    layer: 20,
    license: "Apache-2.0 (synthetic)",
    axes,
  };
}

/** The axis the guardrail bounds until the reader picks another. */
export const DEFAULT_CLAMP_AXIS = "caution";
/** Default half-width of the clamp band in σ; the reader can change it. */
export const DEFAULT_CLAMP_RANGE = 1.5;

export interface PanelState {
  readonly pack: AxisPack;
  readonly coefficients: ReadonlyMap<string, number>;
  readonly locks: ReadonlySet<string>;
  readonly order: readonly string[];
  /** The axis the guardrail bounds; null or absent means no guardrail. */
  readonly clampAxis?: string | null;
  /** Half-width of the guardrail band in σ; the reader sets this. */
  readonly clampRange?: number;
  /** Axes the reader flipped; each adds one `flip` term. */
  readonly flips?: readonly string[];
  /** The dial's rotation between two axes; null means no rotation. */
  readonly rotation?: { readonly a: string; readonly b: string; readonly angleDeg: number } | null;
}

/** Compile the panel's sliders into a canonical program. */
export function programFromPanel(state: PanelState): Program {
  const terms = state.pack.axes
    .map((axis) => {
      const value = state.coefficients.get(axis.id) ?? 0;
      if (value === 0) return null;
      return term({
        op: "add",
        axis: axis.id,
        c: value,
        layers: { from: axis.layer, to: axis.layer },
      });
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  // A guardrail, not a push: it bounds what the coefficients may reach, so the
  // budget (which counts pushes) leaves it out. A prompt cannot carry it, which
  // is why the panel's coverage line has to be able to say so.
  const clampAxis = state.clampAxis ?? null;
  if (clampAxis !== null) {
    const range = state.clampRange ?? DEFAULT_CLAMP_RANGE;
    terms.push(term({ op: "clamp", axis: clampAxis, lo: -range, hi: range }));
  }

  // A flip is a reflection about the axis, not a push: it is named so the
  // exported file and the prompt renderer show it as an operation.
  const flips = state.flips ?? [];
  for (const id of flips) {
    const axis = state.pack.axes.find((entry) => entry.id === id);
    terms.push(
      term({
        op: "flip",
        axis: id,
        layers: axis === undefined ? undefined : { from: axis.layer, to: axis.layer },
      }),
    );
  }

  // A rotation at 0° is the identity, so the dial contributes no term there;
  // any other angle is one `rot` between the two axes.
  const rotation = state.rotation ?? null;
  const rotating =
    rotation !== null && rotation.a !== rotation.b && rotation.angleDeg !== 0;
  if (rotating) {
    const axis = state.pack.axes.find((entry) => entry.id === rotation!.a);
    terms.push(
      term({
        op: "rot",
        a: rotation!.a,
        b: rotation!.b,
        angleDeg: rotation!.angleDeg,
        layers: axis === undefined ? undefined : { from: axis.layer, to: axis.layer },
      }),
    );
  }

  // Canonicalize drops a lock whose axis is not ordered, which would silently
  // unlock an axis the panel shows as locked. A locked axis is always ordered.
  const order = [...state.order];
  for (const id of state.locks) if (!order.includes(id)) order.push(id);
  // The clamp names an axis too, so the file's order names it as well.
  if (clampAxis !== null && !order.includes(clampAxis)) order.push(clampAxis);
  for (const id of flips) if (!order.includes(id)) order.push(id);
  if (rotating) {
    for (const id of [rotation!.a, rotation!.b]) if (!order.includes(id)) order.push(id);
  }

  return canonicalize({
    v: 1,
    pack: packHash(state.pack),
    order,
    locks: [...state.locks],
    terms,
    metric: "euclid",
  });
}

/**
 * The coverage readout: how many terms the prompt rendering cannot carry, and
 * which. Kept out of the DOM so both forms can be tested — the panel's sliders
 * compile only `add` terms, so the page alone never reaches the second one.
 */
export function coverageLine(inexpressible: readonly string[]): string {
  return inexpressible.length === 0
    ? "all terms expressible"
    : `${inexpressible.length} not expressible: ${inexpressible.join(", ")}`;
}

/**
 * The panel's verifier lane.
 *
 * Program laws are a real check of the program the panel compiled. Backend
 * output is `unknown` because no backend is connected: the panel must not show
 * a model verdict it did not measure. Both go through the same seam the CLI's
 * test-runner adapter uses.
 */
export async function panelVerifierReports(
  program: Program,
  pack: AxisPack,
): Promise<VerifierReport[]> {
  const backend: Verifier = {
    id: "backend-output",
    verify: () => ({
      id: "backend-output",
      verdict: "unknown",
      evidence: ["no backend is connected; nothing was generated"],
    }),
  };
  return runVerifiers([programLawVerifier(), backend], { program, pack });
}

/** The label for one column of a comparison: pinned programs are A, B, …, and
 * the live program is `now`. */
export function comparisonLabel(index: number, count: number): string {
  return index === count - 1 ? "now" : String.fromCharCode(65 + index);
}

/** One exact difference line; a clamp is named, not shown as a zero coefficient. */
export function comparisonDiff(comparison: ProgramComparison): string {
  if (comparison.same) {
    return "no axis differs: the pinned program and the current one are the same program";
  }
  return comparison.differing
    .map((axis) => {
      const row = comparison.axes.find((entry) => entry.axis === axis);
      if (row === undefined) return axis;
      return `${axis} ${axisDifference(row)}`;
    })
    .join(" · ");
}

function axisDifference(row: AxisComparison): string {
  const values = row.ticks
    .map(
      (ticks, index) =>
        `${comparisonLabel(index, row.ticks.length)} ${ticks >= 0 ? "+" : ""}${ticks}t`,
    )
    .join(" → ");
  const ops = row.ops
    .map((list, index) =>
      list.length === 0 ? null : `${comparisonLabel(index, row.ops.length)} ${list.join("+")}`,
    )
    .filter((entry): entry is string => entry !== null)
    .join(", ");
  return ops.length === 0 ? values : `${values} (${ops})`;
}

/**
 * Parse the text a reader pastes into the run drawer.
 *
 * The same parser the CLI uses (`parseRunRecordJson`) reads it, so the drawer
 * cannot accept a record `gimbal run show` would reject. A refusal names the
 * coded error instead of showing a half-filled row.
 */
export type ParsedRecord =
  | { readonly ok: true; readonly record: RunRecord }
  | { readonly ok: false; readonly problem: string };

export function parseRecordText(text: string): ParsedRecord {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { ok: false, problem: "paste a Run Record JSON object first" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return {
      ok: false,
      problem: `not JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  try {
    return { ok: true, record: parseRunRecordJson(parsed) };
  } catch (error) {
    return {
      ok: false,
      problem: isGimbalError(error) ? `${error.code}: ${error.message}` : String(error),
    };
  }
}

export interface RecordRow {
  readonly label: string;
  readonly value: string;
}

export interface RecordDrawer {
  readonly state: "closed" | "verified" | "mismatch";
  readonly runId: string | null;
  readonly rows: readonly RecordRow[];
  /** Empty unless the record failed the program or pack check. */
  readonly problems: readonly string[];
  readonly result: string;
}

/**
 * The run drawer's verdict.
 *
 * A record is shown with the checks the CLI's `run verify` makes: its program
 * id, its pack hash and the pack the program was compiled against. A record for
 * another program is not a result to display — it is a mismatch, and the drawer
 * says so. The recorded output is summarised by length only; nothing here
 * re-runs a model or judges the output.
 */
export function recordDrawer(
  record: RunRecord | null,
  program: Program,
  pack: AxisPack,
): RecordDrawer {
  if (record === null) {
    return { state: "closed", runId: null, rows: [], problems: [], result: "no Run Record open" };
  }
  const verification = verifyRunRecord(record, program, pack);
  const params = Object.entries(record.params);
  return {
    state: verification.ok ? "verified" : "mismatch",
    runId: record.runId,
    rows: [
      { label: "run", value: record.runId },
      { label: "when", value: record.ts },
      {
        label: "backend",
        value: `${record.backend.kind} · ${record.backend.model} @ ${record.backend.revision}`,
      },
      { label: "seed", value: String(record.seed) },
      {
        label: "program",
        value: `${verification.programId.matches ? "matches" : "does not match"} ${record.programId.slice(0, 12)}…`,
      },
      {
        label: "pack",
        value: `${verification.packHash.matches ? "matches" : "does not match"} sha256:${record.packHash.slice(0, 12)}…`,
      },
      {
        label: "compiled",
        value: verification.programPack.matches ? "against this pack" : "against another pack",
      },
      {
        label: "params",
        value:
          params.length === 0
            ? "(none)"
            : params.map(([key, value]) => `${key}=${value}`).join(", "),
      },
      { label: "output", value: `${record.output.length} characters` },
      {
        label: "readouts",
        value:
          record.readouts.length === 0
            ? "(none)"
            : record.readouts.map((value) => value.toFixed(3)).join(", "),
      },
    ],
    problems: verification.problems,
    result: verification.ok
      ? "matches this program and pack"
      : "does not match this program and pack",
  };
}

/** A program whose only terms are the target coefficients. */
export function targetProgram(
  pack: AxisPack,
  targets: ReadonlyMap<string, number>,
): Program {
  return programFromPanel({
    pack,
    coefficients: targets,
    // A target is a coefficient, not a guardrail or a lock: including either
    // would compare a term the reader did not type.
    locks: new Set(),
    order: [...targets.keys()],
    clampAxis: null,
  });
}

export interface TargetRow {
  readonly axis: string;
  /** Exact signed ticks the target asks for. */
  readonly target: number;
  /** Exact signed ticks the program applies. */
  readonly current: number;
  readonly delta: number;
}

export interface TargetReport {
  readonly rows: readonly TargetRow[];
  readonly differing: number;
  /** Sum of |target − current| over every axis, in ticks. */
  readonly residualTicks: number;
  readonly text: string;
}

/**
 * The targets bar: exact ticks between the program on screen and the target.
 *
 * This is a *coefficient* target. The panel has no response matrix, so it does
 * not solve for readout targets — `gimbal solve` does that with measured
 * observations, and claiming it here would turn a synthetic demo into a
 * behavioural result. A clamp appears as an operation, not a zero coefficient.
 */
export function targetReport(current: Program, target: Program): TargetReport {
  const comparison = comparePrograms([target, current]);
  const rows = comparison.axes
    .filter((row) => row.differing)
    .map((row) => ({
      axis: row.axis,
      target: row.ticks[0]!,
      current: row.ticks[1]!,
      delta: row.ticks[1]! - row.ticks[0]!,
    }));
  const residualTicks = comparison.axes.reduce(
    (sum, row) => sum + Math.abs(row.ticks[0]! - row.ticks[1]!),
    0,
  );
  const differing = comparison.differing.length;
  return {
    rows,
    differing,
    residualTicks,
    text:
      differing === 0
        ? "target met · residual 0 ticks"
        : `${differing} ${differing === 1 ? "axis" : "axes"} differ: ${comparison.differing.join(
            ", ",
          )} · residual ${residualTicks} ticks`,
  };
}

/**
 * Decode the observations.json a reader pastes.
 *
 * The CLI's parser reads it, so the panel cannot accept a file `gimbal matrix`
 * would reject. The axes are kept in file order: the matrix's columns are the
 * controls in that order, so silently reordering them would change the answer.
 */
export type ParsedObservations =
  | {
      readonly ok: true;
      readonly axes: readonly string[];
      readonly observations: readonly Observation[];
    }
  | { readonly ok: false; readonly problem: string };

type ParsedJson =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly problem: string };

function parseJsonText(text: string, emptyMessage: string): ParsedJson {
  const trimmed = text.trim();
  if (trimmed.length === 0) return { ok: false, problem: emptyMessage };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch (error) {
    return {
      ok: false,
      problem: `not JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function describeError(error: unknown): string {
  return isGimbalError(error) ? `${error.code}: ${error.message}` : String(error);
}

export function parseObservationsText(text: string): ParsedObservations {
  const parsed = parseJsonText(text, "paste an observations.json object first");
  if (!parsed.ok) return parsed;
  try {
    const decoded = parseObservationsJson(parsed.value);
    return { ok: true, axes: decoded.axes, observations: decoded.observations };
  } catch (error) {
    return { ok: false, problem: describeError(error) };
  }
}

/**
 * Decode the report `gimbal matrix --json` prints.
 *
 * The report already carries `M`; only the axes and the numbers are read. The
 * summary (κ, leakage, dead knobs) is recomputed from `M` by the core, so a
 * pasted label cannot pass itself off as a measurement.
 */
export type ParsedMatrixReport =
  | {
      readonly ok: true;
      readonly axes: readonly string[];
      readonly matrix: readonly (readonly number[])[];
    }
  | { readonly ok: false; readonly problem: string };

export function parseMatrixReportText(text: string): ParsedMatrixReport {
  const parsed = parseJsonText(text, "paste a `gimbal matrix --json` report first");
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, problem: "a matrix report must be a JSON object" };
  }
  const entry = value as Record<string, unknown>;
  const axes = entry.axes;
  if (
    !Array.isArray(axes) ||
    axes.length === 0 ||
    axes.some((axis) => typeof axis !== "string" || axis.length === 0)
  ) {
    return { ok: false, problem: "a matrix report needs axes: a non-empty array of names" };
  }
  const rows = entry.m;
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, problem: "a matrix report needs m: a non-empty array of rows" };
  }
  for (const row of rows) {
    if (
      !Array.isArray(row) ||
      row.some((entry) => typeof entry !== "number" || !Number.isFinite(entry))
    ) {
      return { ok: false, problem: "every row of m must be an array of finite numbers" };
    }
  }
  return { ok: true, axes: axes as string[], matrix: rows as number[][] };
}

/**
 * A response matrix for this pack, or the reason the input is refused.
 *
 * Two inputs are accepted: observations.json (what `gimbal lab` writes, which the
 * panel estimates `M` from) and the report `gimbal matrix --json` prints (which
 * carries `M` already). Either way the file names the axes, in order. A file for
 * another pack (a different set, or the same set in another order) is refused
 * rather than mapped by name: guessing a permutation would hide a mismatched
 * measurement as a solved target. The returned `source` says which route ran.
 */
export type ResponseMatrixLoad =
  | {
      readonly ok: true;
      readonly matrix: ResponseMatrix;
      readonly source: "observations" | "matrix";
    }
  | { readonly ok: false; readonly problem: string };

function axisOrderProblem(
  axes: readonly string[],
  pack: AxisPack,
  what: string,
): string | null {
  const expected = pack.axes.map((axis) => axis.id);
  if (axes.length !== expected.length || axes.some((axis, index) => axis !== expected[index])) {
    return `${what} for ${axes.join(", ")}; this pack's axes are ${expected.join(", ")}`;
  }
  return null;
}

export function loadResponseMatrix(text: string, pack: AxisPack): ResponseMatrixLoad {
  const parsed = parseJsonText(
    text,
    "paste an observations.json object or a `gimbal matrix --json` report first",
  );
  if (!parsed.ok) return parsed;
  const object =
    typeof parsed.value === "object" && parsed.value !== null && !Array.isArray(parsed.value)
      ? (parsed.value as Record<string, unknown>)
      : null;
  const hasReport = object !== null && "m" in object;
  const hasSamples = object !== null && "samples" in object;
  // Two shapes in one file is ambiguous; refusing names the choice instead of
  // silently preferring the observations and ignoring the matrix beside them.
  if (hasReport && hasSamples) {
    return {
      ok: false,
      problem: "supply observations (samples) or a `gimbal matrix --json` report (m), not both",
    };
  }
  if (hasReport) {
    const report = parseMatrixReportText(text);
    if (!report.ok) return report;
    const problem = axisOrderProblem(report.axes, pack, "matrix report");
    if (problem !== null) return { ok: false, problem };
    try {
      return { ok: true, matrix: responseFromMatrix(report.matrix), source: "matrix" };
    } catch (error) {
      return { ok: false, problem: describeError(error) };
    }
  }
  const observations = parseObservationsText(text);
  if (!observations.ok) return observations;
  const problem = axisOrderProblem(observations.axes, pack, "observations");
  if (problem !== null) return { ok: false, problem };
  try {
    return {
      ok: true,
      matrix: estimateResponse(observations.observations),
      source: "observations",
    };
  } catch (error) {
    return { ok: false, problem: describeError(error) };
  }
}

/**
 * A synthetic observation set: one +1σ push per axis through the exact core,
 * read out as projections onto every axis.
 *
 * This is not a measurement of a model. It exists so the readout-target path
 * can be exercised without a backend, and the panel labels it synthetic.
 */
export function exampleObservations(pack: AxisPack): {
  readonly axes: string[];
  readonly samples: readonly { readonly controls: number[]; readonly readouts: number[] }[];
} {
  const position = { index: 0, phase: "decode" as const, role: "user" as const };
  const samples = pack.axes.map((axis) => {
    const program = canonicalize({
      v: 1,
      pack: packHash(pack),
      order: [axis.id],
      locks: [],
      terms: [term({ op: "add", axis: axis.id, c: 1 })],
      metric: "euclid",
    });
    const activation = applyProgram(
      new Float64Array(axis.direction.length),
      program,
      pack,
      position,
      { meanNorm: 1 },
    ).h;
    const readouts = pack.axes.map((entry) => {
      const direction = unit(entry.direction);
      return direction === undefined ? 0 : dot(activation, direction);
    });
    return {
      controls: pack.axes.map((entry) => (entry.id === axis.id ? 1 : 0)),
      readouts,
    };
  });
  return { axes: pack.axes.map((axis) => axis.id), samples };
}

export interface ReadoutTargetRow {
  readonly axis: string;
  /** The readout the reader asked for, in activation units. */
  readonly target: number;
  /** The control the decoupler solved for, in σ. */
  readonly control: number;
  /** `M c` at that control. */
  readonly predicted: number;
}

export interface ReadoutTargetReport {
  readonly rows: readonly ReadoutTargetRow[];
  readonly controls: ReadonlyMap<string, number>;
  readonly residual: number;
  /** Largest |control| the solution needed. */
  readonly controlMagnitude: number;
  /** Small residual **and** every control inside the panel's ±2σ range. */
  readonly reachable: boolean;
  readonly text: string;
}

/**
 * Readout targets through the measured matrix: the decoupler `gimbal solve` runs,
 * with the panel's ±2σ control range as the reachability limit.
 *
 * This is only called when the reader has supplied a matrix. Without one the
 * panel keeps its exact coefficient targets; it does not invent a matrix from
 * the pack geometry, which would present a synthetic result as behavioural.
 */
export function readoutTargetReport(
  pack: AxisPack,
  matrix: ResponseMatrix,
  targets: ReadonlyMap<string, number>,
): ReadoutTargetReport {
  const target = pack.axes.map((axis) => targets.get(axis.id) ?? 0);
  const solved = solveTargets(matrix, target, { maxControl: 2 });
  const rows = pack.axes
    .map((axis, index) => ({
      axis: axis.id,
      target: target[index]!,
      control: solved.controls[index] ?? 0,
      predicted: solved.predicted[index] ?? 0,
    }))
    .filter((row) => row.target !== 0 || Math.abs(row.control) > 1e-9);
  const controls = new Map(
    pack.axes.map((axis, index) => [axis.id, solved.controls[index] ?? 0] as const),
  );
  return {
    rows,
    controls,
    residual: solved.residual,
    controlMagnitude: solved.controlMagnitude,
    reachable: solved.reachable,
    text: solved.reachable
      ? `readout target reachable · residual ${solved.residual.toFixed(3)} · max control ${solved.controlMagnitude.toFixed(2)}σ`
      : `readout target not reachable · residual ${solved.residual.toFixed(
          3,
        )} · max control ${solved.controlMagnitude.toFixed(2)}σ of 2.00σ`,
  };
}

/** One line about the loaded matrix: what it says, where it came from (naming
 * the file when there was one), and that it is not a model run. */
export function matrixLine(
  pack: AxisPack,
  matrix: ResponseMatrix,
  source: "observations" | "matrix" = "observations",
  name?: string,
): string {
  const dead =
    matrix.deadKnobs.length === 0
      ? "none"
      : matrix.deadKnobs.map((index) => pack.axes[index]?.id ?? String(index)).join(", ");
  const origin = (source === "matrix" ? "gimbal matrix report supplied" : "observations supplied")
    + (name === undefined || name === "" ? "" : ` from ${name}`);
  return `matrix M · κ ${Number.isFinite(matrix.kappa) ? matrix.kappa.toFixed(2) : "∞"} · leakage ${matrix.leakage.toFixed(
    3,
  )} · dead knobs ${dead} · ${origin}, no model was run`;
}

/**
 * Nine synthetic dose points. They are an illustration of the strip's shape,
 * not a measurement: no model was run, and the panel labels them.
 */
export function demoSweep(): DosePoint[] {
  // Over-steering is the point: realization peaks near 1σ and then falls, and
  // the points past the fluency cliff are dominated rather than on the front.
  const realization = [0.1, 0.2, 0.3, 0.45, 0.6, 0.72, 0.75, 0.7, 0.6];
  const fluency = [0.99, 0.98, 0.97, 0.95, 0.92, 0.85, 0.6, 0.3, 0.15];
  return realization.map((value, index) => ({
    strength: -2 + index * 0.5,
    realization: value,
    fluency: fluency[index]!,
  }));
}

export interface SweepStrip {
  readonly report: SweepReport;
  readonly front: readonly SweepPoint[];
  /** The coefficient the marker stands at, in σ. */
  readonly strength: number;
  readonly text: string;
}

/**
 * The sweep strip and its marker.
 *
 * `sweepReport` owns which points are on the front, where realization saturates
 * and where fluency falls off the cliff. This function only adds the marker at
 * the program's largest coefficient and states that the points are synthetic,
 * so the strip cannot be mistaken for a measured result.
 */
export function sweepStrip(
  points: readonly DosePoint[],
  strength: number,
): SweepStrip {
  const report = sweepReport(points);
  const orDash = (value: number | null): string => (value === null ? "—" : value.toFixed(2));
  return {
    report,
    front: report.front,
    strength,
    text: `front ${report.front.length} of ${report.points.length} · saturation ${orDash(
      report.saturation,
    )} · fluency cliff ${orDash(report.fluencyCliff)} · marker ${strength.toFixed(
      2,
    )}σ · synthetic points, no model was run`,
  };
}

/** One line per applied term, for the "Applied" readout. */
export function describeTerms(program: Program): string {
  if (program.terms.length === 0) return "no steering";
  return program.terms
    .map((entry) => {
      switch (entry.op) {
        case "add":
          return `${entry.axis} ${entry.c}t`;
        case "rot":
          return `rot(${entry.a}, ${entry.b}, ${entry.angleDeg}°)`;
        case "clamp":
          return `clamp(${entry.axis}, ${entry.lo}t..${entry.hi}t)`;
        default:
          return `${entry.op}(${entry.axis})`;
      }
    })
    .join("  ");
}
