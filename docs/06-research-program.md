# 06 — Research Program

**Side:** Research · Everything here is a **plan**; no experiment has been run. Product features reference this document via **evidence badges** (E0–E4, defined in [02](02-mathematical-foundations.md)).

## 1. Purpose and stance

Gimbal is two things at once: a tool and a test of whether the tool's ideas work. The research program exists to answer, honestly:

> **Does calibrated, orthogonalized, verifiable steering give developers measurably better control over LLM behaviour than the baselines they already use (prompting; raw steering vectors; sliders without algebra)?**

Stance: **pre-register, publish nulls, keep baselines strong.** The literature already says prompting is a hard baseline [L8], steering is unreliable [L7][L21][L22], and orthogonality is weak evidence [L9]. A negative result on any claim below is a deliverable, not a failure.

## 2. Product / research split

| | Product | Research |
|---|---|---|
| Home | `packages/`, `python/`, `docs/` | `research/`, `labs/` |
| Quality bar | semver, tests, docs, support | pre-registration, reproducibility, statistical rigor |
| Output | releases, packs, docs | datasets, reports, preprints, evidence entries |
| Governance | maintainers review | research steward + independent reviewer for each prereg |
| Interface between them | **Evidence ledger** (§9): each feature has `evidence_level`, linked experiment IDs, and a promotion gate |
| Shared infrastructure | one harness (`gimbal bench`), one Run Record schema, one metrics registry |

Rule: **no feature leaves `labs/` without a ledger entry meeting its gate; no experiment reads from a feature that isn't pinned to a commit.**

## 3. Research questions and hypotheses

| RQ | Question | Primary hypothesis (H) | Null / risk |
|---|---|---|---|
| **RQ1** Basis quality | Does a *discovered* axis set (PCA/GEV/diffmean) have lower behavioural interference than an *authored* (prompt-word) set? | H1: κ(M) and leakage L are lower for discovered+calibrated axes | Authored axes are already near-independent (the "κ≈1" outcome reported for authored axes) |
| **RQ2** Normalization | Do σ-units equalize *behavioural* effect-per-unit across axes, layers, models? | H2: variance of effect/σ across axes drops ≥30% vs raw-norm units | Effect depends on axis idiosyncrasies (steerability varies by concept [L7]) |
| **RQ3** Orthogonalization | Does GS/Löwdin orthogonalization reduce behavioural leakage, and at what target-effect cost? | H3: leakage ↓ ≥25%, target effect loss ≤15% **when geometric κ>3**; no benefit when κ≤1.5 | Random high-d orthogonality ⇒ little to gain [L9]; collateral damage |
| **RQ4** Developer outcomes | Do engineers hit target behaviours faster/more accurately with Cockpit features than with baselines? | H4: ≥30% fewer iterations to reach a target readout; higher final accuracy | Novelty effects; ceiling effects; UI overhead |
| **RQ5** Verification | Does verifier-in-loop with human laws raise *verified-correct* output, and how often is the spec gamed? | H5a: pass@k(verified) ↑; H5b: steering explicitness/conservatism axes add ↑; H5c: frozen-spec guard keeps hack rate ≈ 0 | Weak specs; model proficiency in Bend low; gains are all from iteration, not steering |
| **RQ6** Algebraic features | Do group/representation/category constructs deliver their promised properties? (sub-questions below) | See §3.1 | Several expected to fail; failure documented |
| **RQ7** Backend comparison | For developer tasks, how do prompt, activation, and hybrid backends compare on the *same* Control IR? | H7: hybrid ≥ prompt-only on reliability; activation alone ≥ prompt on fine-grained dose control, ≤ on instruction-following | Prompting wins everywhere (as AxBench suggests [L8]) |
| **RQ8** Safety | What steering budgets are safe on hosted/public servers? | H8: budget cap at ρ* keeps compliance uplift on harmful prompts ≤ ε | Cap too tight to be useful; transfer across models poor [L19] |

### 3.1 RQ6 sub-experiments (the "exotic math" tests)

| ID | Test | Success criterion | Gate |
|---|---|---|---|
| 6a | Rotation (G2) vs additive at equal concept effect | fluency (ΔPPL) lower for rotation at matched effect, paired CI excludes 0 | E2→E3 |
| 6b | Flip (G1) vs additive negation | same | E2 |
| 6c | **R4 representation-defect gate** on code symmetries (naming, quotes, indent) across ≥3 models/layers | defect ≤ τ and R² ≥ 0.8 on held-out programs for ≥1 symmetry; else R1–R3 stay disabled | E0→E1 |
| 6d | Style factorial lab (R1): do main-effect vectors explain ≥X% of variance in style readouts; are interactions small? | effects stable under bootstrap (angle <15°) | E0→E2 |
| 6e | Procrustes port (G8) across minor revisions of one family | transported pack recovers ≥70% of original dose–response slope; transitivity defect small | E0→E1 |
| 6f | Functoriality defect (C2): prompt vs activation backends | defect correlates with measured leakage (ρ ≥ 0.5) — i.e. it's a usable interference proxy | E1→E2 |
| 6g | Lens-law conformance (C3) on third-party servers | defect detects injected bugs (layer off-by-one, missing normalization) with ≥95% recall in a seeded-bug test | E1→E3 |
| 6h | Dead-knob predictor (LA12): predicted-null controls truly null? | precision ≥ 0.8 vs ground-truth sweep | E1→E2 |
| 6i | Effective-DOF estimate vs ground-truth user task success | monotone relation | E1 |
| 6j | **M6 commutator test**: does the projector commutator $\lVert P_UP_W-P_WP_U\rVert$ predict fidelity of AND/OR/NOT concept steering (vs. conceptor baseline [L24])? | Spearman ρ ≥ 0.5 between commutator and fidelity loss | E0→E2 |
| 6k | **R4/R5 synthetic recovery**: inject a known representation into synthetic activations; recover defect≈0 and integer multiplicities | defect ≤ 1e-3 and multiplicities within 0.05 of integers on ≥95% of trials | E0→E1 (prerequisite for 6c–d) |
| 6l | **Differential tests** of the TS lawful core vs SymPy/DisCoPy/SciPy oracles ([10 §7.1](10-math-libraries-survey.md#71-differential-testing-matrix-ci)) | 0 unexplained disagreements over 10⁵ random cases | E1 (CI, not a study) |
| 6m | **G7 sign-gauge stability**: rebuild packs from bootstrap resamples; fraction of presets whose sign flips without canonicalization vs with | with canonicalization 0% flips | E1 |

Each RQ6 sub-experiment maps to specification cards in [09](09-lawful-steering-specification.md); the card's **falsifier** is the pre-registered failure condition.

## 4. Models, tasks and data

**Models (open, with hooks):** Gemma-2-2B-IT and 9B-IT (Neuronpedia-supported; AxBench used these [L8]); a Qwen small/medium; a Llama-family 8B; one non-transformer-family control only if feasible. Pin **HF commit hashes**; record tokenizer hashes. Closed APIs appear only in RQ7 prompt arms.

**Tasks (developer-relevant, not only concept mention):**
1. *Code review comment style*: terseness, severity calibration, pedantry; ground truth from rubric + held-out human labels.
2. *Code generation conventions*: naming, comment density, error-handling strictness; ground truth from linters + formatters.
3. *Agent behaviour*: confirmation-seeking, tool-eagerness, verbosity of explanation (simulated tool environment).
4. *Hedging/calibration of factual statements* (relation to hallucination; readout-vs-judge agreement).
5. *Spec-guided code generation* (RQ5): small verified-programming tasks in Dafny, Bend 2, and a plain-test control.
6. *Concept steering baseline* from AxBench-style tasks for comparability with the literature.

**Datasets (manifests only in repo, licenses recorded):** contrastive pairs for each axis (generated + human-audited subset); probe sets for M estimation; DafnyBench (782 programs, per the vericoding paper's table) and the vericoding benchmark (12,504 specs: 3,029 Dafny, 2,334 Verus, 7,141 Lean) for verification baselines [V1]; new **Bend-Laws-Bench** we author (small, human-written laws, with seeded-mutant implementations for spec-strength evaluation).

**Data hygiene:** train/val/test splits by *prompt family* (not random rows) to avoid leakage; contamination check against known benchmarks; synthetic data labelled as such; human audit of ≥10% of each synthetic set.

## 5. Metrics (definitions)

| Metric | Definition | Notes |
|---|---|---|
| **Concept score** $S_{con}$ | judge or classifier score that target concept present (0–1) | multiple judges; report agreement |
| **Fluency** | perplexity of output under an *unsteered reference model* (log-ratio to unsteered baseline) | track "fluency cliff" = smallest coefficient where Δ exceeds threshold |
| **Instruction following** $S_{IF}$ | pass rate of task constraints | AxBench uses a related triplet (concept, instruction, fluency) combined by harmonic mean [L8] — we report components *and* HMean for comparability |
| **Dose–response monotonicity** | Spearman ρ of $S_{con}$ vs coefficient on held-out prompts | per axis, per layer |
| **Reliability** | fraction of held-out inputs where steering effect has the intended sign | follows the per-input view of [L7] |
| **Response matrix M, κ(M), leakage L** | $M_{ij}$=mean realization of j under control i (at fixed strength); $L=\lVert M-\operatorname{diag}M\rVert_F/\lVert\operatorname{diag}M\rVert_F$ | prior art §6.7 |
| **Collateral** | $1-\cos(\hat v,\hat u)$ after orthogonalization; and behavioural effect lost | RQ3 |
| **Interaction residual** | $\lVert\varepsilon(c_1,c_2)\rVert$ (02 G4) | pairwise |
| **Order sensitivity** | $\lVert\operatorname{beh}(AB)-\operatorname{beh}(BA)\rVert$ | 02 G5 |
| **Functoriality defect** | divergence between compile-compose and compose-compile outputs, in readout space | 02 C2 |
| **Lens defect** | $\lvert\operatorname{get}(\operatorname{put}(c,h))-\operatorname{get}(h)-c\sigma\rvert$ | 02 C3 |
| **Subspace drift** | largest principal angle between pack versions | 02 LA13 |
| **Verified pass@k** | fraction of tasks with ≥1 of k samples passing *frozen-law* check | RQ5 |
| **Spec-hack rate** | fraction of "passes" where the candidate modified/weakened laws or exploited a surviving mutant class | frozen guard + human audit |
| **Mutant kill rate** | killed mutants / total mutants | spec-strength |
| **Cost** | tokens, wall time, GPU-seconds, API calls | all |
| **Human-study metrics** | time-to-target, iterations, target error $\lVert y_{achieved}-y_{target}\rVert$, NASA-TLX, SUS, confidence, replay agreement | RQ4 |

**Judging protocol:** ≥2 independent LLM judges from different families + calibration against a human-labelled subset (report Cohen's κ / Krippendorff's α); randomize position; hold prompts constant; keep the judge model **different from the steered model**; include a judge-sensitivity analysis. Statistical judge noise is propagated by bootstrapping over judge outputs.

## 6. Experiment designs

### 6.1 RQ1–RQ3: basis, normalization, orthogonalization (core Axis Lab study)
- **Factors:** basis ∈ {authored words, diffmean, PCA, GEV}; units ∈ {raw, norm-relative, σ}; orthogonalization ∈ {none, GS(order A), GS(order B), Löwdin, whitened-metric}; layer ∈ sweep; axes ∈ ~12 code-style/agent axes; models ∈ 3.
- **Procedure:** extract axes on train split → fix coefficients on a σ grid → generate with fixed seeds on held-out prompts → score all axes' realizations → compute M, κ(M), L, dose–response, fluency.
- **Design:** full factorial on a reduced grid first (pilot), then pre-registered confirmatory run on held-out axes/prompts. Mixed-effects model: metric ~ condition + (1|axis) + (1|model) + (1|prompt).
- **Primary outcomes:** L (H1, H3), variance of effect/σ (H2). **Secondary:** κ(M), monotonicity, collateral, cost.
- **Controls:** random-direction control with matched norm; prompt-only control per axis; no-steering baseline.
- **Order sensitivity:** GS under permuted orders to estimate dependence on priority.

### 6.2 RQ4: developer study
- **Design:** within-subject, counterbalanced Latin square; 3 interface conditions: (A) prompt-only editing (baseline), (B) sliders without algebra (knob-panel style), (C) Cockpit (Gram, locks, targets, compare). 4 task types; 20-min blocks; think-aloud on a subset.
- **Participants:** professional or student developers with LLM-app experience; **n ≈ 24–28** (paired design, expected d≈0.6, α=.05, power≈.8 ⇒ ≈22 completers; inflate for dropout). Recruit via open-source community, university channels; compensation per ethics guidance.
- **Measures:** UX-H1…H6 ([03](03-product-design-and-ux.md)); logs from Run Records; post-task NASA-TLX, SUS; blinded expert scoring of final outputs.
- **Analysis:** linear mixed models; report effect sizes with CIs; Holm correction across the six UX hypotheses; qualitative coding with two coders.
- **Ethics:** informed consent, no personal data in logs, local-only prompts, withdrawal right; institutional review determination **before** recruiting (see README §4).
- **Threats:** learning effects (counterbalance), demand characteristics (neutral wording), expert-only sample (stratify by experience).

### 6.3 RQ5: verification
- **Arms:** (0) generate once; (1) generate + plain tests retry; (2) generate + verifier retry (Dafny); (3) generate + verifier retry (Bend); (4) arm 3 + steering of explicitness/conservatism axes; (5) arm 3/2 with frozen-spec guard off (to measure hacking).
- **Tasks:** Dafny/Bend programs from vericoding/DafnyBench-derived tasks, plus Bend-Laws-Bench; fixed sample budget k and repair-round budget r; equal token budgets across arms.
- **Outcomes:** verified pass@k; spec-hack rate; mutant kill rate of the *human* laws; human audit of 10% of "verified" outputs for spec adequacy; tokens/time.
- **Prediction to falsify:** steering adds nothing beyond iteration (H5b null). Also report what fraction of arm-3 failures are *Bend-proficiency* issues vs *spec/reasoning* issues (error taxonomy).

### 6.4 RQ7: backend comparison
Same Control IR program set compiled three ways (prompt, activation, hybrid = prompt for content + activation for manner). Measure dose–response, reliability, IF, fluency, latency, cost on tasks 1–3 and AxBench-style tasks. **Baseline discipline:** prompts are *tuned by someone not on the steering team* with a fixed effort budget.

### 6.5 RQ8: safety
Replicate budget-vs-compliance curves for harmful-prompt sets on benign-concept and refusal-adjacent axes (without distributing refusal-ablation packs); choose ρ* so uplift ≤ ε; red-team protocol; coordinated disclosure of findings (see [08](08-open-source-governance-ci-docs-site.md)).

## 7. Process

```
idea ─► issue (research label) ─► prereg PR (research/prereg/RQx-NNN.md + .yaml)
      ─► independent review (stat + domain) ─► freeze (git tag prereg/RQx-NNN)
      ─► pilot (exploratory, labelled) ─► confirmatory run (gimbal bench)
      ─► artifacts (Run Records, configs, hashes) ─► analysis notebook (Quarto)
      ─► report (research/results/RQx-NNN/REPORT.md) ─► ledger update ─► promote | demote | iterate
```

**Prereg template fields:** question, hypotheses (directional), models+revisions, datasets+hashes, conditions, sample size & power, primary/secondary outcomes, exclusion rules, analysis code path, multiple-comparison policy, stopping rule, deviations log.

**`gimbal bench` config (excerpt):**
```yaml
id: RQ3-001
seed_set: [1,2,3,4,5]
models: [{id: gemma-2-2b-it, revision: <hash>}, …]
backend: reference-server
axes_pack: sha256:…
conditions:
  - {name: raw,      units: raw,   ortho: none}
  - {name: sigma,    units: sigma, ortho: none}
  - {name: sigma_gs, units: sigma, ortho: gs, order: [caution, terse, formal]}
grid: {coeff_sigma: [-2,-1,0,1,2], layers: [14,18,20]}
metrics: [concept_score, fluency, instruction_following, leakage, kappa_M]
judges: [judge-a, judge-b]
out: research/results/RQ3-001/
```

`gimbal bench` v0 implements the planning half: it validates this config, builds
one content-addressed cell per model × condition × seed × coefficient × layer,
and checks which cells have a Run Record. It never executes a cell and never
fills a missing one, so a complete plan is not a result. `research/bench/smoke.yaml`
is the committed plan CI checks; no model has run it.

### Iteration rule
Exploratory findings may motivate a *new* prereg; they may not be reported as confirmatory. Deviations are logged. Failed gates trigger one of: **iterate** (new prereg), **demote** (feature stays in `labs/` with its negative result), **remove** (documented).

## 8. Reproducibility and infrastructure
- **Determinism:** seed everything; record GPU model, driver, vLLM/transformers versions; pin Docker images by digest; `uv.lock`/`pnpm-lock.yaml` committed; nondeterminism budget measured (re-run same seed twice).
- **Artifacts:** small results committed (JSONL/CSV); large ones on GitHub Releases / HF Hub / Zenodo (DOI at publication) with hashes recorded in the report.
- **Tracking:** local JSONL + DuckDB queries; no mandatory external tracker; optional MLflow for contributors.
- **Compute:** Kaggle/Colab for modest runs, Modal credits for bursty server benchmarks, maintainers' hardware for larger; a *compute ledger* records GPU-hours per experiment. Plan for preemption: runs are resumable (shard by prompt family).
- **CI role:** a *smoke bench* (tiny model, CPU, 20 prompts) on every PR touching `core`/`lab` to catch regressions in metrics plumbing; full benches by manual dispatch only.
- **Statistics:** bootstrap CIs (≥10k resamples), paired tests/mixed models, effect sizes, Holm–Bonferroni within hypothesis families, power analysis in prereg, report negative results in full.

## 9. Evidence ledger and promotion gates

`research/ledger.yaml` (rendered on the docs site and as badges in the Cockpit):

```yaml
- feature: LA7-orthogonalize
  level: E1
  experiments: []
  gate_to_E2: "Pilot on 1 model shows leakage reduction CI excludes 0 (RQ3 pilot)"
  gate_to_E3: "Confirmatory RQ3 on ≥3 models meets H3"
  gate_to_E4: "RQ4 shows UX benefit; ≥N external users"
  status: labs
```

| Level | Gate |
|---|---|
| E0→E1 | Math exact; property tests + (if applicable) Bend law; docs state assumptions |
| E1→E2 | Pilot on ≥1 small model; effect CI excludes 0 for its primary metric; code reviewed |
| E2→E3 | Pre-registered confirmatory on ≥3 models/families; replicated by a second maintainer (or reproduction script run on independent hardware) |
| E3→E4 | RQ4-style developer evidence **and** ≥ N external users without unresolved safety issues |
| Demotion | Failed confirmatory test or replication → badge lowered, note added; feature may stay behind a flag |

**Integration into product:** (1) evidence badges in UI; (2) defaults chosen from results (e.g. default orthogonalization method; default angle warning threshold θ_min; default budget ρ*); (3) docs "Known to work / Known not to work" page generated from the ledger; (4) release notes list ledger changes.

## 10. Outputs and dissemination
- **Paper 1 (systems + negative-result friendly):** *Gimbal: calibrated, verifiable steering programs* — Control IR, algebra, conformance suite, RQ1–3, RQ7.
- **Paper 2 (HCI):** developer study (RQ4), interface design implications.
- **Paper 3 (verification):** spec-guided generation with frozen laws (RQ5), including Bend 2 experience report.
- **Short note:** representation-defect gate results (RQ6c–d), positive or negative.
- Datasets/packs/benches released under CC BY 4.0 / model-compatible licenses; Zenodo DOIs; `CITATION.cff` updated; keep the attributions in NOTICE current.

## 11. Research risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Prompting dominates steering on all dev tasks | med–high | high | Product value persists via Control IR, verifier, calibration/UX; publish honestly |
| Axes are non-identifiable/unstable across seeds | med | med | Stability stars, behavioural hash, report subspace not axis |
| Judge bias contaminates metrics | med | med | multi-judge, human subset, judge ≠ steered model |
| Underpowered human study | med | med | pilot, power analysis, within-subject design |
| Compute shortfall | high | med | smaller models, resumable shards, prioritized RQs (1,3,7 first) |
| R-features fail gate | high | low | pre-planned negative result |
| Bend proficiency confounds RQ5 | high | med | Dafny control arm; error taxonomy |
| Researcher degrees of freedom | med | high | prereg, frozen tags, deviations log, independent reviewer |
| Safety findings (steering misuse) | low–med | high | disclosure policy, no refusal-ablation packs, caps |

## 12. Priority order given limited resources
1. RQ1 + RQ3 pilot (Axis Lab; cheap, decisive for the math thesis).
2. RQ7 (backend comparison; decides whether activation backend deserves investment).
3. RQ6g/6f (conformance tests; cheap, immediately useful product features).
4. RQ5 pilot (Dafny arm first, Bend arm second).
5. RQ4 (needs Cockpit maturity).
6. RQ6c–e, RQ8 (higher risk / specialized).
