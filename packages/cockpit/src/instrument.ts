/**
 * The Cockpit's instrument logic, kept free of the DOM.
 *
 * A seam for testability: the pack, the program compiled from slider values and
 * the one-line description are pure functions, so they can be checked in Node
 * without a browser. `app.ts` only touches the document.
 */
import {
  canonicalize,
  packHash,
  programLawVerifier,
  runVerifiers,
  term,
  type AxisComparison,
  type Axis,
  type AxisPack,
  type Program,
  type ProgramComparison,
  type Verifier,
  type VerifierReport,
} from "@gimbal/core";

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

  // Canonicalize drops a lock whose axis is not ordered, which would silently
  // unlock an axis the panel shows as locked. A locked axis is always ordered.
  const order = [...state.order];
  for (const id of state.locks) if (!order.includes(id)) order.push(id);
  // The clamp names an axis too, so the file's order names it as well.
  if (clampAxis !== null && !order.includes(clampAxis)) order.push(clampAxis);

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
