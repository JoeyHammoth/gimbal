# 09 — Lawful Steering: Definition and Formal Feature Specifications

**Side:** Both · **Supersedes** the informal group / representation / module / category sections of [02](02-mathematical-foundations.md) wherever they differ. 02 remains the overview and the linear-algebra layer (LA1–LA14); this document is the **binding contract** between each abstract structure and each concrete developer feature.

## 1. The term: **Lawful Steering**

**Why a new term.** "Orthogonal steering" described one tool (orthogonalization) and implied the whole idea was geometry. What Gimbal proposes is different in kind: steering whose operations live in explicit algebraic structures (groups, modules, monoidal categories, lenses), whose backends are structure-preserving maps, and whose every guarantee is a **law** with a named witness. The word comes from the functional-programming sense of a *lawful instance* (an implementation that satisfies the equations its interface promises), and it deliberately echoes Bend 2's `law` keyword and the group, lens, functor and Boolean-ring "laws" used below.

Candidates considered:

| Candidate | Verdict |
|---|---|
| *Algebraic steering* | Too generic; the literature already calls simple vector addition an "algebraic operation" (e.g. in activation-steering control papers) |
| *Structured / compositional steering* | Vague; "compositional steering" is already used for multi-vector composition (StiCAS etc.) |
| *Equivariant steering* | Has a narrower technical meaning (symmetry-respecting maps) that only covers part of the design |
| *Covariant / gauge steering* | Evocative but physics-laden and easy to misread |
| **Lawful Steering** | Covers all structures, implies testability, memorable. A one-pass search found no prior use as a named technique (not a trademark or exhaustive check) |

**Product phrasing:** *Gimbal — lawful steering for language models.* Tagline: *Steer by laws, not by vibes.* Keep "orthogonalization" as one named feature (LA7), not the product's identity.

## 2. Definition

A steering system is **lawful** to the extent that all three hold:

1. **Signature.** Steering programs are elements of an explicit typed algebraic structure Σ = (sorts, operations, equations). Example: finitely supported ℤ-valued coefficient functions form an abelian group; scopes form a Boolean ring; wiring diagrams form a symmetric monoidal category.
2. **Semantics are structure-preserving.** Each backend (activation, prompt, decode, verify) is a map from programs to a semantic domain. Where the map is *claimed* to preserve structure (homomorphism, functor, lens), the claim is a law.
3. **Every law has a witness and a defect.** The witness is one of: a **proof** (Bend/Lean), a **property test**, or a **runtime monitor**. When a law only holds approximately (model behaviour), Gimbal computes its **defect** (a number measuring violation) and reports it with an evidence level.

### 2.1 Three tiers of law

| Tier | Holds | Witness | Examples | Failure means |
|---|---|---|---|---|
| **T1 Exact** | by construction, on program data | proof or exhaustive/property test | group axioms for presets; Boolean-ring laws for scopes; canonical form idempotent; Householder involution | bug in Gimbal |
| **T2 Conformance** | at the injection site of a correct server | runtime/CI test against live endpoint | lens laws (get∘put); norm cap enforced; layer/hook correctness | bug in the **server** or adapter |
| **T3 Empirical** | approximately, in model behaviour | experiment with defect + CI | additivity of effects; commutation across layers; functoriality of the prompt backend; representation validity of code symmetries | the model does **not** respect the structure here (a finding, not a bug) |

The UI shows tier and defect for every law-backed feature; a feature whose T3 defect is large is displayed as *advisory* instead of *guaranteed*.

### 2.2 Defect taxonomy

| Defect | Definition | Used by |
|---|---|---|
| Homomorphism defect δ | $\lVert B(p\cdot q)-B(p)-B(q)+B(0)\rVert$ for behaviour map $B$ | G4, C2 |
| Commutator defect | $\lVert B(pq)-B(qp)\rVert$ | G5, C1 |
| Lens defect | $\lvert \mathrm{get}(\mathrm{put}(c,h))-\mathrm{get}(h)-c\rvert$ (σ-units) | C3 |
| Relation defect | $\lVert w(\hat\rho)-I\rVert_F$ for each relation $w$ of a group presentation | R4 |
| Multiplicity defect | distance of fitted multiplicities from non-negative integers | R5 |
| Port transitivity defect | $\lVert R_{BC}R_{AB}-R_{AC}\rVert_F$ | C6 |
| Naturality (backend-agreement) defect | $\lVert B_{\text{act}}(p)-B_{\text{prompt}}(p)\rVert$ | C2 |
| Subspace commutator | $\lVert P_UP_W-P_WP_U\rVert_F$ | M6 |

## 3. Specification card template

Every abstraction-dependent feature below states, in this order:

1. **Object** — the precise mathematical structure (carrier, operations, axioms).
2. **Instantiation** — what the carrier elements are *in Gimbal*.
3. **Laws** — numbered, with tier (T1/T2/T3).
4. **Witness** — how each law is checked (proof / property test / monitor) and tolerance.
5. **Use case** — a concrete developer scenario, with the exact operation the developer performs.
6. **Necessity** — what is lost without the structure (honest: some are *organizing only*).
7. **Library** — what to reuse (see [10](10-math-libraries-survey.md)).
8. **Falsifier** — the observation that would show the feature is wrong or useless; linked RQ.

**Necessity grades:** **N3** the structure supplies a guarantee or algorithm that ad hoc code would not; **N2** the structure gives a cleaner generalization but the base case is classical (e.g. ANOVA); **N1** organizing vocabulary only.

---

## 4. Group-theoretic features

### G1 — Reflection ("Flip")
- **Object.** The reflection $R_v=I-2\hat v\hat v^\top\in O(d)$ generates a subgroup $\{I,R_v\}\cong\mathbb{Z}_2$.
- **Instantiation.** `flip(axis)` op; $\hat v$ is a pack axis under the pack's metric.
- **Laws.** (T1) $R_v^2=I$; $R_v^\top R_v=I$ (norm-preserving). (T1) $\langle R_vh,\hat v\rangle=-\langle h,\hat v\rangle$. (T1) **Locality:** $\langle R_vh,w\rangle=\langle h,w\rangle$ for every $w\perp\hat v$ — the flip changes *only* the coordinate along $\hat v$. (T3) behaviour: flipping an axis inverts its realization score and leaves other realizations unchanged.
- **Witness.** Property tests with random $h$ (tolerance ≈1e-5 fp32); Bend law on an exact (rational/fixed-point) model for the first two; behavioural law measured via M (leakage of `flip` vs additive negation).
- **Use case.** *Reduce sycophancy in a review bot without changing verbosity or tone.* `flip(sycophancy) @decode L18` negates the model's current sycophancy coordinate. Additive "−2σ sycophancy" shifts by a fixed amount regardless of where $h$ already sits (could overshoot or undershoot); the flip mirrors the existing coordinate, preserving $\lVert h\rVert$ (so fluency cost differs).
- **Necessity.** **N3** for the *locality* law (a certificate that only one coordinate moves); the behavioural advantage is a hypothesis.
- **Library.** NumPy/PyTorch; no special library.
- **Falsifier.** At matched concept effect, flip shows no fluency advantage over additive negation (RQ6b).

### G2 — Plane rotation ("Dial")
- **Object.** For orthonormal $a,b$, $R_\theta\in SO(2)$ acting on $\operatorname{span}(a,b)$ and as identity on its orthogonal complement.
- **Instantiation.** `rot(a,b,θ)`; $a,b$ made orthonormal first (Gram–Schmidt with priority, LA7).
- **Laws.** (T1) $R_\theta R_\varphi=R_{\theta+\varphi}$; $R_0=I$; $R_{2\pi}=I$; $R_{-\theta}=R_\theta^{-1}$. (T1) $\lVert R_\theta h\rVert=\lVert h\rVert$ and complement coordinates are untouched. (T3) behaviour moves smoothly (monotone dose–response in θ over a range).
- **Witness.** Property tests; Bend law on exact rotation by integer multiples of a fixed rational angle (e.g. quarter-turns, where $\cos,\sin\in\{0,\pm1\}$); dose–response in RQ.
- **Use case.** *Trade hedging for directness at constant intensity.* Orthonormalize (`hedging`, `directness`), rotate the in-plane component by θ ∈ [0°, 90°]; at 90° the entire in-plane content expressed on `hedging` is moved onto `directness`. UI: the Dial. Because angles add exactly, **undo is rotation by −θ** and a macro "35° then 20°" equals "55°".
- **Necessity.** **N3** for exact additivity of angles/undo and norm preservation; behavioural claim is a hypothesis.
- **Library.** NumPy; Selective Steering for reference implementations of rotation-plane steering.
- **Falsifier.** Rotation gives no better fluency/effect trade-off than additive steering (RQ6a).

### G3 — The program group
- **Object.** The free abelian group $\mathbb{Z}^{(K)}$ on a key set $K$ = (axis, scope, layers, schedule), i.e. finitely supported integer-valued functions on $K$ with pointwise addition.
- **Instantiation.** A Program's additive part is $p:K\to\mathbb{Z}$ (ticks). `merge(p,q)=p+q`; `diff(p,q)=p−q`; `undo(p)=−p`; neutral preset $=0$.
- **Laws.** (T1) abelian group axioms. (T1) normal form is canonical: $p=q$ ⇔ identical serialization ⇒ identical `programId`. (T1) For the activation backend at a fixed layer and scope, $t:\mathbb{Z}^{(K)}\to\mathbb{R}^d$, $t(p)=\sum_k p_k\,\delta\,\sigma_k\hat v_k$ is a **group homomorphism** into $(\mathbb{R}^d,+)$. (T3) Behaviour $B$ is *not* a homomorphism; its defect is G4.
- **Witness.** Bend laws BL-3 (`laws/spike/control-ir.bend` proves normalizer idempotence, merge, ablation, zero-drop, op dedupe, ordered lock-list membership, exact normalization idempotence, index-based order preservation and canonical-token/programId round-trips over finite two-site/two-axis models; arbitrary keys/scopes/layers/schedules and byte-level JSON/SHA-256 compression remain open), BL-4 and BL-5 (`laws/spike/phase2.bend` models signed coefficients as pairs of `Nat` with quotient equality `pos + neg' == pos' + neg`, proving addition group laws, opposite-sign cancellation and `SignedProgram` merge/inverse); fast-check properties on the TS implementation; cross-check against SymPy's integer normal forms (oracle).
- **Use case.** *Preset management in a repo.* Team preset `base.steer` and a PR preset `strict.steer`: the PR diff **is** the subtraction `strict − base`; merging two PRs that both tweak `terse` adds their deltas, independent of order; reverting a bad preset is adding its inverse.
- **Necessity.** **N3**: merge order-independence and exactness are guarantees ad hoc JSON merge (strength-weighted means, `max`) cannot give.
- **Library.** Native `bigint` (TS), Bend `Nat`, SymPy (oracle).
- **Falsifier.** None expected (T1); the defect of B is measured separately.

### G4 — Interaction (homomorphism-defect) map
- **Object.** For behaviour map $B:\mathbb{Z}^{(K)}\to\mathbb{R}^m$ (readouts), $\delta(p,q)=B(p+q)-B(p)-B(q)+B(0)$; $\delta\equiv0$ ⇔ $B$ is affine.
- **Instantiation.** Pairwise δ over single-axis programs on a coefficient grid; entries aggregate to an axis×axis matrix $\Delta_{ij}=\mathbb{E}\lVert\delta(c_ie_i,c_je_j)\rVert$.
- **Laws.** (T1) δ is symmetric, $\delta(p,0)=0$. (T3) small Δ ⇒ the "knobs add" model is adequate for that pair.
- **Witness.** Experiment: grid sampling with bootstrap CIs; the symmetric/zero laws as property tests of the estimator.
- **Use case.** *Choosing which knobs can be turned together.* The Interaction Map shows `terse × caution` Δ=0.04 (safe to stack) and `terse × formal` Δ=0.31 (stacking is not additive; test jointly or use the decoupler).
- **Necessity.** **N2** (second finite differences are classical); the group view gives the *domain* for which "adding programs" is meaningful.
- **Library.** NumPy/SciPy.
- **Falsifier.** Δ uncorrelated with practical failures of stacking (RQ6).

### G5 — Order sensitivity (commutator)
- **Object.** Layer-indexed ops $T_{\ell,i}$ are translations at their site (commute *as maps on one layer's state*); across layers, composition with the intervening network $f_{\ell\to\ell'}$ need not commute.
- **Laws.** (T1) same-site additive ops commute exactly. (T3) multi-layer/scheduled ops: commutator defect $\lVert B(pq)-B(qp)\rVert$ measured.
- **Witness.** Property test for same-site; experiment for cross-layer.
- **Use case.** *Apply `tone` at layer 12 and `format` at layer 20 — does order of declaration matter?* Defect near 0 ⇒ the declaration order can be freely rearranged in `.steer` files; large ⇒ the file's order is semantically significant and the UI says so.
- **Necessity.** **N2.** · **Library.** none · **Falsifier.** Defect always ≈ 0 (feature then collapses into G3) (RQ6).

### G6 — Orbit–stabilizer and behavioural equivalence
- **Object.** The group $(\mathbb{R}^k,+)$ (or $\mathbb{Z}^k$) acts on readout space by $c\cdot x=x+Mc$ in the linear regime. Stabilizer of any point $=\ker M$; orbit $=x+\operatorname{im}M$; $\dim(\text{orbit})=k-\dim\ker M=\operatorname{rank}M$.
- **Instantiation.** $M$ from `gimbal matrix`; rank at tolerance ε from SVD; **behavioural hash** = hash of rounded readouts on a fixed probe set.
- **Laws.** (T1) rank–nullity on the estimated $M$. (T3) $\ker M$ really is behaviourally null (held-out check). (T3) equal behavioural hashes ⇒ interchangeable presets within tolerance.
- **Witness.** SVD in tests; held-out dose–response sweep along $\ker M$ basis vectors.
- **Use case.** *Dead knobs and duplicate presets.* "Your 8 knobs have 5.3 effective degrees of freedom; `pace` lies in the kernel given `tension`" and "presets `crisp` and `terse-v2` have identical behavioural hash — merge them."
- **Necessity.** **N2** (linear algebra) plus an equivalence-class framing needed because steering vectors are non-identifiable [L10].
- **Library.** NumPy/SciPy. · **Falsifier.** Predicted-null controls have measurable effect on held-out prompts (RQ6h).

### G7 — Sign gauge-fixing
- **Object.** The group $\mathbb{Z}_2^k$ acts on axis sets by $v_i\mapsto\pm v_i$ (eigenvector/SVD sign ambiguity). A *canonical form* picks one representative per orbit.
- **Instantiation.** Rule: positive pole := the side with larger mean projection on the labelled positive set (ties broken by lexicographic first coordinate); stored in the manifest.
- **Laws.** (T1) `canon(g·pack)=canon(pack)` for all $g\in\mathbb{Z}_2^k$; `canon` idempotent.
- **Witness.** Property test over random sign flips; Bend law on finite sign vectors.
- **Use case.** *Reproducible presets.* Re-running axis discovery after adding data must not silently invert `+0.8σ terse` into "verbose". The pack linter fails builds whose canonical signs differ from the published pack unless a migration is declared.
- **Necessity.** **N3** (without canonicalization presets are not stable across rebuilds). · **Library.** NumPy. · **Falsifier.** None (T1).

### G8 — Procrustes port
- **Object.** $O(d)$ acts on activation spaces; $R^\star=\arg\min_{R\in O(d)}\lVert RA-B\rVert_F=UV^\top$ where $BA^\top=U\Sigma V^\top$ (apply a determinant correction for $SO(d)$).
- **Instantiation.** $A,B\in\mathbb{R}^{d\times n}$: activations of the same anchor prompts (pooled) at corresponding layers of two model revisions with equal hidden size.
- **Laws.** (T1) $R^\star$ orthogonal and the minimizer. (T1) if $B=QA$ exactly with $A$ full row rank, $R^\star=Q$. (T3) a ported axis recovers the source axis's dose–response on the target model.
- **Witness.** Unit tests for the exact-recovery law; behavioural validation is mandatory after any port.
- **Use case.** *Model upgrade with a minor revision.* `gimbal port review-style --from rev1 --to rev2` produces a candidate pack, labelled *hypothesis*, that CI then evaluates against the held-out probe set.
- **Necessity.** **N3** for the optimum and its exact-recovery guarantee. · **Library.** `scipy.linalg.orthogonal_procrustes`. · **Falsifier.** Recovers <70% of dose–response slope across minor revisions (RQ6e). Different hidden sizes are out of scope.

---

## 5. Representation-theoretic features

**Shared setup.** A (finite-dimensional) representation of a group $G$ is a homomorphism $\rho:G\to GL(V)$. *Gimbal does not assume* activation space carries a representation of any group; it **estimates** $\hat\rho(g)$ from data and tests the representation axioms (R4) before using anything below. All R-features are disabled when R4 fails.

**Known pitfall (stated up front).** Code transformations change token counts, so activations are not aligned per token. Estimating $\hat\rho(g)$ requires a **pooling convention** (mean over the transformed span, or last token of a fixed-form prompt). Results are conditional on that convention and it is part of the manifest.

### R1 — Group Fourier / factorial analysis of style
- **Object.** For $G=\mathbb{Z}_2^k$ (binary style factors), characters $\chi_S(g)=\prod_{j\in S}(-1)^{g_j}$ form an orthonormal basis of functions $G\to\mathbb{R}$. Walsh–Hadamard coefficients of an activation-valued function $g\mapsto h(g\cdot x)$: $\hat h_S=2^{-k}\sum_g\chi_S(g)h(g\cdot x)$.
- **Instantiation.** $k$ factors from {naming snake/camel, quote style, tabs/spaces, brace placement, docstring on/off}; for each source program $x$ apply all $2^k$ semantics-preserving rewrites with a formatter/AST tool and capture pooled activations; average over programs.
- **Laws.** (T1) **Parseval:** $\sum_S\lVert\hat h_S\rVert^2=2^{-k}\sum_g\lVert h_g\rVert^2$. (T1) orthogonal design ⇒ main-effect estimates are **unconfounded** (no aliasing) — *not* automatically orthogonal in $\mathbb{R}^d$. (T1) $\hat h_{\{j\}}$ equals half the difference of conditional means (the CAA vector for factor $j$, averaged over other factors). (T3) interaction terms ($|S|\ge2$) small relative to main effects ⇒ factors act independently.
- **Witness.** Parseval check in code (guards implementation); bootstrap angles for stability; interaction-to-main variance ratio reported.
- **Use case.** *House-style axes for a code generator.* Build `naming`, `quotes`, `indent` vectors with interactions isolated; the Style Lab shows "naming×indent interaction carries 18% of naming's variance — don't steer them with independent sliders."
- **Necessity.** **N2** — for binary factors this is factorial ANOVA. The group view buys the generalization: $\mathbb{Z}_n$ factors (DFT), and non-abelian symmetries (e.g. argument-order permutations, $S_n$) where irreps of dimension >1 appear.
- **Library.** `scipy.linalg.hadamard`, NumPy; `escnn.group`/GAP for general finite groups. · **Falsifier.** Main-effect vectors unstable (angle >15° under bootstrap) or interactions dominate (RQ6d).

### R2 — Invariant projector as a semantic guard
- **Object.** For a *valid* representation $\rho$ of finite $G$, $P_0=\frac1{|G|}\sum_{g}\rho(g)$ is the projector onto the invariant subspace $V^G$.
- **Instantiation.** $\hat\rho(g)$ fitted by regularized least squares from paired pooled activations $(h(x),h(g\cdot x))$ over a corpus; $V^G$ is the "style-invariant" part.
- **Laws.** (T1, conditional on R4 pass) $P_0^2=P_0$, $\rho(g)P_0=P_0$. (T3) steering along style isotypic directions leaves $P_0h$ approximately unchanged **and** generated code still passes the same unit tests.
- **Witness.** Projector idempotence test; behavioural test: test-suite pass rate unchanged under style steering.
- **Use case.** *Guardrail:* while tuning `naming` and `indent`, a lane shows $\lVert P_0h_{\text{steered}}-P_0h_{\text{base}}\rVert$; if it spikes, the style push is leaking into semantics — the verifier lane is run before accepting the generation.
- **Necessity.** **N3** (a principled invariant subspace) *if* R4 passes; otherwise the feature is off. · **Library.** NumPy; PySymmetry's character-projector constructions for reference. · **Falsifier.** $V^G$ readout does not correlate with test-pass changes (RQ6c/d).

### R3 — Schur-orthogonality certificate (with Weyl's unitary trick)
- **Object.** For a finite group, averaging an inner product, $\langle u,w\rangle_G=\frac1{|G|}\sum_g\langle\rho(g)u,\rho(g)w\rangle$, makes $\rho$ unitary (Weyl). Isotypic components of **non-isomorphic** irreps are orthogonal in $\langle\cdot,\cdot\rangle_G$ (a consequence of Schur's lemma).
- **Instantiation.** After R5 yields isotypic projectors $P_\chi$, report $\lVert P_\chi P_{\chi'}\rVert$ in the *averaged* metric and in the *Euclidean* metric.
- **Laws.** (T1, conditional) orthogonality in $\langle\cdot,\cdot\rangle_G$. (T3) orthogonality in the Euclidean metric holds only to the extent $\hat\rho(g)$ is Euclidean-orthogonal (Euclidean-metric defect reported).
- **Witness.** Matrix norms in tests; a Lean-checked statement is available in Mathlib for the abstract theorem (Schur's lemma, character orthogonality).
- **Use case.** *Certify independence of two style subspaces structurally*, as a complement to measuring leakage; the Gram panel shows a "structural ⟂" badge only when the certificate holds in the metric the server actually uses.
- **Necessity.** **N3** under validity, and it is the only route to orthogonality *not* relying on high-dimensional accident. · **Library.** Mathlib (proof), NumPy. · **Falsifier.** Euclidean-metric defect large ⇒ badge withheld.

### R4 — Representation-defect gate
- **Object.** A group presentation $\langle S\mid W\rangle$ (generators, relators). $\hat\rho$ is a representation iff $w(\hat\rho(s))=I$ for each relator $w$ (and $\hat\rho(g)$ invertible).
- **Instantiation.** E.g. $\mathbb{Z}_2^3$: relators $s_j^2$ and $[s_i,s_j]$. Fit $\hat\rho(s)$ per generator; compute relation defects and per-generator held-out fit $R^2$.
- **Laws.** (T1) defect is exactly zero for a true representation (tested on synthetic data with known $\rho$). (T3) defect small on real activations.
- **Witness.** Synthetic recovery tests (inject known $\rho$, verify defect≈0, fit recovered); thresholds τ (defect) and $R^2\ge0.8$ pre-registered.
- **Use case.** *Decide whether to use R1–R3,R5 for a symmetry at all.* `gimbal axes check --symmetry naming` returns pass/fail per layer; Style Lab features are hidden or greyed for failing layers.
- **Necessity.** **N3** — it is the falsifiable switch that keeps speculative theory from reaching users. · **Library.** `sympy.combinatorics` (finitely presented groups) or GAP for presentations; NumPy. · **Falsifier.** Fails for every symmetry/model/layer tried (then the R-track is a negative result; RQ6c).

### R5 — Isotypic decomposition via characters
- **Object.** For finite $G$ and irreducible character $\chi$ of degree $d_\chi$, $P_\chi=\frac{d_\chi}{|G|}\sum_g\overline{\chi(g)}\rho(g)$ projects onto the $\chi$-isotypic component. Multiplicity $m_\chi=\langle\chi_\rho,\chi\rangle=\frac1{|G|}\sum_g\chi_\rho(g)\overline{\chi(g)}$.
- **Instantiation.** $\chi_\rho(g)=\operatorname{tr}\hat\rho(g)$. For $\mathbb{Z}_2^k$ the $P_\chi$ reproduce R1's Walsh projections.
- **Laws.** (T1) $P_\chi$ orthogonal projectors (in $\langle\cdot,\cdot\rangle_G$), $\sum_\chi P_\chi=I$. (T1) for a true representation, each $m_\chi$ is a **non-negative integer**; (T3) fitted $m_\chi$ near integers (multiplicity defect) is a second validity test independent of R4.
- **Witness.** Integer-multiplicity check; completeness $\sum P_\chi=I$.
- **Use case.** *Non-abelian symmetries* (e.g. permuting function arguments, $S_n$): irreps of dimension 2+ reveal style features that are not single directions but small subspaces (steer them as subspaces, M6).
- **Necessity.** **N3** for non-abelian $G$; **N2** for abelian $G$. · **Library.** `escnn.group` (irreps, characters, direct sum/tensor/restriction), GAP/Sage (character tables), PySymmetry, Mathlib (`char_orthonormal`). · **Falsifier.** Multiplicity defect large across layers.

---

## 6. Module-theoretic features

A module over a ring $R$ is an abelian group with an $R$-action. Over a field it is a vector space, so Gimbal uses modules only where the **scalars are richer than ℝ**: integers (M1, M5), masks/functions (M2), and where submodule structure is the point (M6).

### M1 — ℤ-lattice presets
- **Object.** $\mathbb{Z}^{(K)}$ as a free ℤ-module; quantization $Q(c)=\operatorname{round}(c/\delta)$.
- **Instantiation.** Ticks of δ=σ/8 by default; the user-facing slider is continuous but stored as $Q(c)$.
- **Laws.** (T1) $|c-\delta Q(c)|\le\delta/2$. (T1) lattice arithmetic is exact (no rounding after quantization). (T1) canonical serialization injective. (T1) $Q$ is **not** additive; quantize once, then add — a documented non-law that tests assert.
- **Witness.** Property tests; Bend BL-5, BL-6.
- **Use case.** *Caching and reproducibility.* Two sessions that land on the same ticks produce the same `programId` ⇒ the same cache entry and identical re-runs; sweeps enumerate lattice points rather than float grids.
- **Necessity.** **N3** (exactness). · **Library.** TS `bigint`; Bend `Nat`. · **Falsifier.** δ too coarse for users to hit targets (UX-H1).

### M2 — Scope ring and coefficient fields
- **Object.** (a) The Boolean ring $(\mathcal{B},\triangle,\cap)$ of **finite unions of intervals** over token positions (× phase × role × layer sets), with $\triangle$ symmetric difference as addition and $\cap$ as multiplication; every element idempotent. (b) Coefficient fields $c:T\to\mathbb{R}^k$ form a module over the ring $\mathbb{R}^T$ acting pointwise; idempotents $e\in\mathcal{B}\subset\mathbb{R}^T$ split it: $\mathcal{M}=e\mathcal{M}\oplus(1-e)\mathcal{M}$.
- **Instantiation.** `@decode`, `@tokens:0..200`, `@tools`; automation lanes $c(t)$ (ramp, decay, pulse).
- **Laws.** (T1) Boolean-ring axioms; De Morgan; distributivity. (T1) Peirce split: `restrict(e,p)+restrict(¬e,p)=p` and the pieces have disjoint support. (T1) `restrict(e∩f, p)=restrict(e, restrict(f, p))`. (T2) the server applies the field per token as specified (prefill vs decode, per-token update).
- **Witness.** Bend BL-1, BL-2 (finite model over three phases first, then intervals via a canonical sorted-disjoint representation); property tests with random interval sets; server conformance test.
- **Use case.** *Agent tuning by phase.* `+0.8σ terse @decode` and `+0.4σ caution @(decode & tools)` and `!sycophancy @all`; the decomposition guarantees that editing the `@tools` term cannot alter the prefill part. Automation lane: `terse ~ramp(0, 6t, over=200)` eases in conciseness over the first 200 tokens.
- **Necessity.** **N3** (provable composition laws for scopes, canonical form for equality). · **Library.** custom TS (small); SymPy quotient rings over GF(2) as an oracle for finite cases. · **Falsifier.** None (T1); the T2 conformance and the *usefulness* of lanes are tested in RQ7/RQ4.

### M5 — Quotient presets and membership in a baseline subgroup
- **Object.** A subgroup $N=\langle b_1,\dots,b_r\rangle\le\mathbb{Z}^{(K)}$ (team baseline presets) and the quotient $\mathbb{Z}^{(K)}/N$; **membership** $p\in N$ is decidable by the Hermite normal form of the integer matrix of generators.
- **Instantiation.** "Is my preset equal to the team's `strict` plus some integer multiple of `concise` and `no-hedge`?" → `p − q ∈ N`?
- **Laws.** (T1) HNF canonical for the lattice; reduction of $p$ modulo $N$ gives a canonical representative; `p ≡ q mod N` ⇔ same representative.
- **Witness.** Cross-check TS HNF against SymPy/Sage on random integer matrices.
- **Use case.** *Preset hygiene in a monorepo.* CI reports "service-A's preset = baseline + 3t on `terse`" (a delta), and flags presets that are *equivalent modulo the baselines* (candidates to delete).
- **Necessity.** **N3** for r>1 (lattice membership is non-trivial; subtracting one baseline is not enough). · **Library.** `sympy` normal forms (Hermite/Smith; verify availability in the version pinned), Sage (offline). · **Falsifier.** Presets in practice almost never relate via >1 baseline (then reduce to simple diff; feature demoted).

### M6 — Concept subspace lattice (and when Boolean laws hold)
- **Object.** The lattice $\mathcal{L}(V)$ of subspaces of $V=\mathbb{R}^d$: meet $U\wedge W=U\cap W$, join $U\vee W=U+W$, complement $U^\perp$. $\mathcal{L}(V)$ is a **modular, orthocomplemented (orthomodular) lattice**; it is **not distributive in general**. Distributivity $U\wedge(W\vee X)=(U\wedge W)\vee(U\wedge X)$ holds when the orthogonal projectors involved pairwise **commute**.
- **Instantiation.** A multi-axis concept (e.g. a 2D "sarcasm" subspace, or an R5 irrep of dimension 2) is a subspace $U$ with projector $P_U$; set operations "formal AND concise", "NOT hedging" are lattice operations; "soft" versions are conceptor-style matrices (prior work implements Boolean AND/OR/NOT on conceptors for steering).
- **Laws.** (T1) $P_{U^\perp}=I-P_U$; $U\wedge W=\ker((I-P_U)+(I-P_W))$; (T1) if $P_UP_W=P_WP_U$ then $P_{U\wedge W}=P_UP_W$ and distributivity holds. (T3) steering behaviour under AND/OR/NOT matches set-theoretic expectation only when the **subspace commutator** $\lVert P_UP_W-P_WP_U\rVert$ is small.
- **Witness.** Matrix tests; commutator reported live in the Gram panel; Mathlib for the lattice facts (submodule lattice, orthogonal complement).
- **Use case.** *Compose multi-dimensional concepts safely.* `steer(AND(formal, concise))` is offered only when the commutator is below θ; otherwise the UI explains that "AND" is order-dependent here (like quantum-logic propositions) and offers the decoupler or sequential orthogonalization instead.
- **Necessity.** **N3** — the lattice facts **forbid** assuming Boolean-algebra reasoning for subspaces; that is the rigorous content. · **Library.** NumPy/SciPy (`scipy.linalg.null_space`, `orth`), Mathlib. · **Falsifier.** Commutator uncorrelated with AND/OR/NOT behavioural fidelity (RQ6).

### Demoted: M3 (response complex) and M4 (Krylov propagation)
- **M3** is *rank–nullity* of $M$ over ℝ — **linear algebra, not module theory**; it lives as LA12/G6. Calling it module theory added no rigor, so it is removed from the module list.
- **M4** treats $V$ as an $\mathbb{R}[T]$-module via an operator $J$; the cyclic submodule generated by $v$ is the Krylov subspace $\operatorname{span}\{v,Jv,J^2v,\dots\}$ and its dimension is the degree of the minimal polynomial of $v$ w.r.t. $J$. But layer-to-layer Jacobians differ per layer, so there is no single $J$ whose powers describe propagation. **Status: E0 research question** (Arnoldi on Jacobian–vector products for a *single* layer-to-layer map), likely to be dropped if it yields no actionable layer-selection rule.

---

## 7. Category-theoretic features

### C1 — Typed wiring (free symmetric monoidal category)
- **Object.** A symmetric monoidal category $\mathcal{C}$ with objects = *interfaces* (model, hook, layer set, scope) and morphisms generated by Gimbal's ops, subject to the monoidal coherence equations (associativity, unit, symmetry, **interchange**).
- **Instantiation.** The patch-graph editor is a string-diagram editor; ports carry interface types; `⊗` places independent controls side by side, `∘` chains them.
- **Laws.** (T1) editor graphs that are equal up to interchange/symmetry normalize to the same canonical diagram (⇒ same `programId`). (T1) ill-typed wirings are rejected. (T3) semantic interchange law $(f\otimes g)\circ(f'\otimes g')=(f\circ f')\otimes(g\circ g')$: exact for same-site additive ops on disjoint axes; empirical (commutator defect, G5) across layers.
- **Witness.** Diagram normalization checked differentially against DisCoPy on exported JSON diagrams; type-checker tests.
- **Use case.** *Visual composition for advanced users.* Dragging `terse` and `caution` into parallel boxes then into a sequence with `format@L20` produces a diagram; the editor warns when the interchange defect for the pair is large (reorder matters).
- **Necessity.** **N2** — a typed graph and a canonical form are standard engineering; categorical language supplies the *coherence theorem* (which diagram manipulations are semantics-preserving). · **Library.** DisCoPy (oracle/offline), React Flow (UI), TS custom normalizer. · **Falsifier.** Users never use the graph editor (RQ4); normalization bugs found by differential testing.

### C2 — Backends as functors, and backend agreement
- **Object.** A functor $F_B:\mathbf{Prog}\to\mathbf{Aff}$ where $\mathbf{Aff}$ has readout spaces as objects and affine maps as morphisms; for program $p$, $F_B(p)$ is the translation by $\Delta_B(p)=\mathbb{E}[\text{readout}\mid p]-\mathbb{E}[\text{readout}\mid\emptyset]$. Functoriality means $\Delta_B(p\cdot q)=\Delta_B(p)+\Delta_B(q)$.
- **Instantiation.** Backends: Activation, Prompt, Decode. A comparison "natural transformation" between $F_{\text{act}}$ and $F_{\text{prompt}}$ is the identity on readouts; its **naturality defect** is $\lVert\Delta_{\text{act}}(p)-\Delta_{\text{prompt}}(p)\rVert$.
- **Laws.** (T3) functoriality per backend (= G4 per backend); (T3) naturality (agreement) between backends. (T1) the compilers themselves are functions of canonical programs (deterministic).
- **Witness.** Conformance suite `gimbal check backend`; reported per backend with CIs.
- **Use case.** *Choosing a backend per task.* For a closed API only the prompt backend exists; the report says "prompt backend functoriality defect 0.22 vs activation 0.06 on this axis set — stack at most two axes on the prompt backend."
- **Necessity.** **N2** — this restates "interference" as a measurable law violation with a uniform definition across backends; the vocabulary gives a *reusable test harness*. · **Library.** none required (DisCoPy offers functor machinery if diagrammatic semantics are needed). · **Falsifier.** Defect does not predict observed stacking failures (RQ6f).

### C3 — Lens laws (server conformance)
- **Object.** A lens $(\mathrm{get}:S\to V,\ \mathrm{put}:V\times S\to S)$ is **well-behaved** if GetPut: $\mathrm{put}(\mathrm{get}\,s,s)=s$; PutGet: $\mathrm{get}(\mathrm{put}(v,s))=v$; (and PutPut: $\mathrm{put}(v',\mathrm{put}(v,s))=\mathrm{put}(v',s)$ for *very* well-behaved).
- **Instantiation.** $S=\mathbb{R}^d$ (activation at the injection site), $V=\mathbb{R}$ (coordinate in σ-units), $\mathrm{get}(h)=\langle h,\hat v\rangle/\sigma$, $\mathrm{put}(r,h)=h+(r-\mathrm{get}(h))\,\sigma\hat v$ (set-coordinate). The `add(c)` op satisfies the *additive law* $\mathrm{get}(\mathrm{add}(c,h))=\mathrm{get}(h)+c$.
- **Laws.** (T1) all lens laws hold exactly for the reference math. (T2) a live server's capture-after-injection satisfies them within dtype tolerance.
- **Witness.** `gimbal check server`: for random prompts, capture activations at the target hook with steering off/on; verify $\Delta\mathrm{get}=c$ (±tolerance by dtype). Seeded-bug suite (layer off-by-one, missing σ-scaling, double application, prefill/decode skip, bf16 rounding, wrong hook) — target ≥95% detection.
- **Use case.** *Trusting a third-party or self-hosted steering server.* "Server X applies steering at layer 19, not 20 (lens defect 0.97σ at L20)" caught in CI before any research run uses it.
- **Necessity.** **N3** — gives *exact, checkable* oracles for the server; no heuristic substitute detects off-by-one hooks as cleanly. · **Library.** Hypothesis (Python), fast-check (TS); no optics library required. · **Falsifier.** Detection <95% on seeded bugs (RQ6g).

### C4 — Sheaf-style gluing of scoped controls
- **Object.** A presheaf of coefficient fields over the poset of interval scopes; compatible local sections (agreeing on overlaps) glue uniquely to a global section (sheaf condition for set-valued sections over interval covers: pairwise agreement suffices).
- **Instantiation.** Several terms on the same axis with overlapping scopes.
- **Laws.** (T1) conflict detector reports exactly the pairs with non-empty scope intersection and unequal coefficients; (T1) with an explicit *resolution policy* (sum / last-wins / error) the resolved global field is well-defined and deterministic.
- **Witness.** Property tests against an interval-tree reference.
- **Use case.** `+0.8σ terse @tokens:0..200` plus `+0.2σ terse @tokens:150..400` → overlap 150..200 flagged; the user picks "sum" or "override".
- **Necessity.** **N1** — organizing vocabulary; the implementation is interval intersection. Retained because the *policy must be explicit*. · **Library.** none. · **Falsifier.** n/a.

### C5 — Specification refinement (Galois connection)
- **Object.** The classical Th/Mod Galois connection between sets of programs and sets of laws: $\mathrm{Mod}(\Sigma)=\{p\mid p\models\Sigma\}$, $\mathrm{Th}(P)=\{\varphi\mid\forall p\in P,\ p\models\varphi\}$; both maps are antitone: $\Sigma\subseteq\Sigma'\Rightarrow\mathrm{Mod}(\Sigma')\subseteq\mathrm{Mod}(\Sigma)$.
- **Instantiation.** Laws in `laws/`; $\mathrm{Mod}$ approximated on a finite sample of candidate and mutant programs.
- **Laws.** (T1) adding a law never enlarges the accepted set (BL-13). (T3) mutant-kill rate increases monotonically with added laws (a sanity check on the meter).
- **Witness.** Bend BL-13 over a finite model; property tests over the mutant set.
- **Use case.** *Spec-strength meter.* "Adding `cancel_total` raised mutant kill from 41% to 76%; survivors: `returns_constant`."
- **Necessity.** **N1–N2** — standard; kept as the formal justification for the meter and for the frozen-spec guard. · **Library.** Bend/Dafny. · **Falsifier.** Kill rate fails to predict human-detected defects (H-V4).

### C6 — Ports as a groupoid; transitivity defect
- **Object.** A groupoid whose objects are (model revision, layer) activation spaces of equal dimension and whose morphisms are orthogonal maps (all invertible).
- **Instantiation.** $R_{AB}$ from G8; composition by matrix product.
- **Laws.** (T1) composition associative, inverses $R^\top$. (T3) **cocycle condition** $R_{BC}R_{AB}\approx R_{AC}$ on real models (transitivity defect).
- **Witness.** Defect computed in `gimbal port`; threshold decides whether chained ports (A→B→C) are allowed or a direct fit is required.
- **Use case.** *Upgrade chains.* "Porting rev1→rev3 via rev2 differs from the direct port by 0.31 (Frobenius, normalized) — re-fit directly."
- **Necessity.** **N2** (a clean test of whether alignment composes). · **Library.** SciPy. · **Falsifier.** Defect large for all revision pairs (RQ6e/C6).

---

## 8. Binding matrix (feature → structure → use case → witness → library)

| ID | Structure | Concrete operation | Developer use case | Tier / witness | Library (primary) | N |
|---|---|---|---|---|---|---|
| G1 | $\mathbb{Z}_2$ reflection | `flip(axis)` | Remove sycophancy w/o touching tone | T1 test/Bend; T3 | NumPy | 3 |
| G2 | $SO(2)$ | `rot(a,b,θ)` / Dial | Trade hedging↔directness at constant norm | T1; T3 | NumPy | 3 |
| G3 | Free abelian group $\mathbb{Z}^{(K)}$ | `merge/diff/undo` | Preset PRs, order-free merges | T1 Bend+tests | bigint; SymPy oracle | 3 |
| G4 | Hom. defect of $B$ | Interaction Map | Which knobs can stack | T3 | SciPy | 2 |
| G5 | Commutator | order test | Is declaration order significant | T1/T3 | — | 2 |
| G6 | Orbit–stabilizer / rank–nullity | Dead-knob, hash | Dead knobs, duplicate presets | T1/T3 | SciPy | 2 |
| G7 | $\mathbb{Z}_2^k$ gauge | sign canonicalization | Stable presets across rebuilds | T1 | NumPy | 3 |
| G8 | $O(d)$ Procrustes | `gimbal port` | Minor-revision model upgrades | T1; T3 | SciPy | 3 |
| R1 | Fourier on $\mathbb{Z}_2^k$ | Style Lab | Unconfounded house-style axes | T1 Parseval; T3 | SciPy `hadamard` | 2 |
| R2 | Invariant projector | semantic guard | Style steering must not alter semantics | T1/T3 cond. on R4 | NumPy | 3* |
| R3 | Schur / Weyl | ⟂ certificate | Structural independence badge | T1 cond.; T3 | Mathlib, NumPy | 3* |
| R4 | Group presentation relations | validity gate | Switch R-features on/off | T1 synthetic; T3 | SymPy/GAP | 3 |
| R5 | Characters / isotypic | multiplicity check, subspaces | Non-abelian symmetries; integer test | T1; T3 | escnn.group, GAP | 3 (non-ab.) |
| M1 | Free ℤ-module | tick lattice | Cache keys, exact reproduction | T1 Bend | bigint | 3 |
| M2 | Boolean ring / $\mathbb{R}^T$-module | scopes, automation lanes | Phase-wise agent tuning | T1 Bend; T2 | custom TS | 3 |
| M5 | Quotient ℤ-module (HNF) | baseline-equivalence | Preset hygiene in monorepo | T1 differential | SymPy/Sage | 3 (r>1) |
| M6 | Orthomodular subspace lattice | AND/OR/NOT on concepts | Safe multi-dim concept composition | T1; T3 commutator | SciPy, Mathlib | 3 |
| C1 | Symmetric monoidal cat. | patch-graph | Visual composition, canonical form | T1 differential | DisCoPy (oracle) | 2 |
| C2 | Functors / naturality | backend conformance | Pick backend; quantify prompt lossiness | T3 | — | 2 |
| C3 | Lenses | `check server` | Validate server correctness | T1; T2 | Hypothesis, fast-check | 3 |
| C4 | Sheaf gluing | conflict detector | Overlapping scoped controls | T1 | — | 1 |
| C5 | Galois connection | spec-strength | Frozen-spec & mutation meter | T1 Bend | Bend/Dafny | 1–2 |
| C6 | Groupoid of ports | transitivity defect | Upgrade chains | T1; T3 | SciPy | 2 |

\* *conditional on R4 passing; otherwise disabled.*

**Honest tally.** Of 23 cards, **14 are N3** (the structure supplies a guarantee or algorithm that ad hoc code would lack; R2, R3 and R5 only conditionally on R4 passing, and R5 only for non-abelian groups), **7 are N2** (classical content with a cleaner generalization), **2 are N1–N2 organizing** (C4, C5). M3 and M4 were removed/demoted. The claim "these features arise only from the abstractions" holds for the N3 set; for N1/N2 the abstraction is vocabulary and test-harness design, not new capability.

## 9. Worked example: one developer task, every abstraction

**Task.** Tune a *code-review bot* to be terse and cautious, house-style (snake_case, double quotes), without losing correctness-caution, on a Gemma-class open model; verify generated review snippets compile.

1. **Axes (LA3, G7).** Build pack `review-v3`: `terse`, `caution`, `hedging`, `naming`, `quotes`. Signs canonicalized (G7) so rebuilds don't flip presets.
2. **Style Lab (R1, R4, R5).** Factorial 2³ over {naming, quotes, indent}; R4 gate passes at layers 18–22 for `naming`, fails for `quotes` ⇒ `quotes` axis built from plain diff-of-means; `naming` gets isotypic projectors and an invariant-guard readout (R2).
3. **Lock and orthogonalize (LA7).** `caution` locked; `terse` orthogonalized against it (collateral 6%).
4. **Program (G3, M1, M2).** `+6t terse ⟂ caution @decode`, `+4t caution`, `flip(sycophancy) @decode`; stored as ticks; `programId` content-addressed.
5. **Check interactions (G4, G5, M6).** Interaction Map flags `terse×hedging` (Δ=0.29); Dial `rot(hedging,directness,30°)` chosen instead of stacking.
6. **Server validation (C3, C2).** `gimbal check server` passes lens laws at L20; prompt-backend functoriality defect 0.2 shown for the closed-API fallback.
7. **Verification (C5).** Generated suggestions that contain code are checked by tests/Bend/Dafny under frozen laws; spec-strength meter shows 76% mutant kill.
8. **Repo hygiene (M5).** CI reports the preset equals `base + 3t terse` modulo baselines.
9. **Upgrade (G8, C6).** Model rev2 ships: `gimbal port` yields a candidate pack; transitivity vs. direct fit is reported; CI re-runs behavioural evals before adoption.

Every step names a law, its tier, and its witness; none depends on the model "obeying" more than the tier says.

## 10. How the cards plug into the plan
- **Evidence ledger:** each card ID is a ledger row ([06 §9](06-research-program.md#9-evidence-ledger-and-promotion-gates)).
- **Roadmap:** card-to-phase mapping stays as in [02 §8](02-mathematical-foundations.md#8-feature-catalog-index); R-cards stay in Phase 4 `labs/`; G7, G3, M1 ship in Phase 1 because they are T1 and pure.
- **Verification:** BL-1…BL-14 in [05](05-formal-verification-bend2.md) are the Bend witnesses for T1 laws named above (G3, G7, M1, M2, C5; G1/G2 on exact models).
- **Libraries:** [10](10-math-libraries-survey.md) maps every row's "Library" column to concrete packages and the integration pattern (own small TS core + differential testing against mature Python/Lean/GAP oracles).
