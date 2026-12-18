# 04 — Architecture & Infrastructure

**Side:** Product (with research hooks) · Assumes the decisions flagged in the [README](../README.md#4-decisions-needed-from-you).

## 1. Architectural goals

1. **One program, many backends.** A *Steering Program* compiles to activation edits, prompt text, or decoding constraints; semantics defined once ([02 §7 C2](02-mathematical-foundations.md#7-category-theory-c)).
2. **Exact core, empirical edges.** The algebra (programs, scopes, quantization, caches, scheduling state machines) is pure, deterministic, and verifiable; model behaviour is measured, never assumed.
3. **Everything is replayable.** Content-addressed packs + canonical programs + seeds ⇒ identical Run Records.
4. **Free by default, pluggable by design.** No required paid service; any component replaceable (the Ember deprecation is the cautionary tale — [01 §3](01-research-synthesis.md#3-hosted-steering-landscape-the-api-question)).
5. **Safe by construction.** Packs are data (no pickle), coefficient caps enforced at the server, keys never leave the user's machine.
6. **Research-instrumented.** Every generation can emit the data experiments need; product and research share one harness ([06](06-research-program.md)).

## 2. System overview

The authoritative diagrams are in [§14](#14-architecture-diagrams-mermaid); the context diagram is repeated here for orientation.

```mermaid
flowchart LR
  DEV["Developer"] --> COCKPIT["Cockpit (static SPA)"]
  DEV --> CLI["gimbal CLI"]
  DEV --> EDITOR["VS Code ext / MCP (phase 4)"]
  COCKPIT --> CORE["gimbal-core (TS)<br/>lawful core + Control IR"]
  CLI --> CORE
  EDITOR --> CORE
  CORE --> ACT["Activation backends"]
  CORE --> PROMPT["Prompt backend"]
  CORE --> VER["Verifier backends"]
  ACT --> NP["Neuronpedia API"]
  ACT --> SERVE["gimbal-serve<br/>(vLLM + steering)"]
  PROMPT --> LLM["Any chat API"]
  LAB["gimbal_lab (Python)"] --> PACKS["Axis Packs"]
  PACKS --> CORE
  PACKS --> SERVE
  BENCH["gimbal_bench"] --> CORE
  BENCH --> LAB
```

**Language split rationale.** TypeScript for everything interactive and contract-bearing (easiest for web contributors, browser-native). Python for tensors, capture, discovery, serving (the steering ecosystem — vLLM forks, HF, scikit-learn — lives there). Large eigenproblems ($d\times d$ with $d\sim10^3$–$10^4$) are **offline** in Python; the browser only handles $k\le64$ matrices. A Rust/WASM numeric core is a possible Phase-4 optimization, not v1.

## 3. Repository layout

```
gimbal/
├─ packages/
│  ├─ core/            # TS: IR, parser, algebra, scopes, lattice, cache  (pure, no I/O)
│  ├─ backends/        # TS: neuronpedia, gsp, prompt, decode adapters
│  ├─ verifiers/       # TS: test-runner, bend, dafny, lean adapters (process boundary)
│  ├─ cli/             # TS: `gimbal`
│  ├─ cockpit/         # TS+Vite: static SPA (GitHub Pages /app/)
│  ├─ vscode/          # phase 4
│  └─ mcp/             # phase 4
├─ python/
│  ├─ gimbal_lab/      # capture, discovery, orthogonalization, M, ports
│  ├─ gimbal_serve/    # reference server (EasySteer/vLLM-based)
│  └─ gimbal_bench/    # experiment harness, stats, plots
├─ laws/               # Bend 2 laws for the discrete core (+ mirrors in property tests)
├─ research/
│  ├─ prereg/          # pre-registered experiments (YAML + MD)
│  ├─ datasets/        # manifests only; data fetched, licenses recorded
│  ├─ notebooks/       # analysis (Quarto/Jupyter)
│  ├─ results/         # versioned, hashed outputs (small) / pointers (large)
│  └─ papers/
├─ proofs/             # optional Lean 4 + Mathlib files (lake project) for abstract lemmas
├─ tools/versions.toml # pinned external tools: bend, dafny, lean, vllm, easysteer
├─ docker/             # Dockerfiles (digest-pinned), oracle containers (GAP/Sage, DisCoPy)
├─ labs/               # feature-flagged, evidence E0–E2 features
├─ packs/              # curated reference Axis Packs (license-checked)
├─ docs/               # Starlight site source
├─ .github/            # workflows, templates, CODEOWNERS
└─ (governance files: LICENSE, NOTICE, CONTRIBUTING, SECURITY, GOVERNANCE, CITATION.cff, …)
```

Monorepo tooling: pnpm workspaces + Turborepo (TS), `uv` workspace (Python), a root `Makefile`/`just` file as the common entry point. No code is copied from prior art. If geometry is reused later (knob placement, fan-axis fit, link clipping), the copied files keep their original headers and are recorded in `THIRD_PARTY_NOTICES.md` — the MIT notice is in `NOTICE`.

## 4. The Control IR

### 4.1 Types (TypeScript sketch)

```ts
type Tick = bigint;                       // integer multiples of δ (ℤ-lattice, M1)
type AxisId = string;                     // "pack:sha256:…#terse"

type Scope =                              // Boolean ring over positions × layers × roles (M2)
  | { k: "all" } | { k: "phase"; p: "prefill" | "decode" }
  | { k: "role"; r: "system" | "user" | "assistant" | "tool" }
  | { k: "tokens"; from: number; to: number }
  | { k: "and" | "or"; a: Scope; b: Scope } | { k: "not"; a: Scope };

type Schedule = { k: "const" } | { k: "ramp"; from: Tick; to: Tick; over: number }
              | { k: "decay"; tau: number } | { k: "pulse"; at: number; width: number };

type Term =
  | { op: "add";   axis: AxisId; c: Tick; scope: Scope; layers: LayerSet; sched: Schedule }
  | { op: "ablate"; axis: AxisId; scope: Scope; layers: LayerSet }
  | { op: "clamp"; axis: AxisId; lo: Tick; hi: Tick; scope: Scope; layers: LayerSet }
  | { op: "flip";  axis: AxisId; scope: Scope; layers: LayerSet }
  | { op: "rot";   a: AxisId; b: AxisId; angle: Angle; scope: Scope; layers: LayerSet };

type Program = {
  v: 1; pack: Hash; order: AxisId[]; locks: AxisId[];
  terms: Term[]; metric: "euclid" | "whiten" | "causal";
};
```

### 4.2 Semantics (denotational, one place)

Program normal form: merge `add` terms with equal (axis, scope, layers, schedule) by tick addition; sort by canonical key; apply orthogonalization per `order`/`locks` (a **pure function** of program + pack Gram matrix); serialize canonically; `programId = sha256(canonical)`. All other tooling (cache keys, run IDs, diffing) derives from `programId`.

| Backend | Meaning of a program | Exactness |
|---|---|---|
| Activation | $h\mapsto$ composition of per-layer, per-scope edits using calibrated $\sigma_i$ and coefficient fields $c(t)$ | exact at the injection site (C3) |
| Prompt | Rendered instruction block (`[[gimbal controls]]`: `name: value (strength)` + option lists) with a quantizer from ticks to words | lossy; **functoriality defect measured** |
| Decode | Optional logit-bias/grammar constraints for axes with token-level correlates | partial |
| Verify | Specs + checkers over outputs | sound for stated laws only |

### 4.3 Seams

```ts
interface AxisSource      { list(ctx, signal): AsyncIterable<AxisInfo>; }          // pack-backed; no name-exclusion
interface SteeringBackend { caps(): Capabilities;
                            generate(req: GenReq, signal): AsyncIterable<Chunk>;    // SSE
                            readouts?(req: ReadReq, signal): Promise<Readouts>; }   // projections, residual
interface Realization     { score(req, signal): AsyncIterable<Realized>; }          // judge | readout | tests | proof
interface Verifier        { check(artifact, spec, signal): Promise<Verdict>; }      // Verdict: pass/fail/unknown + evidence
interface Metric          { name: string; eval(run: RunRecord): number | Promise<number>; }
```
All async work takes an `AbortSignal` and must stop on abort (the asynchronous invariant: every call takes an `AbortSignal`). The orchestrator preserves *single-flight* generation per session, serialization behind the continuation, and FIFO caches (the single-flight, serialization and FIFO-cache invariants) as **laws** ([05](05-formal-verification-bend2.md)).

## 5. Steering Wire Protocol (GSP v0, proposal)

There is no standard: EasySteer, vllm-steering and Saklas each extend OpenAI-style chat completions with their own `steer`/`steering` field [T3][T4][T5]. GSP v0 is a thin superset plus capability negotiation; adapters translate to each dialect. It should be proposed upstream rather than treated as a fork.

```http
GET  /v1/gimbal/capabilities
→ { "layers":[0..25], "hooks":["resid_pre","resid_post"], "scopes":["prefill","decode","tokens"],
    "ops":["add","ablate","clamp","flip","rot"], "per_token_update":true,
    "max_budget_frac":1.5, "readouts":true, "pack_formats":["gimbal-1"] }

POST /v1/chat/completions                    # OpenAI-compatible
{ "model":"…", "messages":[…], "stream":true, "seed":7,
  "steering": { "pack":"sha256:9f3c…", "program":{…canonical…},
                "return":{"readouts":["terse","caution"],"residual":true} } }
→ SSE chunks with optional  "gimbal":{"t":123,"readouts":{"terse":0.71},"residual":0.08}

POST /v1/gimbal/steer_update                  # mid-stream coefficient change (if per_token_update)
{ "stream_id":"…", "from_token":128, "program_delta":{…} }
```

**Server obligations:** reject programs exceeding `max_budget_frac`; verify pack hash; apply σ-calibration from the pack; report any clamp that fired; be deterministic given `seed`; pass the lens-law check (`gimbal check server`). The alpha extension reports readouts as projections in σ-units plus the residual norm outside the pack span in an optional `readouts`/`residual` pair on the apply response.

**Adapters:** `neuronpedia` (custom vectors uploaded as `NPVector` with model/layer/hook/strength; calls `/api/steer-chat`; rate-limit aware: 240/h [T1]); `easysteer` and `vllm-steering` (translate to `SteeringSpec`/`steering` field); `saklas` (grammar string); `prompt` (any OpenAI-compatible or provider API).

## 6. Axis Pack format (`gimbal-1`)

```
mypack/
├─ manifest.json
├─ vectors.safetensors     # [axes × layers × d], float32/bf16; NEVER pickle
├─ gram.json               # Γ per layer, κ, principal-angle stability stats
├─ calibration.json        # σ_i per axis/layer, mean ‖h‖ per layer, corpus hash
├─ evidence.json           # eval summary: dose–response, leakage, fluency cliff, E-level
└─ SIGNATURE               # planned: sigstore/cosign bundle (detached form: <pack>.sig.json)
```

`manifest.json` fields: `format`, `model{id, revision(commit hash), tokenizer_hash}`, `hook`, `layers`, `dtype`, `axes[{id, name, poles{neg,pos}, sign_rule, method, data_hash}]`, `metric`, `order_hint`, `license` (**must be compatible with the base model's license** — Gemma/Llama terms apply to derived artifacts, verify per model), `created_by`, `created_at`, `parent` (for ports), `behavioral_hash`.

Packs are content-addressed (`sha256` of the canonicalized directory) and fetched by hash; the CLI refuses unsigned packs unless `--allow-unsigned`.

**What exists today, and what this section plans.** The pack *format* is
`gimbal-1`; there are two file containers. `pack.json` is the reviewable
interchange form. `pack.safetensors` is `gimbal-safetensors-1`: the same pack,
with one little-endian `F64` row per axis and the metadata (including the
`gimbal-1` format, id, model, layer, license, per-axis σ and the content address)
in the safetensors header. Both readers verify the same address, and the committed
`examples/review-bot/pack.safetensors` hashes identically to its JSON twin in
both the TypeScript and Python implementations. `F64` is required — a narrower
dtype would change the values the address covers.

A pack can already be signed as a detached `<pack>.sig.json`
(`gimbal-signature-1`): an Ed25519 signature over the canonical statement
`{format, algorithm, packHash, packId}`, with the signer's key fingerprint
recorded and no key inside the bundle. `gimbal pack sign --key` writes it and
`gimbal pack verify --public-key` checks the binding, the fingerprint and the
signature; an unsigned pack is refused unless `--allow-unsigned`. The policy is
a command rather than a default on every read, because the repository's
synthetic pack has no release key. `gimbal axes check --signature` reports the
same envelope — and, with `--public-key`, the fingerprint and crypto check —
beside the Gram report; with no bundle named it does not look, so its status says
nothing about signatures either way.

A public release key for the 0.x line is published at
`keys/gimbal-release.pub.pem` with its fingerprint in `keys/README.md`, and
`gimbal key inspect` reads a key back to compare. `pack sign --sigstore` also
writes the same statement in Sigstore's bundle envelope
(`application/vnd.dev.sigstore.bundle+json;version=0.3`, a `SHA2_256` digest and
a standard-base64 Ed25519 signature, with a key *hint* rather than the key), and
`pack verify --sigstore` checks the digest, the hint against the supplied key and
the signature. No pack in this repository is signed with the release key, and
`cosign` has never been run against a bundle: the shape is written and verified
here, and cross-tool compatibility is unverified. The multi-file directory tree
above and a manifest remain planned.

## 7. Backends in detail

### 7.1 Neuronpedia (default free path)
Upload vector once (`NPVector.new(label, model_id, layer_num, hook_type, vector, default_steer_strength)` per the library docs [T1]), then steer via `/api/steer-chat`. Constraints: supported models/hook points only; **single layer per vector**; 240 req/h ⇒ the Cockpit must debounce, batch sweeps, and show a rate-limit meter. Readouts are not natively offered ⇒ fall back to server-side *test activations* endpoints where available or to local replay on a small model. The seam is `AxisSource`/`AxisProvenance` in `packages/core/src/source.ts`; the implementation is `python/gimbal_lab/neuronpedia.py`. Its request shapes are pinned and replayed from fixtures, not verified against the live service ([07](07-roadmap-and-implementation-plan.md) records that status).

### 7.2 Reference server (`gimbal-serve`)
Base: EasySteer's vLLM engine (v2 declarative `SteeringSpec`/`ApplySpec`, hidden-state capture, continuous batching, prefix-cache-compatible steering per its README [T3]). Adds: GSP endpoints, capability negotiation, budget enforcement, readout streaming, lens-law self-test endpoint. Deployment targets: **local GPU/Docker** (primary), **Modal** (scale-to-zero; free monthly credit), HF Spaces ZeroGPU (demo only; short bursts), Kaggle/Colab (research jobs). Cold-start latency on serverless GPUs can be many seconds — measure in RQ and surface in the UI. *Version coupling risk:* EasySteer tracks specific vLLM releases and steering plugins use private APIs (one public steering repo pins an exact vLLM version and refuses others [steering-vectors repo]) — pin versions and run an upgrade canary in CI.

**Alpha implemented (Dec 2026).** `python/gimbal_serve` is the GSP v0 alpha:
`GET /gsp/v0/health`, `GET /gsp/v0/capabilities` and `POST /gsp/v0/apply` over a
standard-library HTTP server, with the same request/response JSON as the
TypeScript reference server plus optional `readouts` (σ-units) and `residual` on
the response (preserved by the core codec). Each request is checked against its
pack hash and the intervention-norm budget before the backend runs; an over-cap
program is refused with coded `GIMBAL_E_BUDGET` (HTTP 400) rather than answered.
`ExactBackend` is the deterministic numpy contract used to pass the nine GSP
conformance checks over HTTP and in tests. `EasySteerBackend` lazily imports
`vllm.steer_vectors` (`SteeringSpec`/`VectorSpec`/`ApplySpec`) and translates
`add` terms to a declarative spec; a missing dependency, an unsupported op, or
an engine without an activation apply hook is refused with an actionable error,
never silently treated as exact. The translation is tested with a stand-in
module and an attached fake engine; **no live EasySteer/vLLM engine or model has
run it**, and `python/gimbal_serve/modal_app.py` is an unexecuted Modal recipe
that pins its dependencies separately. The FastAPI/SSE generation surface and
lens-law self-test endpoint remain planned.

### 7.3 Prompt backend (closed APIs and fallback)
Prompt composition: the system prompt defines semantics of *key phrases = content, controls = manner*, strength words with operational definitions (strong dominates; moderate clear throughout; slight appears in one or two touches and never sets overall character). The quantizer maps ticks→{5 grades × 3 strengths}. Readouts come from a **judge** (decision-model style question) or logprob-based classifier; both labelled *statistical*.

### 7.4 Bring-your-own LLM API (later extension)
- **OpenAI-compatible endpoints** (self-hosted vLLM/TGI/Ollama, vendors): prompt backend works immediately; activation backend only if the endpoint advertises GSP/EasySteer/vllm-steering dialects.
- **Self-hosted models:** `gimbal serve` locally; Saklas/EasySteer interoperability.
- **Keys:** stay on the client; Cockpit holds them in memory by default, optional `localStorage` with a clear warning (if a key is persisted, the risk must be displayed next to it).

## 8. Data & observability

**Run Record (JSONL, one per generation):**
`{runId, ts, programId, program, packHash, backend{kind,model,revision}, seed, prompt_hash, params, output, tokens, timings{ttft_ms,tps}, readouts[], residuals[], budget{used,cap}, verifier[{id,verdict,evidence}], clamps_fired[], client{version}}`.
Prompts/outputs are stored only locally unless the user opts in. Same schema feeds `gimbal bench` and the research dashboard.

**Metrics registry:** `concept_score`, `fluency` (perplexity under reference model), `instruction_following`, `leakage`, `κ_M`, `dose_monotonicity`, `reliability` (fraction of inputs where effect has the intended sign — the per-input reliability notion from [L7]), `functoriality_defect`, `lens_defect`, `spec_pass_rate`, `spec_hack_rate`, `latency`, `cost`.

## 9. Free-resource infrastructure plan

| Need | Free option now | Limit / risk (verify) | Fallback |
|---|---|---|---|
| Source hosting, issues, discussions | GitHub public repo | — | — |
| CI | GitHub Actions on public repos (standard runners) | no GPUs; time limits per job | self-hosted runner contributed by maintainers |
| Docs + Cockpit | GitHub Pages (static) | no server-side code; size/bandwidth soft limits; CORS to endpoints is the client's problem | Cloudflare Pages |
| Demo backend | Neuronpedia API (240 req/h) | rate limit; supported models only | local `gimbal serve` |
| Reference server demo | Modal Starter ($30/mo recurring credit; scale to zero) [F1] | credit exhaustion; cold starts | Kaggle/Colab notebooks, local |
| Public GPU demo | HF ZeroGPU (few minutes/day/account; gated hosting) [F1] | tiny quota | skip |
| Experiments | Kaggle (weekly GPU hours), Colab, Modal credits, maintainers' machines [F1] | preemption; quotas | cloud credits programs (research/startup) |
| Artifact storage | GitHub Releases (packs ≤ 2 GB/file), Git LFS minimal; HF Hub for large datasets/packs | quotas | Zenodo for archived results (DOI) |
| Package publishing | npm (provenance), PyPI (trusted publishing) | name clearance | scoped names |
| Secrets for BYO API | none stored by project | — | — |

**Guardrails for free tiers:** never put maintainers' API keys in client code; no public endpoint without rate limiting and budget caps; benchmark workflows requiring secrets run only on `workflow_dispatch` from the main repo, never on fork PRs.

## 10. Security architecture

| Surface | Threat | Control |
|---|---|---|
| Axis Packs | Malicious serialization; tampered vectors; license laundering | safetensors only; hash+signature; manifest license field; CI pack linter |
| Steering server | Misuse to bypass safety (jailbreak steering [L19]); resource exhaustion | `max_budget_frac`, per-axis caps, refusal-direction packs not distributed, rate limits, no arbitrary vector upload on public instance |
| Cockpit | XSS via model output; key theft; mixed content | render output as text, strict CSP (no `eval`), keys in memory, SRI for CDN assets, no third-party analytics |
| Verifier processes | Executing untrusted generated code/proofs | sandbox (containers/gVisor/no network), resource limits, check-only modes; Bend installer pinned by version+checksum (its docs note the installed `bend` ignores `bunfig.toml`/`.env`; building from a checkout reads them) |
| MCP/editor integrations | Prompt injection from repo content steering the agent | read-mostly tools, explicit confirmation for writes, allow-lists |
| Supply chain | Compromised deps/actions (the LiteLLM compromise cited in a 2026 thesis is a reminder) | pinned SHAs, Dependabot/Renovate, `npm audit`/`pip-audit`, SBOM, OpenSSF Scorecard, provenance attestation |

## 11. Performance budgets & capacity

| Path | Budget |
|---|---|
| Parse + normalize + hash program | <5 ms |
| Gram/κ/GS for k≤32, d≤4096 projections precomputed | <100 ms (browser) |
| Slider→backend call (debounced) | 100 ms dwell (a debounce default) → first token ≤ backend-dependent; display TTFT and tokens/s separately |
| Neuronpedia sweeps | ≤240 calls/h ⇒ plan grids accordingly; sweeps default to local/reference server |
| Pack load (k=16, L=6, d=2304, fp16) | ≈ 0.4 MB/axis-layer·… ≈ a few MB total; lazy per layer |

## 12. Extensibility & compatibility policy
- **Semver** for packages; **GSP** versioned independently (`gsp/0`); **Axis Pack** `gimbal-1` with explicit migration notes.
- **Deprecation**: two minor releases of warnings; migrations scripted (`gimbal migrate`).
- **Plugin points** via the seams in §4.3; third-party backends/verifiers live in separate packages (`@gimbal-llm/backend-*`).

---

## 13. Technology stack and dependencies

Versions are deliberately **not** pinned in this document: pin the latest stable at Phase 0 in lockfiles, record them in `docs/adr/0002-toolchain.md`, and let Dependabot propose updates ([08 §6.5](08-open-source-governance-ci-docs-site.md#65-dependency-management-and-dependabot)). Every "(verify)" is a Phase-0 check.

### 13.1 Stack at a glance

| Layer | Choice | Why | Main alternative | Status |
|---|---|---|---|---|
| Core language (runtime) | **TypeScript** (strict, ESM) on Node 22/24 LTS and browsers | One language for CLI, Cockpit and contract types; easiest web-contributor on-ramp | Rust (+WASM) for numerics later | Proposed |
| Lab / serving language | **Python 3.11–3.13** | The steering ecosystem (vLLM forks, HF, PyTorch, SciPy) lives here | Julia for research prototypes | Proposed |
| Proof/verification | **Bend 2** (pinned), **Dafny**, optional **Lean 4 + Mathlib** | See [05](05-formal-verification-bend2.md) | Verus | Proposed |
| JS package manager / monorepo | **pnpm workspaces + Turborepo** | Fast, strict, Dependabot-compatible | Nx, npm workspaces | Proposed |
| Python packaging | **uv** (workspace, lockfile) + `pyproject.toml` | Fast, reproducible; supported by Dependabot | Poetry, pip-tools | Proposed |
| UI framework (Cockpit) | **React + Vite** | Largest contributor pool; mature accessible component ecosystem | Svelte 5 / SolidJS (finer reactivity) | Proposed — ADR needed |
| Text editor widget | **CodeMirror 6** with a Lezer grammar for the steering language | Embeddable, accessible, extensible | Monaco (heavier) | Proposed |
| Graph editor | **React Flow (`@xyflow/react`)** | Node/edge editor with ports | Custom canvas | Proposed |
| Charts / lanes | **d3-scale/d3-array + Canvas** (lanes), **visx** or plain SVG (small charts) | Token lanes at 10k+ tokens need Canvas | Observable Plot | Proposed |
| Schema/validation | **Zod** (TS), **Pydantic v2** (Python); contract in **OpenAPI 3.1** | One schema per side, generated from one contract | JSON Schema only | Proposed |
| Linear algebra | **ml-matrix** (TS, small dense), **NumPy/SciPy/PyTorch** (Python) | See [10](10-math-libraries-survey.md) | mathjs, nalgebra/WASM | Proposed |
| Reference server | **vLLM** via **EasySteer** (pinned) behind **FastAPI** | Existing steering engine; OpenAI-compatible | vllm-steering fork, Saklas | Proposed |
| Testing | **Vitest, fast-check, Playwright, axe-core** (TS); **pytest, Hypothesis** (Python) | Property tests mirror Bend laws | Jest | Proposed |
| Docs site | **Astro Starlight** + KaTeX + Pagefind | Static, accessible, math | VitePress, Docusaurus | Proposed |
| CI/CD | **GitHub Actions**, **GitHub Pages** | Free for public repos | — | Decided by constraint |
| Dependency updates | **Dependabot** (+ dependency-review) | Native, ecosystem coverage incl. uv | Renovate | Decided |
| Supply chain | **CodeQL, OpenSSF Scorecard, CycloneDX SBOM, sigstore/cosign, npm provenance, PyPI trusted publishing** | Free, standard | — | Proposed |
| Research tooling | **Quarto/Jupyter, DuckDB, Polars, statsmodels, matplotlib/plotly** | Reproducible analysis, no mandatory SaaS | MLflow, W&B (optional) | Proposed |
| Compute (free tier) | **Neuronpedia API, Modal credits, Kaggle/Colab, local GPU, HF Spaces ZeroGPU** | See §9 | — | Constraint-driven |

### 13.2 TypeScript packages and planned dependencies

| Package | Runtime dependencies (planned) | Dev dependencies | Notes |
|---|---|---|---|
| `@gimbal-llm/core` | `zod`, `yaml`, `ml-matrix` | `typescript`, `vitest`, `fast-check`, `tsdown` (or `tsup`), `typedoc` | **≤3 runtime deps** (policy). Uses native `bigint`, `crypto.subtle`/Node `crypto` for SHA-256 — no hashing library |
| `@gimbal-llm/backends` | `@gimbal-llm/core`, `eventsource-parser` | `msw` (HTTP mocking) | Native `fetch`/`AbortSignal`; adapters: `neuronpedia`, `gsp`, `easysteer`, `vllm-steering`, `saklas`, `prompt`, `decode` |
| `@gimbal-llm/verifiers` | `@gimbal-llm/core`, `execa` | test fixtures (tiny Bend/Dafny files) | Spawns sandboxed external processes; no in-process proof code |
| `@gimbal-llm/cli` | `commander` (or `citty`), `picocolors`, `@gimbal-llm/*` | `vitest`, `tsx` | Optional TUI later via `ink` |
| `@gimbal-llm/cockpit` | `react`, `react-dom`, `zustand`, `@radix-ui/*`, `@xyflow/react`, `codemirror` + `@codemirror/*` + `@lezer/*`, `d3-scale`, `d3-array`, `@tanstack/react-virtual`, `comlink`, `katex`, `@gimbal-llm/core`, `@gimbal-llm/backends` | `vite`, `@vitejs/plugin-react`, `@testing-library/react`, `playwright`, `@axe-core/playwright`, `vite-plugin-pwa` (optional) | Heavy math (Gram/orthogonalization) in a Web Worker via Comlink; CSS custom properties for theming; keys held in memory |
| `@gimbal-llm/vscode` (phase 4) | `vscode` API, `@gimbal-llm/core`, `@gimbal-llm/backends` | `@vscode/test-electron`, `esbuild` | Language support for `.steer` files |
| `@gimbal-llm/mcp` (phase 4) | `@modelcontextprotocol/sdk` (verify), `@gimbal-llm/core` | — | Read-mostly tools; confirmation on writes |
| `laws/` | Bend 2 (pinned binary) | `bend-cache`, lint | Not an npm package; invoked by CI and `@gimbal-llm/verifiers` |
| `docs` | `astro`, `@astrojs/starlight`, `remark-math`, `rehype-katex`, a Mermaid renderer plugin (verify current Starlight options) | `typedoc`, `typedoc-plugin-markdown`, `starlight-links-validator` (verify), `cspell`, `linkinator` | Cockpit build copied under `/app/` |

Shared dev tooling (root): `eslint` + `typescript-eslint`, `prettier`, `turbo`, `@changesets/cli`, `lefthook` or `husky` (pre-commit), `knip` (unused deps), `publint`/`arethetypeswrong` (package correctness), `license-checker-rseidelsohn` (license allowlist).

### 13.3 Python packages and planned dependencies

| Package | Core dependencies | Optional extras | Dev |
|---|---|---|---|
| `gimbal_lab` | `numpy`, `scipy`, `torch`, `transformers`, `safetensors`, `scikit-learn`, `pydantic`, `typer`, `rich`, `sympy` | `[reps]` `escnn` (group subpackage), `lie-nn`; `[manifold]` `geoopt`, `geotorch`; `[oracle]` `discopy`, `sympy`; `[interp]` `nnsight`, `pyvene`; `[sae]` `neuronpedia` client | `pytest`, `hypothesis`, `pytest-cov`, `ruff`, `pyright` (or `mypy`) |
| `gimbal_serve` | `fastapi`, `uvicorn`, `sse-starlette`, `pydantic`, `vllm` (**pinned**), `easysteer` (pinned or vendored), `safetensors` | `prometheus-client`, `opentelemetry-*`, `sigstore` | `httpx`, `pytest-asyncio` |
| `gimbal_bench` | `polars`, `duckdb`, `statsmodels`, `matplotlib`, `plotly`, `pyyaml`, `httpx` | `mlflow` (optional), `nbformat`, `jupyter` | `pytest`, `hypothesis` |
| Research notebooks | Quarto (system tool), Jupyter | — | `nbstripout`, `jupytext` |

Install shape: `uv sync --all-packages`; `pip install gimbal-lab[reps]` for users. **Heavy oracles** (Sage/GAP) are not Python dependencies; they run in a pinned container in a nightly job.

### 13.4 Verification toolchain

| Tool | Use | Install/pin |
|---|---|---|
| **Bend 2** | `laws/` (discrete core) and experimental generation target | Version + SHA-256 pinned script; no `curl \| sh` in CI |
| **Dafny** (+ Z3) | Baseline verifier for RQ5; optional laws | .NET runtime; pinned release |
| **Lean 4 + Mathlib** (`elan`, `lake`) | Optional proofs of abstract lemmas | `lean-toolchain` file pinned; nightly cache |
| **fast-check / Hypothesis** | Property-test mirrors of every law | dev deps |
| **Stryker (TS) / mutmut or cosmic-ray (Python)** (verify) | Mutation testing for the *tests* (L1) | dev deps, scheduled |

### 13.5 DevOps and infrastructure toolchain

| Concern | Tool |
|---|---|
| CI | GitHub Actions (pinned SHAs), `concurrency`, path filters |
| Containers | Docker + buildx; devcontainer for contributors; images pinned by digest |
| Serverless GPU | Modal app definition (`modal_app.py`) for `gimbal-serve` |
| Release | Changesets (npm), `release-please` or Python-native versioning, GitHub Releases |
| Provenance & signing | npm provenance, PyPI trusted publishing (OIDC), cosign (images, packs) |
| SBOM | CycloneDX (`cyclonedx-npm`, `cyclonedx-py`) |
| Security scanning | CodeQL, `dependency-review-action`, OpenSSF Scorecard, `pip-audit`, `npm audit`, secret scanning + push protection |
| Observability (server) | structured JSON logs, optional OpenTelemetry, Prometheus metrics endpoint |
| Archival | Zenodo (DOIs for releases and datasets), HF Hub for large packs/datasets |

### 13.6 Plugin architecture

**Gimbal's own plugin points** (third parties extend without forking):

| Kind | Mechanism | Contract |
|---|---|---|
| Backend | npm package `gimbal-backend-*` exporting `SteeringBackend`; Python entry point group `gimbal.backends` | capability negotiation + conformance suite must pass |
| Verifier | npm `gimbal-verifier-*` exporting `Verifier` | returns `Verdict` incl. `unknown` |
| AxisSource | npm/Python | emits signed Axis Packs |
| Metric | npm/Python | pure function of a Run Record |
| Cockpit panel | ES module with `gimbal-plugin.json` (permissions, entry) loaded in a sandboxed iframe/worker (phase 4) | message-passing API only; no key access |

**Plugins of tools we use** (planned): Vite plugins (`@vitejs/plugin-react`, PWA optional), ESLint plugins (`typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`), Starlight plugins (link validator, KaTeX), CodeMirror extensions (Lezer language, linting), Playwright projects (Chromium/Firefox/WebKit), pytest plugins (`pytest-cov`, `hypothesis`, `pytest-asyncio`).

### 13.7 Dependency policy (summary)
1. **Budgets:** `@gimbal-llm/core` ≤ 3 direct runtime dependencies; `@gimbal-llm/cli` ≤ 8; new runtime deps require an ADR with license, maintenance and size evidence ([10 §7.2](10-math-libraries-survey.md#72-adoption-rules)).
2. **Licenses:** allow Apache-2.0, MIT, BSD, ISC, MPL-2.0; deny GPL/AGPL in shipped artifacts; GPL tools only as external oracles.
3. **Pins:** lockfiles committed; vLLM/EasySteer pinned exactly (steering plugins use private APIs and track specific vLLM releases); Bend pinned by version and checksum.
4. **Updates:** Dependabot weekly with cooldown and grouping; ignored/pinned packages get a scheduled *canary* workflow instead ([08 §6.5](08-open-source-governance-ci-docs-site.md#65-dependency-management-and-dependabot)).
5. **Provenance:** prefer packages with publishing provenance/attestations; verify install scripts are not run in CI (`--ignore-scripts` where possible).

### 13.8 Decision records to write in Phase 0
ADR-0001 monorepo layout · ADR-0002 toolchain versions · ADR-0003 UI framework (React vs Svelte/Solid) · ADR-0004 docs stack (Starlight vs VitePress) · ADR-0005 Mermaid rendering approach in docs · ADR-0006 pack signing (sigstore vs minisign) · ADR-0007 runtime-dependency budget and license allowlist · ADR-0008 Bend adoption gate.

---

## 14. Architecture diagrams (Mermaid)

GitHub renders these natively; the docs site renders them via a Mermaid plugin (ADR-0005).

### 14.1 Component architecture

```mermaid
flowchart TB
  subgraph CLIENTS["Clients"]
    COCKPIT["Cockpit<br/>React + Vite SPA"]
    CLI["gimbal CLI<br/>Node"]
    VSC["VS Code extension<br/>(phase 4)"]
    MCP["MCP server<br/>(phase 4)"]
    NB["Notebooks<br/>Quarto / Jupyter"]
  end

  subgraph CORE["gimbal-core (TypeScript, pure)"]
    PARSER["Grammar parser +<br/>.steer.yaml loader"]
    TYPES["Type + unit checker"]
    ALG["Lawful algebra<br/>lattice, scopes, HNF, diagrams"]
    ORTHO["Orthogonalizer (k small)<br/>GS / Löwdin / locks"]
    PLAN["Planner + cache +<br/>single-flight scheduler"]
    SEAMS["Seams<br/>AxisSource, SteeringBackend,<br/>Realization, Verifier, Metric"]
    PARSER --> TYPES --> ALG --> ORTHO --> PLAN --> SEAMS
  end

  subgraph BACKENDS["@gimbal-llm/backends"]
    ACT["Activation adapters"]
    PRM["Prompt backend"]
    DEC["Decode backend"]
  end

  subgraph VERIFIERS["@gimbal-llm/verifiers (sandboxed processes)"]
    TESTS["Test runner"]
    BENDV["Bend 2"]
    DAFNY["Dafny"]
    LEAN["Lean (optional)"]
  end

  subgraph SERVER["gimbal-serve (Python)"]
    API["FastAPI + GSP v0"]
    ENGINE["vLLM + EasySteer"]
    GUARD["Budget caps + readouts<br/>+ lens self-test"]
    API --> GUARD --> ENGINE
  end

  subgraph LAB["gimbal_lab (Python, offline)"]
    CAP["Activation capture"]
    DISC["Eigen / SVD / GEV discovery"]
    MEST["Response matrix M<br/>port, symmetry gate"]
    PACKW["Pack writer + signer"]
    CAP --> DISC --> MEST --> PACKW
  end

  subgraph BENCHP["gimbal_bench"]
    HARN["Experiment harness"]
    STATS["Stats + reports"]
  end

  subgraph EXT["External services"]
    NP["Neuronpedia API"]
    LLMAPI["Chat APIs (any)"]
    HF["HF Hub / Releases"]
  end

  CLIENTS --> CORE
  SEAMS --> BACKENDS
  SEAMS --> VERIFIERS
  ACT --> API
  ACT --> NP
  PRM --> LLMAPI
  PACKW --> PACKS[("Axis Packs<br/>content-addressed")]
  PACKS --> CORE
  PACKS --> SERVER
  PACKS --- HF
  HARN --> CORE
  HARN --> LAB
  HARN --> STATS
```

### 14.2 Monorepo package dependencies

```mermaid
flowchart LR
  CORE["@gimbal-llm/core"]
  BACK["@gimbal-llm/backends"]
  VER["@gimbal-llm/verifiers"]
  CLI["@gimbal-llm/cli"]
  COCK["@gimbal-llm/cockpit"]
  VSC["@gimbal-llm/vscode"]
  MCP["@gimbal-llm/mcp"]
  DOCS["docs (Starlight)"]
  LAWS["laws/ (Bend)"]
  LAB["gimbal_lab"]
  SERVE["gimbal_serve"]
  BENCH["gimbal_bench"]
  OPENAPI["openapi/gsp.yaml"]

  BACK --> CORE
  VER --> CORE
  CLI --> CORE
  CLI --> BACK
  CLI --> VER
  COCK --> CORE
  COCK --> BACK
  VSC --> CORE
  VSC --> BACK
  MCP --> CORE
  MCP --> BACK
  DOCS --> COCK
  VER -. "invokes" .-> LAWS
  CORE -. "mirror tests" .-> LAWS
  BACK -. "types from" .-> OPENAPI
  SERVE -. "models from" .-> OPENAPI
  BENCH --> LAB
  BENCH -. "drives via CLI" .-> CLI
  SERVE -. "reads packs from" .-> LAB
```

### 14.3 Control IR compile pipeline

```mermaid
flowchart LR
  IN1["Grammar string"] --> P
  IN2[".steer.yaml"] --> P
  IN3["Patch graph (UI)"] --> P
  P["Parse"] --> T["Type + unit check<br/>(model, hook, layer, scope)"]
  T --> N["Normalize<br/>merge ticks (G3, M1)<br/>sort keys, canonical scopes (M2)"]
  N --> O["Orthogonalize per order and locks<br/>pure function of program + Gram"]
  O --> H["programId = sha256(canonical)"]
  H --> F1["Functor: Activation<br/>per-layer edits"]
  H --> F2["Functor: Prompt<br/>quantize ticks to words"]
  H --> F3["Functor: Decode<br/>logit bias / grammar"]
  H --> F4["Functor: Verify<br/>specs + checkers"]
  F1 --> R["Run Record"]
  F2 --> R
  F3 --> R
  F4 --> R
```

### 14.4 Steering request (sequence)

```mermaid
sequenceDiagram
  autonumber
  participant D as Developer
  participant C as Cockpit / CLI
  participant K as gimbal-core
  participant B as Backend adapter
  participant S as gimbal-serve
  participant V as Verifier

  D->>C: adjust control or run command
  C->>K: Program (grammar / YAML)
  K->>K: parse, check, normalize, hash
  K->>B: compiled request + programId
  B->>S: POST chat completions with steering
  S->>S: verify pack hash, enforce budget cap
  S-->>B: SSE tokens + readouts + residual
  B-->>K: stream chunks (AbortSignal honored)
  K-->>C: tokens and per-token lanes
  K->>V: artifact + frozen laws
  V-->>K: Verdict (pass, fail, unknown)
  K->>K: write Run Record (JSONL)
  K-->>C: verifier lane + budget meter
  C-->>D: render, diff, evidence badge
  opt coefficient change mid-stream
    D->>C: drag slider
    C->>B: steer_update (from_token, delta)
    B->>S: update stream
  end
```

### 14.5 Axis Pack build pipeline

```mermaid
flowchart LR
  DATA["Contrast data<br/>pairs.jsonl + probes"] --> CAP["Capture hidden states<br/>HF + hooks"]
  CAP --> CEN["Center + pool<br/>(pooling convention in manifest)"]
  CEN --> DISC["Discover axes<br/>diffmean / PCA / GEV"]
  DISC --> GAUGE["Sign gauge-fix (G7)"]
  GAUGE --> CAL["σ-calibration + norm stats (LA1/LA2)"]
  CAL --> GRAM["Gram, κ, bootstrap<br/>principal angles"]
  GRAM --> MM["Estimate M, leakage,<br/>dead knobs (LA11/12)"]
  MM --> EVAL["Dose-response, fluency cliff"]
  EVAL --> MAN["Write manifest + evidence"]
  MAN --> SAFE["safetensors write"]
  SAFE --> SIGN["Hash + sigstore sign"]
  SIGN --> LINT{"pack-lint passes?<br/>license, hash, signs"}
  LINT -- yes --> PUB["Publish<br/>Releases / HF Hub"]
  LINT -- no --> FIX["Fix and rebuild"]
  FIX --> DISC
```

### 14.6 Verification-guided generation loop

```mermaid
flowchart TB
  LAWS["Human-owned laws<br/>laws/*.bend, *.dfy, *.lean"] --> FREEZE["Hash and freeze"]
  FREEZE --> GEN
  PROG["Steering program<br/>(rigor, explicitness axes)"] --> GEN["Generate candidate<br/>LLM + steering"]
  GEN --> GUARD{"Spec edited?<br/>(frozen-spec guard)"}
  GUARD -- yes --> REJ["Reject candidate<br/>log spec-hack attempt"]
  GUARD -- no --> CHK["Verifier.check"]
  CHK --> V{"Verdict"}
  V -- pass --> LED["Evidence ledger entry<br/>laws hash, checker, fuel, mutant-kill"]
  V -- fail --> REP["Repair prompt from diagnostics<br/>+ property-test counterexamples"]
  V -- unknown --> UNK["Mark unknown, never success<br/>log timeout or fuel"]
  REP --> BUD{"Budget left?"}
  BUD -- yes --> GEN
  BUD -- no --> FAILED["Report failure"]
  REJ --> BUD
  LED --> DONE["Accept (verified against these laws)"]
  MUT["Spec-strength meter<br/>mutation analysis"] -.-> LAWS
```

The loop's edges exist in the CLI: `gimbal spec repair <artifact>` runs the
bounded check → repair-prompt → check loop, writes the last prompt with
`--prompt-out`, optionally measures mutants and appends a `gimbal-evidence-1`
record to a `gimbal-evidence-ledger-1` ledger. `gimbal run verify --laws <dir>
--ledger <file>` appends the same record for an accepted Run Record only when
every selected verifier passes. `unknown` stops the loop without repair or a
ledger entry; `fuel` is recorded as `null` because no implemented checker reports
it yet.

### 14.7 Deployment topology (free tier first)

```mermaid
flowchart TB
  subgraph GH["GitHub (public repo)"]
    REPO["Source + Issues + Discussions"]
    ACTIONS["Actions runners (CPU)"]
    PAGES["GitHub Pages<br/>docs + /app/ Cockpit + /research/"]
    REL["Releases (packs, images)"]
    REPO --> ACTIONS --> PAGES
    ACTIONS --> REL
  end

  subgraph USER["User machine"]
    BROWSER["Browser (Cockpit)<br/>keys in memory"]
    LOCALCLI["gimbal CLI"]
    LOCALGPU["Local GPU: gimbal-serve<br/>(Docker)"]
  end

  subgraph CLOUD["Optional free/credit services"]
    NPAPI["Neuronpedia API<br/>rate-limited"]
    MODAL["Modal (scale-to-zero)<br/>gimbal-serve demo"]
    KAGGLE["Kaggle / Colab<br/>research jobs"]
    HFSP["HF Spaces ZeroGPU<br/>(tiny demo)"]
  end

  subgraph BYO["Bring your own"]
    OAI["OpenAI-compatible endpoint"]
    SELF["Self-hosted vLLM / Ollama"]
  end

  PAGES --> BROWSER
  BROWSER -- "HTTPS + CORS allow-list" --> NPAPI
  BROWSER --> MODAL
  BROWSER --> LOCALGPU
  BROWSER --> OAI
  LOCALCLI --> LOCALGPU
  LOCALCLI --> SELF
  KAGGLE -.-> REL
  REL -. "signed packs" .-> BROWSER
```

### 14.8 CI/CD pipeline

```mermaid
flowchart LR
  PR["Pull request"] --> CI
  subgraph CI["Required checks"]
    LINT["lint + typecheck"]
    UT["unit + property tests<br/>Node 22/24, Python 3.11-3.13"]
    SMOKE["smoke bench (CPU, tiny model)"]
    PACKL["pack-lint"]
    CODEQL["CodeQL"]
    DEPREV["dependency-review<br/>(severity + license)"]
    DOCSB["docs build + link check"]
  end
  subgraph NB["Non-blocking until gate"]
    LAWSJ["laws: bend --check-only"]
    SCORE["Scorecard"]
  end
  CI --> MERGE{"Reviews + CODEOWNERS<br/>(laws/ needs 2)"}
  NB -.-> MERGE
  MERGE --> MAIN["main"]
  MAIN --> PAGESD["Deploy Pages<br/>docs + Cockpit"]
  MAIN --> RELPR["Release PR<br/>(Changesets)"]
  RELPR --> TAG["Tag"]
  TAG --> PUBS["Publish<br/>npm provenance, PyPI OIDC,<br/>Docker by digest, SBOM, cosign"]
  NIGHT["Nightly"] --> VERD["bend --verdict"]
  NIGHT --> ORACLE["Oracle containers<br/>SymPy, DisCoPy, GAP/Sage"]
  NIGHT --> CANARY["vLLM / EasySteer canary"]
  DEPBOT["Dependabot weekly"] --> PR
  MANUAL["workflow_dispatch"] --> BENCHF["bench-full<br/>(environment approval)"]
```

### 14.9 Research ↔ product lifecycle

```mermaid
flowchart LR
  subgraph RES["Research track (research/, labs/)"]
    IDEA["Idea / issue"] --> PREREG["Pre-registration PR"]
    PREREG --> REVIEW["Independent review"]
    REVIEW --> FREEZEP["Freeze tag"]
    FREEZEP --> RUN["gimbal bench<br/>pilot, then confirmatory"]
    RUN --> ART["Run Records + hashes"]
    ART --> ANA["Analysis notebook<br/>(Quarto)"]
    ANA --> REPORT["Report"]
  end
  subgraph LED["Evidence ledger"]
    GATE{"Meets gate?"}
    LEDGER["ledger.yaml<br/>E0..E4 per feature ID"]
  end
  subgraph PROD["Product track (packages/, python/)"]
    FEAT["Feature in labs/<br/>(flagged)"]
    STABLE["Stable feature<br/>+ evidence badge"]
    DEFAULTS["Ledger-backed defaults<br/>θ_min, ρ*, ortho method"]
  end
  REPORT --> GATE
  GATE -- promote --> LEDGER
  GATE -- demote or iterate --> IDEA
  LEDGER --> STABLE
  LEDGER --> DEFAULTS
  FEAT --> RUN
  FEAT --> GATE
  STABLE --> DOCS["Docs: known to work / not work"]
```

### 14.10 Seams (class diagram)

```mermaid
classDiagram
  class AxisSource {
    <<interface>>
    +list(ctx, signal) AsyncIterable~AxisInfo~
  }
  class SteeringBackend {
    <<interface>>
    +caps() Capabilities
    +generate(req, signal) AsyncIterable~Chunk~
    +readouts(req, signal) Promise~Readouts~
  }
  class Realization {
    <<interface>>
    +score(req, signal) AsyncIterable~Realized~
  }
  class Verifier {
    <<interface>>
    +check(artifact, spec, signal) Promise~Verdict~
  }
  class Metric {
    <<interface>>
    +name string
    +eval(run) number
  }
  class Program {
    +terms Term[]
    +order AxisId[]
    +locks AxisId[]
    +programId() Hash
  }
  class RunRecord {
    +runId
    +programId
    +packHash
    +readouts
    +verifier Verdict[]
  }
  SteeringBackend <|.. NeuronpediaBackend
  SteeringBackend <|.. GspBackend
  SteeringBackend <|.. PromptBackend
  Verifier <|.. TestVerifier
  Verifier <|.. BendVerifier
  Verifier <|.. DafnyVerifier
  Realization <|.. JudgeRealization
  Realization <|.. ReadoutRealization
  Realization <|.. VerifierRealization
  VerifierRealization --> Verifier
  Program --> SteeringBackend : compiled by
  SteeringBackend --> RunRecord : produces
  Metric --> RunRecord : consumes
  AxisSource --> Program : supplies axes
```

### 14.11 Trust boundaries and security controls

```mermaid
flowchart LR
  subgraph UNTRUSTED["Untrusted inputs"]
    MODELOUT["Model output"]
    PACKIN["Third-party packs"]
    REPOIN["Repo content (for MCP/agents)"]
    FORKPR["Fork pull requests"]
  end
  subgraph BOUND["Gimbal controls"]
    RENDER["Render as text only<br/>strict CSP"]
    PACKCHK["safetensors only<br/>hash + signature + license check"]
    MCPCTL["Read-mostly tools<br/>confirmation on writes"]
    CICTL["No secrets on forks<br/>pull_request only"]
  end
  subgraph TRUSTED["Trusted core"]
    CORE2["gimbal-core"]
    SERVER2["gimbal-serve<br/>budget cap + rate limit"]
    SANDBOX["Verifier sandbox<br/>no network, resource limits"]
  end
  MODELOUT --> RENDER --> CORE2
  PACKIN --> PACKCHK --> SERVER2
  REPOIN --> MCPCTL --> CORE2
  FORKPR --> CICTL
  CORE2 --> SANDBOX
  CORE2 --> SERVER2
  SECRETS["User API keys<br/>memory only"] --> CORE2
```
