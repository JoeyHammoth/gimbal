# Gimbal documents

**Published or not:** the GitHub Pages site publishes developer documentation for
the product only, from `docs/product/{tutorials,cli,cockpit}/`, plus the Cockpit
demo at `/app/`. The documents in this directory are for contributors and are
**not** published to the site.

**Status of this set:** December 2026. The core, CLI, Cockpit and docs site are
**built and tested**, and `python/gimbal_lab` is a tested scaffold that has never
run on a model; the reference server and the research program are **not** built. Every claim below carries an evidence level, and no claim about a real
model has been measured. See the [README](../README.md) for what is shipped.

**Evidence levels** — **E0** idea only · **E1** mathematics exact, behaviour
untested · **E2** works on a toy/synthetic pack · **E3** replicated across ≥3
models with a pre-registered test · **E4** shipped, used and measured with
developers.

Nothing in this repository is above **E2**. The example pack is synthetic and says
so in its own id (`review-bot/synthetic`).

---

## 1. What this is, in one page

A knob panel is a good idea badly implemented in the original reading: the "basis"
is a hand-authored catalogue of word-described dimensions, strength is a prompt word,
and verification is a judge's probability. The useful part is the control loop —
*gesture → coordinate → recomposition → measurement → feedback*. Gimbal keeps the
loop and replaces the stand-ins with structure you can check:

| Stand-in | Gimbal replacement | Why an engineer should care |
|---|---|---|
| Authored dimension list, name-exclusion | **Axis Packs** from eigen/SVD/contrastive discovery, with a measured Gram matrix and κ | Independence is *measured*, not hoped for |
| Knob strength as a prompt word | **σ-calibrated coefficients** and a norm budget | "0.8 formal" and "0.8 terse" become comparable pushes |
| Name exclusion | **Gram–Schmidt / Löwdin orthogonalization with locks** | "Terser, but *don't touch* correctness" |
| `Control[]` JSON merged by heuristic | **Lawful steering programs**: an abelian group of additive moves, scopes as a Boolean ring | Presets that add, subtract, diff and undo, and are hashable |
| "Does this sentence deliver the value?" | **Pluggable realization**: activation readouts, tests, type-checkers, proof checkers | A *sound* checker where one exists, not a probability |
| Text-only | **Dual backend**: activation steering where the host allows it, prompt compilation where it doesn't — same program, two functors | Works on closed APIs today, sharpens on open ones |

## 2. Honest headline findings from the research pass

1. **Hosted steering barely exists as a product category.** The first public hosted
   interpretability API was, per a secondary source, deprecated for public use in Feb
   2026. What is live: a free small-model steering API with a rate limit, and
   self-hostable vLLM forks. Frontier APIs expose no activation hooks. Gimbal is
   therefore **backend-agnostic with a thin reference server of its own**.
2. **Steering vectors are less reliable than the hype.** A large benchmark found
   prompting beat representation steering; another found many behaviours
   unsteerable or anti-steerable; composition is documented as brittle. The
   research question is not "can we steer?" but **"does orthogonal, calibrated,
   verifiable steering give measurably better control than prompting?"** — with a
   pre-registered willingness to publish a negative result. What would end the
   project, stated before any run, is in [11](11-when-to-stop.md).
3. **Orthogonality is weaker evidence than it looks.** Random directions in high
   dimensions are nearly orthogonal anyway, so "cosine ≈ 0" proves little.
   *Behavioural* leakage is the criterion; geometry is a tool.
4. **Steering vectors are non-identifiable in general** (large equivalence classes
   of behaviourally identical vectors). Behavioural hashing and gauge fixing
   (sign, ports) are what make packs shareable.
5. **Formal verification is narrow but real.** Bend 2 proves laws about *discrete,
   exact, pure* programs. It has no `F64`, no tactics, and an unaudited compiler.
   Best use: verify the algebra's discrete core and gate generated code against
   human-authored laws. Never: "verify the LLM".
6. **The form factor is a layered product, not one app:** library + wire protocol →
   CLI → browser Cockpit → editor/MCP.
7. **Mature libraries exist for the abstract structures — except in TypeScript.**
   Own a tiny pure-TS lawful core; use mature tools as differential-testing oracles.
8. **Not every abstraction earns its place.** Of the abstraction-dependent
   features, 14 supply a guarantee ad-hoc code lacks, 7 are classical content with
   a cleaner generalization, 2 are organizing vocabulary.

## 3. Document map

| # | Document | Side | What it answers |
|---|---|---|---|
| 01 | [Research synthesis](01-research-synthesis.md) | Research | What the prior art establishes; what the literature supports; the hosted-steering landscape; reference list |
| 02 | [Mathematics → features](02-mathematical-foundations.md) | Both | The linear-algebra layer (LA1–LA14) and the overview of the rest |
| 03 | [Product design & UX](03-product-design-and-ux.md) | Product | Personas, form factor, Cockpit, steering grammar, CLI |
| 04 | [Architecture](04-architecture-and-infrastructure.md) | Product | Monorepo, Control IR, wire protocol, pack format, backends, security, stack, diagrams |
| 05 | [Formal verification](05-formal-verification-bend2.md) | Both | What Bend can and cannot do here; the verification ladder; spec-guided generation |
| 06 | [Research program](06-research-program.md) | Research | RQs, hypotheses, experiments, metrics, benchmarks, statistics, evidence ledger |
| 07 | [Roadmap](07-roadmap-and-implementation-plan.md) | Both | Phases, milestones, exit criteria, work breakdown, risks |
| 08 | [Governance, CI, docs site](08-open-source-governance-ci-docs-site.md) | Product | Licenses, policies, security, Dependabot, Actions, Pages |
| 09 | [Lawful steering specification](09-lawful-steering-specification.md) | Both | The definition, the tree of law tiers and defects, 23 feature cards |
| 10 | [Math libraries survey](10-math-libraries-survey.md) | Product | Libraries, runtime/offline/oracle/proof layering, differential testing, spikes |
| 11 | [When to stop](11-when-to-stop.md) | Research | The pre-committed thresholds that would demote a feature, shrink the product or end the project |
| — | [Prior art reading](prior-art.md) | Archive | The source reading that started the project (archived; no code reused) |

### Product vs. research split (the one rule)

- **Product** ships behind semver, has tests, docs and a support story.
- **Research** lives in `research/` and `labs/`, feature-flagged in the UI with an
  evidence badge (E0–E4). A feature graduates from `labs/` to stable **only** when
  its pre-registered experiment clears its promotion gate
  ([06 §9](06-research-program.md)). Features that fail are kept, demoted and
  documented — never silently removed.

## 4. Decisions that are settled

| Decision | Outcome |
|---|---|
| Name | **Gimbal** (working name; clearance status in [08 §13](08-open-source-governance-ci-docs-site.md#13-name-clearance)) |
| Core language | **TypeScript** (strict, ESM) for core, CLI and Cockpit; Python for the planned lab, server and bench |
| License | **Apache-2.0** code, **CC BY 4.0** docs and research artifacts, pack licenses inherited and recorded |
| Docs site | A zero-dependency Markdown builder (`scripts/build-site.mjs`), deployed to GitHub Pages |
| Prior-art relationship | No code reused. The MIT notice is kept in `NOTICE` for the source reading and any future reuse; no outreach is required to use our own code |

## 5. Caveats to read before trusting any of this

- Web research was a single pass on 4 Dec 2026, with a second pass on 5 Dec 2026
  for the prompt-versus-steering literature specifically ([11 §5](11-when-to-stop.md)).
  The ordering is genuinely contested — prompting led on AxBench in 2025, learned
  steering reported beating it in 2026 — so **treat any single citation here as one
  data point, not a settled result**. Free-tier quotas, API availability and tool
  versions change fast; **re-verify every number marked (verify)**.
- Papers cited from background knowledge rather than retrieved this session are
  marked *(background)*.
- "These features can *only* arise from the abstractions" is too strong. The
  defensible claim, used throughout [02](02-mathematical-foundations.md): **each
  feature is *derived* from a structure that supplies a guarantee and a test; ad hoc
  versions exist but lose the guarantee.** [02 §10](02-mathematical-foundations.md)
  tabulates what is lost.
- Several algebraic ideas (representation-theoretic decomposition, categorical
  conformance tests) are **novel proposals with no prior steering evidence**. They
  are in the plan because they are cheap to falsify, not because they are known to
  work.
- The verification story is **narrower than the tagline**: it covers the discrete
  algebra, not neural numerics ([05](05-formal-verification-bend2.md)).
