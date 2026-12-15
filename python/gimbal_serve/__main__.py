"""CLI entry point: ``python -m gimbal_serve``."""

from __future__ import annotations

import argparse
import os
import sys

from .backend import BackendUnavailable, EasySteerBackend, ExactBackend
from .gsp import GSP_PROTOCOL
from .server import create_http_server


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="gimbal_serve",
        description="Gimbal reference steering server (GSP v0 alpha)",
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument(
        "--backend",
        choices=["easysteer", "exact"],
        default="easysteer",
        help="easysteer loads the optional vLLM/EasySteer backend; exact is model-free",
    )
    parser.add_argument(
        "--model",
        default=os.environ.get("GIMBAL_MODEL", "Qwen/Qwen2.5-1.5B-Instruct"),
        help="model id for the EasySteer backend",
    )
    parser.add_argument("--revision", default=os.environ.get("GIMBAL_REVISION"))
    parser.add_argument("--algorithm", default="direct")
    parser.add_argument("--num-layers", type=int, default=None)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.backend == "exact":
        backend = ExactBackend()
    else:
        backend = EasySteerBackend(
            args.model,
            algorithm=args.algorithm,
            num_layers=args.num_layers,
            revision=args.revision,
        )
        try:
            backend.ensure_available()
        except BackendUnavailable as error:
            print(f"gimbal-serve: {error}", file=sys.stderr)
            if error.hint:
                print(f"            {error.hint}", file=sys.stderr)
            return 2
    server = create_http_server(backend, host=args.host, port=args.port)
    host, port = server.server_address[:2]
    print(f"serving     {backend.id} on http://{host}:{port}", flush=True)
    print(f"protocol    {GSP_PROTOCOL}", flush=True)
    print(f"model       {backend.model}", flush=True)
    print(
        "routes      GET /gsp/v0/health · GET /gsp/v0/capabilities · "
        "POST /gsp/v0/apply (readouts on)",
        flush=True,
    )
    print(f"note        {backend.note}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
