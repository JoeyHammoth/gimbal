"""σ-calibration and extraction stability (roadmap task 1.3).

`docs/02` LA1 defines the scale of an axis as

    sigma_i = std_{x in C}( <h(x), v_i> )

on a reference corpus `C`, with an unbiased denominator. That is what
`calibrate_sigma` computes, matching `calibrate` in `packages/core/src/axes.ts`
including the `degrees_of_freedom` argument (1 by default).

`stability_bootstrap` answers the other half of the question: if the corpus were
resampled, how much would the extracted direction move? It reports the angle
between each resampled direction and the full-corpus direction, in degrees, and
a percentile. Angles use the gauge-fixed directions, so a sign flip cannot look
like a 180° instability.

Neither function claims a behavioural effect. σ-units are comparable in
representation space by construction; whether behaviour follows is RQ2.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np

from .extract import Axis, _matrix, diffmean, gauge_fix, pca, unit


@dataclass(frozen=True)
class Stability:
    """Bootstrap spread of one extracted direction."""

    direction: np.ndarray
    runs: int
    angles_deg: tuple[float, ...]
    p95_angle_deg: float
    median_angle_deg: float


def calibrate_sigma(
    axes: list[Axis] | tuple[Axis, ...],
    activations: object,
    degrees_of_freedom: int = 1,
) -> list[Axis]:
    """Return the axes with `sigma` set to the projection standard deviation.

    Refuses a constant projection (sigma = 0) instead of writing a scale that
    would make every coefficient infinite or meaningless.
    """
    matrix = _matrix(activations)
    if matrix.shape[0] < 2:
        raise ValueError("calibration needs at least 2 activation rows")
    if degrees_of_freedom < 0:
        raise ValueError("degrees_of_freedom cannot be negative")

    calibrated: list[Axis] = []
    for axis in axes:
        direction = unit(axis.direction)
        if direction.shape[0] != matrix.shape[1]:
            raise ValueError(
                f"axis {axis.id!r} has width {direction.shape[0]}, "
                f"activations have width {matrix.shape[1]}"
            )
        projections = matrix @ direction
        average = float(projections.mean())
        denominator = max(len(projections) - degrees_of_freedom, 1)
        variance = float(np.sum((projections - average) ** 2) / denominator)
        sigma = float(np.sqrt(variance))
        if not sigma > 0.0:
            raise ValueError(
                f"axis {axis.id!r} has zero spread on this corpus; "
                "pick another layer or axis"
            )
        calibrated.append(replace(axis, sigma=sigma))
    return calibrated


def stability_bootstrap(
    activations: object,
    labels: object | None = None,
    *,
    runs: int = 200,
    seed: int = 0,
    confidence: float = 0.95,
) -> Stability:
    """Angle spread of a direction under resampling of the activation rows.

    With `labels`, each resample is a diffmean and must contain both classes;
    without them, it is the first principal direction. Resamples that cannot be
    computed (for example an all-one-class draw) are skipped, not replaced by a
    zero vector, and the run fails if it cannot collect `runs` of them.
    """
    matrix = _matrix(activations)
    if runs < 2:
        raise ValueError("runs must be at least 2")
    if not 0.0 < confidence < 1.0:
        raise ValueError("confidence must be between 0 and 1")

    mask = None
    if labels is not None:
        mask = np.asarray(labels, dtype=bool)
        if mask.ndim != 1 or mask.shape[0] != matrix.shape[0]:
            raise ValueError("labels must be one boolean per activation row")

    def extract(indices: np.ndarray) -> np.ndarray:
        if mask is None:
            return pca(matrix[indices], k=1)[0]
        return diffmean(matrix[indices], mask[indices])

    reference = extract(np.arange(matrix.shape[0]))
    generator = np.random.default_rng(seed)
    angles: list[float] = []
    attempts = 0
    limit = runs * 20
    while len(angles) < runs and attempts < limit:
        attempts += 1
        indices = generator.integers(0, matrix.shape[0], size=matrix.shape[0])
        try:
            candidate = extract(indices)
        except ValueError:
            continue
        cosine = float(np.clip(np.dot(candidate, reference), -1.0, 1.0))
        angles.append(float(np.degrees(np.arccos(cosine))))
    if len(angles) < runs:
        raise ValueError(
            f"only {len(angles)} usable resamples in {attempts} draws; "
            "check the class balance"
        )

    values = np.asarray(angles)
    return Stability(
        direction=reference,
        runs=runs,
        angles_deg=tuple(angles),
        p95_angle_deg=float(np.quantile(values, confidence)),
        median_angle_deg=float(np.median(values)),
    )


__all__ = ["Stability", "calibrate_sigma", "gauge_fix", "stability_bootstrap"]
