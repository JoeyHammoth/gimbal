import importlib.util
import json
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from gimbal_serve.backend import (
    BackendOutput,
    BackendUnavailable,
    BackendUnsupported,
    EasySteerBackend,
    ExactBackend,
    build_easysteer_spec,
)
from gimbal_serve.gsp import GspError, GspService, decode_request
from gimbal_serve.server import create_http_server

FIXTURES = Path(__file__).parent / "fixtures"


def request_payload() -> dict:
    return json.loads((FIXTURES / "gsp-apply-request.json").read_text(encoding="utf-8"))


def expected_response() -> dict:
    return json.loads((FIXTURES / "gsp-apply-response.json").read_text(encoding="utf-8"))


class FakeApplySpec:
    def __init__(self, **kwargs):
        self.kwargs = kwargs


class FakeVectorSpec:
    def __init__(self, **kwargs):
        self.kwargs = kwargs


class FakeSteeringSpec:
    def __init__(self, **kwargs):
        self.kwargs = kwargs


FAKE_STEER_VECTORS = SimpleNamespace(
    ApplySpec=FakeApplySpec,
    VectorSpec=FakeVectorSpec,
    SteeringSpec=FakeSteeringSpec,
)


class ExactFixtureTest(unittest.TestCase):
    def test_fixture_request_decodes_and_exact_backend_matches_the_js_core(self):
        payload = request_payload()
        request = decode_request(payload)
        self.assertEqual(request.pack.id, "conformance/synthetic")
        self.assertEqual(request.position["phase"], "decode")
        response = GspService(ExactBackend()).apply_payload(payload)
        fixture = expected_response()
        for key in ("programId", "activation", "clamped", "budgetUsed", "budgetCap"):
            self.assertEqual(response[key], fixture[key], key)
        self.assertAlmostEqual(response["readouts"]["terse"], 1.0, places=12)
        self.assertAlmostEqual(response["readouts"]["caution"], 0.0, places=12)
        self.assertAlmostEqual(response["residual"], 0.0, places=12)

    def test_pack_hash_mismatch_is_refused_before_any_work(self):
        payload = request_payload()
        payload["program"]["pack"] = "0" * 64
        with self.assertRaises(GspError) as caught:
            decode_request(payload)
        self.assertEqual(caught.exception.code, "GIMBAL_E_PACK")
        self.assertEqual(caught.exception.status, 400)

    def test_budget_overrun_is_refused_and_reports_the_numbers(self):
        payload = request_payload()
        # 16 ticks = 2σ: over the 1.5σ cap at meanNorm 1.
        payload["program"]["terms"][0]["c"] = 16
        with self.assertRaises(GspError) as caught:
            GspService(ExactBackend()).apply_payload(payload)
        self.assertEqual(caught.exception.code, "GIMBAL_E_BUDGET")
        self.assertEqual(caught.exception.status, 400)
        self.assertAlmostEqual(caught.exception.extra["budgetUsed"], 2.0)
        self.assertAlmostEqual(caught.exception.extra["budgetCap"], 1.5)

    def test_invalid_request_shapes_are_refused_not_coerced(self):
        payload = request_payload()
        payload["activation"] = "nope"
        with self.assertRaises(GspError) as caught:
            decode_request(payload)
        self.assertIn("activation", str(caught.exception))
        payload = request_payload()
        payload["program"]["v"] = 2
        with self.assertRaises(GspError) as caught:
            decode_request(payload)
        self.assertIn("Control IR v1", str(caught.exception))

    def test_clamp_fires_and_readouts_follow_the_answer(self):
        payload = request_payload()
        payload["program"]["terms"] = [
            {
                "op": "clamp",
                "axis": "caution",
                "lo": -8,
                "hi": 8,
                "scope": {"k": "all"},
                "layers": {"from": 0, "to": 1000000},
                "sched": {"k": "const"},
            }
        ]
        payload["activation"] = [0.0, 3.0, 0.0, 0.0]
        response = GspService(ExactBackend()).apply_payload(payload)
        self.assertEqual(response["clamped"], ["caution"])
        self.assertEqual(response["activation"], [0.0, 1.0, 0.0, 0.0])
        self.assertAlmostEqual(response["readouts"]["caution"], 1.0, places=12)
        self.assertAlmostEqual(response["residual"], 0.0, places=12)


class HttpServerTest(unittest.TestCase):
    def setUp(self):
        self.server = create_http_server(ExactBackend(), port=0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        host, port = self.server.server_address[:2]
        self.base = f"http://{host}:{port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def _request(self, method, path, body=None):
        data = None if body is None else body
        req = urllib.request.Request(
            self.base + path,
            data=data,
            method=method,
            headers={} if data is None else {"content-type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read().decode("utf-8"))

    def test_health_and_capabilities_name_the_protocol_and_readouts(self):
        status, health = self._request("GET", "/gsp/v0/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["protocol"], "gsp/0")
        self.assertTrue(health["ok"])
        self.assertTrue(health["readouts"])
        status, capabilities = self._request("GET", "/gsp/v0/capabilities")
        self.assertEqual(status, 200)
        self.assertTrue(capabilities["budget_enforced"])
        self.assertTrue(capabilities["readouts"])

    def test_apply_route_answers_with_readouts_and_budget(self):
        body = json.dumps(request_payload()).encode("utf-8")
        status, response = self._request("POST", "/gsp/v0/apply", body)
        self.assertEqual(status, 200)
        self.assertEqual(response["programId"], expected_response()["programId"])
        self.assertEqual(response["activation"], [1.0, 0.0, 0.0, 0.0])
        self.assertAlmostEqual(response["readouts"]["terse"], 1.0, places=12)
        self.assertAlmostEqual(response["residual"], 0.0, places=12)

    def test_bad_json_budget_and_unknown_route_are_refusals(self):
        status, body = self._request("POST", "/gsp/v0/apply", b"not json")
        self.assertEqual(status, 400)
        self.assertEqual(body["code"], "GIMBAL_E_PARSE")

        payload = request_payload()
        payload["program"]["terms"][0]["c"] = 16
        status, body = self._request("POST", "/gsp/v0/apply", json.dumps(payload).encode("utf-8"))
        self.assertEqual(status, 400)
        self.assertEqual(body["code"], "GIMBAL_E_BUDGET")
        self.assertAlmostEqual(body["budgetUsed"], 2.0)

        status, body = self._request("GET", "/no-route")
        self.assertEqual(status, 404)


class EasySteerAdapterTest(unittest.TestCase):
    def test_builds_the_declarative_steering_spec_from_an_add_term(self):
        request = decode_request(request_payload())
        spec = build_easysteer_spec(
            request, num_layers=28, steer_vectors=FAKE_STEER_VECTORS
        )
        self.assertEqual(len(spec.kwargs["vectors"]), 1)
        vector = spec.kwargs["vectors"][0]
        self.assertEqual(vector.kwargs["algorithm"], "direct")
        self.assertAlmostEqual(vector.kwargs["scale"], 1.0)
        self.assertEqual(vector.kwargs["layers"], list(range(0, 28)))
        self.assertAlmostEqual(float(np.linalg.norm(vector.kwargs["data"])), 1.0)
        self.assertEqual(vector.kwargs["apply"].kwargs, {"prompt": "all", "generation": "all"})

    def test_non_add_operation_is_refused_rather_than_dropped(self):
        payload = request_payload()
        payload["program"]["terms"] = [
            {
                "op": "ablate",
                "axis": "terse",
                "scope": {"k": "all"},
                "layers": {"from": 14, "to": 14},
                "sched": {"k": "const"},
            }
        ]
        request = decode_request(payload)
        with self.assertRaises(BackendUnsupported) as caught:
            build_easysteer_spec(request, steer_vectors=FAKE_STEER_VECTORS)
        self.assertEqual(caught.exception.code, "GIMBAL_E_UNSUPPORTED")

    def test_missing_easysteer_dependency_refuses_clearly(self):
        if importlib.util.find_spec("vllm") is not None:
            self.skipTest("vllm is installed in this environment")
        backend = EasySteerBackend("Qwen/Qwen2.5-1.5B-Instruct")
        with self.assertRaises(BackendUnavailable) as caught:
            backend.ensure_available()
        message = str(caught.exception)
        self.assertIn("EasySteer", message)
        self.assertIn("vllm.steer_vectors", message)
        self.assertIn("--backend exact", caught.exception.hint or "")

    def test_attached_engine_receives_the_translated_spec(self):
        received = {}

        class FakeEngine:
            def apply_activation(self, activation, spec):
                received["activation"] = activation
                received["spec"] = spec
                return activation + 0.5

        backend = EasySteerBackend(
            "fake/model",
            engine=FakeEngine(),
            steer_vectors=FAKE_STEER_VECTORS,
            num_layers=16,
        )
        response = backend.apply(decode_request(request_payload()))
        self.assertIsInstance(response, BackendOutput)
        self.assertEqual(response.activation.tolist(), [0.5, 0.5, 0.5, 0.5])
        self.assertEqual(received["spec"].kwargs["vectors"][0].kwargs["scale"], 1.0)

    def test_engine_without_an_activation_hook_is_unavailable_not_silently_exact(self):
        backend = EasySteerBackend(
            "fake/model",
            engine=object(),
            steer_vectors=FAKE_STEER_VECTORS,
        )
        with self.assertRaises(BackendUnavailable) as caught:
            backend.apply(decode_request(request_payload()))
        self.assertIn("activation apply hook", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
