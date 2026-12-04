"""Axis extraction from activations.

Guarantees, each covered by a test:

- `unit` returns a unit vector or raises on the zero vector; it never returns a
  finite-looking direction for a zero input.
- `gauge_fix` is deterministic and an involution on sign: the first component
  whose magnitude exceeds `TOL` is positive. This is G7 — two extractions that
  differ only by a sign produce the same axis.
- `diffmean` is the difference of class means, gauge-fixed, so it is a unit
  direction and independent of the order of the rows.
- `pca` returns the top-k right singular directions of the centred matrix, each
  gauge-fixed. Components are sorted by explained variance, and the sign of each
  is fixed independently; a degenerate subspace still has a basis, not a unique
  basis, and the docstring says so.

Axes are empirical objects: the functions return directions, not claims about
what those directions do in a model.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

TOL = 1e-12


@dataclass(frozen=True)
class Axis:
    """One extracted direction, ready to be written into a pack."""

    id: str
    layer: int
    direction: np.ndarray
    method: str = "diffmean"
    sigma: float | None = None
    label: str | None = None


def _matrix(activations: object) -> np.ndarray:
    matrix = np.asarray(activations, dtype=np.float64)
    if matrix.ndim != 2:
        raise ValueError(f"activations must be 2-D (rows, dim), got shape {matrix.shape}")
    if matrix.shape[0] == 0 or matrix.shape[1] == 0:
        raise ValueError("activations are empty")
    if not np.all(np.isfinite(matrix)):
        raise ValueError("activations contain NaN or infinity")
    return matrix


def unit(direction: object) -> np.ndarray:
    """Normalize to length one; refuse the zero vector instead of guessing."""
    vector = np.asarray(direction, dtype=np.float64)
    if vector.ndim != 1:
        raise ValueError(f"direction must be 1-D, got shape {vector.shape}")
    length = float(np.linalg.norm(vector))
    if not np.isfinite(length) or length == 0.0:
        raise ValueError("direction is the zero vector")
    return vector / length


def gauge_fix(direction: object) -> np.ndarray:
    """G7: choose the sign whose first significant component is positive.

    The gauge is part of the axis identity: without it, diffmean on two prompt
    orders and PCA on two runs can return the same direction with opposite signs,
    and a pack hash changes for no real reason.
    """
    vector = unit(direction)
    for value in vector:
        if abs(float(value)) > TOL:
            return -vector if value < 0 else vector
    # Unreachable for a unit vector, kept so the function is total without a
    # silent fallback to the input sign.
    return vector


def centre(activations: object) -> np.ndarray:
    """Subtract the mean activation, without mutating the input."""
    matrix = _matrix(activations)
    return matrix - matrix.mean(axis=0, keepdims=True)


def diffmean(activations: object, labels: object) -> np.ndarray:
    """Difference of class means, gauge-fixed. Both classes must be present."""
    matrix = _matrix(activations)
    mask = np.asarray(labels, dtype=bool)
    if mask.ndim != 1 or mask.shape[0] != matrix.shape[0]:
        raise ValueError("labels must be one boolean per activation row")
    if not mask.any() or mask.all():
        raise ValueError("labels need both classes for a difference of means")
    return gauge_fix(matrix[mask].mean(axis=0) - matrix[~mask].mean(axis=0))


def pca(activations: object, k: int = 1) -> list[np.ndarray]:
    """Top-`k` principal directions of the centred activations, gauge-fixed.

    The basis of a degenerate subspace is arbitrary up to rotation; only the
    subspace and each component's sign are well defined. Do not compare two
    packs on a degenerate subspace byte for byte.
    """
    matrix = centre(activations)
    limit = min(matrix.shape)
    if k < 1 or k > limit:
        raise ValueError(f"k must be between 1 and {limit}, got {k}")
    _, _, right = np.linalg.svd(matrix, full_matrices=False)
    return [gauge_fix(row) for row in right[:k]]
