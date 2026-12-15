"""HTTP transport for the GSP v0 alpha.

Routes mirror the model-free TypeScript reference server:

    GET  /gsp/v0/health
    POST /gsp/v0/apply

and also expose ``GET /gsp/v0/capabilities`` (plus the docs/04 alias
``GET /v1/gimbal/capabilities``). JSON errors carry a ``code`` and never a
stack trace or filesystem path.
"""

from __future__ import annotations

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from .backend import BackendUnavailable, BackendUnsupported
from .gsp import GspError, GspService

MAX_BODY_BYTES = 16 * 1024 * 1024


class GspHttpServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, address: tuple[str, int], service: GspService):
        super().__init__(address, GspHandler)
        self.service = service


class GspHandler(BaseHTTPRequestHandler):
    server_version = "gimbal-serve/0.1"
    protocol_version = "HTTP/1.1"

    @property
    def service(self) -> GspService:
        return self.server.service  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: Any) -> None:
        # Keep the transcript short and on stderr, like the TypeScript server.
        sys.stderr.write("gimbal-serve: %s\n" % (format % args))

    def _reply(self, status: int, body: dict[str, Any]) -> None:
        raw = json.dumps(body, separators=(",", ":"), allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
        path = self.path.split("?", 1)[0]
        if path == "/gsp/v0/health":
            self._reply(200, self.service.health())
            return
        if path in {"/gsp/v0/capabilities", "/v1/gimbal/capabilities"}:
            self._reply(200, self.service.capabilities())
            return
        self._reply(404, {"error": f"no route GET {path}"})

    def do_POST(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
        path = self.path.split("?", 1)[0]
        if path != "/gsp/v0/apply":
            self._reply(404, {"error": f"no route POST {path}"})
            return
        try:
            length_header = self.headers.get("content-length")
            if length_header is None:
                raise GspError(400, "GIMBAL_E_PARSE", "request needs a Content-Length header")
            try:
                length = int(length_header)
            except ValueError as error:
                raise GspError(400, "GIMBAL_E_PARSE", "Content-Length is not an integer") from error
            if length < 0:
                raise GspError(400, "GIMBAL_E_PARSE", "Content-Length cannot be negative")
            if length > MAX_BODY_BYTES:
                raise GspError(413, "GIMBAL_E_PARSE", f"request body exceeds {MAX_BODY_BYTES} bytes")
            raw = self.rfile.read(length)
            try:
                payload = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as error:
                raise GspError(400, "GIMBAL_E_PARSE", "request body is not JSON") from error
            response = self.service.apply_payload(payload)
            self._reply(200, response)
        except GspError as error:
            body: dict[str, Any] = {"error": str(error), "code": error.code, **error.extra}
            if error.hint is not None:
                body["hint"] = error.hint
            # The operator sees detail on stderr; the client gets a structured refusal.
            sys.stderr.write(f"gimbal-serve: refused a request: {error.code}: {error}\n")
            self._reply(error.status, body)
        except BackendUnavailable as error:
            body = {"error": str(error), "code": "GIMBAL_E_BACKEND_UNAVAILABLE"}
            if error.hint is not None:
                body["hint"] = error.hint
            sys.stderr.write(f"gimbal-serve: backend unavailable: {error}\n")
            self._reply(503, body)
        except BackendUnsupported as error:
            self._reply(error.status, {"error": str(error), "code": error.code})
        except Exception as error:  # never leak a stack trace over the wire
            sys.stderr.write(f"gimbal-serve: internal error: {type(error).__name__}: {error}\n")
            self._reply(500, {"error": "internal error", "code": "GIMBAL_E_INTERNAL"})


def create_http_server(
    backend: Any,
    *,
    host: str = "127.0.0.1",
    port: int = 0,
) -> GspHttpServer:
    """Create a bound GSP HTTP server (port 0 picks an ephemeral port)."""
    return GspHttpServer((host, int(port)), GspService(backend))


def serve_in_thread(backend: Any, *, host: str = "127.0.0.1", port: int = 0) -> tuple[GspHttpServer, threading.Thread]:
    """Start a server on a background thread; caller shuts it down and joins."""
    server = create_http_server(backend, host=host, port=port)
    thread = threading.Thread(target=server.serve_forever, name="gimbal-serve", daemon=True)
    thread.start()
    return server, thread
