# 11 — When to stop

**Side:** Research · **Status:** pre-commitment, 5 Dec 2026 · **Depends on:** [06](06-research-program.md) (research questions), [07](07-roadmap-and-implementation-plan.md) (phases)

> A stop condition written after the results is a rationalisation. This document is
> written before any model has been run. Its numbers may be changed only by an ADR
> that states what changed and why — not by a quiet edit.

## 1. The claim being risked

Gimbal says that developers should specify an outcome as a checkable program rather
than as prose. For that to be more than a preference, three separate things have to
hold, and each can fail on its own:

| # | What has to be true | If it fails |
|---|---|---|
| **A** | The control object buys something a prompt string cannot: composition, diffing, reproducibility, a budget, a check. | The project has no product thesis, only an algebra. Stop calling it an interface. |
| **B** | At an equal budget, the activation path delivers the requested behaviour at least as reliably as the same program compiled to a prompt. | The prompt compiler is the product; activation steering is documented as an experimental backend. |
| **C** | The checks catch real failures — conformance, leakage, dead knobs — rather than describing themselves. | The word "verified" leaves the README; the checks are a linter and are labelled as one. |

**B is the one that decides the project.** A and C are cheap to satisfy with good
engineering; B is an empirical question about models, and the published evidence
currently points against it (see §5).

## 2. Thresholds, fixed now

These are the numbers a result must beat to keep the corresponding claim. They are
chosen to be *modest* on purpose: a claim that survives only above a heroic effect
size is a claim that should not have been made.

| Claim | Test | Keeps the claim | Loses the claim |
|---|---|---|---|
| Activation beats compiled prompt on the same program | RQ7 pilot, one model, pre-registered | activation arm ≥ **10% relative** better on the target readout, with fluency no worse than the prompt arm | activation backend is experimental-only; README says so in one line |
| Developer outcomes improve | RQ4, ≥12 developers, pre-registered | **≥30% fewer** iterations to reach a target readout, or higher final accuracy (H4 in [06](06-research-program.md)) | the Cockpit is a demo of the algebra, not a claimed productivity tool |
| σ-units are comparable | RQ2 | variance of effect-per-σ drops **≥30%** vs raw norms (H2) | coefficients are reported in raw norm units; "0.8σ is the same push" is withdrawn |
| Orthogonalization reduces behavioural leakage | RQ3 | leakage **↓≥25%** with target-effect loss **≤15%** when geometric κ>3 (H3) | the orthogonalizer is off by default and the "lawful basis" framing is withdrawn for T3 claims |
| Checks catch real failures | RQ6g seeded-bug test | **≥95% recall** on injected server bugs | "verified" is removed from the product claims; the suite is called a conformance linter |
| Hybrid ≥ prompt or activation alone | RQ7 confirmatory, ≥3 models | a positive pre-registered effect on **≥2 of 3** models | hybrid is dropped from the defaults and reported as a null result |

Anything not in this table is not a stop condition, and does not get to become one
retrospectively because a result was disappointing.

## 3. What "stopping" means at three scales

1. **Demote a feature** — it keeps its code and its evidence level, loses its
   default-on status, and gets a note saying which threshold it missed. Nothing is
   deleted ([06 §9](06-research-program.md)). This is the normal outcome for most
   cards in [09](09-lawful-steering-specification.md).
2. **Shrink the product** — if B fails, the deliverable becomes: a prompt compiler
   with a budget, a diffable program file and a conformance check for the parts that
   *are* exact. That is a smaller, honest tool, and it is still useful on any API.
3. **Stop the project** — if B and A both fail, Gimbal stops being a product and
   becomes a paper: the algebra, the conformance suite, and a negative result about
   whether structure in the control surface buys measurable control. The repository
   stays; the roadmap does not continue.

The project commits to publishing (3) if it arrives, in that form, rather than
renaming the goal and continuing.

## 4. What is not allowed

- **Moving a threshold after seeing data.** A threshold change requires an ADR that
  names the previous value and the reason, and it applies to *future* runs.
- **Reporting the arm that worked.** If the prompt arm wins, the prompt arm is the
  headline. Selective reporting is the failure mode pre-registration exists to
  prevent.
- **Keeping a word the evidence no longer supports.** "Lawful", "verified" and
  "measured" each map to a specific artefact; if the artefact goes, the word goes in
  the same commit.
- **Counting synthetic results as evidence.** The bundling in
  `examples/review-bot/` is a fixture. It can demonstrate a check; it can never
  raise a claim above E2.

## 5. What the literature currently says (December 2026)

This is why B is the risk, and why its pilot moved into Phase 1 (task 1.12):

- **Prompting beat representation steering** on AxBench (Gemma-2-2B/9B, concept
  steering): "prompting outperforms all existing methods" (Wu et al., ICML 2025,
  [PMLR v267](https://proceedings.mlr.press/v267/wu25a.html)).
- A 2026 suite of 23 methods across 4 families found **no activation-steering method
  beats the prompt baseline** on efficacy without larger composite side effects, and
  that side effects worsen out of distribution
  ([arXiv:2610.07722](https://arxiv.org/html/2610.07722)).
- The gap is not fixed, though: learned steering has reported **outperforming
  prompting** on AxBench ([FLAS, arXiv:2605.05892](https://arxiv.org/html/2605.05892)),
  and steering trained to imitate prompting reports parity or better
  ([PSR, PMLR v306](https://proceedings.mlr.press/v306/heyman26a.html)).
- **Hybrids do better than either arm** on some tasks, and the ordering is
  task-dependent: instruction+latent boosting beats instruction-only and latent-only
  in several settings ([arXiv:2506.13734](https://arxiv.org/html/2506.13734)), while
  prompt vs steering advantages flip by task
  ([arXiv:2610.04967](https://arxiv.org/html/2610.04967)).
- For code, activation directions can **override an explicit request** and degrade
  output at high strength across three open-weight code models
  ([arXiv:2603.23629](https://arxiv.org/html/2603.23629)) — a developer-relevant
  result, and a safety-relevant one.

Every entry above is external evidence, recorded with `level: X` in
`research/ledger.yaml`. None of it is a result of this project's, and none of it can
be promoted by citing it.

## 6. How this is enforced

- Each threshold is a row in the ledger with the experiment id as its witness, so a
  failed threshold is visible as a ledger entry with no promotion.
- The pilot's pre-registration is published **before** the run; the run's artefacts
  are hashed; the analysis path is the one named in the registration.
- If the pilot is not run, the claim stays at E0 and the README keeps saying the
  backend comparison is untested.
