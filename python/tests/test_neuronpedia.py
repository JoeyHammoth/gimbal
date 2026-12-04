import json
import unittest
from pathlib import Path

import numpy as np

from gimbal_lab.extract import Axis, unit
from gimbal_lab.neuronpedia import (
    RATE_LIMIT_PER_HOUR,
    STEER_CHAT_PATH,
    VECTOR_PATH,
    NeuronpediaError,
    NeuronpediaSource,
    RateMeter,
    http_transport,
)

FIXTURES = Path(__file__).parent / "fixtures"


def fixture(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


class FakeTransport:
    """Returns recorded responses in order and records every request."""

    def __init__(self, responses: list[tuple[int, dict]]):
        self.responses = list(responses)
        self.calls: list[dict] = []

    def __call__(self, method, url, payload, headers, timeout):
        self.calls.append(
            {"method": method, "url": url, "payload": payload, "headers": dict(headers)}
        )
        if not self.responses:
            raise AssertionError("unexpected request: the adapter sent more than the fixture allows")
        return self.responses.pop(0)


def source(transport: FakeTransport, **overrides) -> NeuronpediaSource:
    options = {
        "model": "gemma-2-2b-it",
        "revision": "299a8560bedf22ed1c72a8a11e7dce4a7f9f51f8",
        "layer": 14,
        "license": "gemma-terms",
        "api_key": "test-key",
        "transport": transport,
        "sleep": lambda _seconds: None,
        "now": lambda: 0.0,
    }
    options.update(overrides)
    return NeuronpediaSource(**options)


def axis(axis_id: str = "terse", values=(1.0, 0.0, 0.0), layer: int = 14, sigma: float | None = 0.92):
    return Axis(id=axis_id, layer=layer, direction=unit(values), sigma=sigma)


class UploadTest(unittest.TestCase):
    def test_upload_pins_the_request_and_reads_the_vector_id(self):
        transport = FakeTransport([(200, fixture("neuronpedia-upload.json"))])
        vector_ids = source(transport).upload([axis()])

        self.assertEqual(vector_ids, ["npv_9f3c1a2b"])
        call = transport.calls[0]
        self.assertTrue(call["url"].endswith(VECTOR_PATH))
        self.assertEqual(call["method"], "POST")
        self.assertEqual(call["headers"]["x-api-key"], "test-key")
        payload = call["payload"]
        self.assertEqual(payload["modelId"], "gemma-2-2b-it")
        self.assertEqual(payload["layer"], 14)
        self.assertEqual(payload["hook"], "resid_pre")
        self.assertEqual(payload["label"], "gimbal:terse")
        self.assertEqual(payload["defaultSteerStrength"], 0.92)
        self.assertAlmostEqual(float(np.linalg.norm(payload["vector"])), 1.0, places=12)

    def test_upload_refuses_another_layer_before_sending_anything(self):
        transport = FakeTransport([])
        with self.assertRaises(ValueError):
            source(transport).upload([axis(layer=20)])
        self.assertEqual(transport.calls, [])

    def test_upload_refuses_an_empty_axis_list(self):
        with self.assertRaises(ValueError):
            source(FakeTransport([])).upload([])

    def test_a_response_without_a_vector_id_is_refused(self):
        transport = FakeTransport([(200, {"ok": True})])
        with self.assertRaises(NeuronpediaError) as caught:
            source(transport).upload([axis()])
        self.assertIn("vectorId", str(caught.exception))


class SteerChatTest(unittest.TestCase):
    def test_steer_chat_parses_the_recorded_completion(self):
        transport = FakeTransport([(200, fixture("neuronpedia-steer-chat.json"))])
        text = source(transport).steer_chat(
            "Review this diff.", [("npv_9f3c1a2b", 1.0)], temperature=0.2
        )

        self.assertTrue(text.startswith("Two issues:"))
        call = transport.calls[0]
        self.assertTrue(call["url"].endswith(STEER_CHAT_PATH))
        payload = call["payload"]
        self.assertEqual(payload["prompt"], "Review this diff.")
        self.assertEqual(
            payload["steerVectors"], [{"vectorId": "npv_9f3c1a2b", "strength": 1.0}]
        )
        self.assertEqual(payload["temperature"], 0.2)

    def test_a_completion_without_choices_is_refused(self):
        transport = FakeTransport([(200, {"choices": []})])
        with self.assertRaises(NeuronpediaError) as caught:
            source(transport).steer_chat("p", [("v", 1.0)])
        self.assertIn("no choices", str(caught.exception))

    def test_steer_chat_needs_a_vector(self):
        with self.assertRaises(ValueError):
            source(FakeTransport([])).steer_chat("p", [])


class FailureTest(unittest.TestCase):
    def test_a_bad_key_is_actionable_and_not_retried(self):
        transport = FakeTransport([(401, {"error": "invalid key"})])
        with self.assertRaises(NeuronpediaError) as caught:
            source(transport).steer_chat("p", [("v", 1.0)])

        self.assertEqual(caught.exception.status, 401)
        self.assertIn("NEURONPEDIA_API_KEY", caught.exception.hint or "")
        self.assertEqual(len(transport.calls), 1)

    def test_a_429_is_retried_after_the_recorded_delay(self):
        sleeps: list[float] = []
        transport = FakeTransport(
            [
                (429, fixture("neuronpedia-retry-429.json")),
                (200, fixture("neuronpedia-steer-chat.json")),
            ]
        )
        text = source(transport, sleep=sleeps.append).steer_chat("p", [("v", 1.0)])

        self.assertTrue(text.startswith("Two issues:"))
        self.assertEqual(len(transport.calls), 2)
        self.assertEqual(sleeps, [2.0])

    def test_a_network_failure_becomes_an_actionable_error(self):
        transport = FakeTransport([(599, {"error": "URLError: connection reset"})] * 2)
        with self.assertRaises(NeuronpediaError) as caught:
            source(transport, max_retries=1).steer_chat("p", [("v", 1.0)])

        self.assertEqual(caught.exception.status, 599)
        self.assertIn("network", caught.exception.hint or "")
        self.assertNotIn("Traceback", str(caught.exception))
        self.assertEqual(len(transport.calls), 2)

    def test_the_default_transport_reports_an_unreachable_host_as_a_status(self):
        # Loopback on a port nothing listens on: no DNS, no proxy, no network.
        status, body = http_transport(
            "GET", "http://127.0.0.1:1/api/steer-chat", None, {}, 1.0
        )

        self.assertEqual(status, 599)
        self.assertIn("error", body)

    def test_retries_stop_at_the_configured_limit(self):
        transport = FakeTransport([(500, {"error": "boom"})] * 4)
        with self.assertRaises(NeuronpediaError) as caught:
            source(transport, max_retries=3).steer_chat("p", [("v", 1.0)])

        self.assertEqual(caught.exception.status, 500)
        self.assertIn("4 attempts", str(caught.exception))
        self.assertEqual(len(transport.calls), 4)


class RateMeterTest(unittest.TestCase):
    def test_the_window_frees_after_an_hour(self):
        meter = RateMeter()
        for _ in range(RATE_LIMIT_PER_HOUR):
            meter.record(0.0)

        self.assertEqual(meter.remaining(0.0), 0)
        self.assertEqual(meter.wait_seconds(0.0), 3600.0)
        self.assertEqual(meter.remaining(3600.0), RATE_LIMIT_PER_HOUR)

    def test_a_full_meter_waits_before_sending(self):
        sleeps: list[float] = []
        meter = RateMeter()
        for _ in range(RATE_LIMIT_PER_HOUR):
            meter.record(0.0)
        transport = FakeTransport([(200, fixture("neuronpedia-steer-chat.json"))])

        source(transport, meter=meter, sleep=sleeps.append).steer_chat("p", [("v", 1.0)])
        self.assertEqual(sleeps, [3600.0])
        self.assertEqual(len(transport.calls), 1)


class ProvenanceTest(unittest.TestCase):
    def test_provenance_carries_the_pinned_revision_and_license(self):
        provenance = source(
            FakeTransport([]), corpus="research/datasets/rq1-diffmean sha256:abc"
        ).provenance

        self.assertEqual(provenance["kind"], "neuronpedia")
        self.assertEqual(provenance["revision"], "299a8560bedf22ed1c72a8a11e7dce4a7f9f51f8")
        self.assertEqual(provenance["layer"], 14)
        self.assertEqual(provenance["license"], "gemma-terms")
        self.assertIn("sha256:abc", str(provenance["corpus"]))

    def test_provenance_omits_an_absent_corpus(self):
        self.assertNotIn("corpus", source(FakeTransport([])).provenance)


if __name__ == "__main__":
    unittest.main()
