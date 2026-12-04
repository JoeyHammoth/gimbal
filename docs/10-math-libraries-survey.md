# 10 — Mathematical Software Survey and Integration Strategy

**Side:** Product (with research hooks) · Research pass on 4 Dec 2026 over documentation, package pages and papers. Maintenance status, versions and **licenses are not verified** unless stated; every "(verify)" is a Phase-0 spike task (§8). Feature IDs (G/R/M/C) refer to [09](09-lawful-steering-specification.md).

## 1. Headline findings

1. **Mature libraries exist for the abstract structures — in Python, Julia, Lean and GAP/Sage. Almost nothing mature exists in TypeScript.** TypeScript has good matrix numerics (ml-matrix) and a small fp-ts-style math package with abelian-group/module typeclasses (matrix-ts), but no monoidal-category, string-diagram, representation or lattice-of-subspaces library that I found.
2. **Therefore the strategy is "own a small, pure TypeScript *lawful core*, and keep mature tools as oracles."** The browser/CLI runtime carries only the minimal structures Gimbal ships (ℤ-lattice programs, scope Boolean ring, quotient/HNF, diagram normalizer, lens checks). Python/Julia/Lean/GAP/Sage are used **offline** (axis lab, research) and as **differential-testing oracles in CI** — never as required runtime dependencies of the Cockpit.
3. **GPL systems (GAP, Sage, Macaulay2, Singular) are oracle-only, in separate processes/containers, never bundled or linked** into distributed artifacts (verify each license text before first release).
4. **Lean 4 / Mathlib is the best home for proofs of the abstract theorems** (Schur's lemma, character orthogonality, Maschke, Gram–Schmidt, monoidal/rigid categories of representations). Gimbal can cite or reuse these rather than re-prove them; Bend remains the home for proofs about Gimbal's own discrete data structures.
5. **Prior art for subspace-lattice steering exists** (conceptor-based Boolean AND/OR/NOT on concept subspaces), which strengthens card M6 and gives a baseline to beat or reuse.

## 2. Group theory and representation theory

| Library | Lang | Provides (as documented) | Role in Gimbal | Used by | Notes / risks |
|---|---|---|---|---|---|
| **escnn** (`escnn.group`) | Python/PyTorch | Groups and representations; direct sum (`+`), tensor product, restriction, induction; factory functions for groups; subpackages for kernels, gspaces, nn | **Adopt (lab, optional extra):** build irreps/characters for finite and compact groups; use `group` subpackage only (not the equivariant CNN layers) | R1, R5, R2 | PyTorch dependency; image/geometric focus; check maintenance and Python-version support (verify) |
| **lie-nn** | Python | Irreps of reductive Lie groups and finite groups: labelling, dimensions, explicit generators, direct sums, **Clebsch–Gordan** tensor-product decompositions, symmetric powers; tabulated irreps incl. $\mathbb{Z}_2$, SU(2), SO(3), O(3) | **Reference / optional:** cross-check irreps and CG coefficients | R5 | Aimed at equivariant polynomials; limited finite-group coverage in tabulated list (verify) |
| **e3nn** | Python/PyTorch | O(3) irreps and equivariant networks | **Not needed** (3D geometry) | — | Mentioned for completeness; TAGTorch (2026) wraps e3nn and escnn behind common symmetry protocols |
| **lie_learn** (and forks) | Python | SO(3)/S² computations | **Not needed** | — | Fork attestation shows modern packaging; irrelevant to LLM activations |
| **PySymmetry** | Sage/Python | Character-based projection operators, symmetry-adapted bases, block-diagonalization of $G$-equivariant linear operators | **Reference implementation** for R2/R5 (character projectors) | R2, R5 | Requires Sage; paper-grade (verify code availability/license) |
| **GAP** | GAP (CLI) | Computational group theory: presentations, conjugacy classes, character tables | **Oracle (container, CI-optional)** | R4, R5 | GPL; separate process only (verify license) |
| **SageMath** | Python/many | Wraps GAP, Singular, etc. | **Oracle** (heavy) | R4, R5, M5 | Very large install; run in a pinned container, nightly only |
| **SymPy `combinatorics`** | Python | Permutation groups, finitely presented groups, polycyclic groups | **Adopt (lab + tests):** presentations and relator words for R4; small-group sanity | R4 | Pure Python, easy to install; limited scale |
| **SciPy** | Python | `linalg.hadamard`, `orthogonal_procrustes`, `null_space`, `orth`, SVD/QR | **Adopt (core numerics)** | R1, G8, M6 | Standard dependency |
| **Mathlib** (`RepresentationTheory.Character`, `FDRep`) | Lean 4 | `FDRep k G` (finite-dim reps) is a $k$-linear monoidal category (rigid for groups); **Schur's lemma** (`finrank_hom_simple_simple`); characters; **`char_orthonormal`** (orthogonality of irreducible characters for finite groups over algebraically closed fields with char ∤ |G|); Maschke via semisimplicity of the monoid algebra | **Cite/reuse for proofs** (R3 abstract theorem, R5 orthogonality) | R3, R5 | Statements over ℂ/algebraically closed fields; Gimbal's real-valued, estimated reps need a separate argument (stated in 09) |

**Gap:** no library offers a *"validity test of an estimated representation"* (R4 defect, R5 multiplicity-integrality). We build these on SciPy + SymPy presentations and validate them on synthetic known-ρ recovery.

## 3. Module theory

| Library | Lang | Provides | Role | Used by | Notes |
|---|---|---|---|---|---|
| **SymPy `polys.agca`** | Python | Free modules, submodules, quotient modules, subquotients; module homomorphisms; kernels/images (partly implemented); syzygies; over **polynomial rings and quotients** (Gröbner-based); ideals | **Adopt as oracle/lab:** finite Boolean-ring checks (Boolean ring as quotient $\mathbb{F}_2[x_1..x_n]/(x_i^2-x_i)$) | M2 (finite checks) | Covers polynomial rings only; docs note limited feature set; kernel not implemented for some classes (verify) |
| **SymPy normal forms** | Python | Smith/Hermite normal form routines for integer matrices (availability and exact names to verify) | **Adopt as oracle** for HNF/Smith | M1, M5 | Verify in the pinned SymPy version |
| **Macaulay2 / Singular** | CLI | Full commutative algebra systems | **Oracle (optional)** | M5 | GPL; heavy; probably unnecessary |
| **SageMath** | — | Rings/modules over ℤ and fields with HNF/SNF via libraries (FLINT, Singular, PARI) | **Oracle** | M5 | Container only |
| **matrix-ts** (`@jacob-alford/matrix-ts`) | TypeScript (fp-ts peer dep) | Typeclasses `AbelianGroup`, `CommutativeRing`, `LeftModule`, `RightModule`, `Bimodule`; rational/integer/complex/quaternion types; QR; polynomial and automorphism types | **Reference only** (design inspiration); evaluate for adoption of typeclass vocabulary | G3, M1 | Niche; peer-depends on fp-ts 2.x, which is being folded into the Effect ecosystem (verify status); adopting it would couple Gimbal's core to fp-ts |
| **Mathlib** (`Module`, `Submodule`, `Submodule.orthogonal`) | Lean 4 | Modules, submodule lattice, orthogonal complements, gram-Schmidt in inner-product spaces (names to verify) | **Cite/reuse for proofs** | M6, LA7 | Real-valued proofs; not float implementations |

**Gap:** no TypeScript library for modules over rings of *interval-set idempotents* (M2). We write it (small, pure, Bend-mirrored).

## 4. Category theory

| Library | Lang | Provides | Role | Used by | Notes |
|---|---|---|---|---|---|
| **DisCoPy** | Python | String diagrams, (symmetric, rigid, traced…) monoidal categories, **functor application** evaluating diagrams into Python functions / NumPy tensors; hypergraph categories; serialization for interop; refactored in v1.0 | **Adopt as oracle + prototyping:** normalize/evaluate exported Gimbal diagrams and compare with the TS normalizer; use for diagram-semantics experiments | C1, C2 | Origin in NLP/quantum; check license and release cadence (verify). Provides the closest fit to "backends as functors" |
| **Catlab.jl / AlgebraicJulia** | Julia | Computational category theory, wiring diagrams, generalized algebraic theories, GraphML serialization; "experimental" | **Reference only** (heavier toolchain) | C1, C2 | A Julia dependency in a TS/Python project adds friction; useful for research cross-checks |
| **Mathlib** (`CategoryTheory`) | Lean 4 | Monoidal categories, functors, rigid categories (e.g. `FDRep`), `Simple` objects | **Cite/reuse for proofs** | C1, C2, R3 | Foundations for coherence statements |
| **fp-ts / Effect** | TypeScript | Functional typeclasses (Functor, Monad, Monoid), not categorical diagrams | **Not adopted into core** (keep zero-dep core); revisit for application-layer code | — | Avoids coupling to a moving ecosystem |
| *(TypeScript monoidal categories / string diagrams)* | — | *None found in this pass* | **Build minimal in TS** (typed interfaces, interchange normalizer) | C1 | Differential-test against DisCoPy |

## 5. Manifolds and constrained optimization (for research variants)

| Library | Lang | Provides | Role | Notes |
|---|---|---|---|---|
| **geoopt** | Python/PyTorch | Manifold-aware tensors/parameters, Riemannian SGD/Adam; **Stiefel**, Sphere, Birkhoff polytope, SPD, product manifolds; README prefers installing from GitHub for current features | **Optional research extra:** reproduce Stiefel-frame methods (StiCAS-style) | PyPI release may lag master (verify) |
| **GeoTorch** | Python/PyTorch | Constraints as parametrizations (`orthogonal`, `sphere`, `grassmannian`, `lowrank`, `sln`) using `torch.nn.utils.parametrize`; supports Stiefel/Grassmannian/SO(n) | **Optional research extra** | Lightweight route to orthonormal learned frames |
| **Pymanopt** | Python | Riemannian solvers with autodiff | **Optional** | Not aimed at large-scale stochastic training |
| **Geomstats** | Python | Riemannian geometry and statistics on manifolds with scikit-learn-style API | **Reference / optional** (Grassmann/Stiefel statistics, principal angles) | Heavy |

These support **research** (learned orthogonal frames, comparisons against baselines), not the shipped runtime.

## 6. Numerics and intervention tooling

| Library | Lang | Role |
|---|---|---|
| **NumPy / SciPy / PyTorch** | Python | Core of `gimbal_lab` (SVD, eigh, QR, Procrustes, Hadamard, null_space, orth) |
| **ml-matrix** | TypeScript | **Adopt (core/browser):** QR, LU, Cholesky, eigenvalue decomposition, SVD-based pseudo-inverse and least squares; maintained by Zakodium (verify cadence) |
| **mathjs** | TypeScript | Optional (expression parsing, units); not needed for core |
| **matrix-ts** | TypeScript | Reference only (see §3) |
| **nalgebra / ndarray** | Rust | Phase-4 option for WASM numerics |
| **HF `transformers` + raw PyTorch hooks** | Python | **Default capture/intervention layer** in `gimbal_lab` (minimal dependency surface, exact HF behaviour) |
| **nnsight / nnterp** | Python | Optional alternative; nnterp standardizes module names across 50+ variants on top of nnsight and includes steering helpers (verify current coverage); useful because HF changes (e.g. layers returning tensors vs tuples after a 4.54 release) have caused silent interpretability bugs |
| **pyvene** | Python | Optional: declarative intervention configs, serializable; compare with our `Program` format |
| **TransformerLens** | Python | Optional: unified hooks via re-implemented architectures (numerical mismatch risk noted in the nnterp paper) |
| **EasySteer / vllm-steering / Saklas / AISteer360** | Python | Serving and toolkit baselines (see [01](01-research-synthesis.md#3-hosted-steering-landscape-the-api-question)) |

**Prior art for card M6:** *Conceptors for Semantic Steering* (arXiv:2605.04980) represents concepts as soft projection matrices with principled Boolean operations — AND as subspace intersection, OR via De Morgan, NOT as complement — and reports that AND works best when subspaces share structure, while AND-NOT remains effective under low overlap. Gimbal's M6 adds the *commutator condition* as a computed applicability test.

## 7. Integration strategy

```mermaid
flowchart TB
  subgraph RUNTIME["Runtime (ships to users)"]
    CORE["gimbal-core (TS)<br/>lawful core: lattice, scopes, HNF, diagrams, lens checks"]
    NUM["ml-matrix<br/>small dense linear algebra"]
    CORE --> NUM
  end
  subgraph OFFLINE["Offline lab (optional extras)"]
    LAB["gimbal_lab (Python)<br/>SciPy / PyTorch / transformers"]
    ESCNN["escnn.group<br/>irreps, characters"]
    SYMPYG["sympy.combinatorics<br/>presentations"]
    MANI["geoopt / geotorch<br/>Stiefel, Grassmann"]
    LAB --> ESCNN
    LAB --> SYMPYG
    LAB --> MANI
  end
  subgraph ORACLES["Differential-testing oracles (CI, separate processes)"]
    SYMPY["SymPy<br/>normal forms, agca"]
    DISCO["DisCoPy<br/>diagram normal forms, functors"]
    GAP["GAP / Sage (GPL)<br/>character tables, HNF/SNF"]
  end
  subgraph PROOFS["Proof layer"]
    BEND["Bend 2 laws<br/>own discrete structures"]
    LEAN["Lean 4 + Mathlib<br/>Schur, characters, Gram-Schmidt, lattices"]
  end
  CORE -. "exported JSON cases" .-> SYMPY
  CORE -. "exported diagrams" .-> DISCO
  LAB -. "fitted reps / presentations" .-> GAP
  CORE == "mirror tests (same statement)" ==> BEND
  LAB == "cite / reuse theorems" ==> LEAN
```

### 7.1 Differential-testing matrix (CI)

| Gimbal component (TS unless noted) | Oracle | Test |
|---|---|---|
| Tick arithmetic / canonical form (G3, M1) | SymPy integers | random programs: sums, inverses, serialization equality |
| HNF / quotient membership (M5) | SymPy normal forms / Sage | random integer matrices: same lattice, same canonical reduction |
| Scope algebra (M2) | SymPy Boolean quotient ring (finite case) + interval-tree reference | random interval sets: ring laws, restriction/Peirce split |
| Diagram normalizer (C1) | DisCoPy | random diagrams over a fixed signature: equal normal forms ⇔ equal DisCoPy evaluations |
| Gram–Schmidt / Householder / Löwdin (LA7) | NumPy/SciPy QR + Löwdin via `eigh` | $Q^\top Q=I$, span equality, order-dependence checks |
| Walsh–Hadamard / Parseval (R1) | `scipy.linalg.hadamard` | transform equality; Parseval to tolerance |
| Procrustes (G8) | `scipy.linalg.orthogonal_procrustes` | same $R$ on synthetic $B=QA$ |
| Representation defect/multiplicity (R4/R5) | GAP/escnn character tables on small groups ($\mathbb{Z}_2^k$, $S_3$) | injected known $\rho$ recovers defect≈0, integer multiplicities |
| Lens checker (C3) | closed-form reference server (NumPy) | seeded-bug suite recall ≥95% |

### 7.2 Adoption rules
1. **Runtime dependency budget:** `gimbal-core` ≤ 3 direct runtime dependencies (zod, yaml, ml-matrix); anything else needs an ADR.
2. **License allowlist for shipped code:** Apache-2.0, MIT, BSD-2/3, ISC, MPL-2.0 (file-level); **deny GPL/AGPL** in shipped artifacts; GPL tools only as external processes (CI/containers), documented in `THIRD_PARTY_NOTICES`.
3. **Adoption checklist per library:** license; last release and issue activity; Python/Node version support; size and install friction (GPU? Sage?); security posture (publishing provenance, maintainers); API stability; test oracle suitability. A library failing two or more criteria is reference-only.
4. **Pin and isolate:** optional extras (`pip install gimbal-lab[reps]`, `[manifold]`, `[oracle]`); heavy oracles in a nightly container job.
5. **Never trust an oracle blindly:** disagreements are triaged (our bug, their bug, different convention) and recorded in `research/notes/oracle-disagreements.md`.

## 8. Phase-0/1 spike tasks (verification of this survey)

| # | Spike | Output |
|---|---|---|
| S1 | Install escnn, lie-nn, SymPy, DisCoPy in a clean container (Python 3.11–3.13); run smoke tests; record versions, install friction | compatibility table |
| S2 | Reproduce $\mathbb{Z}_2^3$ and $S_3$ character tables with `escnn.group` and GAP; compare | R5 oracle baseline |
| S3 | Check SymPy for Hermite/Smith normal form functions and `agca` kernel support in the pinned version | M5 oracle viability |
| S4 | Export a toy Gimbal diagram to JSON; normalize in DisCoPy; compare against a TS prototype | C1 feasibility |
| S5 | Verify licenses of all adopted/optional libraries; fill `THIRD_PARTY_NOTICES` | license table |
| S6 | Lean/Mathlib: locate current names for Gram–Schmidt, Schur's lemma, `char_orthonormal`, submodule orthogonal complements; compile a stub file | `proofs/` skeleton |
| S7 | ml-matrix accuracy test: κ-stress cases for QR/SVD in float64 vs NumPy | numerics report |
| S8 | geoopt/GeoTorch install and a Stiefel-frame toy reproduction | research extra viability |

## 9. Where to look next
- **Julia/AlgebraicJulia** for research prototypes of diagrammatic semantics, if Python proves limiting.
- **Rust + WASM** for a numerics core if browser-side $k>64$ matrices become common.
- **Lean `Mathlib` contributions**: upstream any general lemma we prove that is missing (e.g. for orthomodular lattice facts used in M6).
