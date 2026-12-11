/**
 * The response matrix `M`: the real gauge.
 *
 * Orthogonal axes are a property of the *pack*. Whether they behave
 * independently is a property of the *model*, estimated by applying each control
 * alone and reading every axis's realization. `M` is where gimbal lock shows up:
 * two knobs that move the same readout are aligned, no matter what their cosine
 * says.
 */
import { fail } from "./errors.js";
import {
  conditionNumber,
  matVec,
  median,
  norm,
  pinv,
  singularValues,
  zeros,
  type Mat,
  type Vec,
} from "./linalg.js";

export interface Observation {
  /** Control coefficients applied, one per axis, in activation units. */
  readonly controls: readonly number[];
  /** Readouts measured for each axis, in the same order. */
  readonly readouts: readonly number[];
}

export interface ResponseMatrix {
  /** `M[i][j]`: readout `i` per unit of control `j`. */
  readonly m: Mat;
  /** Spectral condition number of `M`; `Infinity` when rank-deficient. */
  readonly kappa: number;
  /** Fraction of off-diagonal mass: behavioural interference. */
  readonly leakage: number;
  /** Axes whose diagonal is negligible relative to the strongest. */
  readonly deadKnobs: readonly number[];
  /** Readout directions no control can move. */
  readonly unreachableTargets: readonly number[];
  readonly effectiveRank: number;
}

/**
 * Least-squares estimate of `M` from observations: `M = Y X+`.
 *
 * Guarantee: recovers `M` exactly for noiseless data of full rank, and degrades
 * to the minimum-norm solution otherwise. A rank deficiency is reported as
 * dead knobs and unreachable targets rather than silently regularized away.
 */
export function estimateResponse(
  observations: readonly Observation[],
  options: { readonly rankTolerance?: number } = {},
): ResponseMatrix {
  if (observations.length === 0) {
    fail("GIMBAL_E_RESPONSE", "estimateResponse: no observations");
  }
  const axes = observations[0]!.controls.length;
  if (axes === 0) fail("GIMBAL_E_RESPONSE", "estimateResponse: no controls");
  for (const observation of observations) {
    if (observation.controls.length !== axes || observation.readouts.length !== axes) {
      fail(
        "GIMBAL_E_RESPONSE",
        "estimateResponse: every observation needs one control and one readout per axis",
      );
    }
  }

  // X: samples x axes (controls); Y: samples x axes (readouts).
  const x: Mat = [];
  const y: Mat = [];
  for (const observation of observations) {
    x.push(Float64Array.from(observation.controls));
    y.push(Float64Array.from(observation.readouts));
  }

  // Rows are `y = M x`, so `Y = X M^T` and the least-squares solution for
  // `M^T` is `X+ Y`. Transposing gives `M` in the axes' own coordinates.
  const xPinv = pinv(x, { rankTolerance: options.rankTolerance ?? 1e-9 });
  const m = multiply(transposeOf(y), transposeOf(xPinv));
  return responseFromMatrix(m);
}

/**
 * The summary a response matrix carries, given `M` itself.
 *
 * `estimateResponse` computes `M` from observations; a `gimbal matrix --json`
 * report carries `M` already. This rebuilds κ, leakage, dead knobs,
 * unreachable targets and the effective rank from the numbers instead of
 * trusting the labels a file supplies, and refuses a matrix that is not square
 * or not finite.
 */
export function responseFromMatrix(m: readonly ArrayLike<number>[]): ResponseMatrix {
  if (m.length === 0) fail("GIMBAL_E_RESPONSE", "responseFromMatrix: no axes");
  const width = m[0]!.length;
  if (width === 0) fail("GIMBAL_E_RESPONSE", "responseFromMatrix: no controls");
  if (m.length !== width) {
    fail(
      "GIMBAL_E_RESPONSE",
      `responseFromMatrix: M must be square, got ${m.length} rows and ${width} columns`,
    );
  }
  for (const row of m) {
    if (row.length !== width) {
      fail("GIMBAL_E_RESPONSE", "responseFromMatrix: every row needs one readout per axis");
    }
    for (let j = 0; j < row.length; j += 1) {
      if (!Number.isFinite(row[j]!)) {
        fail("GIMBAL_E_RESPONSE", "responseFromMatrix: M must be finite");
      }
    }
  }
  const matrix: Mat = m.map((row) => Float64Array.from(row));

  const diagonal = matrix.map((row, i) => row[i] ?? 0);
  let offDiagonal = 0;
  let diagonalMass = 0;
  for (let i = 0; i < matrix.length; i += 1) {
    for (let j = 0; j < (matrix[i]?.length ?? 0); j += 1) {
      const value = matrix[i]![j]!;
      if (i === j) diagonalMass += Math.abs(value);
      else offDiagonal += value * value;
    }
  }
  const leakage = diagonalMass === 0 ? 0 : Math.sqrt(offDiagonal) / diagonalMass;

  const strongest = Math.max(...diagonal.map(Math.abs), 0);
  const deadKnobs = diagonal
    .map((value, index) => ({ value: Math.abs(value), index }))
    .filter((entry) => strongest === 0 || entry.value < 0.1 * strongest)
    .map((entry) => entry.index);

  const values = singularValues(matrix);
  const largest = values[0] ?? 0;
  const effectiveRank =
    largest === 0 ? 0 : values.filter((value) => value > 1e-6 * largest).length;
  const kappa = conditionNumber(matrix);

  const unreachable = singularValues(transposeOf(matrix));
  const unreachableTargets =
    unreachable.length === 0 || unreachable[0] === 0
      ? []
      : unreachable
          .map((value, index) => ({ value, index }))
          .filter((entry) => entry.value < 1e-6 * unreachable[0]!)
          .map((entry) => entry.index);

  return {
    m: matrix,
    kappa,
    leakage,
    deadKnobs,
    unreachableTargets,
    effectiveRank,
  };
}

function multiply(a: Mat, b: Mat): Mat {
  const out: Mat = [];
  const inner = b.length;
  const width = b[0]?.length ?? 0;
  for (let i = 0; i < a.length; i += 1) {
    const row = new Float64Array(width);
    for (let k = 0; k < inner; k += 1) {
      const factor = a[i]![k]!;
      if (factor === 0) continue;
      const right = b[k]!;
      for (let j = 0; j < width; j += 1) row[j]! += factor * right[j]!;
    }
    out.push(row);
  }
  return out;
}

function transposeOf(m: Mat): Mat {
  const width = m[0]?.length ?? 0;
  const out: Mat = [];
  for (let j = 0; j < width; j += 1) {
    const row = new Float64Array(m.length);
    for (let i = 0; i < m.length; i += 1) row[i] = m[i]![j]!;
    out.push(row);
  }
  return out;
}

export interface SolveResult {
  /** Control coefficients, in activation units, that should hit the target. */
  readonly controls: Vec;
  /** Readouts the solved controls would produce under the estimated `M`. */
  readonly predicted: Vec;
  /** `||M c - target||`; large residuals mean the target is unreachable. */
  readonly residual: number;
  /** Largest control magnitude the solver required. */
  readonly controlMagnitude: number;
  /** The limit that was applied. */
  readonly maxControl: number;
  /**
   * Reachable *within the control limit*: a small residual **and** no control
   * outside `[-maxControl, maxControl]`. A dead knob is technically invertible
   * at a huge coefficient, which is not a usable control.
   */
  readonly reachable: boolean;
}

export const DEFAULT_MAX_CONTROL = 4;

/**
 * The decoupler: solve for controls that hit a target readout vector.
 *
 * Guarantee: minimum-norm least-squares solution, so a rank-deficient `M` yields
 * a residual instead of a wild control vector, and both the residual and the
 * control magnitude are reported. "Unreachable" means unreachable *within
 * `maxControl`*, because a near-silent axis is invertible at an absurd
 * coefficient and calling that reachable would be a lie of arithmetic.
 */
export function solveTargets(
  response: ResponseMatrix,
  target: readonly number[],
  options: { readonly tolerance?: number; readonly maxControl?: number } = {},
): SolveResult {
  const tolerance = options.tolerance ?? 1e-6;
  const maxControl = options.maxControl ?? DEFAULT_MAX_CONTROL;
  const targetVector = Float64Array.from(target);
  const pseudoinverse = pinv(response.m, { rankTolerance: 1e-9 });
  const controls = matVec(pseudoinverse, targetVector);
  const predicted = matVec(response.m, controls);
  const residual = norm(difference(predicted, targetVector));
  let controlMagnitude = 0;
  for (const value of controls) controlMagnitude = Math.max(controlMagnitude, Math.abs(value));
  return {
    controls,
    predicted,
    residual,
    controlMagnitude,
    maxControl,
    reachable: residual <= tolerance && controlMagnitude <= maxControl,
  };
}

function difference(a: Vec, b: Vec): Vec {
  const out = zeros(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i]! - b[i]!;
  return out;
}

/**
 * One closed-loop step: `c <- c + eta M+ (target - measured)`.
 *
 * Guarantee: converges for `0 < eta < 2 / sigma_max(M)^2` when `M` is accurate
 * (a gradient-descent argument); clips are applied because in practice `M` is
 * noisy and the loop must not run away.
 */
export function closedLoopStep(
  response: ResponseMatrix,
  controls: readonly number[],
  target: readonly number[],
  measured: readonly number[],
  options: { readonly eta?: number; readonly clip?: number } = {},
): { readonly controls: Vec; readonly residual: number } {
  const eta = options.eta ?? 0.5;
  const clip = options.clip ?? 1e9;
  const pseudoinverse = pinv(response.m, { rankTolerance: 1e-9 });
  const error = difference(Float64Array.from(target), Float64Array.from(measured));
  const step = matVec(pseudoinverse, error);
  const out = new Float64Array(controls.length);
  for (let i = 0; i < controls.length; i += 1) {
    const next = controls[i]! + eta * (step[i] ?? 0);
    out[i] = Math.max(-clip, Math.min(clip, next));
  }
  const residual = norm(difference(matVec(response.m, out), Float64Array.from(target)));
  return { controls: out, residual };
}

/**
 * Dose–response summary at one strength: the *shape* of the trade-off, not a
 * prediction of it. Monotone concept gain with a fluency cliff is the pattern
 * the literature reports, so the strip is what a UI should show.
 */
export interface DosePoint {
  readonly strength: number;
  readonly realization: number;
  readonly fluency: number;
}

export interface DoseResponse {
  readonly points: readonly DosePoint[];
  /** Strength at which realization stops improving, if it does. */
  readonly saturation: number | null;
  /** Strength at which fluency drops below `cliffFraction` of its start. */
  readonly fluencyCliff: number | null;
  /** Spearman-style monotonicity of realization over strength, in [-1, 1]. */
  readonly monotonicity: number;
}

export function doseResponse(
  points: readonly DosePoint[],
  options: { readonly cliffFraction?: number } = {},
): DoseResponse {
  const cliffFraction = options.cliffFraction ?? 0.5;
  const sorted = [...points].sort((a, b) => a.strength - b.strength);
  if (sorted.length < 2) {
    return {
      points: sorted,
      saturation: null,
      fluencyCliff: null,
      monotonicity: 0,
    };
  }

  let saturation: number | null = null;
  let best = Number.NEGATIVE_INFINITY;
  for (const point of sorted) {
    if (point.realization > best) {
      best = point.realization;
      saturation = point.strength;
    }
  }
  const startFluency = sorted[0]!.fluency;
  const cliff = sorted.find((point) => point.fluency < cliffFraction * startFluency);

  const ranks = (values: readonly number[]): number[] => {
    const order = values
      .map((value, index) => ({ value, index }))
      .sort((a, b) => a.value - b.value);
    const out = new Array<number>(values.length).fill(0);
    order.forEach((entry, position) => {
      out[entry.index] = position;
    });
    return out;
  };
  const rankStrength = ranks(sorted.map((point) => point.strength));
  const rankRealization = ranks(sorted.map((point) => point.realization));
  const n = sorted.length;
  const meanA = (n - 1) / 2;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i += 1) {
    numerator += (rankStrength[i]! - meanA) * (rankRealization[i]! - meanA);
    denominator += (rankStrength[i]! - meanA) ** 2;
  }

  return {
    points: sorted,
    saturation,
    fluencyCliff: cliff?.strength ?? null,
    monotonicity: denominator === 0 ? 0 : numerator / denominator,
  };
}

/** Median diagonal effect: a calibration aid for the Cockpit. */
export function matrixScale(response: ResponseMatrix): number {
  return median(response.m.map((row, i) => Math.abs(row[i] ?? 0)));
}
