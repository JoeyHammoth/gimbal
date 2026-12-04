/**
 * Orthogonalization with locks: making axes independent *on purpose*.
 *
 * Geometric orthogonality is necessary but not sufficient (behavioural leakage
 * is measured in `response.ts`). What is exact here: the projection, the
 * involution, the order-dependence, and the collateral each axis pays.
 */
import { fail } from "./errors.js";
import {
  dot,
  norm,
  scale,
  sub,
  unit,
  symmetricEigen,
  type Vec,
} from "./linalg.js";
import type { Axis, AxisPack } from "./axes.js";
import { requireAxis } from "./axes.js";
import type { AxisId } from "./program.js";

export type OrthoMode = "gs" | "modified-gs" | "lowdin";

export interface OrthoOptions {
  /** Priority order. Earlier axes are untouched; later axes lose components. */
  readonly order?: readonly AxisId[];
  /** Axes treated as fixed: they are never modified. */
  readonly locks?: readonly AxisId[];
  readonly mode?: OrthoMode;
  /** Rank-deficiency threshold on residual length. */
  readonly tau?: number;
}

export interface OrthoAxisReport {
  readonly id: AxisId;
  /** Cosine between the original and the surviving direction, in [0, 1]. */
  readonly collateral: number;
  /** Fraction of the original direction that orthogonalization removed. */
  readonly removedFraction: number;
  /** True when the axis lay inside the span of the higher-priority axes. */
  readonly redundant: boolean;
  readonly locked: boolean;
}

export interface OrthoResult {
  readonly pack: AxisPack;
  readonly reports: readonly OrthoAxisReport[];
  readonly dropped: readonly AxisId[];
  readonly kappaBefore: number;
  readonly kappaAfter: number;
  readonly minAngleBeforeDeg: number;
  readonly minAngleAfterDeg: number;
  readonly warnings: readonly string[];
}

export function orthogonalize(pack: AxisPack, options: OrthoOptions = {}): OrthoResult {
  const mode = options.mode ?? "modified-gs";
  const tau = options.tau ?? 1e-6;
  const before = stats(pack.axes.map((axis) => axis.direction));

  const ordered = orderAxes(pack, options.order, options.locks);
  const locks = new Set(options.locks ?? []);
  for (const id of locks) {
    if (!pack.axes.some((axis) => axis.id === id)) {
      fail("GIMBAL_E_LOCK", `lock "${id}" is not in this pack`);
    }
  }

  const result =
    mode === "lowdin"
      ? lowdin(ordered, locks, tau)
      : gramSchmidt(ordered, locks, tau, mode);

  const after = stats(result.axes.map((axis) => axis.direction));
  const warnings: string[] = [];
  if (after.kappa > 10) {
    warnings.push(`condition number is ${after.kappa.toFixed(1)} after orthogonalization`);
  }
  if (after.minAngleDeg < 20 && result.axes.length > 1) {
    warnings.push(`closest pair is ${after.minAngleDeg.toFixed(1)}° apart after orthogonalization`);
  }

  return {
    pack: { ...pack, axes: result.axes },
    reports: result.reports,
    dropped: result.dropped,
    kappaBefore: before.kappa,
    kappaAfter: after.kappa,
    minAngleBeforeDeg: before.minAngleDeg,
    minAngleAfterDeg: after.minAngleDeg,
    warnings,
  };
}

function orderAxes(
  pack: AxisPack,
  order: readonly AxisId[] | undefined,
  locks: readonly AxisId[] | undefined,
): Axis[] {
  const priority: Axis[] = [];
  const seen = new Set<AxisId>();
  const push = (id: AxisId): void => {
    if (seen.has(id)) return;
    priority.push(requireAxis(pack, id));
    seen.add(id);
  };
  for (const id of order ?? []) push(id);
  for (const id of locks ?? []) push(id);
  for (const axis of [...pack.axes].sort((a, b) => a.id.localeCompare(b.id))) push(axis.id);
  return priority;
}

function gramSchmidt(
  ordered: readonly Axis[],
  locks: ReadonlySet<AxisId>,
  tau: number,
  mode: OrthoMode,
): { axes: Axis[]; reports: OrthoAxisReport[]; dropped: AxisId[] } {
  const basis: Vec[] = [];
  const axes: Axis[] = [];
  const reports: OrthoAxisReport[] = [];
  const dropped: AxisId[] = [];

  for (const axis of ordered) {
    const original = unit(axis.direction);
    if (original === undefined) fail("GIMBAL_E_PACK", `axis "${axis.id}" is zero`);

    if (locks.has(axis.id)) {
      basis.push(original);
      axes.push({ ...axis, direction: original });
      reports.push({ id: axis.id, collateral: 1, removedFraction: 0, redundant: false, locked: true });
      continue;
    }

    let residual = original;
    const passes = mode === "modified-gs" ? 2 : 1;
    for (let pass = 0; pass < passes; pass += 1) {
      for (const direction of basis) {
        residual = sub(residual, scale(direction, dot(residual, direction)));
      }
    }

    const length = norm(residual);
    if (length < tau) {
      dropped.push(axis.id);
      reports.push({
        id: axis.id,
        collateral: 0,
        removedFraction: 1,
        redundant: true,
        locked: false,
      });
      continue;
    }

    const direction = scale(residual, 1 / length);
    basis.push(direction);
    const collateral = Math.min(1, Math.abs(dot(original, direction)));
    axes.push({ ...axis, direction });
    reports.push({
      id: axis.id,
      collateral,
      removedFraction: 1 - collateral,
      redundant: false,
      locked: false,
    });
  }

  return { axes, reports, dropped };
}

/**
 * Löwdin symmetric orthogonalization: the closest orthonormal set in Frobenius
 * norm, independent of axis order. Locks are still honoured: the unlocked axes
 * are first projected into the complement of the locked span.
 */
function lowdin(
  ordered: readonly Axis[],
  locks: ReadonlySet<AxisId>,
  tau: number,
): { axes: Axis[]; reports: OrthoAxisReport[]; dropped: AxisId[] } {
  const lockedAxes = ordered.filter((axis) => locks.has(axis.id));
  const freeAxes = ordered.filter((axis) => !locks.has(axis.id));

  // Stable orthonormal basis for the locked span (locked peaks may be parallel).
  const lockedBasis: Vec[] = [];
  for (const axis of lockedAxes) {
    let residual = unit(axis.direction)!;
    for (let pass = 0; pass < 2; pass += 1) {
      for (const direction of lockedBasis) {
        residual = sub(residual, scale(direction, dot(residual, direction)));
      }
    }
    if (norm(residual) > tau) lockedBasis.push(unit(residual)!);
  }

  const projected: Vec[] = [];
  const kept: Axis[] = [];
  const dropped: AxisId[] = [];
  for (const axis of freeAxes) {
    let residual = unit(axis.direction)!;
    for (const direction of lockedBasis) {
      residual = sub(residual, scale(direction, dot(residual, direction)));
    }
    if (norm(residual) < tau) {
      dropped.push(axis.id);
      continue;
    }
    projected.push(residual);
    kept.push(axis);
  }

  const width = projected[0]?.length ?? 0;
  const count = projected.length;

  // Gram matrix of the free axes, `count x count`: `G_ij = <p_i, p_j>`.
  const overlap: Vec[] = projected.map(() => new Float64Array(count));
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) overlap[i]![j] = dot(projected[i]!, projected[j]!);
  }
  const eigen = symmetricEigen(overlap);

  // G^{-1/2} = V Lambda^{-1/2} V^T, symmetric in `count x count`.
  const inverseRoot: Vec[] = projected.map(() => new Float64Array(count));
  for (let k = 0; k < eigen.values.length; k += 1) {
    const lambda = eigen.values[k]!;
    if (lambda <= tau) continue;
    const weight = 1 / Math.sqrt(lambda);
    const eigenvector = eigen.vectors[k]!;
    for (let i = 0; i < count; i += 1) {
      const factor = eigenvector[i]! * weight;
      for (let j = 0; j < count; j += 1) {
        inverseRoot[i]![j]! += factor * eigenvector[j]!;
      }
    }
  }

  const axes: Axis[] = [];
  const reports: OrthoAxisReport[] = [];
  for (const axis of lockedAxes) {
    axes.push({ ...axis, direction: unit(axis.direction)! });
    reports.push({ id: axis.id, collateral: 1, removedFraction: 0, redundant: false, locked: true });
  }
  for (let i = 0; i < kept.length; i += 1) {
    const axis = kept[i]!;
    const original = unit(axis.direction)!;
    // q_i = sum_j G^{-1/2}_{j i} p_j
    const direction = new Float64Array(width);
    for (let j = 0; j < count; j += 1) {
      const weight = inverseRoot[j]![i]!;
      if (weight === 0) continue;
      const source = projected[j]!;
      for (let k = 0; k < width; k += 1) direction[k]! += weight * source[k]!;
    }
    const normalized = unit(direction);
    if (normalized === undefined) {
      dropped.push(axis.id);
      continue;
    }
    const collateral = Math.min(1, Math.abs(dot(original, normalized)));
    axes.push({ ...axis, direction: normalized });
    reports.push({
      id: axis.id,
      collateral,
      removedFraction: 1 - collateral,
      redundant: false,
      locked: false,
    });
  }

  return { axes, reports, dropped };
}

function stats(directions: readonly Vec[]): { kappa: number; minAngleDeg: number } {
  if (directions.length === 0) return { kappa: Number.POSITIVE_INFINITY, minAngleDeg: 0 };
  const gram: number[][] = directions.map((left) =>
    directions.map((right) => dot(left, right)),
  );
  const eigen = symmetricEigen(gram.map((row) => Float64Array.from(row))).values;
  const largest = Math.max(...eigen);
  const smallest = Math.min(...eigen);
  const kappa = smallest > 1e-12 ? largest / smallest : Number.POSITIVE_INFINITY;
  let minAngle = 90;
  for (let i = 0; i < directions.length; i += 1) {
    for (let j = i + 1; j < directions.length; j += 1) {
      const cosine = Math.min(1, Math.abs(dot(directions[i]!, directions[j]!)));
      const angle = (Math.acos(cosine) * 180) / Math.PI;
      if (angle < minAngle) minAngle = angle;
    }
  }
  return { kappa, minAngleDeg: minAngle };
}
