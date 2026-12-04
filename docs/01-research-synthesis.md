# 01 — Research Synthesis

**Side:** Research · **Status:** draft, 4 Dec 2026 · **Evidence key:** *(cited)* retrieved this session · *(background)* from prior knowledge, verify · **H** = hypothesis

## 1. What the prior art establishes

The prior art [S1][S2] is a radial-knob steering prototype (MIT-licensed; the notice lives in `NOTICE`, and no code was reused). Its most valuable property is that it separates **Present / Absent / Proposal**, which is the habit Gimbal keeps. The findings Gimbal builds on:

| Finding in [S2] | Consequence for Gimbal |
|---|---|
| No eigen-decomposition, covariance, embeddings, or tensor library exist; the "vector" is `Control[]` of `{dimension, position, strength}` | The algebra layer is greenfield; nothing to migrate |
| Three different things are called "vector": input gesture vector, knob polar vector, semantic "future vector" | Gimbal keeps these separate in naming: *gesture*, *dial*, *program* |
| Independence is enforced only by **name exclusion** (`takenOf`); near-parallel axes (e.g. `tension`/`pace`) go undetected | Gimbal's first feature is a **Gram matrix + κ gauge** |
| Strength is a prompt word (slight/moderate/strong), quantized 5×3 = 15 states | Quantization is a feature (cache-friendly, reproducible) — keep it as a ℤ-lattice, add continuous σ-units underneath |
| Verification = a decision-model probability; confidence ≥ 0.8 pins the control | Generalize to a **RealizationSource** interface with sound and statistical implementations |
| Six seams (`TextSource`, `AttentionSource`, `DimensionSource`, `RealizationSource`, `RelevanceSource`, `InfluenceSource`), all `AsyncIterable` + `AbortSignal` | Adopt the seam style; add `SteeringBackend` and `AxisSource` |
| §6.7: diagnostic matrix `M_ij = E[delivery of j | control i applied]`, κ(M); §12.2: replace authored basis with eigenvectors; "the real blocker is infrastructure, not UI" | These three paragraphs are effectively Gimbal's thesis; the plan operationalizes them |
| Load-bearing invariants (§11): single writer, never rewrite text before the knob, monotone pin latch, sentence spans tile the text, serialized API calls | Candidates for machine-checked laws ([05](05-formal-verification-bend2.md)) |
| The prior art's `Steering` is *conditioned*, not *summed* ("conditioned rather than summed") | The central semantic gap: summation only exists in activation space |

**What we deliberately do not inherit:** realtime-regeneration-by-scrubbing as the main loop (a writer's interaction); the radial knob as the *only* input (kept as an optional Dial, see [03](03-product-design-and-ux.md)); text-only focus.

## 2. The landscape of steering, as of Dec 2026

### 2.1 Methods
- **Additive steering / activation addition / CAA / RepE** — add a (contrastive-mean or PCA) direction to the residual stream *(background: Turner et al. 2023; Zou et al. 2023; Rimsky/Panickssery et al. 2023)*. Extraction via difference-of-means is the workhorse; "DiffMean" and PCA both appear in current toolkits [T3][T7].
- **Directional ablation** — project out a direction; used for refusal *(background: Arditi et al. 2024)*.
- **Conditional steering (CAST)** — a *condition vector* decides when steering fires [L20] (cited).
- **SAE feature steering** — steer sparse-autoencoder features (Neuronpedia/Gemma Scope, Goodfire) [T1][T2].
- **Learned / subspace / flow methods** — ReFT-style subspace steering [L13], steering vector *fields* that are context-dependent [L14], flow-based FLAS [L18].
- **Manifold & rotation steering** — fit a surface through concept centroids; rotate in a plane to stay norm-preserving [T5][T8] (cited from tool docs).

### 2.2 What the evidence says (read this before building anything)

| Claim | Evidence | Implication |
|---|---|---|
| Representation steering lags prompting on a large concept-steering benchmark | AxBench [L8]: prompting best, then finetuning; SAEs weak. Higher steering strength raises concept incorporation but monotonically degrades fluency/instruction-following [L18 summary] | The baseline for every Gimbal experiment is **prompting**; a UI must show the fluency cost live |
| A 2026 learned method beats prompting on AxBench | FLAS preprint [L18] (held-out HMean 1.015/1.113 vs prompting 0.762/1.091 on Gemma-2-2B/9B-IT as reported) | Unreplicated, learned-per-model; do not rely on it |
| Steering vectors are unreliable in-/out-of-distribution; some concepts unsteerable or anti-steerable | Tan et al. [L7]; "Understanding (un)reliability" [L21]; "Steering off Course" [L22] | Dose–response + per-input reliability must be first-class metrics |
| Multi-attribute composition interferes | EMNLP-2026 papers: interference-aware allocation [L12]; SVF [L14]; MSRS orthogonal subspaces [L13]; StiCAS: separate orthogonal subspaces per concept give *exact commutativity* [L11] (cited) | Orthogonalization is plausible, not proven; *learned* orthogonal frames outperform naive composition in those papers |
| Additive composition can work when each vector sits at its own best layer; vectors were found approximately orthogonal | Sept 2026 study across four instruction-tuned models, ≤3 attributes [L16] (cited) | Layer-aware composition is a design requirement (per-layer coefficients) |
| Feature composition has structural instability (correlation-induced drift under ReLU, principal-angle limits) | [L15] (cited) | Report **principal angles**, not only pairwise cosines |
| Orthogonality of concepts is weak evidence in high-d | Random concepts become nearly orthogonal (Golechha & Nandi, via survey [L9]) | Use *behavioural* leakage as the primary criterion |
| Linear-representation geometry: causal inner product; hierarchical concepts orthogonal; categorical concepts are simplices/polytopes | Park et al. [L5][L6] (cited) | Use a *whitened* metric option; categorical axes (a "choice" dimension) are polytopes, not lines |
| Steering vectors are non-identifiable (equivalence classes of behaviourally identical vectors) | [L10] (cited) | Motivates group-theoretic gauge-fixing and behavioural hashing ([02 §4](02-mathematical-foundations.md#4-group-theory-g)) |
| Control-theoretic framings of steering exist | Activation-LQR (local linearity of LLMs enables model-based optimal control, arXiv:2604.19018) and PID steering (openreview; code at dungnvnus/pid-steering) treat steering as control synthesis and note that per-layer algebraic ops (addition, affine maps, rotations) ignore how perturbations propagate | Supports Gimbal's closed-loop decoupler (LA11) and its explicit T3 "defect" reporting rather than assuming additivity |
| Boolean algebra over concept subspaces has been tried | *Conceptors for Semantic Steering* (arXiv:2605.04980): soft projection matrices with AND/OR/NOT; AND works when subspaces share structure, AND-NOT remains effective at low overlap | Prior art and baseline for card M6; Gimbal adds the projector-commutator applicability test ([09](09-lawful-steering-specification.md)) |
| Benign steering can erode safety margins | "Steering Externalities" (arXiv:2602.04896): benign steering (e.g. compliance or JSON vectors) raised jailbreak success by biasing early-token trajectories toward non-refusal | Reinforces budget caps and a safety evaluation in RQ8 even for non-adversarial packs |
| Steering is an attack surface | "Rogue Scalpel": steering at a mid layer with coefficient ≈ 2× mean activation norm raised compliance on harmful prompts; benign SAE-feature steering via a hosted API also degraded refusals [L19] (as summarized by a vulnerability database) | Coefficient caps, no refusal-ablation packs shipped, security policy ([08](08-open-source-governance-ci-docs-site.md)) |

**Net:** a defensible product position is *calibrated, inspectable control with a prompting fallback*, not "steering beats prompts".

## 3. Hosted-steering landscape (the "API" question)

| Option | What it offers | Limits / risks | Use in Gimbal |
|---|---|---|---|
| **Neuronpedia** [T1] | Free public API; `/api/steer` (completions) and `/api/steer-chat`; SAE features or **uploaded custom vectors** (model, layer, hook, default strength); methods incl. simple-additive | 240 steering requests/hour; only models with inference enabled; small/open models (Gemma family etc.) | **Default free backend** for demos and for packs on supported models |
| **Goodfire Ember** [T2] | Was the first hosted mech-interp API (OpenAI-compatible + feature search + AutoSteer) | Public API/demo reported deprecated Feb 2026 → partner platform. Platform-risk lesson | Adapter *not* prioritized; keep protocol compatible in spirit |
| **EasySteer** [T3] | vLLM-based unified steering framework; OpenAI-compatible steering API; v2 declarative `SteeringSpec/ApplySpec`; hidden-state capture; tracks vLLM 0.29 (per its README) | Needs a GPU; fork tracks upstream | **Reference server base** |
| **vllm-steering fork** [T4] | Base/prefill/decode additive tiers; `/v1/steering/` endpoints (dev mode); **directional clamps** bounding a projection; dynamic activation-conditioned steering; `steering` field on chat completions | Fork; dev-mode gating | Informs wire protocol; alt server |
| **Saklas** [T5] | Local HF library + OpenAI/Ollama-compatible server + TUI; steering grammar (`0.4 warm@after`, `!sycophantic` ablate, `+` compose); Mahalanobis-whitened layer allocation; trait monitor; manifold steering | Local HF models; Python | **Closest prior art** (CLI/TUI + grammar + monitor). Gimbal must differentiate on algebra, verification, research rigor, and the Cockpit |
| **IBM AISteer360** [T6], **CAST** [L20], **Dialz** [T7], **Selective Steering** [T8], pysteer, llm_steer | Toolkits for building/evaluating vectors | Research-grade | Reuse/interoperate; read for extraction recipes |
| **Closed frontier APIs** (OpenAI, Anthropic, Google, …) | No activation hooks (to the author's knowledge) | — | Prompt backend + judge/logprob readouts only |
| Prior GUI work | A design-research poster built a feature-steering interface on Ember with simplified controls and response comparison [T9] | Small study | Evidence that comparison views help intuition **(H to retest)** |

**Compute for a project server (free now):** Modal Starter ($30/month recurring, scale-to-zero; one guide estimates ~50 h of T4 per month — *verify*), Hugging Face ZeroGPU (a few GPU-minutes/day for hosted Gradio demos; account gating), Kaggle/Colab for research jobs [F1] (all cited from secondary sources; quotas change often).

## 4. Prior art gap analysis

| Capability | Saklas | EasySteer | Neuronpedia UI | AISteer360 | **Gimbal target** |
|---|---|---|---|---|---|
| Add/ablate/compose | ✔ | ✔ | ✔ | ✔ | ✔ |
| Terminal UI / CLI | ✔ | — | — | lib | ✔ CLI + Cockpit |
| Calibrated σ units across axes | partial (whitening) | — | — | — | ✔ |
| Orthogonalization with user-ordered locks | `orthogonalize` flag | — | — | — | ✔ (GS/Löwdin, locks, κ gauge) |
| Behavioural response matrix **M**, dead-knob/unreachable-target analysis | — | — | — | — | ✔ |
| Algebraic program with exact undo/merge/hash | — | — | — | — | ✔ |
| Pluggable **sound** verifiers (tests, type-checker, proof checker) as realization | — | — | — | — | ✔ |
| Pre-registered experiments + evidence badges in-product | — | — | — | — | ✔ |
| Works on closed APIs via prompt functor | — | — | — | partial | ✔ |

*(Table reflects what was visible in READMEs/docs during the pass; re-audit before publishing claims of novelty.)*

## 5. Open scientific questions that decide the project

1. Does **behavioural** interference (off-diagonal of M) fall after orthogonalization, and at what cost to the target effect? (RQ1/RQ3)
2. Do σ-units make coefficients comparable across axes/layers/models? (RQ2)
3. Does activation steering add anything over prompting *for developer tasks* (code style, review tone, agent behaviour) rather than concept-mention benchmarks? (RQ7)
4. Do developers actually perform better with an instrument-panel interface? (RQ4)
5. Does a verifier-in-the-loop with human-authored laws reduce *spec-violating* output, and how often does the model game weak specs? (RQ5)
6. Do group/representation-theoretic decompositions of code-style symmetries yield cleaner axes than raw contrastive pairs? (RQ6)

## 6. Risks surfaced by the research

| Risk | Source | Mitigation |
|---|---|---|
| Whole premise fails (prompting wins) | [L8] | Dual-backend design: value survives via Control IR + verifier + UI |
| Free hosted backends vanish | Ember deprecation | Backends are adapters; BYO endpoint is default |
| Steering enables jailbreaks | [L19] | Caps, no refusal-direction packs, disclosure policy |
| Non-identifiability makes packs hard to share | [L10] | Behavioural hash + eval summary in every pack |
| Bend 2 immaturity | [B2] | Verifier is an interface; Bend is one backend among Dafny/Lean/TS tests |

## 7. Method note
Single web pass on 4 Dec 2026; secondary summaries were used for the Rogue Scalpel paper (vulnerability-database page), free-compute quotas (comparison sites), and Ember status. Treat those three as the weakest links.

## 8. References

**Source system**
- [S1] A radial-knob steering prototype — https://github.com/chuanqisun/spaceship (MIT; notice in `NOTICE`, recorded for attribution only; no code is reused)
- [S2] *Radial-knob steering prototype — technical architecture* (`prior-art.md`, archived reading)

**Literature**
- [L5] Park, Choe, Veitch. *The Linear Representation Hypothesis and the Geometry of LLMs.* arXiv:2311.03658
- [L6] Park, Choe, Jiang, Veitch. *The Geometry of Categorical and Hierarchical Concepts in LLMs.* arXiv:2406.01506
- [L7] Tan et al. *Analysing the Generalisation and Reliability of Steering Vectors.* arXiv:2407.12404
- [L8] Wu et al. *AxBench.* arXiv:2501.17148
- [L9] Golechha & Nandi (random-concept near-orthogonality), as cited in *A Survey on the Linear Representation Hypothesis*, arXiv:2609.22695
- [L10] Venkatesh & Kurapath. *On the Identifiability of Steering Vectors in LLMs.* arXiv:2602.06801
- [L11] *StiCAS: Compositional Activation Steering via Stiefel Manifold Coordinate Transport.* NeurIPS 2026 poster
- [L12] Hong et al. *Interference-Aware Composition of Steering Vectors.* Findings of EMNLP 2026
- [L13] *Adaptive Multi-Subspace Representation Steering (MSRS).* arXiv:2508.10599
- [L14] *Steering Vector Fields for Context-Aware Inference-Time Control.* arXiv:2602.01654
- [L15] Zhou. *Structural Instability of Feature Composition.* arXiv:2605.05223
- [L16] Additive training-free composition across four models (Sept 2026), alphaxiv 2609.08410
- [L17] *Adaptively equivariant SAEs.* arXiv:2511.09432
- [L18] *FLAS: Flow-based Activation Steering.* arXiv:2605.05892 (preprint)
- [L19] *The Rogue Scalpel: Activation Steering Compromises LLM Safety* (via promptfoo LLM Security DB entry LMVD-37fe4006)
- [L20] Lee et al. *Programming Refusal with Conditional Activation Steering (CAST).* arXiv:2409.05907
- [L21] *Understanding (Un)Reliability of Steering Vectors.* arXiv:2505.22637
- [L22] *Steering off Course.* arXiv:2504.04635
- [L23] Skifstad, Yang, Chou. *Local Linearity of LLMs Enables Activation Steering via Model-Based Linear Optimal Control.* arXiv:2604.19018
- [L24] *Conceptors for Semantic Steering.* arXiv:2605.04980
- [L25] Xiong et al. *Steering Externalities: Benign Activation Steering Unintentionally Increases Jailbreak Risk.* arXiv:2602.04896
- [L26] PID steering (control-theoretic activation steering), openreview PDF f6399f16…, code https://github.com/dungnvnus/pid-steering
- *(background)* Turner et al. 2023 (ActAdd); Zou et al. 2023 (RepE); Rimsky/Panickssery et al. (CAA); Arditi et al. 2024 (refusal direction); Chen et al. 2025 (persona vectors)

**Tools & platforms**
- [T1] Neuronpedia steering docs — https://docs.neuronpedia.org/steering
- [T2] Goodfire Ember (status via a secondary wiki page; verify at goodfire.ai)
- [T3] EasySteer — https://github.com/ZJU-REAL/EasySteer
- [T4] vllm-steering — https://github.com/DGoettlich/vllm-steering
- [T5] Saklas — https://pypi.org/project/saklas/
- [T6] IBM AISteer360 — arXiv:2603.07837, https://github.com/IBM/AISteer360
- [T7] Dialz — arXiv:2505.06262
- [T8] Selective Steering — https://github.com/knoveleng/steering
- [T9] *Designing Intuitive Interfaces for Feature Steering of LLMs* (IASDR 2025 poster)

**Verification**
- [B1] Bend — https://github.com/bendlang/bend · [B2] https://bend2.dev/notes/what-is-bend2/ (unofficial) · Powell critique via creativeainews.com coverage
- [V1] *Vericoding benchmark* arXiv:2509.22908 · [V2] DafnyPro arXiv:2601.05385 · [V3] MIT MEng thesis on RL + recursive inference for verification arXiv:2605.30914 · [V4] MAGS arXiv:2609.19391 · [V5] FORGE arXiv:2606.22413

**Compute**
- [F1] AIMultiple "Free Cloud GPU" comparison (Jul 2026); Spheron "Free GPU Cloud Credits" (updated 2026)
