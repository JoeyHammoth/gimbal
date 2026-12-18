"""Neuronpedia adapter (roadmap task 1.4).

Uploads custom vectors once and steers through `/api/steer-chat`, with a
rate-limit meter and retry with backoff. **It has not been exercised against the
live service**: the request shapes below are pinned from docs/04 §7.1
(`NPVector.new(label, model, layer, hook, vector, default strength)`, one layer
per vector, 240 requests/hour) and the recorded fixtures replay the translation
logic without a network. A hosted-API change should fail a fixture test rather
than a demo.

The core does not know this module exists. `@gimbal-llm/core` declares the
`AxisSource` seam and validates provenance; every byte of I/O is here, behind an
injectable `transport` and `sleep`, so tests are deterministic and no key is
needed to run them.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Mapping, Sequence

import numpy as np

from .extract import Axis

# Paths and field names are pinned, not discovered: a fixture records the shape
# the adapter believes in, so a change is visible in a diff.
VECTOR_PATH = "/api/npv-vector"
STEER_CHAT_PATH = "/api/steer-chat"
RATE_LIMIT_PER_HOUR = 240

Transport = Callable[
    [str, str, Mapping[str, Any] | None, Mapping[str, str], float],
    tuple[int, Any],
]


class NeuronpediaError(RuntimeError):
    """A hosting failure with an actionable message and, when known, a status."""

    def __init__(self, message: str, *, status: int | None = None, hint: str | None = None):
        super().__init__(message)
        self.status = status
        self.hint = hint


@dataclass
class RateMeter:
    """A sliding one-hour window over the request budget.

    Neuronpedia allows 240 steering requests per hour. Counting locally is a
    courtesy to the service and a guard for the Cockpit: it cannot promise the
    server agrees, since other clients share the same account.
    """

    limit_per_hour: int = RATE_LIMIT_PER_HOUR
    sent: list[float] = field(default_factory=list)

    def record(self, now: float) -> None:
        self.sent.append(now)

    def used(self, now: float) -> int:
        self._prune(now)
        return len(self.sent)

    def remaining(self, now: float) -> int:
        return max(0, self.limit_per_hour - self.used(now))

    def wait_seconds(self, now: float) -> float:
        """Seconds until a slot frees; 0 when a request may go now."""
        self._prune(now)
        if len(self.sent) < self.limit_per_hour:
            return 0.0
        return max(0.0, 3600.0 - (now - self.sent[0]))

    def _prune(self, now: float) -> None:
        self.sent = [stamp for stamp in self.sent if now - stamp < 3600.0]


def http_transport(
    method: str,
    url: str,
    payload: Mapping[str, Any] | None,
    headers: Mapping[str, str],
    timeout: float,
) -> tuple[int, Any]:
    """POST/GET JSON with `urllib`, returning the status instead of raising.

    HTTP failures are values, not exceptions, so the retry policy is in one
    place and tests can replay a 429 without a server.
    """
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method, headers=dict(headers))
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8")
            return response.status, json.loads(body) if body else {}
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8")
        try:
            parsed: Any = json.loads(body) if body else {}
        except json.JSONDecodeError:
            parsed = {"error": body}
        return error.code, parsed
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        # No response at all: report it as a status the retry policy owns, so
        # a dropped connection becomes an actionable error and never a
        # traceback from inside the adapter.
        return 599, {"error": f"{type(error).__name__}: {error}"}


@dataclass
class NeuronpediaSource:
    """A source of one layer's axes on a Neuronpedia-supported model."""

    model: str
    revision: str
    layer: int
    license: str
    api_key: str
    base_url: str = "https://www.neuronpedia.org"
    hook: str = "resid_pre"
    label_prefix: str = "gimbal"
    extraction: str = "imported"
    corpus: str | None = None
    transport: Transport = http_transport
    sleep: Callable[[float], None] = time.sleep
    now: Callable[[], float] = time.monotonic
    max_retries: int = 3
    timeout: float = 30.0
    meter: RateMeter = field(default_factory=RateMeter)

    @property
    def provenance(self) -> dict[str, object]:
        """The shape `AxisProvenance` in `@gimbal-llm/core` validates."""
        provenance: dict[str, object] = {
            "kind": "neuronpedia",
            "model": self.model,
            "revision": self.revision,
            "layer": self.layer,
            "extraction": self.extraction,
            "license": self.license,
        }
        if self.corpus is not None:
            provenance["corpus"] = self.corpus
        return provenance

    def upload(self, axes: Sequence[Axis]) -> list[str]:
        """Upload one vector per axis and return the hosted vector ids.

        Refuses an axis from another layer before any request: a pack is one
        layer, and uploading at the wrong hook would silently steer a different
        site in the model.
        """
        if not axes:
            raise ValueError("upload needs at least one axis")
        vector_ids: list[str] = []
        for axis in axes:
            if axis.layer != self.layer:
                raise ValueError(
                    f"axis {axis.id!r} is layer {axis.layer}; this source is layer {self.layer}"
                )
            payload = {
                "label": f"{self.label_prefix}:{axis.id}",
                "modelId": self.model,
                "layer": self.layer,
                "hook": self.hook,
                "vector": [float(value) for value in np.asarray(axis.direction, dtype=np.float64)],
                "defaultSteerStrength": float(axis.sigma if axis.sigma is not None else 1.0),
            }
            body = self._request("POST", VECTOR_PATH, payload)
            vector_id = body.get("vectorId", body.get("id"))
            if not isinstance(vector_id, str) or not vector_id:
                raise NeuronpediaError(
                    "upload response has no vectorId",
                    hint="the hosted API changed shape; update the recorded fixture and the adapter together",
                )
            vector_ids.append(vector_id)
        return vector_ids

    def steer_chat(
        self,
        prompt: str,
        vectors: Sequence[tuple[str, float]],
        **params: Any,
    ) -> str:
        """Run one steered chat completion and return the assistant text."""
        if not vectors:
            raise ValueError("steer_chat needs at least one (vector id, strength) pair")
        payload: dict[str, Any] = {
            "modelId": self.model,
            "prompt": prompt,
            "steerVectors": [
                {"vectorId": vector_id, "strength": float(strength)}
                for vector_id, strength in vectors
            ],
            **params,
        }
        body = self._request("POST", STEER_CHAT_PATH, payload)
        choices = body.get("choices")
        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
            raise NeuronpediaError(
                "steer-chat response has no choices",
                hint="the hosted API changed shape; update the recorded fixture and the adapter together",
            )
        message = choices[0].get("message")
        content = message.get("content") if isinstance(message, dict) else choices[0].get("text")
        if not isinstance(content, str) or content == "":
            raise NeuronpediaError(
                "steer-chat response has no assistant content",
                hint="an empty completion is a failed generation, not a result",
            )
        return content

    def _request(
        self,
        method: str,
        path: str,
        payload: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        url = f"{self.base_url.rstrip('/')}{path}"
        headers = {"content-type": "application/json", "x-api-key": self.api_key}
        attempt = 0
        while True:
            now = self.now()
            wait = self.meter.wait_seconds(now)
            if wait > 0:
                self.sleep(wait)
                now = self.now()
            self.meter.record(now)
            status, body = self.transport(method, url, payload, headers, self.timeout)

            if status < 400:
                return body if isinstance(body, dict) else {}

            if status in (401, 403):
                raise NeuronpediaError(
                    f"Neuronpedia rejected the API key (HTTP {status})",
                    status=status,
                    hint=(
                        "set NEURONPEDIA_API_KEY from neuronpedia.org; the key is read from the "
                        "environment and never committed"
                    ),
                )

            if status == 429 or status >= 500:
                if attempt >= self.max_retries:
                    raise NeuronpediaError(
                        f"Neuronpedia still failing after {attempt + 1} attempts (HTTP {status})",
                        status=status,
                        hint=(
                            "no HTTP response: check the network, the base URL and any proxy"
                            if status == 599
                            else "the free tier is 240 requests/hour; back off or batch the sweep"
                        ),
                    )
                retry_after = body.get("retryAfter") if isinstance(body, dict) else None
                delay = (
                    float(retry_after)
                    if isinstance(retry_after, (int, float)) and retry_after > 0
                    else min(8.0, 0.5 * 2**attempt)
                )
                self.sleep(delay)
                attempt += 1
                continue

            detail = body.get("error") if isinstance(body, dict) else body
            raise NeuronpediaError(
                f"Neuronpedia request failed (HTTP {status}): {detail}",
                status=status,
                hint="a non-retryable response; check the model id and the vector ids",
            )
