# `gimbal_lab` — Phase 1 scaffold

Python side of [task 1.1 and 1.2](../docs/07-roadmap-and-implementation-plan.md#phase-1--axes--measurement-8-weeks):
axis extraction and the Axis Pack writer. It is a scaffold: it runs on synthetic
activations, and **no model has been run**.

## What is here

| Module | Guarantee |
|---|---|
| `extract.py` | `unit` refuses zero; `gauge_fix` implements G7 (first significant component positive, idempotent); `diffmean` and `pca` return gauge-fixed unit directions, independent of row order |
| `pack.py` | `gimbal-1` as JSON or a `gimbal-safetensors-1` container (one little-endian `F64` row per axis), with a hash matching `packHash` in `packages/core/src/axes.ts`; reads verify the stored hash |
| `calibrate.py` | `sigma` as the projection standard deviation (LA1, same denominator as the core); bootstrap angle spread of a direction |
| `capture.py` | optional Hugging Face capture through `output_hidden_states`; needs the `[hf]` extra and has not been executed here |
| `neuronpedia.py` | vector upload, `steer-chat`, a 240-request-per-hour meter and retry with backoff; **tested against recorded fixtures only**, never the live API |
| `fluency.py` | reference-model perplexity and the fractional fluency delta, emitting the sweep document `gimbal sweep` reads; the pure math is tested, `HfReference` has never loaded a model |
| `gimbal_serve/` | GSP v0 alpha server: `/gsp/v0/health`, `/gsp/v0/capabilities`, `/gsp/v0/apply`, pack-hash check, budget refusal, σ-unit readouts and residual; exact backend tested over HTTP against the nine-law conformance suite, lazy EasySteer `SteeringSpec` backend tested with a stand-in engine, no live model run |

## Run the tests

```bash
python3 -m pip install numpy
PYTHONPATH=python python3 -m unittest discover -s python/tests -v
```

The JSON and safetensors writers are checked against each other on a committed
fixture (`examples/review-bot/pack.safetensors`), so a hash drift between the
Python and TypeScript implementations fails one side or the other.

CI runs exactly that in the `lab` job.

## Reference server alpha (`gimbal_serve`)

`PYTHONPATH=python python3 -m gimbal_serve --backend exact --port 8787` starts
the model-free protocol server (no model is run); the default `--backend
easysteer` lazily imports EasySteer's pinned `vllm.steer_vectors` fork and
refuses clearly when it is not installed. The apply response carries
`programId`, `activation`, `clamped`, `budgetUsed`, `budgetCap` and optional
`readouts` (projections in σ-units) plus `residual`; programs over
`maxBudgetFrac` are refused with `GIMBAL_E_BUDGET`. The exact backend passes all
nine GSP conformance checks over HTTP. The EasySteer translation and fake-engine
path are tested; no live EasySteer/vLLM engine or model has been run (see the
[EasySteer live blocker note](../research/notes/easysteer-live-blocker.md) for
the exact missing dependency, host/credential state and unblock
prerequisites), and `gimbal_serve/modal_app.py` is an unexecuted deployment
recipe. The FastAPI/SSE generation surface and lens-law self-test endpoint are
not built.

## What is deliberately not here

- **No model weights, no downloads, no hidden-state capture in CI.** The capture
  adapter exists so the step has one home; a run needs a pinned HF revision and
  a run record.
- **No pack signature writer.** Signing and verification live in the CLI
  (`gimbal pack sign/verify`), where Node supplies Ed25519 and the core defines
  the signed statement. `gimbal_lab` neither signs nor trusts a signature; a pack
  it writes must be signed separately before release. A hash catches an edited
  vector; it does not prove who wrote it.
- **No model.** Calibration and stability run on synthetic activations; a real
  pack still needs a pinned model and a reference corpus.
- **No live hosted calls.** The Neuronpedia adapter's request shape is pinned from
  the docs and replayed from `tests/fixtures/`; a real call needs an API key and
  accepting the model's terms, and no such response is committed.
- **No reference model.** `fluency.measure_sweep` is exercised against recorded
  token log-probabilities. A fluency number about a real completion still needs a
  pinned unsteered model, which nothing here has loaded.
- **No claim.** A pack built from synthetic activations must say `synthetic` in
  its id and license, and cannot raise an evidence level.
