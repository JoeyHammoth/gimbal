# Gimbal

**Steer by laws, not by vibes.**

Gimbal is a library, a CLI and an instrument panel for steering language models with
*structure*: calibrated axes, measured independence, and guarantees that have a named
witness.

> A gimbal is a pivoted mount built from orthogonal rings that keeps an instrument
> pointed where you want. When two rings align you get **gimbal lock** — a degree of
> freedom silently disappears. That is exactly the failure this project exists to detect
> in LLM steering: two "independent" knobs that secretly move the model the same way.

```console
$ gimbal axes check pack.json
pack        review-bot/synthetic  (toy-review-2b (synthetic; no model was run) L14)
axes        5 (5 calibrated)
kappa       25.615   closest pair 37.3°
RESULT      fail
```

Two axes that are 8° apart are *the same knob*. Naming them differently does not make
them independent; measuring the Gram matrix does.

## What is lawful steering?

Steering whose programs live in explicit algebraic structures (groups, modules,
monoidal categories, lenses), whose backends are structure-preserving maps, and in which
**every guarantee is a *law* with a named witness** — a proof, a property test, or a
runtime monitor — and every approximately-true law reports a measured **defect**.

Laws come in three tiers:

| Tier | Meaning | Witness |
|---|---|---|
| **T1 exact** | true by construction | property test on exact arithmetic |
| **T2 conformance** | a correct backend satisfies it | conformance test against a server |
| **T3 empirical** | the *model* may or may not | measured, with a confidence band and an evidence level |

The full definition, with 23 feature cards and a falsifier for each, is
[docs/09](docs/09-lawful-steering-specification.md).

## Install and run

Requires Node 20+ and pnpm.

```console
$ pnpm install
$ pnpm build          # core, CLI, Cockpit
$ pnpm check          # typecheck + property tests
$ pnpm site           # build the docs site into site/
$ pnpm serve          # serve it at http://localhost:4321
```

The CLI is `packages/cli/bin/gimbal.mjs` (or `pnpm steer` from the repo root):

```console
$ node packages/cli/bin/gimbal.mjs init
$ node packages/cli/bin/gimbal.mjs axes ortho pack.json --order caution,terse --lock caution
$ node packages/cli/bin/gimbal.mjs steer "+0.8σ terse ⟂ caution @decode L12..16" --pack pack.json
$ node packages/cli/bin/gimbal.mjs matrix examples/review-bot/observations.json
$ node packages/cli/bin/gimbal.mjs check examples/review-bot/review-bot.steer.yaml --pack examples/review-bot/pack.json
```

A worked example lives in [`examples/review-bot/`](examples/review-bot/): a synthetic
pack (no model was run), an observations file with real structure, and a `.steer.yaml`.

## The `.steer` file is the program

```yaml
version: 1
backend: { kind: prompt, model: any-chat-model }
pack: sha256:dcbb729c6863…
order: [caution, terse, formal]   # Gram–Schmidt priority
locks: [caution]                  # never modified
terms:
  - { axis: caution, coeff: +2t, scope: decode }
  - { axis: terse, coeff: +6t, orthogonalize_against: [caution], layers: [12, 16] }
targets:
  readouts: { terse: 0.8, formal: 0.2 }
```

The same program has four interchangeable spellings — a dial, the grammar string
(`+0.8σ terse ⟂ caution @decode`), YAML, and a content address. Merge is addition,
undo is negation, diff is set difference; all exact, because coefficients live on a
ℤ-lattice (8 ticks per σ).

## What is built, and what is not

Honest status, December 2026.

| Part | State |
|---|---|
| `packages/core` — linalg, Gram/κ, GS/Löwdin with locks, Control IR, `.steer.yaml`, JSON/safetensors packs, pack signature envelopes and Sigstore-shaped bundles, budget, response matrix (estimated or rebuilt from a reported `M`), run records, metrics registry, replay plans, conformance suite, GSP v0 wire codec, interaction and order defects, verifier seam, the `AxisSource` seam, sweep/Pareto summaries, program comparison, bench planning and per-cell programs | **built**, 181 tests |
| `packages/cli` — `init`, `axes check`, `axes ortho`, `axes source`, `steer`, `matrix`, `solve`, `check`, `prompt`, `sweep`, `compare`, `interaction` (synthetic, `--runner` or `--url`), `serve`, `conformance` (with `--tolerance`), `key inspect`, `run show/verify/diff/replay`, `pack sign/verify`, `bench` (plan, coverage and `--execute`) | **built**, 43 tests, exit codes 0/2/3/4 |
| `packages/cockpit` — static panel (axes rail with flip, Gram heatmap, budget, text render, flip and rotation dial, verifier lane, A/B/n compare lane, targets bar with an optional response matrix from observations or a `gimbal matrix` report, sweep strip, run drawer) | **built**, 25 tests and a headless-Chrome smoke test; demo pack, supplied observations and synthetic sweep points only |
| docs site on GitHub Pages | **built** from `docs/product/`: CLI and Cockpit developer docs plus the Cockpit demo at `/app/`; the project docs below are not published |
| `python/gimbal_lab` — capture, diffmean/PCA, G7 gauge, JSON and safetensors packs, σ, stability, blind scorer, Neuronpedia adapter, reference-model fluency harness | **built as a scaffold**, 70 tests; the adapter is tested against recorded fixtures only and no reference model has been loaded |
| model-free GSP reference server; a real model backend | `gimbal serve` and `gimbal conformance --url` are **built** over the exact core and checked over HTTP. A real model backend is **not built**: `bench --execute` runs a runner command and verifies its records, but the shipped runner is synthetic |
| published release key; Sigstore-shaped bundle | **public key only**: `keys/gimbal-release.pub.pem` with its fingerprint. Nothing here is signed with it, and `cosign` has not been run against a bundle |
| Symmetry-breaking laws (RQ1), interaction and order defects over a real model | **not measured.** `gimbal interaction` runs the estimator over the exact core on a synthetic probe, not a model |
| Bend 2 laws, Lean proofs | **not built** (sketches in [05](docs/05-formal-verification-bend2.md)) |
| Any empirical claim about a real model | **not measured.** No model has been run |

Every feature carries an evidence level — **E0** idea, **E1** math exact, **E2** toy model,
**E3** replicated across models, **E4** shipped and measured with developers. Nothing in
this repository is above E2, and the demo pack is synthetic.

## Repository layout

```
packages/core        pure lawful core: IR, algebra, calibration, measurement (no I/O)
packages/cli         the `gimbal` command line
packages/cockpit     the static instrument panel
docs/                the specification, mathematics, research program and roadmap
examples/            a deterministic, synthetic example pack
scripts/             site builder, example generator, docs cleanup
laws/                Bend 2 laws (planned; see docs/05)
```

## Documentation

Start at [docs/](docs/README.md):

| # | Document | What it answers |
|---|---|---|
| 01 | [Research synthesis](docs/01-research-synthesis.md) | What the prior art establishes; what the literature supports |
| 02 | [Mathematical foundations](docs/02-mathematical-foundations.md) | The linear-algebra layer (LA1–LA14) and the catalogue |
| 03 | [Product design & UX](docs/03-product-design-and-ux.md) | Personas, the Cockpit, the steering grammar, the CLI |
| 04 | [Architecture](docs/04-architecture-and-infrastructure.md) | Repository layout, Control IR, wire protocol, pack format |
| 05 | [Formal verification](docs/05-formal-verification-bend2.md) | What Bend can and cannot prove here |
| 06 | [Research program](docs/06-research-program.md) | RQs, experiments, metrics, pre-registration |
| 07 | [Roadmap](docs/07-roadmap-and-implementation-plan.md) | Phases, milestones, exit criteria |
| 08 | [Governance & CI](docs/08-open-source-governance-ci-docs-site.md) | Licenses, policies, workflows, Pages |
| 09 | [Specification cards](docs/09-lawful-steering-specification.md) | 23 features, each with laws, witness, falsifier |
| 10 | [Math libraries](docs/10-math-libraries-survey.md) | What to reuse, what to own, how to test differentially |

## Safety

Activation steering can erode safety behaviour: benign steering has been shown to raise
jailbreak success by biasing early tokens. Gimbal therefore enforces a norm budget,
ships no refusal-direction packs, and documents the risk in
[SECURITY.md](SECURITY.md) and [docs/08 §6.3](docs/08-open-source-governance-ci-docs-site.md).

## Contributing, license, citation

- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, tests, DCO, AI-assisted contributions
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md) · [SUPPORT.md](SUPPORT.md)
- [GOVERNANCE.md](GOVERNANCE.md) · [ROADMAP.md](ROADMAP.md) · [MAINTAINERS.md](MAINTAINERS.md)
- Code: **Apache-2.0**. Documents: **CC BY 4.0**. Attribution notices: [NOTICE](NOTICE) and
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Citation: [CITATION.cff](CITATION.cff).

The name **Gimbal** is a common English word; see [docs/08 §13](docs/08-open-source-governance-ci-docs-site.md#13-name-clearance)
for clearance status. It is a working name, not a claim on the word.
