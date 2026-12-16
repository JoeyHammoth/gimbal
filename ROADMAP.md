# Roadmap

The detailed plan — phases, exit criteria and the work breakdown — is
[docs/07](docs/07-roadmap-and-implementation-plan.md). This file is the short
version, kept honest.

## Where we are (early Phase 1, December 2026)

Phase 0’s code and governance are done; its one remaining exit criterion is a
first external contributor PR. Phase 1’s tooling exists, but its model work does
not: **no model has been run and no real pack exists.**

**Built and tested**

- `packages/core`: dense linear algebra, eigen/SVD, pseudoinverse, principal
  angles, Gram/κ, calibration, Gram–Schmidt and Löwdin with locks, the Control IR
  with canonical form and content address, `.steer.yaml` round-tripping, JSON and
  safetensors packs, the norm budget, the response matrix and the decoupler, the
  GSP conformance suite and the verifier seam, pack signature envelopes and
  Sigstore-shaped bundles, program comparison, bench planning and per-cell
  programs, the GSP v0 wire codec, the frozen-spec guard and spec-strength
  meter, and the G4 interaction and G5 order defects.
- `packages/cli`: `init`, `axes check`, `axes ortho`, `axes source`, `steer`,
  `matrix`, `solve`, `check`, `prompt`, `sweep`, `run show` / `verify` / `diff` /
  `replay`,   `pack sign` / `verify`, `key inspect`, `compare`, `interaction`
  (synthetic, `--runner` or `--url`), `serve` (the model-free GSP reference
  server), `conformance --url` (with `--tolerance`), `spec freeze` / `check` /
  `strength` / `coverage` / `repair`, and `bench` (plan, coverage, and `--execute` through a runner
  command), with a test-runner verifier adapter on `run verify` and meaningful
  exit codes.
- `python/gimbal_lab`: capture and extraction (diffmean/PCA, G7 gauge), JSON pack
  writer/reader with hash verification, σ calibration, stability bootstrap, and
  the blind RQ7 scorer, and safetensors packs. None of it has seen a real model.
- `python/gimbal_serve`: GSP v0 alpha HTTP server with health, capabilities and
  apply routes, pack-hash verification, budget refusal, σ-unit readouts and
  residual, an exact backend that passes the nine GSP conformance checks over
  HTTP, a lazy EasySteer `SteeringSpec` backend tested with a stand-in module
  and fake engine, and an unexecuted Modal recipe. No live EasySteer/vLLM
  engine or model has run it.
- `packages/cockpit`: a static panel over a synthetic demo pack, with a verifier
  lane, an A/B/n program compare lane, a targets bar that solves readout targets
  through observations or a `gimbal matrix --json` report, a sweep strip, a run
  drawer, and flip and dial controls for the reflection and rotation ops. 25
  tests.
- RQ1: pre-registration, plus a frozen 288-prompt contrast set (12 axes,
  disjoint extraction/evaluation snippets) with a manifest and a reproducible
  generator.
- RQ7: pre-registration, 40-prompt set with manifest, pinned Gemma-2-2B-IT
  revision/tokenizer hashes, and a committed synthetic scorer fixture.
- Docs site on GitHub Pages, built with no runtime dependencies; CI covers Node
  20/22 and Python 3.11.
- Bend spikes: `laws/spike/phase0.bend` (Bool base),
  `laws/spike/phase1.bend` (three-bit scope lift, finite Z/3 BL-4 merge, Nat
  BL-5 tick magnitudes), `laws/spike/phase2.bend` (full signed ℤ-lattice as
  pair-of-`Nat` coefficients with quotient equality, opposite-sign cancellation
  and `SignedProgram` merge/inverse) and `laws/spike/control-ir.bend` (finite
  two-site Control IR model: seven normalizer laws, ten arbitrary ordered
  lock-list laws (membership, exact normalization idempotence, index-based
  order preservation and supporting nodup/index lemmas) and two
  canonical-token/programId round-trip laws, 19 laws) pass `--check-only` and
  `--verdict` with Lean 4.34.0; 4/4 seeded mutants for Phase 1, 4/4 for Phase 2
  and 10/10 for Control IR are killed by Bend (18/18). The math-library survey and the SymPy differential check are
  recorded in `research/notes/`.

**Not built**

- **Any real activation backend or real Axis Pack.** The pinned Gemma repo is
  gated; the attempt and its 401 are in `research/notes/gemma-pack-attempt.md`.
  This is the gate on Phase 1.
- A live Neuronpedia call: the adapter and its `AxisSource` seam exist and are tested against recorded fixtures, but have never run against the hosted service.
- A real model backend. `gimbal bench --execute` runs every sigma cell through
  a runner command and verifies the Run Record it returns, but the shipped
  runner is a synthetic reference that applies the program with the core; no
  model is called. A raw-units cell is refused rather than guessed at.
- A release artifact signed by the published key, and a cosign check. `keys/`
  publishes the 0.x public key and its fingerprint, `pack sign --sigstore`
  writes a Sigstore-shaped bundle, and `pack verify --sigstore` checks it. No
  pack in the repository is signed with that key, and `cosign` has never been
  run against the bundle, so cross-tool compatibility is unverified.
- A real server against the GSP conformance suite: the suite exists, catches
  10 of 10 seeded bugs against an in-process reference, runs over HTTP against
  `gimbal serve` and the Python `gimbal_serve` exact backend, and declares its
  `--tolerance`. No hosted or self-hosted engine with a live model has run it;
  the EasySteer path is tested only with a stand-in module and fake engine.
- The full production Bend 2 law set. The Phase 0–3 spike laws pass `--verdict`
  under Lean 4.34.0 and `control-ir.bend` proves the normalizer rules, arbitrary
  ordered lock-list membership, exact normalization idempotence, index-based
  order preservation and canonical-token/programId round-trips over finite
two-axis models, but arbitrary key strings, scope/layer/schedule
  coefficients, JSON byte escaping, SHA-256 compression/collision resistance
  and the stability gate are still open. The signed proof represents
  coefficients as pairs of `Nat` with quotient equality, not as a canonical
  sign-magnitude type. `gimbal spec coverage` statically reports how many Bend
  behaviours the laws name, directly or through calls.

**Phase 0 exit criteria:** CI green and docs live are met; the remaining
criterion is a first external contributor PR, which needs outreach rather than
code.

## Phase 1 — axes and measurement (current)

- **Done in tooling:** capture/extract, pack hashes, JSON and safetensors packs,
  κ, σ calibration, stability, run records, metrics, verify/diff/replay, the
  conformance suite, the verifier seam, RQ7 prereg and scorer.
- **Next:** build one real pack on Gemma-2-2B-IT (needs HF access and
  `transformers >= 4.38`), then the activation path, then the RQ7 pilot.
- **Not started:** a live Neuronpedia run, measured sweeps (the report and the fluency harness exist; no reference model has been loaded), the Cockpit's token-lane prototype, RQ1/RQ3 runs (RQ1 is pre-registered with a frozen prompt set). `gimbal bench` plans a config, checks coverage, and executes sigma cells
through a runner command; no model has run one.

Exit: a pack built and used on a real model, with κ and stability reported, RQ7
reported, and one externally contributed pack.

## Phase 2 — measured, lawful control

- Response matrix estimation on a real model, leakage and dead-knob reports.
- Conformance suite for the wire protocol: built against an in-process
  reference and runnable over HTTP against `gimbal serve` (model-free), with a
  declared `--tolerance` so a quantized server can be judged honestly. The
  EasySteer-based alpha exists in `python/gimbal_serve`; a live steering engine
  and model still need to run it.
- Interaction (G4) and order (G5) estimators exist; `gimbal interaction` runs
  them over the exact core on a synthetic probe or over `--runner`-supplied
  readouts. A measured map from a real model still needs that model.
- Cockpit A/B/n program compare, the run drawer, the targets bar, the sweep
  strip, and the flip and dial controls are built. The targets bar measures
  coefficient gaps, or solves readout targets when the reader loads a response
  matrix; the page never measures that matrix, and the strip draws synthetic
  points.
- First pre-registered experiment (RQ1/RQ3) on orthogonalization and leakage.

Exit: a pre-registered report, published whether or not it supports the thesis.

## Phase 3 — verified and scoped

- The verifier seam exists with test-runner, Bend (`--bend`, `--check-only`
  or `--verdict`) and Dafny (`--dafny`) adapters in the CLI; a Lean adapter and
  OS-level sandboxing are still to come.
- The G1 flip and G2 rotation Dial are built in the Cockpit and the IR; their
  behavioural advantage over additive steering is still a hypothesis (RQ6a/6b).
- The frozen-spec guard (`gimbal spec freeze|check`), spec-strength meter
  (`gimbal spec strength`), static law-coverage view (`gimbal spec coverage`),
  bounded repair loop (`gimbal spec repair`) and evidence ledger (`spec repair
  --ledger` / `run verify --ledger`) exist with seeded mutants; signature
  coverage is not evidence that a law is strong enough, and no checker reports
  prover fuel yet (`fuel: null`).
- The Bend 2 stability gate decision: blocking or not, with the evidence.

## Phase 4 — reach

- Editor integration, MCP server (read-mostly), self-hosted packaging.
- The developer study (RQ4), after an ethics determination.

## What is explicitly not planned

- A hosted SaaS, a general chat client, public model hosting.
- Fine-tuning and SAE training.
- Packs targeting refusal or safety behaviours (see [SECURITY.md](SECURITY.md)).
