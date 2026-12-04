/**
 * Axes and Axis Packs: the measured objects a steering program acts on.
 *
 * An axis is a unit direction in activation space plus the calibration that
 * makes "1.0" mean the same thing on every axis: the standard deviation of
 * that axis's projection over a reference corpus. Independence is measured (Gram
 * matrix, condition number) rather than asserted by naming.
 */
import { fail } from "./errors.js";
import { dot, norm, unit, type Vec } from "./linalg.js";
import { sha256Hex } from "./sha256.js";

export interface Axis {
  /** Stable id, unique inside a pack. */
  readonly id: string;
  /** Human label, e.g. `terse`. */
  readonly label: string;
  /** Layer (or layer set) this direction was measured at. */
  readonly layer: number;
  /** Unit direction in activation space. */
  readonly direction: Vec;
  /**
   * Calibration: one standard deviation of `h -> <h, direction>` over the
   * reference corpus, in activation units. Required for σ-units to be
   * comparable; `undefined` means "uncalibrated" and blocks σ coefficients.
   */
  readonly sigma?: number;
  /** Provenance: how the direction was found. */
  readonly method?: "diffmean" | "pca" | "gev" | "sae" | "authored" | "imported";
  /** Free-form provenance for packs built elsewhere. */
  readonly source?: string;
}

export interface AxisPack {
  /** Format id; only `gimbal-1` is understood. */
  readonly format: "gimbal-1";
  readonly id: string;
  readonly model: string;
  readonly layer: number;
  readonly axes: readonly Axis[];
  /** License of the derived artifact, inherited from the base model. */
  readonly license?: string;
  /** Content address of the vectors, computed by `packHash` when absent. */
  readonly hash?: string;
}

export interface AxisReport {
  readonly id: string;
  readonly label: string;
  readonly layer: number;
  readonly calibrated: boolean;
  readonly norm: number;
}

/** Validate a pack: unique ids, unit directions, calibrated layers. */
export function validatePack(pack: AxisPack): AxisReport[] {
  if (pack.format !== "gimbal-1") {
    fail("GIMBAL_E_PACK", `unsupported pack format "${pack.format}"`, "Gimbal reads gimbal-1");
  }
  if (pack.axes.length === 0) fail("GIMBAL_E_PACK", "pack has no axes");
  const seen = new Set<string>();
  const reports: AxisReport[] = [];
  for (const axis of pack.axes) {
    if (seen.has(axis.id)) fail("GIMBAL_E_PACK", `duplicate axis id "${axis.id}"`);
    seen.add(axis.id);
    const length = norm(axis.direction);
    if (length === 0) fail("GIMBAL_E_PACK", `axis "${axis.id}" is the zero vector`);
    if (Math.abs(length - 1) > 1e-6) {
      fail(
        "GIMBAL_E_PACK",
        `axis "${axis.id}" is not a unit vector (norm ${length.toFixed(6)})`,
        "normalize with `gimbal axes normalize`",
      );
    }
    if (axis.sigma !== undefined && !(axis.sigma > 0)) {
      fail("GIMBAL_E_PACK", `axis "${axis.id}" has non-positive sigma`);
    }
    reports.push({
      id: axis.id,
      label: axis.label,
      layer: axis.layer,
      calibrated: axis.sigma !== undefined,
      norm: length,
    });
  }
  return reports;
}

/** Axes sorted by id, for canonical hashing. */
export function sortedAxes(pack: AxisPack): Axis[] {
  return [...pack.axes].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Content address of a pack's vectors.
 *
 * Guarantee: independent of axis order and of JSON key order, so two packs that
 * carry the same directions hash the same and cache hit. Calibration is part of
 * the address, because σ changes what a coefficient means.
 */
export function packHash(pack: AxisPack): string {
  const canonical = sortedAxes(pack)
    .map((axis) => {
      const values = Array.from(axis.direction, (value) => value.toFixed(9));
      const sigma = axis.sigma === undefined ? "-" : axis.sigma.toFixed(9);
      return `${axis.id}|${axis.layer}|${sigma}|${values.join(",")}`;
    })
    .join("\n");
  return sha256Hex(`gimbal-1\n${pack.model}\n${canonical}`);
}

/** Look up an axis by id, throwing a coded error when it is absent. */
export function requireAxis(pack: AxisPack, id: string): Axis {
  const axis = pack.axes.find((candidate) => candidate.id === id);
  if (axis === undefined) {
    const known = pack.axes.map((candidate) => candidate.id).join(", ");
    fail("GIMBAL_E_PACK", `unknown axis "${id}"`, `this pack has: ${known}`);
  }
  return axis;
}

/** Normalize every direction in a pack, keeping calibration untouched. */
export function normalizePack(pack: AxisPack): AxisPack {
  return {
    ...pack,
    axes: pack.axes.map((axis) => {
      const direction = unit(axis.direction);
      if (direction === undefined) fail("GIMBAL_E_PACK", `axis "${axis.id}" is zero`);
      return { ...axis, direction };
    }),
  };
}

/**
 * Estimate σ for every axis from a reference corpus.
 *
 * `activations` is one row per sample. A sample with fewer columns than the
 * direction is a dimension error, not something to silently pad.
 */
export function calibrate(
  axes: readonly Axis[],
  activations: readonly Vec[],
  options: { readonly degreesOfFreedom?: number } = {},
): Axis[] {
  const degreesOfFreedom = options.degreesOfFreedom ?? 1;
  return axes.map((axis) => {
    const projections: number[] = [];
    for (const row of activations) {
      if (row.length !== axis.direction.length) {
        fail(
          "GIMBAL_E_DIM",
          `calibrate: activation width ${row.length} vs axis width ${axis.direction.length}`,
        );
      }
      projections.push(dot(row, axis.direction));
    }
    if (projections.length < 2) {
      fail("GIMBAL_E_PACK", `calibrate: need at least 2 samples for "${axis.id}"`);
    }
    const average = projections.reduce((sum, value) => sum + value, 0) / projections.length;
    const variance =
      projections.reduce((sum, value) => sum + (value - average) ** 2, 0) /
      Math.max(projections.length - degreesOfFreedom, 1);
    const sigma = Math.sqrt(variance);
    if (!(sigma > 0)) {
      fail(
        "GIMBAL_E_PACK",
        `calibrate: axis "${axis.id}" has zero spread`,
        "the axis may be constant on this corpus; pick another layer",
      );
    }
    return { ...axis, sigma };
  });
}

/** Gram matrix statistics used by every conditioning claim. */
export interface GramReport {
  readonly ids: string[];
  /** Pairwise cosines, `cosine[i][j]`. */
  readonly cosine: number[][];
  /** Worst absolute off-diagonal cosine and where it came from. */
  readonly worst: { readonly a: string; readonly b: string; readonly cosine: number } | null;
  /** Condition number of the unit-direction Gram matrix. */
  readonly kappa: number;
  /** Smallest principal angle between any two axes, in degrees. */
  readonly minAngleDeg: number;
  readonly warning: string | null;
}

export const DEFAULT_MIN_ANGLE_DEG = 20;

/**
 * Measure geometric independence of a pack's axes.
 *
 * Guarantee: exact cosines and exact κ for the supplied directions. The warning
 * is *geometric*, and the report says so: two axes can be orthogonal and still
 * interfere behaviourally (see `response.ts`), which is the gimbal-lock gauge
 * that actually matters.
 */
export function gramReport(
  pack: AxisPack,
  options: { readonly minAngleDeg?: number } = {},
): GramReport {
  const axes = pack.axes;
  const threshold = options.minAngleDeg ?? DEFAULT_MIN_ANGLE_DEG;
  const ids = axes.map((axis) => axis.id);
  const cosine: number[][] = axes.map((left) =>
    axes.map((right) => dot(left.direction, right.direction)),
  );

  let worst: GramReport["worst"] = null;
  let minAngle = 90;
  for (let i = 0; i < axes.length; i += 1) {
    for (let j = i + 1; j < axes.length; j += 1) {
      const value = Math.abs(cosine[i]![j]!);
      const angle = (Math.acos(Math.min(1, value)) * 180) / Math.PI;
      if (angle < minAngle) minAngle = angle;
      if (worst === null || value > Math.abs(worst.cosine)) {
        worst = { a: ids[i]!, b: ids[j]!, cosine: cosine[i]![j]! };
      }
    }
  }

  const eigenvalues = eigenOfGram(cosine);
  const largest = eigenvalues.length === 0 ? 0 : Math.max(...eigenvalues);
  const smallest = eigenvalues.length === 0 ? 0 : Math.min(...eigenvalues);
  const kappa = smallest > 1e-12 ? largest / smallest : Number.POSITIVE_INFINITY;

  const warning =
    worst !== null && axes.length > 1 && (1 - Math.abs(worst.cosine) < 1e-6 || minAngle < threshold)
      ? `axes "${worst.a}" and "${worst.b}" are ${minAngle.toFixed(1)}° apart (threshold ${threshold}°); orthogonalize or drop one`
      : null;

  return { ids, cosine, worst, kappa, minAngleDeg: axes.length > 1 ? minAngle : 90, warning };
}

/** Eigenvalues of a symmetric matrix given as nested arrays (local helper). */
function eigenOfGram(matrix: readonly (readonly number[])[]): number[] {
  const n = matrix.length;
  if (n === 0) return [];
  const a = matrix.map((row) => Float64Array.from(row));
  for (let sweep = 0; sweep < 60; sweep += 1) {
    let off = 0;
    for (let p = 0; p < n; p += 1) for (let q = p + 1; q < n; q += 1) off += a[p]![q]! ** 2;
    if (off < 1e-24) break;
    for (let p = 0; p < n; p += 1) {
      for (let q = p + 1; q < n; q += 1) {
        const apq = a[p]![q]!;
        if (apq === 0) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k += 1) {
          const akp = a[k]![p]!;
          const akq = a[k]![q]!;
          a[k]![p] = c * akp - s * akq;
          a[k]![q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k += 1) {
          const apk = a[p]![k]!;
          const aqk = a[q]![k]!;
          a[p]![k] = c * apk - s * aqk;
          a[q]![k] = s * apk + c * aqk;
        }
      }
    }
  }
  return Array.from({ length: n }, (_, i) => a[i]![i]!);
}
