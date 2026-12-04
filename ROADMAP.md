# Roadmap

The detailed plan — phases, exit criteria and the work breakdown — is
[docs/07](docs/07-roadmap-and-implementation-plan.md). This file is the short
version, kept honest.

## Where we are (Phase 0, December 2026)

**Built and tested**

- `packages/core`: dense linear algebra, symmetric eigen and SVD, pseudoinverse,
  principal angles, Gram/κ diagnostics, calibration, Gram–Schmidt and Löwdin with
  locks, the Control IR with a canonical form and content address, `.steer.yaml`
  round-tripping, the norm budget and clamps, the response matrix, the decoupler
  and the closed loop. 87 property tests.
- `packages/cli`: `init`, `axes check`, `axes ortho`, `steer`, `matrix`, `solve`,
  `check`, `prompt`, with meaningful exit codes. 12 tests.
- `packages/cockpit`: a static panel over a synthetic demo pack. 5 tests.
- Prompt-backend parity tests (M0): the rendered prompt is checked for its frame,
  quantization, strength words, scopes, inexpressible operations and coverage.
- Docs site on GitHub Pages, built with no runtime dependencies.
- Phase 0 spikes: the Bend 2 laws pass the default checker (BL-1 base case and a
  BL-3 model) and the math-library survey is recorded in `research/notes/`. The
  SymPy differential check found and fixed a wide-matrix SVD defect.
- Name clearance recorded in `NAME-CLEARANCE.md`: the brand stays, packages ship
  as `@gimbal-llm/*` and `gimbal-steer` because the bare names are taken.

**Not built**

- `python/gimbal_lab`, the reference server, `gimbal_bench`.
- The production Bend 2 law set (BL-1 is proved only on its Boolean base case;
  BL-3 only on a two-field model) and any Lean proof. The Bend `--verdict` arm
  needs Lean 4.34 and has not run: its status is **unknown**, not passing.
- Any real activation backend. **No model has been run.**

**Phase 0 exit criteria:** CI green and docs live are met; the Bend feasibility
spike is done for the discrete fragments; the remaining criterion is a first
external contributor PR, which needs outreach rather than code.

## Phase 1 — axes and measurement (next)

- Neuronpedia backend and a real Axis Pack built end to end on a small open model.
- Axis Lab: discovery (diffmean, PCA, GEV), stability by bootstrap, sign gauge.
- Run records and the first sweeps.

Exit: a pack built and used on a real model, with κ and stability reported, and
one externally contributed pack.

## Phase 2 — measured, lawful control

- Response matrix estimation on a real model, leakage and dead-knob reports.
- Conformance suite for the wire protocol; the reference server (alpha).
- First pre-registered experiment (RQ1/RQ3) on orthogonalization and leakage.

Exit: a pre-registered report, published whether or not it supports the thesis.

## Phase 3 — verified and scoped

- The verifier seam with real backends (tests, then a proof checker).
- The Bend 2 stability gate decision: blocking or not, with the evidence.

## Phase 4 — reach

- Editor integration, MCP server (read-mostly), self-hosted packaging.
- The developer study (RQ4), after an ethics determination.

## What is explicitly not planned

- A hosted SaaS, a general chat client, public model hosting.
- Fine-tuning and SAE training.
- Packs targeting refusal or safety behaviours (see [SECURITY.md](SECURITY.md)).
