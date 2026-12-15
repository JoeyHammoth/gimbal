# EasySteer live GPU run: blocked before startup (2026-12-15)

**Result: blocked. No EasySteer-backed server started, no model was loaded, no
live GSP conformance result was recorded, and no evidence level changed.**

## What was attempted

From the repository root, with the project Python environment:

```bash
PYTHONPATH=python python3 -m gimbal_serve --backend easysteer
```

Exit code `2`:

```text
gimbal-serve: EasySteer's vLLM steering API (vllm.steer_vectors) is not installed
            install the pinned EasySteer vLLM fork exposing SteeringSpec/VectorSpec/ApplySpec, or run --backend exact for the model-free protocol server
```

## Environment at the attempt

- `uname -sm` reports `Darwin x86_64`; CPU is an Intel Core i7-7700HQ; graphics
  are Intel HD Graphics 630 and Radeon Pro 555 (Metal 3). There is no NVIDIA GPU
  and no `nvidia-smi`.
- Python has `torch 2.2.2`; `torch.cuda.is_available()` is `False` (MPS is
  available, but that is not the CUDA path vLLM/EasySteer use).
- `importlib.util.find_spec("vllm")` is false and
  `importlib.util.find_spec("vllm.steer_vectors")` raises `ModuleNotFoundError:
  No module named 'vllm'`.
- The `modal` Python package and `modal` CLI are absent. No Modal, Hugging Face,
  CUDA-host or similar credential names exist in `.env` or the process
  environment.
- `python/gimbal_serve/modal_app.py` is an unexecuted recipe. Its
  `EASYSTEER_PIP_SPEC` defaults to
  `git+https://github.com/ZJU-REAL/EasySteer.git@v0.2.0`; the image is
  `nvidia/cuda:12.4.1-runtime-ubuntu22.04`, asks for an `L4` GPU, and declares
  `secrets=[]`.
- The server default model is `Qwen/Qwen2.5-1.5B-Instruct`. No Hugging Face
  token is present; a gated model would additionally need one.

## What is already verified (not live)

- `ExactBackend` passes all nine GSP conformance checks over HTTP.
- `EasySteerBackend`'s `SteeringSpec`/`VectorSpec`/`ApplySpec` translation and
  its fake-engine path are tested in `python/tests/test_gsp_server.py` with a
  stand-in module and fake engine.
- These are not a live EasySteer/vLLM result: no real engine or model has run.

## Exact prerequisites to unblock

1. **GPU host.** A Linux x86_64 host with an NVIDIA GPU supported by the pinned
   vLLM/EasySteer pair and a working CUDA driver/runtime, or a configured remote
   GPU service. The current macOS Intel host has no CUDA GPU.
2. **Pinned EasySteer/vLLM fork.** Install the fork that exposes
   `vllm.steer_vectors` with `SteeringSpec`, `VectorSpec` and `ApplySpec` (the
   exact API checked by `_import_steer_vectors` in
   `python/gimbal_serve/backend.py`). Confirm the exact fork tag/commit and a
   compatible vLLM release; do not assume the unverified `v0.2.0` default in
   `modal_app.py` works without testing. Record both versions.
3. **Engine apply hook or adapter.** `EasySteerBackend._load_engine()` constructs
   `vllm.LLM(model=..., enable_steer_vector=True, steer_algorithms=[...])`, and
   `/gsp/v0/apply` calls a callable `engine.apply_activation(activation,
   steering_spec)`. If the pinned fork's `LLM` does not expose that exact hook,
   add a small adapter wrapper or extend the integration; a generation-only
   vLLM engine is not sufficient.
4. **Model, revision and licence.** Set `--model`/`GIMBAL_MODEL` and
   `--revision`/`GIMBAL_REVISION` to the pinned model, accept its licence, and
   provide `HF_TOKEN` only if the model is gated or access requires it. Wire a
   Modal secret if deploying the recipe with a token.
5. **Deployment credentials.** For the Modal recipe, install `modal`,
   authenticate, set `EASYSTEER_PIP_SPEC`/`GIMBAL_MODEL` (and any HF secret),
   and deploy explicitly. The recipe has not been deployed. No such credentials
   are configured in this repository environment.
6. **Measurement record.** Once the server is live on the GPU host, run the GSP
   conformance suite against it and record the raw report, model revision,
   EasySteer/vLLM versions, GPU, pack and command before claiming any result.

## Draft commands for an unblocked GPU host

```bash
# After installing the pinned EasySteer/vLLM pair on the GPU host:
PYTHONPATH=python python3 -m gimbal_serve --backend easysteer \
  --model <pinned-model> --revision <pinned-revision> --port 8787

# Against the running server (TS CLI built):
node packages/cli/bin/gimbal.mjs conformance --url http://127.0.0.1:8787 --json \
  > /tmp/live-conformance.json
```

## Deliberately not done

- No live run or conformance result was fabricated, and fake-engine tests were
  not presented as live results.
- No remote GPU service was provisioned or used without authorization, and no
  credentials were committed.
- No evidence ledger or evidence level was promoted.
