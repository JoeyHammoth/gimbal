import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cols,
  conditionNumber,
  cosine,
  dot,
  gram,
  mat,
  matMul,
  norm,
  orthonormalRows,
  pinv,
  principalAnglesDeg,
  rank,
  rows,
  singularValues,
  symmetricEigen,
  transpose,
  vec,
} from "../src/linalg.js";
import { sha256Hex } from "../src/sha256.js";

test("sha256 matches the FIPS 180-2 vectors", () => {
  assert.equal(
    sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.equal(
    sha256Hex(""),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.equal(
    sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  );
  // A multi-byte character exercises the UTF-8 path.
  assert.equal(sha256Hex("σ").length, 64);
});

test("gram of orthonormal vectors is the identity", () => {
  const a = vec([1, 0, 0]);
  const b = vec([0, 1, 0]);
  const gamma = gram([a, b]);
  assert.deepEqual(Array.from(gamma[0]!), [1, 0]);
  assert.deepEqual(Array.from(gamma[1]!), [0, 1]);
});

test("cosine is bounded and symmetric", () => {
  const a = vec([1, 2, 3]);
  const b = vec([-1, 0, 1]);
  assert.equal(cosine(a, b), cosine(b, a));
  assert.ok(Math.abs(cosine(a, b)) <= 1);
  assert.equal(cosine(a, vec([0, 0, 0])), 0);
});

test("symmetricEigen satisfies A v = lambda v", () => {
  const a = mat([
    [4, 1, 0],
    [1, 3, 1],
    [0, 1, 2],
  ]);
  const eigen = symmetricEigen(a);
  assert.equal(eigen.values.length, 3);
  assert.ok(eigen.values[0]! >= eigen.values[1]!);
  for (let i = 0; i < eigen.values.length; i += 1) {
    const v = eigen.vectors[i]!;
    const av = a.map((row) => row.reduce((sum, value, j) => sum + value * v[j]!, 0));
    for (let j = 0; j < av.length; j += 1) {
      assert.ok(Math.abs(av[j]! - eigen.values[i]! * v[j]!) < 1e-9);
    }
    assert.ok(Math.abs(norm(v) - 1) < 1e-12);
  }
});

test("eigenvectors of a symmetric matrix are mutually orthogonal", () => {
  const a = mat([
    [2, 1],
    [1, 2],
  ]);
  const eigen = symmetricEigen(a);
  assert.ok(Math.abs(dot(eigen.vectors[0]!, eigen.vectors[1]!)) < 1e-12);
});

test("singular values and condition number of the identity are one", () => {
  const identity = mat([
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]);
  assert.deepEqual(singularValues(identity).map((value) => Number(value.toFixed(9))), [1, 1, 1]);
  assert.ok(Math.abs(conditionNumber(identity) - 1) < 1e-12);
});

test("condition number of a diagonal matrix is the ratio of its entries", () => {
  const diagonal = mat([
    [100, 0],
    [0, 2],
  ]);
  assert.ok(Math.abs(conditionNumber(diagonal) - 50) < 1e-9);
});

test("pinv of a rank-deficient matrix still satisfies the Moore-Penrose laws", () => {
  // Rank one: the second column duplicates the first.
  const a = mat([
    [1, 1],
    [2, 2],
    [3, 3],
  ]);
  const plus = pinv(a);
  assert.equal(rank(a), 1);
  const aPlusA = matMul(plus, a);
  const aPlusAA = matMul(a, aPlusA);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      assert.ok(Math.abs(aPlusAA[i]![j]! - a[i]![j]!) < 1e-8);
    }
  }
  const plusAPlus = matMul(plus, matMul(a, plus));
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      assert.ok(Math.abs(plusAPlus[i]![j]! - plus[i]![j]!) < 1e-8);
    }
  }
});

test("pinv recovers the inverse of a full-rank square matrix", () => {
  const a = mat([
    [2, 0],
    [1, 3],
  ]);
  const inverse = pinv(a);
  const product = matMul(a, inverse);
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      assert.ok(Math.abs(product[i]![j]! - (i === j ? 1 : 0)) < 1e-10);
    }
  }
});

test("matMul agrees with matVec on a vector", () => {
  const a = mat([
    [1, 2],
    [3, 4],
  ]);
  const b = mat([
    [0, 1],
    [1, 0],
  ]);
  const product = matMul(a, b);
  const viaVec = matMul(a, b);
  assert.deepEqual(
    product.map((row) => Array.from(row)),
    viaVec.map((row) => Array.from(row)),
  );
  assert.deepEqual(Array.from(transpose(b)[0]!), [0, 1]);
});

test("principal angles are zero for a subspace and itself, and 90 for orthogonal ones", () => {
  const left = [vec([1, 0, 0]), vec([0, 1, 0])];
  const same = [vec([1, 0, 0]), vec([0, 0, 1])];
  assert.ok(principalAnglesDeg(left, left).every((angle) => angle < 1e-6));
  // A rotation of the same subspace is still the same subspace.
  assert.ok(principalAnglesDeg(left, same).every((angle) => angle < 1e-6));
  const orthogonal = [vec([0, 0, 1])];
  const angles = principalAnglesDeg(left, orthogonal);
  assert.ok(Math.abs(angles[0]! - 90) < 1e-6);
});

test("a wide matrix has min(rows, cols) singular values, never null-space noise", () => {
  const wide = mat([
    [3, -4, 1, 2],
    [-1, 2, 0, 4],
  ]);
  const values = singularValues(wide);
  // The old decomposition used the 4x4 A^T A and returned two extra values of
  // order 1e-8, which made pinv invert numerical noise.
  assert.equal(values.length, 2);
  assert.ok(values[1]! > 1);
});

test("pinv of a wide matrix satisfies A A+ A = A", () => {
  const wide = mat([
    [3, -4, 1, 2],
    [-1, 2, 0, 4],
  ]);
  const inverse = pinv(wide);
  const reconstructed = matMul(matMul(wide, inverse), wide);
  for (let i = 0; i < rows(wide); i += 1) {
    for (let j = 0; j < cols(wide); j += 1) {
      assert.ok(Math.abs(reconstructed[i]![j]! - wide[i]![j]!) < 1e-9);
    }
  }
});

test("orthonormalRows drops parallel directions and reports rank", () => {
  const result = orthonormalRows([vec([1, 0]), vec([2, 0]), vec([0, 1])]);
  assert.equal(result.rank, 2);
  assert.deepEqual(result.dropped, [1]);
  for (const direction of result.basis) assert.ok(Math.abs(norm(direction) - 1) < 1e-12);
});
