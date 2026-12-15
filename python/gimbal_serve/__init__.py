"""Gimbal's reference steering server (alpha).

The Python package implements the GSP v0 HTTP surface over a backend seam:

- ``ExactBackend`` is the deterministic numpy implementation of the core
  activation contract, used for protocol tests and `gimbal conformance`.
- ``EasySteerBackend`` lazily imports EasySteer/vLLM and translates a GSP
  program into EasySteer's declarative ``SteeringSpec``. It refuses with an
  actionable error when the optional engine is not installed; no live model
  has been run in this repository.

Every request is checked against its pack hash and the intervention-norm
budget before a backend is called. Responses carry the activation, fired
clamps, budget and readouts; budget overruns are refused instead of answered.
"""

from .backend import (
    BackendOutput,
    BackendUnavailable,
    BackendUnsupported,
    EasySteerBackend,
    ExactBackend,
    build_easysteer_spec,
)
from .gsp import GSP_PROTOCOL, GspError, GspService, decode_request, program_id
from .server import create_http_server

__all__ = [
    "BackendOutput",
    "BackendUnavailable",
    "BackendUnsupported",
    "EasySteerBackend",
    "ExactBackend",
    "GSP_PROTOCOL",
    "GspError",
    "GspService",
    "build_easysteer_spec",
    "create_http_server",
    "decode_request",
    "program_id",
]
