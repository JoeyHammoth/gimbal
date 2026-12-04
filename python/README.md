# `gimbal_lab` — Phase 1 scaffold

Python side of [task 1.1 and 1.2](../docs/07-roadmap-and-implementation-plan.md#phase-1--axes--measurement-8-weeks):
axis extraction and the Axis Pack writer. It is a scaffold: it runs on synthetic
activations, and **no model has been run**.

## What is here

| Module | Guarantee |
|---|---|
| `extract.py` | `unit` refuses zero; `gauge_fix` implements G7 (first significant component positive, idempotent); `diffmean` and `pca` return gauge-fixed unit directions, independent of row order |
| `pack.py` | `gimbal-1` JSON with a hash matching `packHash` in `packages/core/src/axes.ts`, so `gimbal axes check` reads the result |
| `capture.py` | optional Hugging Face capture through `output_hidden_states`; needs the `[hf]` extra and has not been executed here |

## Run the tests

```bash
python3 -m pip install numpy
PYTHONPATH=python python3 -m unittest discover -s python/tests -v
```

CI runs exactly that in the `lab` job.

## What is deliberately not here

- **No model weights, no downloads, no hidden-state capture in CI.** The capture
  adapter exists so the step has one home; a run needs a pinned HF revision and
  a run record.
- **No safetensors.** The interchange contract today is JSON; a binary pack
  format needs a version and a core reader first.
- **No σ-calibration or stability bootstrap yet** (task 1.3, not 1.1–1.2).
- **No claim.** A pack built from synthetic activations must say `synthetic` in
  its id and license, and cannot raise an evidence level.
