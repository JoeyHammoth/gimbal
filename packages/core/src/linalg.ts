/**
 * Dense linear algebra over `Float64Array`, dependency-free and deterministic.
 *
 * Every routine here is a *law*, not a heuristic: it has a guarantee stated in
 * its doc comment and a test that checks the guarantee. Nothing here mutates its
 * inputs, so a preview (orthogonalize, decouple, solve) is a pure function of
 * its arguments and can be cancelled without consequences.
 */
import { fail } from "./errors.js";

export type Vec = Float64Array;
export type Mat = Float64Array[];

export interface Eigen {
  /** Eigenvalues, descending. */
  readonly values: number[];
  /** Eigenvectors, row `i` belongs to `values[i]`. */
  readonly vectors: Vec[];
}

export interface Svd {
  /** Singular values, descending. */
  readonly values: number[];
  /** Left singular vectors, `rows(A)` long, row `i` pairs with `values[i]`. */
  readonly u: Vec[];
  /** Right singular vectors, `cols(A)` long, row `i` pairs with `values[i]`. */
  readonly v: Vec[];
}

export function vec(values: readonly number[] | Float64Array): Vec {
  return Float64Array.from(values);
}

export function mat(rows: readonly (readonly number[])[]): Mat {
  return rows.map((row) => Float64Array.from(row));
}

export function cols(A: Mat): number {
  const first = A[0];
  return first === undefined ? 0 : first.length;
}

export function rows(A: Mat): number {
  return A.length;
}

export function zeros(n: number): Vec {
  return new Float64Array(n);
}

export function identity(n: number): Mat {
  const out: Mat = [];
  for (let i = 0; i < n; i += 1) {
    const row = new Float64Array(n);
    row[i] = 1;
    out.push(row);
  }
  return out;
}

export function dot(a: Vec, b: Vec): number {
  if (a.length !== b.length) {
    fail("GIMBAL_E_DIM", `dot: length ${a.length} vs ${b.length}`, "align or project first");
  }
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i]! * b[i]!;
  return sum;
}

export function norm(a: Vec): number {
  return Math.sqrt(dot(a, a));
}

export function normFro(A: Mat): number {
  let sum = 0;
  for (const row of A) for (const value of row) sum += value * value;
  return Math.sqrt(sum);
}

export function scale(a: Vec, k: number): Vec {
  const out = zeros(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i]! * k;
  return out;
}

export function add(a: Vec, b: Vec): Vec {
  if (a.length !== b.length) fail("GIMBAL_E_DIM", "add: length mismatch");
  const out = zeros(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i]! + b[i]!;
  return out;
}

export function sub(a: Vec, b: Vec): Vec {
  if (a.length !== b.length) fail("GIMBAL_E_DIM", "sub: length mismatch");
  const out = zeros(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i]! - b[i]!;
  return out;
}

/** Unit vector in the Euclidean metric, or `undefined` for the zero vector. */
export function unit(a: Vec): Vec | undefined {
  const n = norm(a);
  if (n === 0) return undefined;
  return scale(a, 1 / n);
}

/** Cosine similarity; `0` when either side is the zero vector. */
export function cosine(a: Vec, b: Vec): number {
  const na = norm(a);
  const nb = norm(b);
  if (na === 0 || nb === 0) return 0;
  return Math.max(-1, Math.min(1, dot(a, b) / (na * nb)));
}

export function matVec(A: Mat, x: Vec): Vec {
  const width = cols(A);
  if (x.length !== width) {
    fail("GIMBAL_E_DIM", `matVec: matrix is ${width} wide, vector is ${x.length} long`);
  }
  const out = new Float64Array(A.length);
  for (let i = 0; i < A.length; i += 1) {
    let sum = 0;
    const row = A[i]!;
    for (let j = 0; j < width; j += 1) sum += row[j]! * x[j]!;
    out[i] = sum;
  }
  return out;
}

export function transpose(A: Mat): Mat {
  const height = rows(A);
  const width = cols(A);
  const out: Mat = [];
  for (let j = 0; j < width; j += 1) {
    const row = new Float64Array(height);
    for (let i = 0; i < height; i += 1) row[i] = A[i]![j]!;
    out.push(row);
  }
  return out;
}

export function matMul(A: Mat, B: Mat): Mat {
  const width = cols(A);
  if (rows(B) !== width) {
    fail("GIMBAL_E_DIM", `matMul: ${rows(A)}x${width} times ${rows(B)}x${cols(B)}`);
  }
  const inner = cols(B);
  const out: Mat = [];
  for (let i = 0; i < rows(A); i += 1) {
    const row = new Float64Array(inner);
    const left = A[i]!;
    for (let k = 0; k < width; k += 1) {
      const factor = left[k]!;
      if (factor === 0) continue;
      const right = B[k]!;
      for (let j = 0; j < inner; j += 1) row[j]! += factor * right[j]!;
    }
    out.push(row);
  }
  return out;
}

/** Gram matrix of a set of axis vectors: `Gamma_ij = <v_i, v_j>`. */
export function gram(vectors: readonly Vec[]): Mat {
  const out: Mat = [];
  for (const a of vectors) {
    const row = new Float64Array(vectors.length);
    for (let j = 0; j < vectors.length; j += 1) row[j] = dot(a, vectors[j]!);
    out.push(row);
  }
  return out;
}

export interface EigenOptions {
  readonly maxSweeps?: number;
  readonly tolerance?: number;
}

/**
 * Symmetric eigendecomposition by cyclic Jacobi rotations.
 *
 * Guarantee: eigenvalues are real and eigenvectors orthonormal to about
 * `tolerance * ||A||_F`, which is the precision every conditioning claim in
 * Gimbal needs. Cost is `O(n^3)` per sweep with `n <= 64` in the browser and
 * `n <= 4096` offline.
 */
export function symmetricEigen(A: Mat, options: EigenOptions = {}): Eigen {
  const n = rows(A);
  if (n === 0 || cols(A) !== n) fail("GIMBAL_E_DIM", "symmetricEigen: non-square matrix");
  const maxSweeps = options.maxSweeps ?? 100;
  const tolerance = options.tolerance ?? 1e-12;

  let a = A.map((row) => Float64Array.from(row));
  let v = identity(n);
  const scale = Math.max(normFro(A), 1);

  for (let sweep = 0; sweep < maxSweeps; sweep += 1) {
    let off = 0;
    for (let p = 0; p < n; p += 1) for (let q = p + 1; q < n; q += 1) off += a[p]![q]! ** 2;
    if (Math.sqrt(off) <= tolerance * scale) break;

    for (let p = 0; p < n; p += 1) {
      for (let q = p + 1; q < n; q += 1) {
        const apq = a[p]![q]!;
        if (apq === 0) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
        const t =
          Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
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
        for (let k = 0; k < n; k += 1) {
          const vkp = v[k]![p]!;
          const vkq = v[k]![q]!;
          v[k]![p] = c * vkp - s * vkq;
          v[k]![q] = s * vkp + c * vkq;
        }
      }
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((x, y) => a[y]![y]! - a[x]![x]!);
  const values = order.map((i) => a[i]![i]!);
  const vectors = order.map((i) => {
    const column = new Float64Array(n);
    for (let k = 0; k < n; k += 1) column[k] = v[k]![i]!;
    return column;
  });
  return { values, vectors };
}

/**
 * Singular value decomposition of a rectangular matrix.
 *
 * Built from the *smaller* Gram matrix: `A^T A` when the matrix is tall,
 * `A A^T` when it is wide. Using the larger one would add null-space
 * eigenvalues of the wrong side, which surface as spurious ~1e-8 singular
 * values and make `pinv` invert noise. There are at most `min(rows, cols)`
 * singular values, always.
 */
export function svd(A: Mat, options: EigenOptions = {}): Svd {
  const height = rows(A);
  const width = cols(A);
  const tall = height >= width;
  const gram = tall ? matMul(transpose(A), A) : matMul(A, transpose(A));
  const eigen = symmetricEigen(gram, options);
  const values: number[] = [];
  const u: Vec[] = [];
  const v: Vec[] = [];
  const sigmaMax = Math.sqrt(Math.max(eigen.values[0] ?? 0, 0));
  for (let i = 0; i < eigen.values.length; i += 1) {
    const lambda = eigen.values[i]!;
    const sigma = Math.sqrt(Math.max(lambda, 0));
    if (sigma <= (options.tolerance ?? 1e-12) * Math.max(sigmaMax, 1)) continue;
    const direction = eigen.vectors[i]!;
    const other = scale(matVec(tall ? A : transpose(A), direction), 1 / sigma);
    values.push(sigma);
    // `direction` lives on the Gram side; the other vector is the image.
    u.push(tall ? other : direction);
    v.push(tall ? direction : other);
  }
  if (values.length === 0) {
    // The zero matrix: one zero singular value keeps shapes honest.
    return { values: [0], u: [zeros(height)], v: [zeros(width)] };
  }
  return { values, u, v };
}

export function singularValues(A: Mat, options: EigenOptions = {}): number[] {
  return svd(A, options).values;
}

export interface PinvOptions extends EigenOptions {
  /** Relative cutoff: singular values at or below this fraction are dropped. */
  readonly rankTolerance?: number;
}

/**
 * Moore–Penrose pseudoinverse.
 *
 * Guarantee: `A A+ A = A` and `A+ A A+ = A+` up to `rankTolerance`, including
 * for rank-deficient input — which is the case that matters, because a rank
 * deficiency in the response matrix is exactly a *dead knob*.
 */
export function pinv(A: Mat, options: PinvOptions = {}): Mat {
  const rankTolerance = options.rankTolerance ?? 1e-9;
  const decomposition = svd(A, options);
  const largest = decomposition.values[0] ?? 0;
  if (largest === 0) {
    const out: Mat = [];
    for (let i = 0; i < cols(A); i += 1) out.push(zeros(rows(A)));
    return out;
  }
  const out: Mat = [];
  for (let i = 0; i < cols(A); i += 1) out.push(zeros(rows(A)));
  for (let k = 0; k < decomposition.values.length; k += 1) {
    const sigma = decomposition.values[k]!;
    if (sigma <= rankTolerance * largest) continue;
    const left = decomposition.u[k]!;
    const right = decomposition.v[k]!;
    for (let i = 0; i < cols(A); i += 1) {
      const weight = right[i]! / sigma;
      for (let j = 0; j < rows(A); j += 1) out[i]![j]! += weight * left[j]!;
    }
  }
  return out;
}

/** Numerical rank at a relative cutoff. */
export function rank(A: Mat, rankTolerance = 1e-9, options: EigenOptions = {}): number {
  const values = singularValues(A, options);
  const largest = values[0] ?? 0;
  if (largest === 0) return 0;
  return values.filter((value) => value > rankTolerance * largest).length;
}

/**
 * Spectral condition number `sigma_max / sigma_min`.
 *
 * Guarantee: `Infinity` whenever the matrix is rank-deficient, because the
 * decomposition returns at most `min(rows, cols)` singular values and drops a
 * zero one rather than returning it as a rounding artefact. "Very large" and
 * "singular" must not look the same.
 */
export function conditionNumber(A: Mat, options: EigenOptions = {}): number {
  const values = singularValues(A, options);
  const largest = values[0] ?? 0;
  const expected = Math.min(rows(A), cols(A));
  if (largest === 0) return Number.POSITIVE_INFINITY;
  if (values.length < expected) return Number.POSITIVE_INFINITY;
  const smallest = values[values.length - 1] ?? 0;
  if (smallest === 0) return Number.POSITIVE_INFINITY;
  return largest / smallest;
}

/** Orthonormal basis of the row span, by modified Gram–Schmidt. */
export function orthonormalRows(
  input: readonly Vec[],
  tau = 1e-10,
): { basis: Vec[]; rank: number; dropped: number[] } {
  const basis: Vec[] = [];
  const dropped: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let residual: Vec = Float64Array.from(input[i]!);
    // Re-orthogonalize twice: the second pass is what makes modified
    // Gram-Schmidt stable when the input is nearly parallel (gimbal lock).
    for (let pass = 0; pass < 2; pass += 1) {
      for (const direction of basis) {
        const projection = dot(residual, direction);
        residual = sub(residual, scale(direction, projection));
      }
    }
    const length = norm(residual);
    if (length <= tau) {
      dropped.push(i);
      continue;
    }
    basis.push(scale(residual, 1 / length));
  }
  return { basis, rank: basis.length, dropped };
}

/**
 * Principal angles (degrees) between two subspaces, ascending.
 *
 * Guarantee: `0` for identical subspaces and `90` for orthogonal ones, computed
 * from the singular values of the cross-Gram matrix of orthonormal bases. This is
 * the honest stability measure: it reports a whole subspace, not one eigenvector.
 */
export function principalAnglesDeg(
  left: readonly Vec[],
  right: readonly Vec[],
  tau = 1e-10,
): number[] {
  const a = orthonormalRows(left, tau).basis;
  const b = orthonormalRows(right, tau).basis;
  if (a.length === 0 || b.length === 0) return [];
  const cross: Mat = a.map((row) => Float64Array.from(b.map((column) => dot(row, column))));
  const cosines = singularValues(cross).slice(0, Math.min(a.length, b.length));
  return cosines
    .map((cosine) => (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI)
    .sort((x, y) => x - y);
}

/** Median of a list; `0` when empty. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Population standard deviation. */
export function stdev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance = mean(values.map((value) => (value - average) ** 2));
  return Math.sqrt(variance);
}
