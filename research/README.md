# Research

This directory holds the research side of Gimbal. The rule from
[docs/README](../docs/README.md#product-vs-research-split-the-one-rule):

- **Research** lives here and in `labs/`, is feature-flagged in the UI with an
  evidence badge (E0–E4), and graduates to stable only when its pre-registered
  experiment clears its promotion gate.
- Features that fail are **kept, demoted and documented**, never silently removed.

## Nothing here has been run

There are no results yet. No model has been run by this project: the example pack
in `examples/` is synthetic and says so in its id. A result without its run
artifacts, seeds and pack hash is not a result.

## Layout

```
prereg/        pre-registrations, one file per experiment, fixed before it runs
datasets/      manifests, plus small authored prompt sets committed with their manifest;
               fetched data is never committed, and licenses are recorded
notebooks/     analysis
results/       versioned outputs; large artifacts are pointers, not blobs
papers/        drafts and published papers
ledger.yaml    the evidence ledger: one row per claim, with its level and source
```

## How to add work

1. Copy `prereg/TEMPLATE.yaml` to `prereg/RQn-<slug>.yaml` and fill it in
   **before** running anything. The research steward cannot approve their own; see
   [GOVERNANCE](../GOVERNANCE.md).
2. Run it. Save the artifacts, the seeds, the pack hash and the command.
3. Write the result in `results/`, including a negative one, and add a row to
   `ledger.yaml`.
4. Publish, or record why not.

## Scoring an RQ7 run

The scorer is blind: it receives each output with its prompt's rubric, never the
arm. The arm is joined after scoring, and the bootstrap resamples prompt
families rather than individual generations.

```bash
PYTHONPATH=python python3 -m gimbal_lab.scoring records.json \
  --prompts research/datasets/rq7-code-review/prompts.json --out report.json
```

`records.json` is `{"records": [{sample_id, prompt_id, arm, output,
fluency_delta_ppl?}]}`. The report carries the per-sample scores, arm means, the
paired 95% interval and a keep / demote / inconclusive decision at the committed
10% relative threshold. It is a keyword rubric, not a judge, and says so in the
report's limitations.

## What is in scope

The questions in [docs/06](../docs/06-research-program.md): whether
orthogonal, calibrated, verifiable steering gives measurably better control than
prompting (RQ1–RQ3, RQ7), whether σ-units are comparable (RQ2), whether
verification reduces spec-violating output and how often a model games a weak spec
(RQ5), whether group/representation structure yields cleaner axes (RQ6), and
whether developers actually steer better with an instrument panel (RQ4, with an
ethics determination first).

## What is out of scope

- Refusal or safety-behaviour steering, including refusal-direction ablation. See
  [SECURITY](../SECURITY.md) §steering-misuse policy.
- Human-subjects work without an ethics determination.
- Any claim that this project has verified a model. Verification covers the
  discrete algebra, not neural numerics ([docs/05](../docs/05-formal-verification-bend2.md)).
