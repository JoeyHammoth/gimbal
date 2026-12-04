"""Reference-model fluency for a sweep (roadmap task 1.6).

A sweep needs a cost axis as well as an effect axis: `gimbal sweep` consumes
`{strength, realization, fluency}` points and reports where realization
saturates and where fluency falls off a cliff. This module produces those points
from generated text and an **unsteered reference model**:

    fluency = (ppl(steered) - ppl(unsteered)) / ppl(unsteered)

so a positive value means the steered completion is *less* fluent than the
unsteered baseline, and 0 means no change. The baseline is measured from an
unsteered generation at the same prompt, not from a constant, because perplexity
depends on the prompt.

Guarantees, each covered by a test:

- `perplexity` is `exp(-mean(logprob))`, refuses an empty sequence and refuses a
  positive log-probability (not a probability).
- `fluency_delta` is the fractional change above and refuses a zero baseline.
- `measure_sweep` requires exactly one unsteered baseline generation, refuses a
  non-finite strength or realization, and returns points sorted by strength.

The Hugging Face path (`HfReference`) has not been executed in this repository;
like `capture.py` it exists so the step has one home when a reference model is
pinned. Nothing here claims a fluence measurement on a real model.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Protocol, Sequence

SWEEP_FORMAT = "gimbal-sweep-1"


class ReferenceModel(Protocol):
    """Anything that can score text under an unsteered model."""

    def token_logprobs(self, text: str) -> Sequence[float]: ...


def perplexity(logprobs: Iterable[float]) -> float:
    """`exp(-mean(log p))` over tokens; refuse inputs that are not log-probs."""
    values = [float(value) for value in logprobs]
    if not values:
        raise ValueError("perplexity needs at least one token log-probability")
    for value in values:
        if not math.isfinite(value):
            raise ValueError("log-probabilities must be finite")
        if value > 0:
            raise ValueError(f"log-probability {value} is positive; that is not a probability")
    return math.exp(-sum(values) / len(values))


def fluency_delta(steered: Iterable[float], unsteered: Iterable[float]) -> float:
    """Fractional perplexity change against the unsteered baseline.

    Positive is worse fluency. The baseline is required: without it the number is
    not comparable across prompts or models.
    """
    baseline = perplexity(unsteered)
    return (perplexity(steered) - baseline) / baseline


@dataclass(frozen=True)
class SweepGeneration:
    """One generated completion at one strength."""

    strength: float
    output: str
    realization: float
    baseline: bool = False


def measure_sweep(
    generations: Sequence[SweepGeneration],
    reference: ReferenceModel,
) -> dict[str, Any]:
    """Turn generations into the document `gimbal sweep` reads.

    Exactly one generation is the unsteered baseline (`baseline=True`, strength
    ignored). Every other generation contributes one point; the baseline itself
    is not a point, because a steered sweep has no zero-strength claim.
    """
    if not generations:
        raise ValueError("measure_sweep needs generations")
    baselines = [generation for generation in generations if generation.baseline]
    if len(baselines) != 1:
        raise ValueError("measure_sweep needs exactly one unsteered baseline generation")

    baseline_logprobs = reference.token_logprobs(baselines[0].output)
    points: list[dict[str, float]] = []
    for generation in generations:
        if generation.baseline:
            continue
        if not math.isfinite(generation.strength) or not math.isfinite(generation.realization):
            raise ValueError(
                f"strength {generation.strength!r} and realization "
                f"{generation.realization!r} must be finite"
            )
        points.append(
            {
                "strength": float(generation.strength),
                "realization": float(generation.realization),
                "fluency": fluency_delta(
                    reference.token_logprobs(generation.output), baseline_logprobs
                ),
            }
        )
    if not points:
        raise ValueError("measure_sweep has no steered generations")
    points.sort(key=lambda point: point["strength"])
    return {"format": SWEEP_FORMAT, "points": points}


def write_sweep(path: str | Path, document: dict[str, Any]) -> None:
    """Write a sweep document for `gimbal sweep`."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


class HfReference:
    """A Hugging Face reference model. Not executed in this repository."""

    def __init__(self, model: object, tokenizer: object, *, device: str | None = None):
        self.model = model
        self.tokenizer = tokenizer
        self.device = device

    def token_logprobs(self, text: str) -> list[float]:
        if not isinstance(text, str) or text == "":
            raise ValueError("text is empty")
        try:
            import torch
        except ImportError as error:  # pragma: no cover - exercised only without the extra
            raise RuntimeError(
                "fluency against a reference model needs torch and transformers: "
                "pip install 'gimbal-lab[hf]'"
            ) from error

        encoded = self.tokenizer(text, return_tensors="pt")
        device = self.device
        if device is None:
            device = next(self.model.parameters()).device
        encoded = {key: value.to(device) for key, value in encoded.items()}
        with torch.no_grad():
            logits = self.model(**encoded, return_dict=True).logits
        logprobs = torch.log_softmax(logits[:, :-1, :], dim=-1)
        targets = encoded["input_ids"][:, 1:]
        gathered = logprobs.gather(-1, targets.unsqueeze(-1)).squeeze(-1)
        return [float(value) for value in gathered[0].tolist()]
