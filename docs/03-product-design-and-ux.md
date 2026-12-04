# 03 — Product Design & Developer Experience

**Side:** Product · **Depends on:** [02](02-mathematical-foundations.md) (feature IDs), [04](04-architecture-and-infrastructure.md) (components)

## 1. Who it is for

| Persona | Job to be done | What they need that a knob panel does not give |
|---|---|---|
| **Agent/App engineer** (primary) | Make an LLM feature behave consistently: tone, verbosity, caution, tool-eagerness | Reproducible config in the repo, CI, numbers, diffs, an API |
| **ML/interpretability engineer** | Build, validate and compare steering vectors | Axis Lab, κ/leakage diagnostics, sweeps, pack format |
| **Platform/infra engineer** | Run or validate a steering-capable server | Conformance checks (C3), budgets, clamps, observability |
| **Researcher / student** | Run controlled steering experiments | Pre-registered bench harness, run records |
| **Writer / designer** (secondary, the expressive-control audience) | Gestural, expressive control | Kept: optional Dial and "Flight" mode |

Non-goals (v1): fine-tuning, training SAEs, a general chat client, hosting models for the public at scale.

## 2. What form should the product take?

### 2.1 Options compared

| Form | Strengths | Weaknesses | Verdict |
|---|---|---|---|
| **Standalone IDE** (radial-knob style) | Immersive; best for novel interaction | Engineers already live in editors/terminals; huge surface to build; high lock-in | Not as the core |
| **CLI + library only** | Scriptable, CI-native, reproducible, easiest to verify and contribute to | Poor for building intuition about trade-offs; weak for exploring | **Core** |
| **Web Cockpit (static)** | Zero-install; hostable free on GitHub Pages; BYO endpoint; great for demos and comparison views | Browser limits (CORS, no local GPU access beyond WebGPU); secrets handling | **Interactive surface** |
| **Editor extension (VS Code) / LSP-style** | Meets developers where they are; readouts next to code | Dependent on host APIs | Phase 4 |
| **MCP server / agent plugin** | Lets coding agents read axis state, run `check`, request a steered generation | Security surface (prompt injection) | Phase 4, read-mostly |
| **Hosted SaaS** | Easy onboarding | Cost, trust, compliance; contradicts "free resources" | Not planned |

### 2.2 Decision: a layered product with one source of truth

```
        ┌──────────────── Cockpit (web) ─────────────── VS Code ext ── MCP ┐
        │                  thin clients: render + gesture                  │
        └──────────────────────────────┬───────────────────────────────────┘
                                       │  (same Steering Program, same wire protocol)
                      CLI `gimbal`  ───┤  ───  SDK (TS, Python)
                                       │
                          Core: Control IR + algebra + verifier seam
                                       │
              Backends: Neuronpedia · reference server (vLLM-steer) · prompt-only · BYO
```

**The `.steer` file is the source of truth.** The Cockpit is a *projection* of a repository file: every gesture edits text, every text edit moves the controls. This is the largest departure from a knob panel, where state lives in knobs. It makes steering diffable, reviewable, and CI-testable.

## 3. Design principles for the interface

1. **Text and gesture are the same thing.** Dial ↔ number ↔ grammar string ↔ YAML, always in sync.
2. **Show the cost of every push.** Dragging a control shows concept score *and* fluency/instruction-following drift live (Pareto strip) — because stronger steering monotonically hurts fluency in the literature [L8 summary in L18].
3. **Distinguish exact from empirical, visually.** Exact facts (norms, Gram matrix, budget) are solid; empirical ones (leakage, reliability) carry confidence bands and an **evidence badge** (E0–E4).
4. **Name the failure modes.** *Gimbal lock* (two axes aligned), *dead knob* (no effect), *unreachable target*, *fluency cliff*, *off-manifold* (large residual).
5. **Locks are first-class.** Anything you care about preserving is pinned with a lock; everything else is orthogonalized against it.
6. **Keyboard-first, mouse-optional, accessible.** Command palette; every control has a numeric field; no information carried by colour alone; reduced-motion respected.
7. **Reproducible by default.** Every generation emits a Run Record; "Re-run" reproduces with the same seed, pack hash and program hash.
8. **Progressive disclosure.** Start with 3–5 named sliders; the algebra (Gram, M, κ) is one click deeper.

## 4. The Cockpit

### 4.1 Layout

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ⌘K  gimbal ▸ review-bot.steer ▸ backend: neuronpedia/gemma-2-2b-it L20   budget ▓▓▓▓▓░░ 62%   │
├───────────────┬──────────────────────────────────────────────────┬───────────────────────────┤
│ AXES          │ TRANSCRIPT / EDITOR                              │ INSPECTOR                 │
│ 🔒 caution    │ ┌ prompt ────────────────────────────────┐       │ axis: terse               │
│   +0.5σ  ───●─│ │ Review this diff for race conditions…  │       │ scree ▂▅█▃▁  k=4          │
│ ⟂ terse       │ └────────────────────────────────────────┘       │ stability ★★★☆☆           │
│   +0.8σ  ─────●│ ┌ output (steered) ──────────────────────┐       │ cos with locked: 0.12     │
│ ⟂ formal      │ │ This lock is never released on the     │       │ collateral: 4%            │
│   −0.3σ  ──●──│ │ error path…                            │       │ dose–response  ╱‾‾╲       │
│ + add axis    │ │ ░░▒▒▓▓ terse lane                       │       │ fluency cliff @ 1.4σ      │
│               │ │ ░░░▒▒▒ caution lane   ▲ readout/token   │       │ provenance, license, E-lvl│
│ GRAM  ▪▫▫     │ └────────────────────────────────────────┘       │                           │
│       ▫▪▫ κ=2.1│ [A|B|C compare] [sweep] [schedule lanes]          │ VERIFIER ● 3/4 laws pass  │
├───────────────┴──────────────────────────────────────────────────┴───────────────────────────┤
│ RUNS ▸ #41 #42 #43 (diff)  │ TARGETS  terse 0.8 formal 0.2 → solved c = (0.7, −0.2)  resid 0.05 │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

Zones: **Axes rail** (left), **Transcript/editor with token lanes** (center), **Inspector** (right), **Runs / Targets / Verifier tray** (bottom and right-bottom).

### 4.2 Key surfaces

| Surface | Replaces / extends | Features (02) | Notes |
|---|---|---|---|
| **Axes rail** | prior-art future knobs + `takenOf` | G3, LA1, LA7 | Each row: lock, orthogonalize-against chip, slider with σ ticks, numeric field, scope chip, schedule icon. Drag to set GS priority |
| **Gram panel** | none | LA6, LA12 | Heatmap with κ; click a cell → angle, behavioural cosine, "orthogonalize?" |
| **Token lanes** | Focus monitor / left rail | LA9 | Per-token heat per axis, residual lane; hover shows exact projection |
| **A/B/n compare** | Realtime scrubbing | LA14, G4 | Same seed, N programs side by side, token diff + readout-trace diff; one-click "adopt B" |
| **Sweep strip** | none | LA14 | Coefficient grid → thumbnails + metric curves; **fluency cliff** marker |
| **Targets bar** | none | LA11, LA12 | Type target readouts; Gimbal solves coefficients; shows residual and unreachable warnings |
| **Dial** | prior-art fan | G2 | Circular control for a rotation plane; optional "Flight mode" retains the gestural, sonified experience |
| **Schedule lanes** | none | M2 | DAW-style automation: draw $c(t)$ per axis over token position |
| **Patch graph** | none | C1 | Node/edge editor with typed ports; for advanced users |
| **Verifier lane** | Realization pinning | [05](05-formal-verification-bend2.md) | Laws/tests/type-check status per generated hunk; **spec-strength meter**; frozen-spec guard |
| **Run drawer** | none | M1 | Run Records; re-run, fork, export `bench` config |
| **Safety rail** | none | LA2, LA10 | Budget bar, clamps, "off-manifold" warning, server-side cap indicator |

### 4.3 Interaction details engineers will care about

- **Precision input:** scroll-wheel = ±1 tick; shift = ±¼ tick; `[`/`]` nudge; type `0.8` or `0.8σ`; paste a grammar string.
- **Orthogonalize flow:** select 2+ axes → *Orthogonalize ▸ against locked ▸ preview*: show before/after Gram and **collateral** (how much of each axis survived), plus a measured leakage change if M is available. Cancel = nothing mutated (preview is a pure function of the program).
- **Dead-knob toast:** *"`pace` has no measurable effect given `tension` (rank 5.3/8) — dim it?"*
- **Live vs batch:** with an activation backend that supports per-token updates, sliders act **during** generation; with prompt-only or HTTP-batch backends, a debounce + regenerate (a ~100 ms dwell) applies. The UI states which mode is active.
- **Keyboard:** `⌘K` palette; `g` Gram; `t` targets; `s` sweep; `v` verifier; `.` run; `u` undo (group inverse).
- **Prompt-only banner:** when the backend is a closed API, a persistent banner says *"Prompt backend: controls compile to instructions; strengths are semantic, not numeric."* Honest, not hidden.

### 4.4 What of the gestural feel survives
The polar Dial, sonified feedback (pitch = value, pan = position, optional), the pin/retire margin (generalized to verified items), and the speculative-buffer idea for fast backends. They are options layered on the instrument panel, not the frame.

## 5. The steering grammar (CLI + palette + file)

Inspired by prior art (Saklas' `0.4 warm@after`, `!concept`, `+` composition [T5]) but with explicit units, locks and algebra.

```ebnf
program   = term { ws term } ;
term      = [ sign ] number [ unit ] ws axis { modifier } | op ;
unit      = "σ" | "sigma" | "%" ;                (* % = fraction of norm budget *)
axis      = ident { "." ident } ;
modifier  = "⟂" axisList            (* orthogonalize against, in priority order *)
          | "@" scope
          | "L" layerSpec           (* L14, L14..18, L14,20 *)
          | "~" schedule
          | "!" ;                   (* ablate *)
op        = "flip(" axis ")" | "rot(" axis "," axis "," angle ")" | "clamp(" axis "," n "," n ")" ;
scope     = "prefill" | "decode" | "tools" | "tokens:" range | scope "&" scope | scope "|" scope | "~" scope ;
schedule  = "ramp(" n "," n ")" | "decay(" n ")" | "pulse(" n "," n ")" ;
```

Examples:
```
+0.8σ terse ⟂ caution @decode L14..18
-0.3σ formal ~decay(200)
!sycophancy @decode
rot(formal, casual, 35°) @decode & ~tools
```

### The `.steer.yaml` file

```yaml
version: 1
backend: { kind: neuronpedia, model: gemma-2-2b-it }
pack: sha256:9f3c…           # content-addressed Axis Pack
order: [caution, terse, formal]   # Gram–Schmidt priority
locks: [caution]
terms:
  - { axis: caution, coeff: +4t }     # t = tick = σ/8  (ℤ-lattice, exact)
  - { axis: terse,   coeff: +6t, orthogonalize_against: [caution], scope: decode, layers: [14,18] }
targets:                            # optional; solver output is cached, not authoritative
  readouts: { terse: 0.8, formal: 0.2 }
verify: { laws: laws/review.bend, tests: ["npm test"], freeze_spec: true }
```

## 6. CLI

```
gimbal init                         # scaffold .steer.yaml, laws/, .gimbal/
gimbal axes build  --model … --data pairs.jsonl --method {diffmean,pca,gev} --layers 14:20
gimbal axes check  pack/            # Gram, κ, stability, sign gauge, license, hash
gimbal axes ortho  pack/ --order a,b,c --lock a [--symmetric]
gimbal steer  "+0.8σ terse ⟂ caution" -p "Review this diff…" [--seed 7] [--compare B.steer.yaml]
gimbal sweep  --axis terse --range -2σ:2σ:0.5σ --metric fluency,realization
gimbal matrix pack/ --probe probes/review.jsonl      # estimate M, κ(M), leakage, dead knobs
gimbal solve  --target terse=0.8,formal=0.2          # decoupler
gimbal check  server <url>          # lens-law + functoriality conformance (C2, C3)
gimbal verify --laws laws/review.bend [--verdict]    # verifier lane without generation
gimbal bench  research/prereg/RQ3.yaml               # run a pre-registered experiment
gimbal port   pack/ --from rev1 --to rev2            # E0 feature, labs flag
gimbal serve  --model … [--steering]                 # reference server (extra install)
gimbal run show|diff|replay <id>
```

Exit codes are meaningful (non-zero on conformance failure, κ over budget, spec-hash change), so `gimbal` drops into CI.

## 7. Developer experience beyond the UI

- **One-command quickstarts:** `npx gimbal demo` (Neuronpedia, zero GPU), `uvx gimbal-lab quickstart`.
- **Docs as product:** Diátaxis structure, runnable notebooks, a **"why did my steering fail?"** troubleshooting tree built from the failure modes in §3.4.
- **Error messages teach:** "κ=14: `pace` and `tension` are nearly parallel (angle 7°). Try orthogonalizing `pace` against `tension`, or drop one."
- **Telemetry:** none by default; opt-in anonymous usage events (see [08](08-open-source-governance-ci-docs-site.md)).
- **Extensibility:** TypeScript interfaces for `AxisSource`, `SteeringBackend`, `RealizationSource`, `Verifier`, `Metric` — the same seam style as the prior art (`AsyncIterable` + `AbortSignal`).

## 8. UX research hypotheses (tested in RQ4, see [06](06-research-program.md))

| ID | Hypothesis | Measure |
|---|---|---|
| UX-H1 | Targets bar + decoupler reaches a target readout in fewer iterations than manual sliders | iterations, time-to-target |
| UX-H2 | Live Pareto strip reduces over-steering (fewer outputs past the fluency cliff) | fraction over cliff |
| UX-H3 | Gram panel + collateral meter reduces redundant axes selected | κ of final selection |
| UX-H4 | `.steer` file round-tripping improves reproducibility (re-run agreement) | replay agreement |
| UX-H5 | A/B/n compare improves correctness of "which config is better" judgements | accuracy vs. held-out rater |
| UX-H6 | Evidence badges calibrate trust (users discount E0–E1 features appropriately) | trust calibration score |

Prior work gives only weak support that comparison views help build intuition [T9]; treat these as open.

## 9. Accessibility, i18n, performance budgets

- WCAG 2.2 AA target; keyboard-complete; screen-reader-friendly lane summaries ("terse readout rising from 0.2 to 0.7 across sentence 3").
- Performance targets: control→UI feedback <50 ms; Gram/κ recompute for k≤32 in <100 ms in-browser; transcript lanes render ≥10k tokens at 60 fps via virtualization. Backend latency is displayed separately (the time-to-first-token vs throughput split is retained).
- i18n: UI strings externalized; docs English-first.

## 10. Wireframe: the Axis Lab (ML engineer view)

```
┌ Axis Lab ▸ pack: review-style v3 ▸ model gemma-2-2b-it ▸ layer 20 ────────────────────────┐
│ DATA  pairs.jsonl 2,400 pairs  ▸ split 80/10/10     METHOD ▾ diffmean | pca | gev          │
│ SCREE  λ ▇▆▃▂▁▁   eigengap @3   explained 86% @k=4      STABILITY (bootstrap, 50×)         │
│ AXES   1 terse ★★★★☆  2 caution ★★★☆☆  3 formal ★★☆☆☆  4 hedging ★☆☆☆☆                   │
│ GRAM   [heatmap]  max cos 0.41 (terse,formal)  κ=2.3     PRINCIPAL ANGLES vs v2 ▸ 11°,19°… │
│ M (behavioural)  [4×4]  leakage L=0.31   dead knob: hedging|caution   unreachable: —       │
│ [Orthogonalize ▸ GS(order) | Löwdin]  [Name axes ▸ model-assisted]  [Export pack ▸ sign ✍] │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```
