# 07 — Roadmap & Implementation Plan

**Side:** Both (tracks labelled **P** product / **R** research) · Assumes a start in **Jan 2027**, a small core team (1–3 maintainers, part-time) plus open-source contributors. Durations are **estimates under that staffing**; re-baseline after Phase 0.

## 1. Guiding sequence

1. Build the **exact core** and a **prompt backend** first — useful on day one with any API, and the substrate for everything else.
2. Add the **free activation path** (Neuronpedia) and the **Axis Lab** — the first place the math can be tested.
3. **Compare the two backends on the same program as soon as one pack exists** (RQ7 pilot). This is the cheapest test of the project's central hypothesis and it decides whether the rest is worth building, so it now sits before the orthogonalizer, the response matrix and the conformance suite rather than after them. [11](11-when-to-stop.md) states in advance what result would stop the project.
4. Put **measurement** (M, κ, sweeps, run records) in before fancy features; features without measurement can't earn evidence.
5. Add **verification** after the harness exists, so Bend/Dafny arms are experiments, not decoration.
6. Interactive polish (Cockpit richness, editor plugins) last; the `.steer` file and CLI are the stable contract.

## 2. Phase overview

| Phase | Window | Theme | Headline deliverable | Exit criteria |
|---|---|---|---|---|
| **0 Foundations** | Jan–Feb 2027 | Repo, governance, spec | `v0.1` core + docs site skeleton + prompt backend + prompt-parity demo | CI green; docs live on Pages; first external contributor PR merged; Bend feasibility spike done |
| **1 Axes & measurement** | Mar–Apr | Activation path + Axis Lab | `v0.2`: Neuronpedia backend, Axis Packs, Gram/κ, sweeps, run records, CLI | Pack built & used end-to-end on Gemma-2-2B; RQ1/RQ3 pilot running; **RQ7 pilot reported** ([11](11-when-to-stop.md)); Bend stability trial started |
| **2 Measured, lawful control** | May–Jul | The core thesis | `v0.3`: GS/Löwdin w/ locks, response matrix M, decoupler, dead-knob/unreachable, conformance suite, reference server (alpha) | RQ1–3 pilot reports; RQ7 confirmatory (≥3 models); C2/C3 checks catch seeded bugs; Cockpit v1 (Axes rail, Gram, token lanes, compare) |
| **3 Verified & scoped** | Aug–Oct | Verification + algebraic extras | `v0.4`: verifier lane (tests + Bend/Dafny), frozen-spec guard, spec-strength meter, scope algebra + automation lanes, rotation/flip | RQ5 pilot; Bend stability gate decision; preprint #1 draft |
| **4 Reach** | Nov 2027–Feb 2028 (est.) | Integration & consolidation | `v1.0` candidate: VS Code ext, MCP server (read-mostly), self-hosted packaging, labs R-features, RQ4 study | RQ4 completed; ledger-backed defaults; security review; 1.0 release criteria met |

(Phase 4 is intentionally vague; re-plan from Phase 3 results.)

## 3. Detailed work breakdown

### Phase 0 — Foundations (8 weeks)

| ID | Task | Track | Output |
|---|---|---|---|
| 0.1 | Create GitHub org/repo; reserve names (npm, PyPI) after name clearance | P | repo, `NAME-CLEARANCE.md` |
| 0.2 | Governance files: LICENSE (Apache-2.0), NOTICE, THIRD_PARTY_NOTICES (prior-art MIT notice), CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, GOVERNANCE, CITATION.cff, templates, CODEOWNERS | P | merged PR |
| 0.3 | Monorepo scaffold (pnpm/Turbo, uv), pre-commit, formatting, strict TS | P | CI skeleton |
| 0.4 | **Control IR v1**: types, parser (grammar), normalizer, ℤ-lattice, `programId` | P | `packages/core` + property tests |
| 0.5 | **Prompt backend**: steered-prompt composition; quantizer ticks→words | P | works with any OpenAI-compatible API |
| 0.6 | Cockpit v0: fork/reuse knob + HUD geometry; `.steer.yaml` round-trip; Dial widget | P | static SPA on Pages `/app/` (simulation mode) |
| 0.7 | CLI skeleton: `init`, `steer`, `run show` | P | `gimbal` npm bin |
| 0.8 | Docs site (Starlight) + math rendering + search; first tutorials | P | live Pages site |
| 0.9 | **Bend spike**: install pinned Bend, prove BL-1 (scope Boolean laws) and BL-3; write findings | R/P | `research/notes/bend-spike.md`; decides how much of §5 of doc 05 is feasible |
| 0.10 | Literature reading group + prereg template + ledger skeleton | R | `research/` scaffolding |
| 0.11 | Confirm the attribution lines in NOTICE | P | note in README |
| 0.12 | **Math-library spikes S1–S8** ([10 §8](10-math-libraries-survey.md#8-phase-01-spike-tasks-verification-of-this-survey)): install/smoke-test escnn, lie-nn, SymPy, DisCoPy; Mathlib name check; ml-matrix accuracy; license table | R/P | `research/notes/math-libs-spikes.md`, `THIRD_PARTY_NOTICES` |
| 0.13 | Implement **T1 laws** G3, G7, M1 in `@gimbal-llm/core` with property tests and differential tests vs SymPy ([09](09-lawful-steering-specification.md)) | P | first lawful-core release |
| 0.14 | Dependabot + dependency-review + pinned-canary configured ([08 §6.5](08-open-source-governance-ci-docs-site.md#65-dependency-management-and-dependabot)) | P | `.github/dependabot.yml`, `tools/versions.toml` |

**Status (Dec 2026):** 0.1–0.8, 0.10, 0.11 and 0.14 are done; 0.9 and 0.12 are
recorded in `research/notes/bend-spike.md` and
`research/notes/math-libs-spikes.md` in the repository (Bend's `--verdict` arm
passed on the spike file with Lean 4.34.0), and 0.13's differential arm
runs as `scripts/check-sympy.mjs`. Name clearance is recorded in
`NAME-CLEARANCE.md` at the repository root. The one exit criterion still open is
a first external contributor PR.

**Risks:** over-building governance before code; mitigated by timeboxing 0.2 to 1 week using templates.

### Phase 1 — Axes & measurement (8 weeks)

| ID | Task | Track |
|---|---|---|
| 1.1 | `gimbal_lab`: capture hidden states (HF transformers), centre, covariance/SVD, PCA/diffmean extraction, **sign gauge-fixing (G7)** | P |
| 1.2 | Axis Pack v1 writer/reader (safetensors, manifest, hashes), `axes check` (Gram, κ, stability) | P |
| 1.3 | σ-calibration + norm budget (LA1/LA2) | P |
| 1.4 | **Neuronpedia adapter**: vector upload, `steer-chat`, rate-limit meter, retry | P |
| 1.5 | Run Record schema + metrics registry + `run show/diff/replay` | P |
| 1.6 | `gimbal sweep` + Pareto strip (LA14); fluency metric via reference model | P |
| 1.7 | Cockpit: Axes rail, Gram panel, token-lane prototype (needs readout source: local replay) | P |
| 1.8 | Experiment harness `gimbal bench` v0, smoke-bench CI | R/P |
| 1.9 | **RQ1/RQ3 pilot** (prereg, 1 model, ~8 axes) | R |
| 1.10 | Bend trial: prove ≥4 laws; collect contributor-friction notes | R |
| 1.11 | Docs: "Your first steering vector", concept pages | P |
| 1.12 | **RQ7 pilot**: the same `.steer.yaml` through the prompt backend and the activation backend, one model, pre-registered, threshold fixed in [11](11-when-to-stop.md) | R |

**Status (Dec 2026):** the tooling is ahead of the model work. No model has been
run and no real pack exists.

- **1.1** capture/extract, PCA/diffmean and G7 gauge-fixing exist in
  `python/gimbal_lab`; never run on a real model.
- **1.2** JSON and safetensors pack writers/readers, hashes and `axes check`
  exist. The binary container is `gimbal-safetensors-1`, one little-endian
  `F64` row per axis; a committed fixture written by the Python side and read by
  the core has the same content address as its JSON twin. JSON remains the
  reviewable interchange form. Stability is in Python (`stability_bootstrap`),
  not in `axes check`.
- **1.3** `calibrate_sigma` and the norm budget exist and are tested on synthetic
  activations.
- **1.5** Run Record schema, `run show`, `run verify`, `run diff`, `run replay`
  and the metrics registry exist. Replay prints deterministic inputs and refuses
  a mismatched prompt; it does not invoke a backend.
- **1.12** pre-registration, 40-prompt set, blind scorer and model revision pin
  are done. The run is **blocked** on steward approval, a real pack hash, and HF
  access (see `research/notes/gemma-pack-attempt.md`).
- **1.4** the `AxisSource` seam is in `packages/core/src/source.ts`, and
  `gimbal axes source` records a source's provenance into a pack. The Neuronpedia
  adapter (`python/gimbal_lab/neuronpedia.py`) uploads vectors, calls
  `steer-chat`, and has a rate-limit meter and backoff. It is tested against
  recorded fixtures and **has never been called against the live service**; no
  real response is recorded in the repository.
- **1.6** `gimbal sweep` summarises measured dose points and marks the Pareto
  front. `python/gimbal_lab/fluency.py` turns generations plus an unsteered
  reference model into those points. The pure math is tested; **no reference
  model has been loaded**, so no sweep has been measured.
- **1.9** the RQ1 pilot is pre-registered
  (`research/prereg/RQ1-diffmean-vs-random.yaml`) with its protocol in the
  ledger at E0. The prompt set is frozen: 288 generated prompts across 12 axes,
  sha256 `7cbd8dce10d01fb4…`, with a manifest and a CI reproducibility check. The
  pack hash is still PIN-BEFORE-RUN and steward approval is pending, so the pilot
  has not started.
- **1.7**'s token-lane prototype is not started; **1.11** now has the first
  tutorial page, "Your first steering vector", on the docs site, with concept
  pages still open. The axes rail and Gram panel are built. **1.8**'s planner, coverage check and
  execution seam exist: `gimbal bench` builds the exact cell plan from a config,
  checks Run Record coverage, and `--execute` runs every sigma cell through a
  runner command, refusing a record that names another program, pack or cell.
  The shipped runner is a synthetic reference (it applies the compiled program
  with the core); no model has executed a bench. **1.10** now has
  `laws/spike/phase0.bend` (Bool base + smallest normalizer),
  `laws/spike/phase1.bend` (three-bit scope lift, finite Z/3 BL-4 merge,
  Nat BL-5 tick magnitudes), `laws/spike/phase2.bend` (full signed ℤ-lattice
  as pair-of-`Nat` coefficients with quotient equality: ten laws covering
  addition, zero, opposite-sign cancellation, negation and `SignedProgram`
  merge/inverse) and `laws/spike/control-ir.bend` (nineteen laws for a finite
  Control IR model: seven normalizer laws, ten arbitrary ordered lock-list laws
  covering membership, exact normalization idempotence, index-based order
  preservation and supporting nodup/index lemmas, and two
  canonical-token/programId round-trip laws). All four pass `--check-only` and
  `--verdict` with Lean 4.34.0; four seeded mutants each for phase1 and phase2
  and ten for control-ir are all killed by Bend (18/18 total). The full arbitrary-key/scalar/byte-level JSON and SHA-256 law
  set is still to come.

Next by dependency: a real pack (1.1–1.2, needs HF access and a
`transformers` upgrade), then RQ1's prompt set and RQ7 (1.12).

**Status (Dec 2026) of the Phase 2 and 3 code that does not need a model:**
2.1–2.3 exist in the core and CLI. The 2.4 conformance suite runs against an
  in-process reference server and catches 10 of 10 seeded bugs (`pnpm conformance`),
  and the same laws run over HTTP against `gimbal serve`, a model-free reference.
  `--tolerance` states the numeric slack, so a server whose activations are
  quantized passes only when the caller says so; but no real server has run the
  suite, so it is not evidence about one.
  2.5's model-free TypeScript reference server exists, and the Python
  `gimbal_serve` alpha now has GSP v0 `health`/`apply`/`capabilities` routes,
  pack-hash verification, budget refusal, readouts, and a lazy EasySteer
  `SteeringSpec` translation with a Modal recipe. Its exact and fake-EasySteer
  tests pass and it passes the nine GSP conformance checks over HTTP with the
  exact backend; **no live EasySteer/vLLM engine or model has run it** (see
  [the EasySteer live blocker note](../research/notes/easysteer-live-blocker.md)
  for the exact missing dependency, host/credential state and unblock
  prerequisites), and the FastAPI generation/SSE surface is not built.
  2.6's interaction and order estimators exist (`gimbal interaction`); the
  default probe is the exact core, `--runner` takes readouts from a
  runner-supplied Run Record, and `--url` takes activations from a GSP server
  over HTTP. No model or hosted server has supplied those readouts yet. 2.7's
  program A/B/n compare lane, run drawer, targets bar, sweep strip, and flip and
  dial controls exist in the Cockpit. The lane compares compiled programs; the
  bar measures coefficient gaps or, when the reader pastes observations or a
  `gimbal matrix --json` report, solves readout targets through that matrix. The page measures nothing itself: the
  matrix is supplied, and the strip draws nine synthetic dose points. 2.9's signature envelope,
Sigstore-shaped bundle and CLI sign/verify/inspect commands exist, and `axes
check --signature` reports one beside the Gram report. A public 0.x release key
is published in `keys/`; no pack is signed with it, and `cosign` has not been run
against a bundle. 3.1's seam and three adapters exist in
`packages/cli/src/verifiers.ts`: the command test runner (`--verifier`), Bend
(`--bend`, `--check-only` or `--verdict`) and Dafny (`--dafny`), and the
Cockpit renders the verdicts. The checkers run as external processes with a
timeout and no shell; no OS-level sandbox or network isolation is applied, and
the Lean adapter is not built. 3.3's frozen-spec guard, spec-strength meter,
law-coverage view, bounded repair loop and evidence ledger exist as `gimbal spec
freeze|check|strength|coverage|repair` and `run verify --ledger`, with pure
functions in `packages/core/src/spec.ts` and
`packages/core/src/verification.ts`, tested with seeded mutants of `phase1.bend`
and `phase2.bend` plus `control-ir.bend` (18/18 killed by the real Bend checker). The coverage report is
static from Bend signatures; it is not a proof that a law is strong enough.
The repair loop never turns `unknown` into a pass and ledger entries record
checker metadata, attempts and mutant kill rate; prover fuel is `null` until a
checker reports it.

**Why 1.12 is here and not in Phase 2.** Phase 1 was ordered by dependency — pack, then measurement, then control — which is not the same as ordered by what would falsify the project. RQ7 needs only the pack from 1.1–1.2 and the two backends Phase 0 and Phase 1 already build; the orthogonalizer, the response matrix and the conformance suite are worth building only if the activation arm is not a clear loss against a compiled prompt. Moving the pilot forward costs nothing and buys the decision a phase earlier. It is a reordering, not new scope: the confirmatory RQ7 number still lands in Phase 2 on three models.

### Phase 2 — Measured, lawful control (12 weeks)

| ID | Task | Track |
|---|---|---|
| 2.1 | Orthogonalizer: MGS + Householder QR + Löwdin; locks/priority; collateral meter (LA7); pivoted-QR menu (LA8) | P |
| 2.2 | Response matrix estimation `gimbal matrix` (LA11); **dead-knob/unreachable** (LA12/M3); effective DOF (G6) | P |
| 2.3 | Decoupler `gimbal solve` + closed-loop mode | P |
| 2.4 | **Conformance suite**: functoriality (C2), lens laws (C3), scope-conflict (C4) | P |
| 2.5 | `gimbal-serve` alpha (EasySteer-based, GSP v0, budget enforcement, readouts) + Modal deploy recipe | P |
| 2.6 | Interaction map (G4) + order test (G5) | P/R |
| 2.7 | Cockpit v1: targets bar, A/B/n compare, sweep strip, run drawer, dead-knob toasts, evidence badges | P |
| 2.8 | RQ1–3 confirmatory prereg (3 models); RQ7 confirmatory (3 models); RQ6f/6g/6h | R |
| 2.9 | Security pass #1: threat model review; caps; pack signing | P |
| 2.10 | Upstream engagement: propose GSP to EasySteer/vllm-steering maintainers | P |

### Phase 3 — Verified & scoped (12 weeks)

| ID | Task | Track |
|---|---|---|
| 3.1 | `Verifier` seam + adapters: test-runner, Dafny, Bend, (Lean optional) in sandboxed processes | P |
| 3.2 | Verifier lane in Cockpit; verdict model incl. `unknown`; evidence ledger entries | P |
| 3.3 | **Frozen-spec guard**; spec-strength meter (mutation); law-coverage report | P |
| 3.4 | Bend-Laws-Bench v0 + prover few-shot library | R |
| 3.5 | Scope algebra + automation lanes (M2) in IR/UI/server (per-token updates) | P |
| 3.6 | Flip & Rotation Dial (G1/G2); RQ6a/6b | P/R |
| 3.7 | **RQ5 pilot** (Dafny arm → Bend arm) | R |
| 3.8 | Bend stability gate decision (doc 05 §9) | P/R |
| 3.9 | Preprint #1 (systems) drafted | R |
| 3.10 | Quotient presets (M5), preset library with reviewable diffs | P |

### Phase 4 — Reach (≈ 3–4 months, re-plan)

| ID | Task | Track |
|---|---|---|
| 4.1 | VS Code extension: lanes in editor gutter, `.steer` language support, run/replay | P |
| 4.2 | MCP server (read-mostly): axis readouts, `check`, request steered generation (confirm writes) | P |
| 4.3 | Self-hosted packaging: Docker images, Helm-less compose; Saklas/EasySteer compat docs | P |
| 4.4 | Labs: Procrustes port (G8), style lab (R1–R5, gated by R4), propagation trace (M4) | R |
| 4.5 | **RQ4 developer study** | R |
| 4.6 | RQ8 safety study → default ρ* | R |
| 4.7 | Ledger-backed defaults; "Known to work / not work" docs page | P/R |
| 4.8 | Accessibility audit; performance profile; localization hooks | P |
| 4.9 | Release engineering: 1.0 criteria checklist, security review, semver freeze of IR & GSP v1 | P |

## 4. Milestones and acceptance tests

| Milestone | Acceptance (all must hold) |
|---|---|
| **M0 — "Prompt parity"** (end Phase 0) | Cockpit sim mode reproduces dimension/control UX; prompt backend works with an OpenAI-compatible endpoint; `.steer` round-trips; docs live |
| **M1 — "First real axis"** | A pack built by `gimbal axes build` steers Gemma-2-2B via Neuronpedia from the CLI and Cockpit; `axes check` reports Gram/κ; run replay deterministic within backend limits |
| **M2 — "Measured independence"** | `gimbal matrix` produces M/κ(M)/leakage for ≥8 axes; decoupler hits a target with reported residual; conformance suite catches ≥95% of seeded server bugs |
| **M3 — "Verified loop"** | Frozen-guard on; verifier lane shows pass/fail/unknown for tests + Dafny (+ Bend if gate passed); spec-strength meter live |
| **M4 — "1.0 candidate"** | IR/GSP/pack formats frozen; ledger-backed defaults; security review closed; ≥3 external contributors with merged features; ≥1 external deployment |

## 5. Team shape and roles (aspirational)

| Role | Responsibility |
|---|---|
| Maintainers (1–3) | roadmap, reviews, releases |
| Research steward | prereg review, ledger integrity, independent of feature authors where possible |
| Security lead | threat model, advisories, disclosure |
| Docs lead | Diátaxis structure, tutorials, site |
| Verification lead | `laws/`, Bend/Dafny adapters, spec-strength tooling |
| Community lead | triage, onboarding, "good first issue/law" curation |

With a team of one, merge roles but **never** merge the author and reviewer of a preregistration without an external reviewer.

## 6. Contribution on-ramps ("good first" ladder)
1. Docs/typo, example `.steer` files.
2. A new **Metric** (e.g. a code-style linter metric) — tiny seam.
3. A new **AxisSource** adapter or **pack** (license-checked).
4. A **law** for the discrete core (with TS mirror test).
5. A **backend adapter** (Saklas, vllm-steering dialect).
6. A **preregistered replication** of any RQ.

## 7. Risk register (project-level)

| Risk | Phase | Likelihood | Impact | Mitigation | Trigger → response |
|---|---|---|---|---|---|
| Neuronpedia limits/changes | 1–2 | med | high | local server path early; adapter isolation | API change → switch default to reference server |
| Reference server breaks on vLLM upgrades | 2–4 | high | med | version pin; canary CI; contribute upstream | canary red → freeze |
| Activation steering underperforms prompting | 2 | med–high | high | prompt backend + verification remain valuable; honest docs | RQ7 null → re-center messaging on Control IR + verifier + measurement |
| Bend immaturity | 1–3 | med | med | `Verifier` seam; Dafny control | gate fails → Bend nightly-only |
| Scope creep (math features) | all | high | med | E-level gates; labs flag; roadmap review each phase | any feature without a test/gate → not merged |
| Maintainer burnout | all | high | high | modest roadmap, rotating triage, clear scope | missed 2 consecutive milestones → cut scope |
| Free-tier exhaustion | 2–4 | high | med | per-user budgets; BYO default | credit low → disable public demo, keep local |
| Misuse of steering | 2+ | low–med | high | caps, no refusal packs, SECURITY policy | report → advisory + patch |
| Licensing of packs | 1+ | med | med | manifest license check; legal review for model terms | incompatible → block in CI |
| Low community uptake | 2–4 | med | med | tutorials, demos, upstream collaboration, conference demo | adjust positioning |

## 8. Success metrics

| Dimension | Metric | Target by 1.0 (guideline) |
|---|---|---|
| Scientific | confirmatory RQs completed; preprints | RQ1–3, 5, 7 reported; ≥2 preprints |
| Quality | test/law coverage of core; conformance catch rate | ≥90% line coverage on core; ≥95% seeded-bug recall |
| Adoption | external contributors; external deployments; docs visitors | ≥10 contributors; ≥3 deployments |
| Usability | SUS from RQ4; time-to-first-steer | SUS ≥ 70; < 15 min |
| Safety | open critical advisories | 0 |
| Health | median PR review time; issue response time | < 7 days; < 3 days |

## 9. Release plan
- **Versioning:** semver; `0.x` until IR/GSP/pack formats freeze; release candidates for 1.0.
- **Cadence:** monthly minors during 0.x; patch as needed; LTS discussion after 1.0.
- **Artifacts:** npm packages (provenance), PyPI wheels (trusted publishing), Docker images, Axis Packs (signed), docs snapshot per release, ledger snapshot.
- **Changelogs:** Keep a Changelog + Conventional Commits; ledger changes called out.

## 10. First 30 days checklist
- [ ] Clear name; create org/repo; add LICENSE/NOTICE/CITATION
- [ ] Open "Roadmap" and "Good first issue" boards; adopt RFC process
- [ ] Control IR types + grammar + property tests merged
- [ ] Prompt backend passes parity tests on the rendered prompt format
- [ ] Docs site deploys from `main` via Actions
- [ ] Bend spike notes published (honest, including failures)
- [ ] Prereg template + ledger skeleton merged
- [ ] Confirm attribution text in NOTICE
