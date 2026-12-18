"""Gimbal's Python lab: axis extraction and Axis Pack writing.

Phase 1 scaffold for roadmap tasks 1.1 and 1.2. It implements the exact parts —
centring, diffmean, PCA, the G7 sign gauge, and a pack writer whose hash matches
`@gimbal-llm/core` — and leaves the model-dependent part (capturing hidden states)
behind an optional `[hf]` extra that has not been run here.

Nothing in this package claims a model result. A pack written from synthetic
activations is still synthetic and must say so in its id.
"""

from .calibrate import Stability, calibrate_sigma, stability_bootstrap
from .extract import Axis, centre, diffmean, gauge_fix, pca, unit
from .fluency import (
    HfReference,
    SweepGeneration,
    fluency_delta,
    measure_sweep,
    perplexity,
    write_sweep,
)
from .pack import Pack, pack_hash, read_pack, write_pack

__all__ = [
    "Axis",
    "HfReference",
    "Stability",
    "SweepGeneration",
    "Pack",
    "calibrate_sigma",
    "centre",
    "diffmean",
    "fluency_delta",
    "gauge_fix",
    "measure_sweep",
    "perplexity",
    "pca",
    "pack_hash",
    "read_pack",
    "stability_bootstrap",
    "unit",
    "write_pack",
    "write_sweep",
]
