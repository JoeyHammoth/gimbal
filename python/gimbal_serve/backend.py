"""Activation backends for the GSP alpha.

``ExactBackend`` is the deterministic numpy implementation of the activation
contract. ``EasySteerBackend`` is the optional model-backed path: it lazily
imports EasySteer's vLLM steering modules and translates each GSP `add` term
into a declarative ``SteeringSpec`` (``VectorSpec`` + ``ApplySpec``). No live
EasySteer/vLLM engine was available when this was written; the translation is
tested with a stand-in module and the missing-dependency path is tested
explicitly. Installing EasySteer and running a real model remain external steps.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Mapping, Protocol

import numpy as np

from gimbal_lab.extract import unit

from .gsp import (
    DELTA_DIVISOR,
    GspError,
    GspRequest,
    _axis,
    apply_program,
    canonicalize,
    scope_matches,
)


class BackendUnavailable(RuntimeError):
    """The optional backend dependency or engine is not available."""

    def __init__(self, message: str, *, hint: str | None = None):
        super().__init__(message)
        self.hint = hint


class BackendUnsupported(GspError):
    """A valid GSP program uses an operation this backend cannot translate."""

    def __init__(self, message: str, *, hint: str | None = None):
        super().__init__(400, "GIMBAL_E_UNSUPPORTED", message, hint=hint)


@dataclass(frozen=True)
class BackendOutput:
    activation: np.ndarray
    clamped: tuple[str, ...] = ()


class ActivationBackend(Protocol):
    id: str
    model: str
    note: str

    def apply(self, request: GspRequest) -> BackendOutput: ...


class ExactBackend:
    """Deterministic activation backend; no model is run."""

    id = "gimbal-serve/exact"
    model = "none (deterministic Python core; no model is run)"
    note = "exact activation math over the request; readouts are projections of the answer"

    def apply(self, request: GspRequest) -> BackendOutput:
        activation, clamped = apply_program(request)
        return BackendOutput(activation=activation, clamped=tuple(clamped))


def _layer_indices(layers: Mapping[str, Any], num_layers: int | None, pack_layer: int) -> list[int]:
    """Turn a GSP layer range into a finite EasySteer layer list."""
    if num_layers is not None and num_layers > 0:
        ceiling = num_layers - 1
    else:
        ceiling = int(pack_layer)
    first = min(int(layers["from"]), ceiling)
    last = min(int(layers["to"]), ceiling)
    if last < first:
        return [ceiling]
    return list(range(first, last + 1))


def _import_steer_vectors() -> Any:
    try:
        from vllm import steer_vectors  # type: ignore[import-not-found]
    except ImportError as error:
        raise BackendUnavailable(
            "EasySteer's vLLM steering API (vllm.steer_vectors) is not installed",
            hint=(
                "install the pinned EasySteer vLLM fork exposing "
                "SteeringSpec/VectorSpec/ApplySpec, or run --backend exact for "
                "the model-free protocol server"
            ),
        ) from error
    for name in ("SteeringSpec", "VectorSpec", "ApplySpec"):
        if not hasattr(steer_vectors, name):
            raise BackendUnavailable(
                f"vllm.steer_vectors is present but has no {name}; this alpha targets the v2 declarative API",
                hint="pin the EasySteer version that provides SteeringSpec, VectorSpec and ApplySpec",
            )
    return steer_vectors


def build_easysteer_spec(
    request: GspRequest,
    *,
    algorithm: str = "direct",
    num_layers: int | None = None,
    steer_vectors: Any | None = None,
) -> Any:
    """Translate a GSP program into EasySteer's declarative SteeringSpec.

    GSP clauses are filtered to the request position first, so each selected
    `add` term becomes one `VectorSpec` with the pack direction as data, the
    σ-scaled coefficient as scale, the layer list, and ApplySpec(all, all)
    over the filtered selection. Non-add operations are refused rather than
    silently dropped.
    """
    module = steer_vectors if steer_vectors is not None else _import_steer_vectors()
    vectors = []
    terms = canonicalize(request.program)["terms"]
    for term in terms:
        if not scope_matches(term["scope"], request.position):
            continue
        if term["op"] != "add":
            raise BackendUnsupported(
                f"EasySteer alpha translates add terms; op \"{term['op']}\" is not supported yet",
                hint="use add terms on the EasySteer backend, or --backend exact for the exact contract",
            )
        axis = _axis(request.pack, term["axis"])
        direction = unit(axis.direction)
        sigma = float(axis.sigma) if axis.sigma is not None else float(request.mean_norm)
        scale = (int(term["c"]) / DELTA_DIVISOR) * sigma
        layers = _layer_indices(term["layers"], num_layers, request.pack.layer)
        vectors.append(
            module.VectorSpec(
                data=direction,
                algorithm=algorithm,
                scale=scale,
                layers=layers,
                apply=module.ApplySpec(prompt="all", generation="all"),
            )
        )
    return module.SteeringSpec(vectors=vectors)


class EasySteerBackend:
    """EasySteer/vLLM activation backend with lazy optional imports."""

    id = "gimbal-serve/easysteer"

    def __init__(
        self,
        model: str,
        *,
        algorithm: str = "direct",
        num_layers: int | None = None,
        revision: str | None = None,
        engine: Any | None = None,
        steer_vectors: Any | None = None,
    ):
        if not model:
            raise ValueError("EasySteerBackend needs a model name")
        self.model_name = model
        self.model = f"{model} (EasySteer vLLM backend; no live run in this repository)"
        self.algorithm = algorithm
        self.num_layers = num_layers
        self.revision = revision
        self.note = (
            "translates add terms to EasySteer SteeringSpec; "
            "budget and readouts are computed by the GSP layer"
        )
        self._engine = engine
        self._steer_vectors = steer_vectors

    def ensure_available(self) -> None:
        """Check the optional dependency without constructing a model engine."""
        if self._steer_vectors is None:
            self._steer_vectors = _import_steer_vectors()

    def _load_engine(self) -> Any:
        self.ensure_available()
        if self._engine is not None:
            return self._engine
        try:
            from vllm import LLM  # type: ignore[import-not-found]
        except ImportError as error:
            raise BackendUnavailable(
                "vLLM is not installed; EasySteer's engine cannot be loaded",
                hint="install the pinned EasySteer vLLM fork, or run --backend exact",
            ) from error
        try:
            kwargs: dict[str, Any] = {
                "model": self.model_name,
                "enable_steer_vector": True,
                "steer_algorithms": [self.algorithm],
            }
            if self.revision is not None:
                kwargs["revision"] = self.revision
            self._engine = LLM(**kwargs)
        except Exception as error:  # engine/driver failures become actionable, not a traceback
            raise BackendUnavailable(
                f"could not load the EasySteer vLLM engine for {self.model_name}: {error}",
                hint="check the GPU, the pinned EasySteer/vLLM versions and the model license",
            ) from error
        return self._engine

    def apply(self, request: GspRequest) -> BackendOutput:
        engine = self._load_engine()
        spec = build_easysteer_spec(
            request,
            algorithm=self.algorithm,
            num_layers=self.num_layers,
            steer_vectors=self._steer_vectors,
        )
        apply_activation = getattr(engine, "apply_activation", None)
        if not callable(apply_activation):
            raise BackendUnavailable(
                "the loaded EasySteer/vLLM engine has no activation apply hook",
                hint=(
                    "this alpha's /gsp/v0/apply route needs an engine wrapper exposing "
                    "apply_activation(activation, steering_spec); generation-only vLLM "
                    "does not provide that hook"
                ),
            )
        try:
            result = apply_activation(np.asarray(request.activation, dtype=np.float64).copy(), spec)
        except Exception as error:
            raise BackendUnavailable(
                f"EasySteer activation apply failed: {error}",
                hint="check the pinned EasySteer/vLLM pair and the GPU driver",
            ) from error
        if isinstance(result, BackendOutput):
            return result
        activation = np.asarray(result, dtype=np.float64)
        return BackendOutput(activation=activation, clamped=())
