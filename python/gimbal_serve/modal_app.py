"""Modal deploy recipe for the EasySteer-backed GSP alpha (task 2.5).

This file is a recipe, not a verified deployment: no Modal app has been run
from this repository and no live EasySteer/vLLM engine has been exercised.
Pin the EasySteer/vLLM pair before deploying; the image below installs the
Model's base dependencies and expects the EasySteer fork to be supplied via the
``EASYSTEER_PIP_SPEC`` build secret or a pinned fork ref.

    modal deploy python/gimbal_serve/modal_app.py

Set ``GIMBAL_MODEL`` to a model whose license you accept, and keep the public
endpoint behind the budget cap enforced by the server. Cold starts on scale-to-
zero GPUs are expected and must be measured before claiming a latency.
"""

from __future__ import annotations

import os

import modal

APP_NAME = "gimbal-serve"
MODEL = os.environ.get("GIMBAL_MODEL", "Qwen/Qwen2.5-1.5B-Instruct")
# Replace with an exact EasySteer fork ref before deploying; the alpha's
# translation targets vllm.steer_vectors SteeringSpec/VectorSpec/ApplySpec.
EASYSTEER_PIP_SPEC = os.environ.get(
    "EASYSTEER_PIP_SPEC",
    "git+https://github.com/ZJU-REAL/EasySteer.git@v0.2.0",
)

app = modal.App(APP_NAME)

image = (
    modal.Image.from_registry("nvidia/cuda:12.4.1-runtime-ubuntu22.04", add_python="3.11")
    .pip_install("numpy>=1.24", EASYSTEER_PIP_SPEC)
    .add_local_dir("python", "/root/gimbal/python", copy=True)
)


@app.function(
    image=image,
    gpu="L4",
    timeout=900,
    scaledown_window=300,
    secrets=[],
)
@modal.concurrent(max_inputs=8)
@modal.web_server(8787, startup_timeout=900)
def serve() -> None:
    import sys

    sys.path.insert(0, "/root/gimbal/python")
    from gimbal_serve.__main__ import main

    raise SystemExit(
        main(
            [
                "--host",
                "0.0.0.0",
                "--port",
                "8787",
                "--backend",
                "easysteer",
                "--model",
                MODEL,
            ]
        )
    )
