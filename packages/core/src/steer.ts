/**
 * Applying a program to an activation, at one layer.
 *
 * This is the exact half of the system: the composition of projections,
 * reflections and rotations is a pure function of `(h, program, pack)`.
 * What the model *does* afterwards is empirical and is measured elsewhere —
 * never inferred from these numbers.
 */
import { fail } from "./errors.js";
import { dot, norm, sub, unit, type Vec } from "./linalg.js";
import { requireAxis, type AxisPack } from "./axes.js";
import { clampProjection } from "./budget.js";
import { DELTA_DIVISOR, canonicalize, type Program, type Term } from "./program.js";
import { scopeMatches, type Position } from "./scope.js";

export interface SteerOptions {
  readonly meanNorm?: number;
  /** Disable guardrails deliberately; off by default for safety. */
  readonly applyClamps?: boolean;
}

export interface AppliedTerm {
  readonly op: Term["op"];
  readonly axis: string;
  /** Coefficient in σ units, as applied. */
  readonly sigma: number;
  /** Change in activation norm caused by this term. */
  readonly deltaNorm: number;
}

export interface SteerResult {
  readonly h: Vec;
  readonly applied: readonly AppliedTerm[];
  /** Axes whose clamp fired, with the movement in activation units. */
  readonly clamped: readonly { readonly axis: string; readonly moved: number }[];
  readonly layersApplied: number;
}

const OP_ORDER: Record<Term["op"], number> = {
  ablate: 0,
  add: 1,
  clamp: 2,
  flip: 3,
  rot: 4,
};

/**
 * Apply every term whose scope matches `position` and whose layer set contains
 * `layer`.
 *
 * Pass order is fixed: ablate, add, clamp, flip, rot. It is fixed because
 * order matters once a program stacks non-commuting operations (a clamp after an
 * add bounds the result; before it does not). Locks are honoured by the pack's
 * orthogonal directions, not here.
 */
export function applyProgram(
  h: Vec,
  program: Program,
  pack: AxisPack,
  position: Position,
  options: SteerOptions = {},
): SteerResult {
  const applyClamps = options.applyClamps ?? true;
  const terms = canonicalize(program).terms.filter((current) =>
    scopeMatches(current.scope, position),
  );

  const ordered = [...terms].sort((a, b) => {
    const byOp = OP_ORDER[a.op] - OP_ORDER[b.op];
    return byOp !== 0 ? byOp : axisOf(a).localeCompare(axisOf(b));
  });

  let current: Vec = Float64Array.from(h);
  const applied: AppliedTerm[] = [];
  const clamped: { axis: string; moved: number }[] = [];

  for (const term of ordered) {
    const before = norm(current);
    switch (term.op) {
      case "ablate": {
        const direction = requireAxis(pack, term.axis).direction;
        current = projectOut(current, direction);
        applied.push({
          op: term.op,
          axis: term.axis,
          sigma: 0,
          deltaNorm: norm(current) - before,
        });
        break;
      }
      case "add": {
        const axis = requireAxis(pack, term.axis);
        const sigma = axis.sigma ?? options.meanNorm ?? 1;
        const direction = unit(axis.direction);
        if (direction === undefined) fail("GIMBAL_E_PACK", `axis "${term.axis}" is zero`);
        const amount = (term.c / DELTA_DIVISOR) * sigma;
        current = addScaled(current, direction, amount);
        applied.push({
          op: term.op,
          axis: term.axis,
          sigma: term.c / DELTA_DIVISOR,
          deltaNorm: norm(current) - before,
        });
        break;
      }
      case "clamp": {
        if (!applyClamps) break;
        const axis = requireAxis(pack, term.axis);
        if (axis.sigma === undefined) {
          fail(
            "GIMBAL_E_PACK",
            `clamp on "${term.axis}" needs a calibrated sigma`,
            "calibrate the pack, or drop the clamp",
          );
        }
        const result = clampProjection(current, axis.direction, axis.sigma, term.lo, term.hi);
        if (result.moved > 1e-12) clamped.push({ axis: term.axis, moved: result.moved });
        current = result.h;
        applied.push({
          op: term.op,
          axis: term.axis,
          sigma: term.hi / DELTA_DIVISOR,
          deltaNorm: norm(current) - before,
        });
        break;
      }
      case "flip": {
        const direction = unit(requireAxis(pack, term.axis).direction);
        if (direction === undefined) fail("GIMBAL_E_PACK", `axis "${term.axis}" is zero`);
        current = addScaled(current, direction, -2 * dot(current, direction));
        applied.push({
          op: term.op,
          axis: term.axis,
          sigma: 0,
          deltaNorm: norm(current) - before,
        });
        break;
      }
      case "rot": {
        const a = unit(requireAxis(pack, term.a).direction);
        if (a === undefined) fail("GIMBAL_E_PACK", `axis "${term.a}" is zero`);
        const rawB = requireAxis(pack, term.b).direction;
        const b = unit(sub(rawB, scaled(a, dot(rawB, a))));
        if (b === undefined) {
          fail("GIMBAL_E_PACK", `rot: "${term.b}" is parallel to "${term.a}"`);
        }
        const theta = (term.angleDeg * Math.PI) / 180;
        const x = dot(current, a);
        const y = dot(current, b);
        const nextX = x * Math.cos(theta) - y * Math.sin(theta);
        const nextY = x * Math.sin(theta) + y * Math.cos(theta);
        current = addScaled(addScaled(current, a, nextX - x), b, nextY - y);
        applied.push({
          op: term.op,
          axis: `${term.a}/${term.b}`,
          sigma: 0,
          deltaNorm: norm(current) - before,
        });
        break;
      }
    }
  }

  return {
    h: current,
    applied,
    clamped,
    layersApplied: new Set(ordered.map((term) => term.layers.from)).size,
  };
}

function axisOf(term: Term): string {
  return term.op === "rot" ? `${term.a}/${term.b}` : term.axis;
}

/** `h - <h, v> v`: orthogonal projection, idempotent. */
export function projectOut(h: Vec, direction: Vec): Vec {
  const v = unit(direction);
  if (v === undefined) return Float64Array.from(h);
  return addScaled(h, v, -dot(h, v));
}

/** `h + k v`, never mutating `h`. */
export function addScaled(h: Vec, direction: Vec, k: number): Vec {
  const out = Float64Array.from(h);
  if (out.length !== direction.length) {
    fail("GIMBAL_E_DIM", `addScaled: ${out.length} vs ${direction.length}`);
  }
  for (let i = 0; i < out.length; i += 1) out[i]! += k * direction[i]!;
  return out;
}

function scaled(direction: Vec, k: number): Vec {
  const out = new Float64Array(direction.length);
  for (let i = 0; i < out.length; i += 1) out[i] = direction[i]! * k;
  return out;
}
