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
  GSP conformance suite and the verifier seam, pack signature envelopes,
  program comparison and bench planning. 162 tests.
- `packages/cli`: `init`, `axes check`, `axes ortho`, `axes source`, `steer`,
  `matrix`, `solve`, `check`, `prompt`, `sweep`, `run show` / `verify` / `diff` /
  `replay`, `pack sign` / `verify`, `compare`, and `bench`, with a test-runner
  verifier adapter on `run verify` and meaningful exit codes. 33 tests.
- `python/gimbal_lab`: capture and extraction (diffmean/PCA, G7 gauge), JSON pack
  writer/reader with hash verification, σ calibration, stability bootstrap, and
  the blind RQ7 scorer, and safetensors packs. 70 tests. None of it has seen a
  real model.
- `packages/cockpit`: a static panel over a synthetic demo pack, with a verifier
  lane, an A/B/n program compare lane and a run drawer. 18 tests.
- RQ1: pre-registration, plus a frozen 288-prompt contrast set (12 axes,
  disjoint extraction/evaluation snippets) with a manifest and a reproducible
  generator.
- RQ7: pre-registration, 40-prompt set with manifest, pinned Gemma-2-2B-IT
  revision/tokenizer hashes, and a committed synthetic scorer fixture.
- Docs site on GitHub Pages, built with no runtime dependencies; CI covers Node
  20/22 and Python 3.11.
- Phase 0 spikes: two Bend laws pass the default checker; the math-library survey
  and the SymPy differential check are recorded in `research/notes/`.

**Not built**

- **Any real activation backend or real Axis Pack.** The pinned Gemma repo is
  gated; the attempt and its 401 are in `research/notes/gemma-pack-attempt.md`.
  This is the gate on Phase 1.
- A live Neuronpedia call: the adapter and its `AxisSource` seam exist and are tested against recorded fixtures, but have never run against the hosted service.
- A reference server. `gimbal bench` can plan a config and check Run Record
  coverage, but no backend has executed a bench.
- A real server against the GSP conformance suite: the suite exists and catches
  9 of 9 seeded bugs against an in-process reference, but no hosted or
  self-hosted engine has run it.
- Release key distribution for pack signatures. A detached `pack.sig.json`
  exists and `gimbal pack verify` checks it, but no public release key is
  published and no sigstore/cosign bundle is written yet.
- The production Bend 2 law set and any Lean proof. `--verdict` needs Lean 4.34
  and has not run: its status is **unknown**, not passing.

**Phase 0 exit criteria:** CI green and docs live are met; the remaining
criterion is a first external contributor PR, which needs outreach rather than
code.

## Phase 1 — axes and measurement (current)

- **Done in tooling:** capture/extract, pack hashes, JSON and safetensors packs,
  κ, σ calibration, stability, run records, metrics, verify/diff/replay, the
  conformance suite, the verifier seam, RQ7 prereg and scorer.
- **Next:** build one real pack on Gemma-2-2B-IT (needs HF access and
  `transformers >= 4.38`), then the activation path, then the RQ7 pilot.
- **Not started:** a live Neuronpedia run, measured sweeps (the report and the fluency harness exist; no reference model has been loaded), Cockpit Axes rail, RQ1/RQ3 runs (RQ1 is pre-registered with a frozen prompt set). `gimbal bench` v0 plans a config and checks coverage; no backend has run one.

Exit: a pack built and used on a real model, with κ and stability reported, RQ7
reported, and one externally contributed pack.

## Phase 2 — measured, lawful control

- Response matrix estimation on a real model, leakage and dead-knob reports.
- Conformance suite for the wire protocol (built against an in-process
  reference; a real server is still needed); the reference server (alpha).
- Cockpit A/B/n program compare and the run drawer are built; the targets bar
  and sweep strip are not.
- First pre-registered experiment (RQ1/RQ3) on orthogonalization and leakage.

Exit: a pre-registered report, published whether or not it supports the thesis.

## Phase 3 — verified and scoped

- The verifier seam exists with a test-runner adapter; a proof-checker backend
  (Dafny, Bend, Lean) is still to come.
- The Bend 2 stability gate decision: blocking or not, with the evidence.

## Phase 4 — reach

- Editor integration, MCP server (read-mostly), self-hosted packaging.
- The developer study (RQ4), after an ethics determination.

## What is explicitly not planned

- A hosted SaaS, a general chat client, public model hosting.
- Fine-tuning and SAE training.
- Packs targeting refusal or safety behaviours (see [SECURITY.md](SECURITY.md)).
