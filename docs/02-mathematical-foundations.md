# 02 — Mathematical Foundations → Concrete Features

> **Revision 2 note.** The technique is now named **lawful steering** ([09](09-lawful-steering-specification.md)). This document remains the overview and the **linear-algebra layer (LA1–LA14)**. For groups (G), representations (R), modules (M) and categories (C), **[09](09-lawful-steering-specification.md) is the binding specification**: each feature there has an exact object, instantiation, numbered laws with tiers (T1 exact / T2 conformance / T3 empirical), witnesses, a concrete developer use case, a necessity grade, library bindings ([10](10-math-libraries-survey.md)) and a falsifier. Where §§4–7 below and 09 differ, **09 wins**. Changes made in revision 2: M3 (response complex) is folded into LA12/G6 because it is linear algebra; M4 (Krylov propagation) is demoted to an E0 research question; M6 (concept subspace lattice) is added; the C-features are restated with precise defect definitions.

**Side:** Both · **Rule of this document:** every feature is written as **Structure → Guarantee → Test → Developer use → Evidence level**. If a structure cannot supply a *checkable* guarantee, it does not get a feature.

**Evidence levels** (used across all docs): **E0** idea only · **E1** math is exact, behaviour untested · **E2** works on a toy/small model · **E3** replicated across ≥3 models with pre-registered test · **E4** shipped, used, and measured with developers.

Notation: residual-stream state $h\in\mathbb{R}^d$ at layer $\ell$ and token position $t$; unit axis $\hat v_i$; calibration scale $\sigma_i$; coefficient $c_i$; intervention $h\mapsto h+\sum_i c_i\sigma_i\hat v_i$ (additive case). Response matrix $M_{ij}=\mathbb{E}[\text{readout}_j\mid \text{control } i]$ (prior art §6.7).

---

## 1. Why the mathematics matters at all

The premise Gimbal inherits and tests: *if axes are near-independent and described in words, an LLM behaves as if text were a weighted sum of axes.* Everything below either **makes that sum literal** (activation backend), **measures how badly it fails** (M, κ, interaction residuals), or **gives guarantees for the parts that are exact** (the algebra of programs, scopes, quantization, undo).

Two disciplines run through the whole document:

1. **Separate the exact from the empirical.** Adding vectors, projecting, rotating, composing scopes — exact. What the *model does* in response — empirical, nonlinear, often unreliable ([01 §2.2](01-research-synthesis.md#22-what-the-evidence-says-read-this-before-building-anything)). Gimbal's UI must never blur these.
2. **Orthogonal in geometry ≠ independent in behaviour.** Behavioural leakage is the criterion; geometry is a tool.

---

## 2. Linear algebra layer (LA)

### 2.1 Normalization — three different jobs

The prior art counted six meanings of "normalization" (domain, angle, response, distribution, text, signal). For steering vectors, Gimbal needs three, kept strictly separate:

| Kind | Map | Purpose |
|---|---|---|
| **Direction** | $\hat v = v/\lVert v\rVert_G$ under a chosen inner product $G$ (Euclidean, or whitened $G=\Sigma^{-1}$) | Make "axis" a unit object |
| **Scale (σ-calibration)** | $\sigma_i=\operatorname{std}_{x\in\mathcal C}(\langle h(x),\hat v_i\rangle)$ on a reference corpus $\mathcal C$ | Make "1.0" mean "one natural spread of this axis" — comparable across axes (prior art §12.2 `scale_i`) |
| **Magnitude relative to the layer** | $\alpha=\rho\cdot\overline{\lVert h\rVert}_\ell$ | Safety cap; "2× mean activation norm" scale appears in the jailbreak study [L19] |

**LA1 — σ-units and comparable strengths.** Guarantee: by construction each axis's coefficient is in std-units of its own projection distribution. Test: *comparability*: effect-per-σ should have low variance across axes (RQ2). Use: `+0.8σ terse` and `+0.8σ formal` are the same *amount of push in representation space*; whether the *behavioural* effect matches is empirical. **E1**.

**LA2 — Norm budget.** Define the intervention norm $B=\lVert\sum_i c_i\sigma_i\hat v_i\rVert_2$ and enforce $B\le\rho\,\overline{\lVert h\rVert}_\ell$. Guarantee: hard cap, checkable in server and client. Use: a **budget bar** that fills as you stack controls; servers clamp (security, [08](08-open-source-governance-ci-docs-site.md)); prevents the "gibberish at large α" failure [T-llm_steer FAQ advice: lower coefficient/layer]. **E1**.

### 2.2 Eigen / SVD — discovering axes

**LA3 — Axis discovery & scree.** From activations $H\in\mathbb{R}^{n\times d}$ (centred): $C=\tfrac1n H^\top H=V\Lambda V^\top$. Explained variance $\sum_{i\le k}\lambda_i/\sum\lambda$ picks $k$ (the 0.8–0.9 explained-variance target). Add what that approach lacks: **stability** — bootstrap resamples, compute **principal angles** between the top-$k$ subspaces; report the largest angle. Unstable eigenvectors (small eigengap $\lambda_i-\lambda_{i+1}$) are flagged *"don't trust individual axes, trust the subspace"*. Guarantee: spectral theorem (orthonormal, real eigenvalues); Davis–Kahan relates subspace perturbation to eigengap. Use: **Axis Lab** scree plot with eigengap markers and per-axis stability stars. **E1**.

**LA4 — Signal-vs-noise axes (generalized eigenproblem).** PCA finds high-variance directions, which are often *not* the behaviour you care about. For a labelled contrast, solve $S_B v=\lambda S_W v$ (between- vs within-class scatter; LDA/CCA family). Guarantee: maximizes the Rayleigh quotient $v^\top S_B v / v^\top S_W v$. Use: axes ordered by **signal-to-noise**, not raw variance — e.g. "terse vs verbose" extracted from code-review comments while ignoring topic variance. **E1**. *(CAA/diff-of-means is the rank-1 special case.)*

**LA5 — Metric choice.** Offer Euclidean, **whitened (Mahalanobis)**, and a **causal-inner-product** option estimated from the unembedding matrix [L5]. Saklas whitens per-layer allocation against activation covariance [T5]. Guarantee: all are inner products ⇒ projection/GS well-defined in each; switching metric is a change of basis $A$ (exact). Test: does the choice change leakage (RQ3)? **E1**.

### 2.3 Orthogonalization — Gram–Schmidt and relatives

**LA6 — Axis Gram matrix & the gimbal-lock gauge.** $\Gamma_{ij}=\langle\hat v_i,\hat v_j\rangle$; $\kappa(\Gamma)$ or smallest principal angle. Warn when $\kappa$ exceeds a threshold or any pairwise angle $<\theta_{\min}$ (default 20°, tune empirically). This replaces `takenOf` name-exclusion. Guarantee: exact. Caveat shown in UI: *geometric*; behavioural κ(M) is the real gauge (LA11). **E1**.

**LA7 — "Orthogonalize against" with locks (Gram–Schmidt).** Given an ordered list, classical GS builds $u_k=v_k-\sum_{j<k}\langle v_k,\hat u_j\rangle\hat u_j$, $\hat u_k=u_k/\lVert u_k\rVert$. Properties that become UI behaviour:

- **Order matters**: the first axis is untouched, later axes lose components. ⇒ The user's *priority order* is meaningful; drag to reorder; **lock** icon = "treat as fixed, never modify" (e.g. *correctness-caution*, *format-strictness*).
- **Modified GS / Householder QR** for numerical stability (classical GS loses orthogonality when columns are near-parallel — exactly the gimbal-lock case). Guarantee: $Q^\top Q=I$ to $\mathcal{O}(\epsilon\,\kappa)$ (CGS) vs $\mathcal{O}(\epsilon)$ for Householder.
- **Rank deficiency detection**: if $\lVert u_k\rVert<\tau$, the axis is (almost) *inside* the span of higher-priority axes — report **"this knob is redundant given the locked ones"** instead of silently normalizing noise (cf. the `range>0.1` guard used in prior art's contrast code).
- **Symmetric (Löwdin) orthogonalization** $\tilde V=V(V^\top V)^{-1/2}$ for *order-independent* results: closest orthonormal set in Frobenius norm. Offer when no priority exists.
- **Collateral-damage meter**: $\cos(\hat v_k,\hat u_k)$ = how much of the original axis survived. If it falls below ~0.7 show *"orthogonalizing removed 50% of this axis"*. SwordBench makes an analogous point for vision (cross-concept robustness vs collateral damage) [vision domain, arXiv:2605.16372].

Test: leakage before/after (RQ3). **Hypothesis H-LA7:** orthogonalization lowers behavioural leakage but costs target effect; net effect is positive only when $\Gamma$ is ill-conditioned. **E1**.

**LA8 — Pivoted QR to choose the menu.** The prior art asks a model for "independent axes, most consequential first." Replace with **column-pivoted QR / greedy volume maximization** over candidate axes: pick the subset with largest $\det$ of the Gram submatrix subject to a minimum effect size. Guarantee: rank-revealing property (diagonal of $R$ non-increasing). Use: the axis menu shows the *k most mutually independent* usable axes. **E1**.

### 2.4 Projection, measurement, ablation

**LA9 — Readouts and token heat lanes.** Per-token $r_i(t)=\langle h_t,\hat v_i\rangle/\sigma_i$ and the **residual norm** $\lVert h_t-\sum_i r_i\sigma_i\hat v_i\rVert$ ("unexplained"). A focus monitor shows influence per sentence; Gimbal shows per-token, per-axis lanes aligned to the transcript (the editor's gutter). Guarantee: exact projections on captured activations. Caveat: probes/projections can mislead (projection ≠ cause) — label as *correlational*. **E2**.

**LA10 — Ablate / clamp.** Remove a component: $h\mapsto h-\langle h,\hat v\rangle\hat v$ (projection onto the orthogonal complement; idempotent: applying twice = once). **Clamp:** bound the projection $h\mapsto h+\text{strength}\cdot(\operatorname{clip}(\langle h,\hat v\rangle,a,b)-\langle h,\hat v\rangle)\hat v$ (as implemented in vllm-steering [T4]). Guarantee: idempotence; clamp keeps $\langle h,\hat v\rangle\in[a,b]$. Use: "never exceed formality 1.5σ" as a **guardrail**, not a push. **E2**.

### 2.5 Control-theoretic features from the response matrix

**LA11 — Behavioural response matrix & decoupler.** Estimate $M$ (prior art §6.7) by applying each control alone at a grid of strengths and scoring every axis's *realization* on generated text. Report:

- **κ(M)** (behavioural gimbal lock); **leakage** $L=\lVert M-\operatorname{diag}M\rVert_F/\lVert\operatorname{diag}M\rVert_F$.
- **Decoupler:** to hit a *target readout vector* $y$, solve $c=M^{+}y$ (Moore–Penrose pseudoinverse; ridge-regularized when κ large). This is textbook MIMO decoupling: the UI lets you type *targets* ("formality 0.2, terseness 0.8, caution 0.5") and Gimbal solves for knob settings, with a residual $\lVert Mc-y\rVert$ shown.
- **Closed-loop mode:** integral control $c_{k+1}=c_k+\eta\,M^{+}(y-\hat y_k)$ using measured readouts from the last generation (the prior-art loop, made numeric). Guarantee: converges for $0<\eta<2/\sigma_{\max}(M)^2$ if $M$ is accurate (gradient-descent argument); in practice $M$ is nonlinear/noisy ⇒ **E1** with clipping.

**LA12 — Dead knobs and unreachable targets (rank–nullity).** SVD $M=U\Sigma W^\top$. $\ker$ = control combinations with no measured effect (**dead knobs/stabilizer** — see G6); $\operatorname{coker}$ = readout directions no control can move (**unreachable targets**). Effective degrees of freedom $=\operatorname{rank}_\epsilon M$. Use: warn *"your 8 knobs have 5.3 effective degrees of freedom; targets T2 and T4 are not jointly reachable."* **E1**.

**LA13 — Subspace regression tests (principal angles).** When a model revision ships, recompute the pack's subspace and compare to the stored one via principal angles + behavioural eval. CI fails if angles/eval drift beyond thresholds ("steering CI", RQ6). **E1**.

**LA14 — Sweeps and dose–response.** Grid in coefficient (and layer); metrics: monotonicity (Spearman), saturation point, **fluency cliff** (perplexity under an unsteered reference model), instruction-following drop — AxBench-style trade-off shown as a Pareto strip [L8]. **E2**.

---

## 3. Why go beyond linear algebra?

Linear algebra gives bases, projections, and conditioning. It does **not** by itself give: (a) a principled notion of *when two descriptions of the same steering are the same*; (b) *symmetries you can exploit* (flip, rotate, undo, port); (c) *compositional structure* for scoped and scheduled steering; (d) *typed, verifiable plumbing* between backends. Groups, representations, modules and categories each supply one of these, and — importantly for this project — each comes with **laws that can be unit-tested or proved in Bend** ([05](05-formal-verification-bend2.md)).

---

## 4. Group theory (G)

*Detailed cards: [09 §4](09-lawful-steering-specification.md#4-group-theoretic-features).*

**Setup.** Let $G$ act on configurations (steering programs) or on activation space. Group axioms (closure, associativity, identity, inverse) correspond to product requirements: *compose*, *associative merge*, *neutral preset*, *undo*.

**G1 — Reflection "flip trait" (Householder).** $R_v=I-2\hat v\hat v^\top$. Properties: orthogonal, norm-preserving, **involution** ($R_v^2=I$), $\det=-1$. Use: a **Flip** command that negates a trait component while preserving $\lVert h\rVert$ (no magnitude blow-up), unlike subtracting a vector. Test: `R(R(h)) == h` to tolerance — also a Bend law on an exact-arithmetic model. **E1**. *Hypothesis: norm-preserving flips degrade fluency less than additive negation at equal effect (RQ6).*

**G2 — Plane rotation Dial ($SO(2)$).** Choose an orthonormal pair $(a,b)$ (e.g. *formal*, *casual*, made orthonormal by LA7); rotate the component of $h$ in span$(a,b)$ by $\theta$. Group law $R(\theta_1)R(\theta_2)=R(\theta_1+\theta_2)$: angles add **exactly**, inverse = $-\theta$, 360° = identity, norm preserved. This is the mathematically honest version of the *polar fan* control: the Dial's angle **is** a group element. Selective Steering uses rotation planes for norm-preserving control [T8]. Use: a circular control for continuous trade-offs between two named poles. **E1**; **H:** rotation > additive on fluency at equal effect.

**G3 — Steering stack as an abelian group.** Additive moves form $(\mathbb{R}^k,+)$: associative, commutative, identity 0, inverse $-c$. Features: **undo/redo as inverse**, **merge two presets by addition** (commutative, so merge order is irrelevant), **diff = subtraction**, **average** presets, "less of that" = add the inverse. Guarantee: exact *in intervention space*. Caveat made visible: the **model response is not a group homomorphism** (see G4). **E1** (trivially), **E2** for utility.

**G4 — Interaction residual (homomorphism defect).** Define $\varepsilon(c_1,c_2)=\operatorname{beh}(c_1+c_2)-\operatorname{beh}(c_1)-\operatorname{beh}(c_2)+\operatorname{beh}(0)$ (second finite difference). $\varepsilon=0$ for all pairs ⇔ behaviour is additive. Use: an **Interaction Map** heatmap over axis pairs; the Cockpit warns when you stack axes with large $\lVert\varepsilon\rVert$. This is the empirical analogue of the interference reported in [L12][L15]. **E2**.

**G5 — Commutator / order-sensitivity test.** Same-layer additive steering commutes exactly. Multi-layer or scheduled (sequential) interventions pass through nonlinear blocks, so $A\circ B\neq B\circ A$ in general. Test: $\lVert \operatorname{beh}(AB)-\operatorname{beh}(BA)\rVert$. StiCAS proves exact commutativity for *orthogonal-subspace* interventions in its framework [L11] — Gimbal tests that *as an empirical property of its own packs*. **E1**.

**G6 — Orbit–stabilizer for effective DOF and behavioural equivalence.** In the linear regime the *stabilizer* of a target behaviour is $\ker M$; orbit dimension $=\dim(\text{control space})-\dim\ker M=\operatorname{rank}M$ (rank–nullity as the linear orbit–stabilizer). Because steering vectors are non-identifiable [L10], Gimbal defines **behavioural equivalence classes** and a **behavioural hash** (hash of readouts + eval outputs on a fixed probe set). Use: dedupe near-identical packs; warn when two "different" presets are behaviourally the same. **E1**.

**G7 — Gauge fixing: the $\mathbb{Z}_2$ sign symmetry.** Eigenvectors and SVD directions are defined only up to $v\mapsto -v$. Without a convention, re-running discovery flips poles and silently inverts presets. Fix: positive pole := the one with larger mean projection on the *labelled positive set*; record in manifest. Guarantee: canonical representative per $\mathbb{Z}_2$-orbit. Boring and **high value**. **E1**.

**G8 — Orthogonal Procrustes port ($O(d)$).** To move a pack to a new model revision with the same hidden size: $R^\star=\arg\min_{R\in O(d)}\lVert RA-B\rVert_F$, solved by SVD of $BA^\top$ on paired activations of anchor prompts. Use: `gimbal port pack --from rev1 --to rev2`, always followed by behavioural validation (the transported vector is *a hypothesis*). **Transitivity test (C6):** $R_{A\to B}R_{B\to C}\approx R_{A\to C}$. **E0–E1**; different hidden sizes need a learned linear map — out of scope v1. **H:** works for minor revisions of the same family, fails across families.

---

## 5. Representation theory (R)

*Detailed cards: [09 §5](09-lawful-steering-specification.md#5-representation-theoretic-features).*

**Setup.** A representation $\rho:G\to GL(V)$ makes group elements act linearly on activation space. The linear representation hypothesis says concepts are linear; **R** asks: when does a *symmetry of the input* act (approximately) *linearly* on activations, so that harmonic analysis applies?

**Honest status:** equivariant-SAE work shows a single matrix $M_g$ can explain >98% of the variance of transformed activations for *synthetic image* autoencoders [L17]; we found **no evidence** this holds for LLM activations under code transformations. R-features are therefore gated behind a *measured validity check* (R4) and carry **E0** until it passes.

**R1 — Style factorial lab (group Fourier on $\mathbb{Z}_2^k$ = factorial ANOVA).** Take semantics-preserving code transformations with discrete states — naming (snake/camel), quote style, indentation (tabs/spaces), brace style, docstring on/off. The group is $\mathbb{Z}_2^k$; its characters are the Walsh–Hadamard functions. Generate the **full factorial** of a corpus, capture activations, and project onto each character:
$$\hat h_S=\frac{1}{2^k}\sum_{g\in\mathbb{Z}_2^k}\chi_S(g)\,h(g\cdot x)$$
- Main effects ($|S|=1$) = classic contrastive vectors; interactions ($|S|\ge2$) = **non-additivity, isolated**.
- Guarantee (exact, design-level): the design matrix is orthogonal ⇒ main-effect estimates are **unconfounded** (no aliasing) — *not* automatically orthogonal in $\mathbb{R}^d$; we state this precisely to avoid over-claiming.
- Use: a **Style Lab** that yields clean, unconfounded axes for code conventions, with interaction terms revealing which conventions entangle. **E0→E2.**

**R2 — Invariant vs equivariant split (semantic guard).** The *trivial-isotypic* component (invariant under all style transformations) should carry program semantics; nontrivial components carry style. Gimbal can use the invariant projection $P_0=\tfrac1{|G|}\sum_g\rho(g)$ as a **guard readout**: steering along style axes should leave $P_0 h$ ≈ unchanged. Test: unit tests still pass on generated code (ties to the verifier lane). **E0.**

**R3 — Schur-orthogonality certificate.** For a *unitary* representation, isotypic components of **non-isomorphic** irreducibles are mutually orthogonal for any invariant inner product — a *structural* orthogonality that does not rely on random-high-d accident. Use as a **certificate** *only* when R4 shows the representation is valid. **E0.**

**R4 — Representation-defect metric (the gate).** Estimate $\hat\rho(g)$ by least squares, then measure $\delta(g,h)=\lVert\hat\rho(g)\hat\rho(h)-\hat\rho(gh)\rVert_F/\lVert\hat\rho(gh)\rVert_F$ and the **fit $R^2$** per generator. If defect/fit are poor, **R1–R3 are disabled** and the UI says *"the symmetry is not linearly represented at layer ℓ"*. This turns a speculative theory into a **falsifiable test with a built-in off switch** — the main reason R is in the plan. **E0.**

**R5 — Character-table diagnostics.** Report multiplicities of irreps in the fitted representation; sparse multiplicity = interpretable decomposition. **E0.**

---

## 6. Module theory (M)

*Detailed cards: [09 §6](09-lawful-steering-specification.md#6-module-theoretic-features). M3 and M4 below are superseded (see the revision note).*

A module is a "vector space over a ring." Over $\mathbb{R}$ that is just a vector space, so module theory pays off only when the *scalars are richer*: integers, functions of position, masks, operators.

**M1 — ℤ-lattice quantization (exact arithmetic, hashable programs).** Express coefficients as integers in a fixed tick $\delta$ (e.g. $\delta=\sigma/8$): $c=n\delta,\ n\in\mathbb{Z}$. Presets form a **free ℤ-module** $\mathbb{Z}^k$: addition/subtraction exact, no float drift, canonical serialization ⇒ **content-addressed run IDs, perfect cache keys, reproducible diffs**. Generalizes the 5×3 grade quantization of the prior art (which exists to bound regenerations). Guarantee: exactness + canonical form. Cost: resolution limit (state it). **E1.**

**M2 — Coefficient fields and scope algebra (module over a ring of masks).** Let $T$ = token positions × layers × roles. Scalars act *pointwise*: the ring $\mathbb{R}^{T}$ acts on coefficient fields $c:T\to\mathbb{R}^k$. Its **idempotents** are 0/1 masks $e$ ($e^2=e$), and every idempotent splits any module: $\mathcal{M}=e\mathcal{M}\oplus(1-e)\mathcal{M}$ (Peirce decomposition) — *"steer the prefill and decode phases independently, and the pieces re-add to the whole"*. Concretely:
- **Scope algebra**: union, intersection, difference of scopes satisfy Boolean-ring laws (provable, [05](05-formal-verification-bend2.md)).
- **Automation lanes**: $c(t)$ as a curve (ramp, decay, pulse) — activation steering can change coefficient *per token without regenerating*, which prompt steering cannot (a genuine capability difference; a prompt-only loop must truncate and regenerate).
- Existing practice: vllm-steering's base/prefill/decode tiers [T4]; Saklas' `@after` scope [T5]. Gimbal formalizes and generalizes them. **E1.**

**M3 — Response complex: kernel/cokernel as exact sequence.** $0\to\ker M\to\mathbb{R}^k\xrightarrow{M}\mathbb{R}^m\to\operatorname{coker}M\to0$. This is LA12 restated; the module framing yields the *interface*: dead-knob list (kernel basis) and unreachable-target list (cokernel basis). **E1.**

**M4 — Cyclic submodule / propagation trace.** An injection at layer $\ell$ propagates through later blocks; to first order via Jacobians $J_{\ell\to\ell'}$. The span $\{v,Jv,J^2v,\dots\}$ is the cyclic $\mathbb{R}[J]$-module generated by $v$ (Krylov subspace). Use: **propagation trace** — measure where an injected vector is amplified or dies out across layers (empirical via later-layer readouts), informing *which layer to inject at*; relevant to findings that concepts span layers and composition works when each vector sits at its own layer [L16]. **E0.**

**M5 — Quotient presets ("relative to team baseline").** Presets as elements of $\mathcal{M}/\langle b\rangle$ (modulo a baseline submodule) = compare/share *deltas* from a team baseline; inheritance = submodule generated by parents. **E1.**

---

## 7. Category theory (C)

*Detailed cards: [09 §7](09-lawful-steering-specification.md#7-category-theoretic-features).*

Used as **engineering discipline**, not decoration: each construct yields a conformance test or a typed-editor rule.

**C1 — Control IR as a (symmetric) monoidal category; graph editor with typed ports.** Objects: *interfaces* (model, layer, hook, scope, unit). Morphisms: *steering transformations*. Sequential composition $\circ$ (do A then B); parallel composition $\otimes$ (independent axes). String diagrams = the **patch-graph editor**; types prevent illegal wiring (adding vectors from different models or hook points without an adapter). The **interchange law** $(f\otimes g)\circ(f'\otimes g')=(f\circ f')\otimes(g\circ g')$ holds *exactly* for additive same-layer ops on orthogonal axes and is an empirical test otherwise (= G5). **E1.**

**C2 — Backends as functors; functoriality defect.** Semantic functors: $\mathsf{Act}$ (activation edits), $\mathsf{Prompt}$ (natural-language rendering), $\mathsf{Decode}$ (logit bias/constraints), $\mathsf{Verify}$ (spec). A functor preserves composition: $F(g\circ f)=F(g)\circ F(f)$. Gimbal's **conformance suite** tests this as a property: compile-compose vs compose-compile. Expectation: **exact for $\mathsf{Act}$ at one layer, approximate for $\mathsf{Prompt}$**; the *measured gap* is a direct, per-backend **interference metric** and the empirical content of "conditioned, not summed". **E1.**

**C3 — Lens laws for read/write (serving-stack conformance).** At an injection site, *get* (readout) and *put* (inject) form a lens. For unit $\hat v$ and exact injection: $\operatorname{get}(\operatorname{put}(c,h))=\operatorname{get}(h)+c\cdot\sigma$ (PutGet), $\operatorname{put}(\operatorname{get}(h)\!-\!\operatorname{get}(h),h)=h$ (identity). `gimbal check server` runs these on a live endpoint to prove **it implements steering correctly** (right layer, right hook, correct normalization, no off-by-one in prefill/decode). Downstream layers do not obey the law; only the site does. Extremely practical for third-party servers. **E1.**

**C4 — Sheaf-style gluing for scoped steering.** Local sections = controls over overlapping scopes; gluing requires agreement on overlaps. **Conflict detector**: two terms on the same axis with overlapping scope and different coefficients ⇒ explicit resolution (sum, last-wins, error) shown in the UI. **E1.**

**C5 — Galois connection for spec refinement.** Specs ordered by implication, acceptable-output sets ordered by inclusion; a stronger spec yields a smaller accepted set (antitone). Law: *tightening a law never enlarges the set of accepted programs* — provable for finite models and used to reason about **spec strength** ([05](05-formal-verification-bend2.md)). **E1.**

**C6 — Ports as morphisms; transitivity defect.** Treat (model, layer) activation spaces as objects and Procrustes ports as morphisms; **composition consistency** (G8) quantifies how well a pack survives a chain of model updates. **E0.**

---

## 8. Feature catalog (index)

| ID | Feature | Structure | Guarantee | Backends | Evidence | Phase |
|---|---|---|---|---|---|---|
| LA1 | σ-units | normalization | by construction | Act | E1 | 1 |
| LA2 | Norm budget + clamp | norm ball | hard cap | Act | E1 | 1 |
| LA3 | Axis discovery + stability | spectral thm, Davis–Kahan | orthonormal basis; stability stars | lab | E1 | 1 |
| LA4 | Signal-vs-noise axes | generalized eigen | Rayleigh optimum | lab | E1 | 2 |
| LA5 | Metric choice (whitened/causal) | inner products | exact change of basis | lab | E1 | 2 |
| LA6 | Gram matrix / κ gauge | Gram | exact | all | E1 | 1 |
| LA7 | GS/Löwdin with locks | QR | $Q^\top Q=I$ | Act | E1 | 2 |
| LA8 | Pivoted-QR menu | rank-revealing QR | volume-greedy | lab | E1 | 2 |
| LA9 | Token heat lanes + residual | projection | exact | Act | E2 | 1 |
| LA10 | Ablate / clamp | projection | idempotent / bound | Act | E2 | 2 |
| LA11 | Response matrix M, decoupler, closed loop | pseudoinverse | residual reported | all | E1 | 2 |
| LA12 | Dead knobs / unreachable targets | rank–nullity | exact on M | all | E1 | 2 |
| LA13 | Subspace regression CI | principal angles | thresholded | lab/CI | E1 | 3 |
| LA14 | Dose–response / Pareto | experiment design | metrics | all | E2 | 1 |
| G1 | Flip (Householder) | reflection | involution, norm | Act | E1 | 3 |
| G2 | Rotation Dial | SO(2) | angles add | Act | E1 | 3 |
| G3 | Stack as abelian group | $(\mathbb{R}^k,+)$ | undo/merge/diff | all | E1 | 1 |
| G4 | Interaction map | homomorphism defect | measured | all | E2 | 2 |
| G5 | Order-sensitivity test | commutator | measured | Act | E1 | 3 |
| G6 | Effective DOF + behavioural hash | orbit–stabilizer | rank | all | E1 | 2 |
| G7 | Sign gauge-fixing | $\mathbb{Z}_2$ | canonical | lab | E1 | 1 |
| G8 | Procrustes port | $O(d)$ | SVD optimum | lab | E0 | 4 |
| R1 | Style factorial lab | $\mathbb{Z}_2^k$ Fourier | unconfounded effects | lab | E0 | 4 |
| R2 | Semantic invariant guard | trivial isotype | projector | Act | E0 | 4 |
| R3 | Schur-orthogonality cert | unitary reps | structural | lab | E0 | 4 |
| R4 | Representation-defect gate | hom. defect | falsifiable | lab | E0 | 4 |
| R5 | Character diagnostics | characters | — | lab | E0 | 4 |
| M1 | ℤ-lattice programs | free ℤ-module | exact, hashable | all | E1 | 1 |
| M2 | Scope algebra + automation lanes | Boolean ring module | Peirce split | Act | E1 | 2–3 |
| M3 | Response complex UI | exact sequence | — | all | E1 | 2 |
| M4 | Propagation trace | Krylov / cyclic module | — | Act | E0 | 4 |
| M5 | Quotient presets | quotient module | — | all | E1 | 3 |
| C1 | Typed patch-graph editor | symmetric monoidal | well-typed wiring | UI | E1 | 3 |
| C2 | Functoriality conformance | functors | tests | all | E1 | 2 |
| C3 | Lens-law server check | lenses | PutGet | Act | E1 | 2 |
| C4 | Scope-conflict detector | sheaf gluing | overlap agreement | all | E1 | 2 |
| C5 | Spec-strength monotonicity | Galois connection | antitone | Verify | E1 | 3 |
| C6 | Port transitivity defect | category of ports | measured | lab | E0 | 4 |

## 9. Concrete developer use cases (what the features are *for*)

| Use case | Controls | Why it needs the structure |
|---|---|---|
| **Match a house style** (naming, comment density, idiom: functional vs imperative, error-handling strictness) | LA7 locks on "correctness-caution"; R1 Style Lab; G3 presets in repo | Unconfounded axes; presets reviewable as diffs |
| **Calibrate a review bot** (pedantry ↔ pragmatism, severity calibration) | LA11 decoupler to hit target readouts; verifier lane for factual claims | Targets, not knobs; ground truth from checkers |
| **Agent behaviour tuning** (tool-eagerness, confirmation-seeking, verbosity, hedging) | M2 scopes (prefill/decode/tool turns); automation lanes | Different phases need different push |
| **Reduce sycophancy / over-confidence** | LA10 ablate/clamp; LA9 monitors | Guardrail semantics, not additive push |
| **Regression-test behaviour across model upgrades** | LA13, G6 hash, G8 port | "Steering CI" |
| **Spec-guided code generation** | Verifier as realization; "rigor" axis | Sound checker closes the loop ([05](05-formal-verification-bend2.md)) |
| **Validate a third-party steering server** | C3 lens check, C2 conformance | Catches silent normalization/layer bugs |
| **Safe sharing** | LA2 caps, M1 hashes, pack signing | Supply-chain + misuse control |

## 10. "Only from the abstractions"? — what is actually lost without them

| Feature | Ad hoc version | What it loses |
|---|---|---|
| Undo/merge/diff of presets | JSON merge heuristics (prior art §12.4: strength-weighted mean, `max`) | Associativity/commutativity; merge-order bugs; "not addition" |
| Cache key | hash of float JSON | Float drift; non-canonical equal programs |
| Rotation Dial | scale two vectors with sin/cos by hand | Norm preservation, additive angles, defined inverse |
| Menu independence | name exclusion | Detection of collinearity (the gimbal-lock case) |
| Scope handling | per-feature flags | Provable distribution/decomposition laws; conflict detection |
| Backend portability | per-backend glue | A test that *quantifies* how lossy a backend is |
| Server validation | trust the docs | Machine-checkable read/write laws |
| Equivalence of vectors | cosine similarity | Behavioural equivalence classes under non-identifiability |

So the defensible claim is: **these features exist as *guarantees* only when the structure is implemented; approximations of the *behaviour* can be hacked together without it.**

## 11. Where the mathematics will probably disappoint (pre-mortem)

1. Orthogonalization may help geometry but not behaviour (H-LA7 false) — then LA7 ships as an *option*, and the κ(M)-based features (LA11–12) carry the weight.
2. R-features may fail the R4 gate for every code symmetry we try — then Section 5 becomes a negative-result paper and the features stay disabled.
3. σ-calibration may not equalize behavioural effects across axes — then per-axis dose–response curves, not σ, become the user-facing unit.
4. Per-layer composition ([L16]) may dominate everything — then layers become first-class in the UI earlier than planned.
