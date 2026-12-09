/**
 * G4 (interaction) and G5 (order) defects.
 *
 * A behaviour map `B` turns a program into readouts. The interaction defect
 * measures how far `B` is from affine on two programs:
 *
 *   δ(p, q) = ||B(p + q) - B(p) - B(q) + B(0)||
 *
 * and the order defect measures the commutator `||B(p ⊕ q) - B(q ⊕ p)||`.
 * Both are definitions, so they can be implemented and tested before any model
 * is available; what they *mean* for a model is an experiment, and nothing here
 * reports one.
 */
import { norm, zeros, type Vec } from "./linalg.js";
import { addPrograms, emptyProgram, type Program } from "./program.js";

/** A behaviour map: program in, readouts out. May be a model or the exact core. */
export type Readout = (program: Program) => readonly number[];

function difference(left: readonly number[], right: readonly number[]): Vec {
  if (left.length !== right.length) {
    throw new Error(`interaction: readout width ${left.length} vs ${right.length}`);
  }
  const out = zeros(left.length);
  for (let i = 0; i < left.length; i += 1) out[i] = left[i]! - right[i]!;
  return out;
}

/** δ(p, q): the second difference of `B` on `p` and `q`. */
export function interactionDefect(readout: Readout, p: Program, q: Program): number {
  const both = readout(addPrograms(p, q));
  const first = readout(p);
  const second = readout(q);
  const none = readout(emptyProgram(p.pack));
  const combined = zeros(both.length);
  for (let i = 0; i < both.length; i += 1) {
    combined[i] = both[i]! - first[i]! - second[i]! + none[i]!;
  }
  return norm(combined);
}

export interface InteractionReport {
  /** `matrix[i][j]` = δ(programs[i], programs[j]). */
  readonly matrix: readonly (readonly number[])[];
  readonly maxDefect: number;
  /** δ is symmetric for every pair, within floating-point tolerance. */
  readonly symmetric: boolean;
  /** δ(p, 0) = 0 and δ(0, q) = 0 for every program. */
  readonly zeroOnEmpty: boolean;
}

/**
 * The axis×axis interaction map for a list of programs.
 *
 * Guarantees checked here: δ is symmetric, and an empty program contributes no
 * interaction. These are laws of the estimator, not evidence that a model is
 * additive — a small matrix says only that the readouts are close to affine on
 * this sample.
 */
export function interactionMap(
  readout: Readout,
  programs: readonly Program[],
  options: { readonly tolerance?: number } = {},
): InteractionReport {
  const tolerance = options.tolerance ?? 1e-9;
  const matrix: number[][] = [];
  let maxDefect = 0;
  let symmetric = true;
  for (let i = 0; i < programs.length; i += 1) {
    const row: number[] = [];
    for (let j = 0; j < programs.length; j += 1) {
      const value = interactionDefect(readout, programs[i]!, programs[j]!);
      row.push(value);
      maxDefect = Math.max(maxDefect, value);
    }
    matrix.push(row);
  }
  for (let i = 0; i < matrix.length; i += 1) {
    for (let j = 0; j < matrix.length; j += 1) {
      if (Math.abs(matrix[i]![j]! - matrix[j]![i]!) > tolerance) symmetric = false;
    }
  }

  const empty = emptyProgram(programs[0]?.pack ?? "");
  let zeroOnEmpty = true;
  for (const program of programs) {
    if (interactionDefect(readout, program, empty) > tolerance) zeroOnEmpty = false;
    if (interactionDefect(readout, empty, program) > tolerance) zeroOnEmpty = false;
  }

  return { matrix, maxDefect, symmetric, zeroOnEmpty };
}

/** `||B(p ⊕ q) - B(q ⊕ p)||`: does declaration order change the readout? */
export function commutatorDefect(readout: Readout, p: Program, q: Program): number {
  const left = readout(addPrograms(p, q));
  const right = readout(addPrograms(q, p));
  return norm(difference(left, right));
}

export interface OrderReport {
  readonly maxCommutator: number;
  readonly pairs: readonly {
    readonly a: number;
    readonly b: number;
    readonly defect: number;
  }[];
}

/**
 * The order report over a list of programs.
 *
 * An exact same-site implementation must commute: `p ⊕ q` and `q ⊕ p` are the
 * same program after canonicalization, so this is a T1 law about the algebra,
 * not a behavioural claim. A measured backend's non-zero defect is G5's
 * empirical half, which needs that backend.
 */
export function orderTest(readout: Readout, programs: readonly Program[]): OrderReport {
  const pairs: { a: number; b: number; defect: number }[] = [];
  let maxCommutator = 0;
  for (let i = 0; i < programs.length; i += 1) {
    for (let j = i + 1; j < programs.length; j += 1) {
      const defect = commutatorDefect(readout, programs[i]!, programs[j]!);
      pairs.push({ a: i, b: j, defect });
      maxCommutator = Math.max(maxCommutator, defect);
    }
  }
  return { maxCommutator, pairs };
}
