# Math-library spikes S1–S8 (Phase 0, task 0.12)

**Date:** 2026-12-05 · **Host:** macOS x86_64, Python 3.11.5 (Anaconda)
**Method:** a project-local `.venv` created with `--system-site-packages` so the
existing NumPy/SciPy/Torch are reused instead of re-downloaded. The venv is
gitignored; nothing here becomes a shipped dependency.

## 1. S1 — install and smoke test

| Library | Version | Install | Smoke test | Verdict |
|---|---|---|---|---|
| SymPy | 1.11.1 (preinstalled) | ok | normal forms work (§2) | **adopt as oracle** |
| DisCoPy | 1.2.2 | ok (566 kB wheel) | toy diagram → JSON, associativity (§3) | **adopt as reference** |
| geoopt | 0.5.1 | ok | Stiefel frame, orthogonality 3e-7 (§5) | **adopt as optional** |
| escnn | 1.0.11 | **failed** | not run | **blocked** |
| lie-nn | 0.0.0 | **failed** (dependency) | not run | **blocked** |

`escnn` has no compatible wheel for this interpreter/platform. With build
isolation pip tries to build its own NumPy wheel and fails; without isolation it
fails generating metadata for `lie-learn` (`py3nj`). `lie-nn` pulls the same
sdist-only `lie-learn`. This is an environment blocker, not a judgement on the
library: S2 needs a clean Linux container with a matching Python, which is what
`docs/10` §8 asked for in the first place. Recorded as **not done**.

## 2. S3 — SymPy normal forms (M5 oracle viability)

```python
from sympy import Matrix
from sympy.matrices.normalforms import hermite_normal_form, smith_normal_form
A = Matrix([[2,3,6],[5,7,4],[1,0,1]])
hermite_normal_form(A)  # [[31, 27, 22], [0, 1, 0], [0, 0, 1]]
smith_normal_form(A)    # diag(1, 1, 31)
```

`sympy.polys.agca` imports. The Hermite/Smith functions exist in the pinned
version, so the M5 quotient-preset oracle is viable; it does not need escnn.

## 3. S4 — DisCoPy (C1 feasibility)

A toy monoidal diagram with two boxes serializes to a `to_tree()` dict of 879
bytes (JSON-able), and `(d >> f) == (f >> (g >> f))` holds. The format is
DisCoPy's own tree, not Gimbal's Control IR: C1 needs an adapter, but the
diagram side of the comparison is available.

## 4. S6 — Lean/Mathlib names

Found in the Mathlib4 docs on the check date:

| Concept | Name |
|---|---|
| Gram–Schmidt | `InnerProductSpace.gramSchmidt`, `gramSchmidt_orthogonal`, `gramSchmidt_orthonormal`, `gramSchmidtOrthonormalBasis` |
| Schur's lemma (finite-dimensional reps) | `FDRep.finrank_hom_simple_simple` |
| Orthogonality of characters | `Representation.char_orthonormal`, `FDRep.char_orthonormal` |
| Orthogonal complement of a submodule | `Submodule.orthogonal` (notation `Kᗮ`), `Submodule.mem_orthogonal`, `Submodule.isCompl_orthogonal` |

No `lean`, `lake` or `elan` on this machine, so the stub file was **not**
compiled. Names are located; the `proofs/` skeleton stays a Phase 1 artifact.

## 5. S7 — ml-matrix accuracy against NumPy

`ml-matrix@6.15.1` (MIT), float64, compared with `numpy.linalg.svd` and QR
reconstruction on κ-stress cases:

| Case | κ(A) | max relative singular-value error | QR reconstruction error |
|---|---|---|---|
| Hilbert 6×6 | 1.50e7 | 9.24e-11 | 2.22e-16 |
| Vandermonde 8×6 | 8.97e5 | 4.29e-12 | 7.76e-12 |
| Near-duplicate rows 5×4 | 2.81e8 | 2.85e-09 | 1.78e-15 |
| Random 6×4 | 4.32 | 1.85e-16 | 2.66e-15 |

Accurate enough to be a second oracle, not accurate enough to replace SymPy's
exact rational arithmetic for `pinv`. It stays reference-only; the core keeps its
own implementation (`docs/10` §7.2 runtime budget).

## 6. S8 — geoopt

Installs, but 0.5.1's API is `Stiefel()` followed by `.random(4, 2)`, not
`Stiefel(4, 2)`; the documented constructor in older examples no longer matches.
`random` returns float32, whose orthogonality error is 3e-7 — fine for a toy
frame, and a reason to set dtype explicitly in any real experiment. Viable as an
optional research extra, not a CI dependency.

## 7. S5 — license table

| Library | License | Allowlist (`docs/10` §7.2) |
|---|---|---|
| SymPy | BSD-3-Clause | allowed |
| DisCoPy | BSD-3-Clause | allowed |
| geoopt | Apache-2.0 (classifier; metadata field empty) | allowed |
| ml-matrix | MIT | allowed |
| escnn | BSD-3-Clause Clear | **needs legal read**: the "Clear" patent clause is not the plain BSD-3 in the allowlist |
| lie-nn / lie-learn | MIT | allowed |

None of these ship in a package or binary. `THIRD_PARTY_NOTICES.md` is unchanged
unless a library is vendored or shipped; when it is, this table is the input.

## 8. What this changes

- Task 0.12's output exists and is honest: three libraries adopted as oracles or
  references, two blocked by the platform, one license needing review.
- The differential check in `scripts/check-sympy.mjs` found a real defect in the
  core's SVD on wide matrices; see `oracle-disagreements.md`. That is the point
  of having an oracle, and it is why the check is kept as a reproducible script.
- No runtime dependency was added. `@gimbal-llm/core` still has zero.
