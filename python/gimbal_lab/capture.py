"""Capture hidden states from a Hugging Face model (optional, not run in CI).

This is the model-dependent half of task 1.1. It is deliberately thin: it calls
`output_hidden_states=True` rather than registering layer hooks, because the
attribute path of a decoder's layers differs between model families. That also
means `layer` is the index into `hidden_states`, where 0 is the embedding output;
an axis built at layer 14 therefore comes from `hidden_states[14]`, not from
"the 14th block" in every architecture. Record the convention in the pack id.

Nothing in this repository has run this function: there is no model in CI and no
run record. It is here so the capture step has one place to live when a model is
pinned.
"""

from __future__ import annotations

import numpy as np


def capture_hidden_states(
    model: object,
    tokenizer: object,
    prompts: list[str],
    layer: int,
    *,
    device: str | None = None,
    max_length: int = 512,
) -> np.ndarray:
    """Return `(prompts, sequence, hidden)` float32 activations at `layer`.

    Raises a plain `RuntimeError` with a hint when torch/transformers are absent,
    so the lab fails with an instruction instead of an ImportError trace.
    """
    try:
        import torch
    except ImportError as error:  # pragma: no cover - exercised only without the extra
        raise RuntimeError(
            "capturing hidden states needs torch and transformers: "
            "pip install 'gimbal-lab[hf]'"
        ) from error

    if not prompts:
        raise ValueError("prompts are empty")

    encoded = tokenizer(
        prompts,
        return_tensors="pt",
        padding=True,
        truncation=True,
        max_length=max_length,
    )
    if device is None:
        device = next(model.parameters()).device
    encoded = {key: value.to(device) for key, value in encoded.items()}

    with torch.no_grad():
        output = model(**encoded, output_hidden_states=True, return_dict=True)

    states = output.hidden_states
    if layer < 0 or layer >= len(states):
        raise ValueError(f"layer {layer} is outside 0..{len(states) - 1}")

    activations = states[layer].detach().to("cpu", dtype=torch.float32).numpy()
    # The caller gets padding rows too; extraction must mask them, and the pack
    # id must say how. Returning them silently would bake padding into an axis.
    return np.asarray(activations, dtype=np.float32)
