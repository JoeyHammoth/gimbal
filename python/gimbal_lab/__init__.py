"""Gimbal's Python lab: axis extraction and Axis Pack writing.

Phase 1 scaffold for roadmap tasks 1.1 and 1.2. It implements the exact parts —
centring, diffmean, PCA, the G7 sign gauge, and a pack writer whose hash matches
`@gimbal/core` — and leaves the model-dependent part (capturing hidden states)
behind an optional `[hf]` extra that has not been run here.

Nothing in this package claims a model result. A pack written from synthetic
activations is still synthetic and must say so in its id.
"""

from .extract import Axis, centre, diffmean, gauge_fix, pca, unit
from .pack import Pack, pack_hash, read_pack, write_pack

__all__ = [
    "Axis",
    "Pack",
    "centre",
    "diffmean",
    "gauge_fix",
    "pca",
    "pack_hash",
    "read_pack",
    "unit",
    "write_pack",
]
