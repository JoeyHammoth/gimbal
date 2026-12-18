<!-- BANNER:START -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
    <img alt="Gimbal: steer by laws, not by vibes." src=".github/assets/banner-light.svg" width="100%">
  </picture>
</p>
<!-- BANNER:END -->

# Gimbal

A library, a CLI and an instrument panel for steering language models with
**structure**: calibrated axes, measured independence, and guarantees that have a
named witness. The demo pack is synthetic, the numbers are exact, and no model is
run.

<!-- BADGES:START -->
[![CI status](https://github.com/JoeyHammoth/gimbal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JoeyHammoth/gimbal/actions/workflows/ci.yml)
[![Licence](https://img.shields.io/github/license/JoeyHammoth/gimbal?style=flat-square&labelColor=0b1210&label=licence)](LICENSE)
[![Documentation](https://img.shields.io/badge/docs-online-0f6b52?style=flat-square&labelColor=0b1210)](https://joeyhammoth.github.io/gimbal/)
[![Node](https://img.shields.io/badge/node-20%2B-4d6159?style=flat-square&labelColor=0b1210)](package.json)
<!-- BADGES:END -->

[Documentation](https://joeyhammoth.github.io/gimbal/) · [CLI reference](https://joeyhammoth.github.io/gimbal/cli/) · [Cockpit demo](https://joeyhammoth.github.io/gimbal/app/index.html) · [Changelog](CHANGELOG.md) · [Discussions](https://github.com/JoeyHammoth/gimbal/discussions)

> A gimbal is a pivoted mount built from orthogonal rings that keeps an instrument
> pointed where you want. When two rings align you get **gimbal lock** — a degree of
> freedom silently disappears. That is exactly the failure this project exists to
> detect in LLM steering: two "independent" knobs that secretly move the model the
> same way.

## Features

| | |
|---|---|
| **Measured independence** | A Gram matrix, condition number κ and principal angles — not a hand-authored list of names. |
| **Exact programs** | A dial, the grammar string, YAML and a content address describe one program. Merge is addition, undo is negation, diff is set difference. |
| **Laws with witnesses** | Every guarantee is T1 exact, T2 conformance or T3 empirical, with a named falsifier. |
| **Backend seam** | The same program compiles to a prompt today; activation steering plugs into the same interface. |
| **Honest by construction** | Evidence levels E0–E4, a synthetic demo pack that says so in its id, and no model run. |
| **Model-free conformance** | GSP v0 reference and deliberately broken servers prove the suite catches a named bug, over HTTP. |

## Quick start

Requires Node.js 20 or newer and pnpm 9.

```bash
pnpm install
pnpm build
pnpm steer axes check examples/review-bot/pack.json
```

The example pack fails on purpose: its axes are too close, and naming them
differently does not make them independent. `axes check` says so and exits `3`:

```text
pack        review-bot/synthetic  (toy-review-2b (synthetic; no model was run) L14)
axes        5 (5 calibrated)
kappa       25.615   closest pair 37.3°
RESULT      fail
```

Next: [run the CLI tour](https://joeyhammoth.github.io/gimbal/cli/) or
[open the Cockpit](https://joeyhammoth.github.io/gimbal/app/index.html). The
Cockpit draws the same programs as live controls and exports a `.steer.yaml`
that `gimbal check` accepts.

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
(`+0.8σ terse ⟂ caution @decode`), YAML, and a content address. Coefficients live
on a ℤ-lattice (8 ticks per σ), so programs hash and diff exactly.

```bash
node packages/cli/bin/gimbal.mjs steer "+0.8σ terse ⟂ caution @decode L12..16" --pack examples/review-bot/pack.json
```

## How it works

```mermaid
flowchart LR
  pack[(Axis Pack)] -->|axes, sigma| compile[Compile program]
  program[.steer.yaml or grammar] --> compile
  compile -->|exact ticks| backend{Backend}
  backend -->|prompt| prompt[Prompt text]
  backend -->|activation| gsp[GSP server]
  gsp --> record[Run Record]
  record --> verify[Verifier]
  prompt --> verify
```

A pack supplies calibrated axes; a program selects terms, scopes, locks and an
order; a backend turns it into prompt text or activation edits; a verifier checks
the result against the program and the pack. Geometry is computed exactly, while
behaviour is a separate measurement that has to be labelled as one. More in
[`docs/04`](docs/04-architecture-and-infrastructure.md) and the
[specification](docs/09-lawful-steering-specification.md).

## What is built, and what is not

Honest status, December 2026.

| Part | State |
|---|---|
| `packages/core` — linalg, Gram/κ, GS/Löwdin with locks, Control IR, `.steer.yaml`, packs, signatures, budget, response matrix, Run Records, conformance, GSP codec, frozen-spec guard, spec-strength meter, law-coverage view, repair loop and evidence ledger, verifier seam, bench planning | **built**, property-tested |
| `packages/cli` — `init`, `axes`, `steer`, `matrix`, `solve`, `check`, `prompt`, `sweep`, `compare`, `interaction`, `serve`, `conformance`, `spec` (`freeze`/`check`/`strength`/`coverage`/`repair`), `key`, `run` (with Bend and Dafny verifier adapters and evidence ledger), `pack`, `bench` | **built**, exit codes `0`/`2`/`3`/`4` |
| `packages/cockpit` — axes rail, Gram heat map, budget, text render, dial, verifier lane, A/B/n compare, targets, sweep, run drawer | **built**, headless-Chrome smoke test; demo pack only |
| docs site on GitHub Pages | **built** from `docs/product/`: tutorial, CLI, Cockpit and the demo at `/app/` |
| `python/gimbal_lab` — capture, diffmean/PCA, gauge, packs, σ, stability, blind scorer, Neuronpedia adapter, fluency harness | **scaffold**, tested against recorded fixtures; no reference model loaded |
| `python/gimbal_serve` — GSP v0 HTTP server, exact backend, lazy EasySteer `SteeringSpec` backend, budget refusal, readouts/residual, Modal recipe | **alpha built**; exact backend passes HTTP conformance 9/9, EasySteer path tested with a stand-in/fake engine, no live EasySteer/vLLM engine or model run |
| model-free GSP server; a real model backend | reference servers and HTTP conformance **built**; a real model backend is **not built** |
| published release key; Sigstore-shaped bundle | **public key only**; nothing is signed with it and `cosign` has not run |
| symmetry-breaking laws, real-model interaction defects, full production Bend 2 proofs | **not measured / not built**; Phase 0–3 spike laws pass `--verdict` with Lean 4.34.0, including the full signed ℤ-lattice, opposite-sign cancellation, a finite Control IR normalizer model with ordered lock-list membership, exact lock-normalization idempotence, index-based order preservation and canonical serialization/programId round-trips, and 18/18 seeded Phase 1/2/Control IR mutants are killed |

Every feature carries an evidence level — **E0** idea, **E1** math exact, **E2**
toy model, **E3** replicated across models, **E4** shipped and measured with
developers. Nothing in this repository is above E2. The full inventory is in
[`docs/README.md`](docs/README.md); what would end the project is in
[`docs/11`](docs/11-when-to-stop.md).

### Laws in three tiers

| Tier | Meaning | Witness |
|---|---|---|
| **T1 exact** | true by construction | property test on exact arithmetic |
| **T2 conformance** | a correct backend satisfies it | conformance test against a server |
| **T3 empirical** | the *model* may or may not | measured, with a confidence band and an evidence level |

The definition, with 23 feature cards and a falsifier for each, is
[`docs/09`](docs/09-lawful-steering-specification.md).

## Compatibility

| Requirement | Supported |
|---|---|
| Node.js | 20 or newer; CI tests 20 and 22 |
| pnpm | 9 (`packageManager: pnpm@9.15.4`) |
| Browser (Cockpit) | A current browser with ES modules and Canvas; the smoke test runs in headless Chrome |
| Network | No external network is needed; the HTTP checks use loopback, and no model endpoint is called |

The library and CLI are published on npm as `@gimbal-llm/core` and
`@gimbal-llm/cli`. Install the command with `npm install -g @gimbal-llm/cli`, or
run it from a checkout with `pnpm steer` / `packages/cli/bin/gimbal.mjs`. The
Cockpit is a private demo package and is not published.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Run `pnpm build && pnpm check` before a
pull request; the project uses DCO sign-off (`git commit -s`), Conventional
Commits and one concern per PR. Questions go to
[Discussions](https://github.com/JoeyHammoth/gimbal/discussions), bugs to the
issue templates, and vulnerabilities **not** to a public issue — see
[SECURITY.md](SECURITY.md). First response is usually within a week.

## Safety

Activation steering can erode safety behaviour: benign steering has been shown to
raise jailbreak success by biasing early tokens. Gimbal therefore enforces a norm
budget, ships no refusal-direction packs, and documents the risk in
[SECURITY.md](SECURITY.md) and
[`docs/08` §6.3](docs/08-open-source-governance-ci-docs-site.md).

## Citation and licence

Code is **Apache-2.0**; documents are **CC BY 4.0**. Attribution notices are in
[NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); citation
metadata is in [CITATION.cff](CITATION.cff). The name **Gimbal** is a common
English word; clearance status is in
[`docs/08` §13](docs/08-open-source-governance-ci-docs-site.md#13-name-clearance).
It is a working name, not a claim on the word.
