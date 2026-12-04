/**
 * Budgets: the safety rail.
 *
 * Steering at a large coefficient produces gibberish; at a large *combined*
 * coefficient it also erodes instruction-following and, per the 2026 externalities
 * study, safety margins. So every program is bounded by a norm budget, checked
 * exactly and reported honestly.
 */
import { fail } from "./errors.js";
import { dot, norm, unit, type Vec } from "./linalg.js";
import { requireAxis, type AxisPack } from "./axes.js";
import { DELTA_DIVISOR, type Program, type Term, type Tick } from "./program.js";
import { scopeMatches, type Position } from "./scope.js";

export interface BudgetOptions {
  /** Mean activation norm at the injection layer. Enables absolute caps. */
  readonly meanNorm?: number;
  /** Cap as a fraction of `meanNorm`. `1.5` is the documented conservative default. */
  readonly maxBudgetFrac?: number;
}

export interface BudgetContribution {
  readonly op: Term["op"];
  readonly axis: string;
  /** Coefficient in σ units. */
  readonly sigma: number;
  /** Contribution to the intervention norm, in activation units when known. */
  readonly amount: number;
  readonly layers: string;
}

export interface BudgetReport {
  /** Worst-case layer: the layer with the largest summed contributions. */
  readonly worstLayer: number | null;
  /** Largest summed contribution over layers, in activation units. */
  readonly worst: number;
  readonly meanNorm: number | null;
  readonly cap: number | null;
  /** `worst / cap`; `null` when the cap is unknown. */
  readonly fracUsed: number | null;
  readonly over: boolean;
  readonly contributions: readonly BudgetContribution[];
  /** Axes used without calibration: σ-units are not comparable there. */
  readonly uncalibrated: readonly string[];
}

export const DEFAULT_MAX_BUDGET_FRAC = 1.5;

/**
 * Compute the intervention norm budget of a program by the triangle inequality.
 *
 * Guarantee: `worst` is an exact *upper bound* on `||sum_i c_i sigma_i v_i||`
 * per layer, because every direction is unit length. It is conservative (it
 * ignores cancellation) and monotone (dropping a term never raises it), which is
 * what a rail needs. Clamps count as guardrails, not pushes: their movement is
 * bounded by their own range and is reported separately.
 */
export function budgetOf(
  program: Program,
  pack: AxisPack,
  options: BudgetOptions = {},
): BudgetReport {
  const meanNorm = options.meanNorm ?? null;
  const maxBudgetFrac = options.maxBudgetFrac ?? DEFAULT_MAX_BUDGET_FRAC;
  const cap = meanNorm === null ? null : meanNorm * maxBudgetFrac;

  const contributions: BudgetContribution[] = [];
  const uncalibrated = new Set<string>();
  const perLayer = new Map<number, number>();

  for (const current of program.terms) {
    // Only pushes count towards the budget. Clamps, flips and rotations are
    // norm-preserving or guardrails; counting them would overstate the risk.
    if (current.op !== "add") continue;
    const axis = requireAxis(pack, current.axis);
    if (axis.sigma === undefined) uncalibrated.add(current.axis);
    const sigma = axis.sigma ?? 1;
    const amount = (Math.abs(current.c) / DELTA_DIVISOR) * sigma;
    if (amount === 0) continue;
    contributions.push({
      op: current.op,
      axis: current.axis,
      sigma: Math.abs(current.c) / DELTA_DIVISOR,
      amount,
      layers: `${current.layers.from}..${current.layers.to}`,
    });
    const last = Math.min(current.layers.to, current.layers.from + 512);
    for (let layer = current.layers.from; layer <= last; layer += 1) {
      perLayer.set(layer, (perLayer.get(layer) ?? 0) + amount);
    }
  }

  let worstLayer: number | null = null;
  let worst = 0;
  for (const [layer, amount] of perLayer) {
    if (amount > worst) {
      worst = amount;
      worstLayer = layer;
    }
  }

  return {
    worstLayer,
    worst,
    meanNorm,
    cap,
    fracUsed: cap === null ? null : worst / cap,
    over: cap !== null && worst > cap,
    contributions,
    uncalibrated: [...uncalibrated],
  };
}

/** Throw the coded budget error when a program exceeds its cap. */
export function enforceBudget(report: BudgetReport): BudgetReport {
  if (report.over) {
    fail(
      "GIMBAL_E_BUDGET",
      `intervention norm ${report.worst.toFixed(2)} exceeds cap ${(report.cap ?? 0).toFixed(2)} (${(
        (report.fracUsed ?? 0) * 100
      ).toFixed(0)}%)`,
      "lower the coefficients, add a scope, or raise max_budget_frac deliberately",
    );
  }
  return report;
}

/**
 * Apply a projection clamp to one axis.
 *
 * Guarantee: after the call, `<h, v> / sigma` lies inside `[lo, hi]` ticks and
 * the direction of `h` is unchanged in every other component. Movement is
 * bounded by the clamp range, so a clamp is a guardrail, not a push.
 */
export function clampProjection(
  h: Vec,
  direction: Vec,
  sigma: number,
  lo: Tick,
  hi: Tick,
): { h: Vec; moved: number } {
  const unitDirection = unit(direction);
  if (unitDirection === undefined) fail("GIMBAL_E_PACK", "clamp: zero direction");
  const projection = dot(h, unitDirection);
  const lower = (lo / DELTA_DIVISOR) * sigma;
  const upper = (hi / DELTA_DIVISOR) * sigma;
  const clipped = Math.min(Math.max(projection, lower), upper);
  const delta = clipped - projection;
  const out = Float64Array.from(h);
  for (let i = 0; i < out.length; i += 1) out[i]! += delta * unitDirection[i]!;
  return { h: out, moved: Math.abs(delta) };
}

/** Check that a term's scope can ever match a position (honest lint). */
export function scopeCanMatch(term: Term, position: Position): boolean {
  return scopeMatches(term.scope, position);
}

/** Norm of `h`; used by tests for the norm-preserving laws. */
export function activationNorm(h: Vec): number {
  return norm(h);
}
