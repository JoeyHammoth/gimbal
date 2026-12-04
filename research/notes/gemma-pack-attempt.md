# First real pack: Gemma-2-2B-IT attempt (2026-12-05)

**Result: blocked before download. No pack was produced, no activation was read,
and no ledger row changed.**

## What was attempted

The pinned model from the RQ7 pre-registration:

```
repo:     google/gemma-2-2b-it
revision: 299a8560bedf22ed1c72a8a11e7dce4a7f9f51f8
file:     config.json
```

Command (the same call `AutoModelForCausalLM.from_pretrained` makes first):

```python
from huggingface_hub import hf_hub_download
hf_hub_download("google/gemma-2-2b-it", "config.json", revision="299a8560...")
```

Error:

```
huggingface_hub.utils._errors.GatedRepoError: 401 Client Error.
Cannot access gated repo for url https://huggingface.co/google/gemma-2-2b-it/resolve/299a8560.../config.json.
Access to model google/gemma-2-2b-it is restricted. You must have access to it
and be authenticated to access it. Please log in.
```

There is no Hugging Face token in this environment (`.env` holds GitHub tokens
only), and the repository is gated (`gated: manual`).

## Environment at the attempt

- `torch 2.2.2`, `transformers 4.32.1`, `huggingface_hub 0.15.1`, `safetensors 0.3.2`.
- `transformers 4.32.1` predates Gemma support, so even with access the loader
  would need an upgrade (`transformers >= 4.38`).
- 23 GiB free disk; Gemma-2-2B weights are ~5 GiB in fp16, so disk is not the
  blocker. This machine is macOS x86_64 with no CUDA; a small capture corpus is
  feasible on CPU but slow.

## What is needed to finish task 1.1/1.2

1. A Hugging Face account that has accepted the Gemma terms, and a read token in
   `HF_TOKEN` (never committed). This is the only blocker that needs a human.
2. `transformers >= 4.38` and a matching `torch` in the lab environment.
3. A capture corpus with at least two labelled classes per axis, so `diffmean` has
   a contrast and `pca` has a reason to be compared against it. The class labels
   and prompt hashes belong in the pack provenance, not in prose.
4. Capture at `hidden_states[14]` (layer 0 is the embedding output; see
   `python/gimbal_lab/capture.py`), centre, extract, gauge-fix, calibrate σ, then
   report κ and bootstrap stability from `axes check`/`stability_bootstrap`.

## What was deliberately not done

- No synthetic pack was written and called real.
- No smaller or non-gated model was substituted for the pinned one; that would
  answer a different question than the roadmap asks.
- No ledger promotion: the "sigma-units" and "pack" claims remain E0/E1 until a
  real pack exists.
