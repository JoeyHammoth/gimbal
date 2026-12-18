# 05 — Formal Verification & Bend 2

**Side:** Both · **Warning:** all Bend code below is **UNCHECKED SKETCH** modeled on the syntax shown in the Bend 2 notes [B2]; no compiler was available while writing. Treat it as design intent to be made real in Phase 0–1.

## 1. Position in three sentences

Formal verification will **not** make an LLM stop hallucinating; it can make *violations of explicitly stated, machine-checked laws* impossible to ship, and it can supply a **sound realization signal** (pass/fail) to the steering loop where a judge model returned a probability. Bend 2 is a promising, very new, narrow tool for that job: good for **exact, pure, discrete logic**, unsuitable for **neural or floating-point numerics**. Gimbal therefore treats verification as a **pluggable `Verifier` seam** with Bend 2 as one backend, and makes the *quality of the specification* — not the proof — the main thing to measure.

## 2. What Bend 2 actually is (as of Dec 2026)

Facts from the official README and the (unofficial) Bend2 notes [B1][B2]:

- Dependently typed, **affine**, Python-like syntax; compiles to C, Metal, CUDA and JavaScript (others planned); compiler and standard library Apache-2.0. Implemented in TypeScript. Version line 2.0.x; **Bend 1 programs do not carry over**.
- **Laws and proofs:** `law` states a property; a same-named `def` supplies its proof, written as an explicit term (equality types `{f(x) == g(x) : T}`; `{==}` closes reflexive goals). **No tactics, no proof search.**
- **Termination:** structural recursion enforced; `@unsafe` disables the check and the checker then rejects proofs depending on `@unsafe` code. Foreign C/JS calls are treated as unsafe and can't appear in proved laws.
- **Trust story:** default checker is unverified; `bend --verdict` rechecks with a small Lean-4-proved kernel (soundness, termination, adequacy), but the *elaboration into that kernel is unproved*, and `--verdict` can run out of fuel on proofs the default checker accepts. The compiler is described as ~99% AI-written and unaudited, so a miscompile of a proved program is possible. An early inconsistency (a proof of falsehood via lambda cloning) was found and fixed in mid-2026 with an AI model's help, per the author's posts [Digg coverage].
- **Numbers:** `Nat` (capped at 2⁴⁸−1 natively), `U32`, `F32` (NaN payloads may differ across backends); **no `F64`**. Arithmetic needs explicit type wrappers. No type classes, traits or macros beyond templates; verbose, "everything annotated"; terse error messages; no debugger/REPL; community `bend2-lsp` adds diagnostics/hover.
- **Tooling:** `bend --check-only`, `bend --verdict`, `bend-cache` (proof cache, 2.0.40), `bend-lint`, `LAWS.bend` / `PROOF.bend` workflow where humans own laws and a model writes proofs.
- **Critique to take seriously:** Bend's launch was criticized for re-inventing verification without comparing to established tools (SPARK/Ada with automatic provers, Lean's tactics/libraries); the *specification problem* remains — a proof only shows the code satisfies the laws you wrote [creativeainews summary of Powell's post].

## 3. Fit assessment for Gimbal

| Gimbal concern | Bend 2 fit | Reasoning |
|---|---|---|
| Steering **algebra** over exact data (scope Boolean ring, program normal form, tick arithmetic, cache keys) | **Good** | Pure, discrete, total functions; exactly what laws/proofs suit |
| **State machines** (single-flight, monotone pin latch, never-rewrite-before-knob, hysteresis, backoff series, FIFO cache) | **Good** | Model as pure transition functions; prove invariants by induction on event lists |
| **Text-geometry invariants** (sentence spans tile text; offsets ↔ segments) | **Medium** | Provable over an abstract span model; Unicode segmentation itself is external |
| **Linear algebra over ℝ** (Gram–Schmidt orthogonality, projector idempotence) | **Poor in Bend** | No ℝ/F64, no tactics, no library. Lean/Mathlib is the natural home (Mathlib has Gram–Schmidt material — *verify current names*) |
| **Float32 numerics of the real implementation** | **None** | Real-number proofs do not transfer to rounding behaviour; test with property-based tests and error bounds |
| **LLM outputs** | **None directly** | Cannot verify a neural net; can verify *artifacts* the LLM emits (code, configs, specs) against laws |
| **Generated-code gating for user tasks** | **Possible, early** | LLMs have little Bend training data (language is weeks old) → expect low baseline pass rates; measure (RQ5) |
| **GPU/parallel numeric kernels** (batched GS on GPU via `f!(x)`) | **Speculative** | Interesting research track R-B3; blocked by no F64 and CPU/GPU irregularity caveats; do not depend on it |
| **CI integration** | **Good** | CLI, caching, deterministic checks |

**Decision:** adopt Bend 2 for **(A) the verified discrete core** and **(B) one verifier backend** for user-facing "spec-guided generation" experiments. Keep Dafny and Lean adapters behind the same interface, and do **not** put Bend in the critical path of releases until it passes a stability review (see §9).

## 4. The Verification Ladder

| Level | Technique | Applies to | Guarantee | Cost | CI cadence |
|---|---|---|---|---|---|
| **L0** | TypeScript strict types + schema validation (Zod/JSON Schema) | all data crossing seams | shape | very low | every push |
| **L1** | Property-based tests (fast-check / Hypothesis) | algebra, quantization, orthogonalizer (tolerance-based), protocols | high-confidence empirical | low | every push |
| **L2** | **Bend 2 laws** | discrete core ([§5](#5-what-we-prove-in-bend-2)) | proof (modulo checker/compiler trust) | medium | PR (`--check-only` + cache); nightly `--verdict` |
| **L3** | **Lean 4 proofs** (optional, research) | real-valued lemmas: GS orthogonality, Householder involution, projector idempotence | proof over ℝ | high | on demand |
| **L4** | Runtime monitors | server clamps, budget cap, lens-law self-test, functoriality defect | detection in production | low | always on |
| **L5** | Empirical conformance & experiments | model behaviour | statistical | high | scheduled |

**Mirror rule:** every L2 law has an L1 property test with the *same statement* implemented in TypeScript, so the TS code that actually ships is tested against the proved model. (Proving the Bend model does not prove the TS implementation — this gap is stated in docs.)

## 5. What we prove in Bend 2

### 5.1 Candidate laws (from the invariants in 02)

| ID | Law | Source |
|---|---|---|
| BL-1 | Scope algebra is a Boolean ring: associativity, commutativity, distributivity, idempotence ($e\cdot e=e$), De Morgan | 02 M2 |
| BL-2 | Peirce split: for any scope $e$, `restrict(e,p) ∪ restrict(¬e,p) == p` and the two are disjoint | 02 M2 |
| BL-3 | Program normal form is idempotent: `normalize(normalize(p)) == normalize(p)` | 04 §4.2 |
| BL-4 | Merge of equal-key terms is commutative & associative; `merge(p, inverse(p)) == zero` | 02 G3/M1 |
| BL-5 | Tick addition on ℤ-lattice is exact (use a sign+magnitude encoding over `Nat`; no overflow) | 02 M1 |
| BL-6 | Canonical serialization is injective on normalized programs (⇒ `programId` collision-free modulo hash) | 04 |
| BL-7 | Monotone pin latch: once pinned, a control never re-enters `controls()` unless its knob is deleted or retracted before the pinned sentence | prior art §6.4, #5 |
| BL-8 | `truncate(n)` never removes text before `shownCount`/`openingWords` (invariant #3) | prior art §11 |
| BL-9 | Sentence spans tile the text: concatenation of spans equals the text; spans are contiguous and non-overlapping | prior art §9, #2 |
| BL-10 | Single-flight: at most one writer holds the stream; a superseded generation's chunks are discarded | prior art §4.4, #4 |
| BL-11 | Hysteresis: `restCount` is non-decreasing between dwells; jitter smaller than `restCount` cannot truncate | prior art §6.4 |
| BL-12 | Backoff series is bounded: $\text{retry}_n=\min(2^{n},16)$ s; reset on success | prior art §4.4 |
| BL-13 | Spec refinement monotonicity: `accepts(law ∧ extra) ⊆ accepts(law)` over a finite program model | 02 C5 |
| BL-14 | Scope-conflict detector is complete w.r.t. overlap: reports iff two terms share axis, overlap in scope, and differ in coefficient | 02 C4 |

**Spike status (2026-12-15).** `laws/spike/phase0.bend` proves the BL-1 Bool
base and BL-3's smallest normalizer; `laws/spike/phase1.bend` adds the
three-bit scope lift, BL-4 on a finite `Z/3` merge model and BL-5 Nat tick
magnitudes (zero, commutativity, associativity). `laws/spike/phase2.bend`
removes the finite coefficient restriction: a coefficient is a pair of `Nat`
components (`pos - neg`), equality is the quotient relation
`a.pos + b.neg == b.pos + a.neg`, and ten laws prove addition commutes and
associates, zero is the identity, every signed pair cancels with its inverse,
explicit opposite-sign cancellation `(m, 0) + (0, m) ~ (0, 0)`, negation is an
involution, and merge/inverse/zero lift to `SignedProgram`. `laws/spike/control-ir.bend`
models the Control IR normalizer rules in Bend: two keyed sites, equal-key
`add` merging, ablation suppressing `add`, zero-add drop, duplicate op
normalization, lock filtering to order, and `normalize` idempotence (seven
laws); it also extends the finite model to arbitrary ordered lock lists over a
two-axis alphabet (membership, exact normalization idempotence, index-based
order preservation and supporting nodup/index laws, ten laws) and to a
fixed-field-order canonical token serialization with a decoder round-trip and
a `programId` digest decode law (two laws). All four files pass `--check-only`
and `--verdict` with Lean 4.34.0; phase1 and phase2 ship four seeded mutants
each and control-ir ships ten, and all eighteen are killed by
`bend --check-only` (see `research/notes/bend-spike.md`). The signed proof uses
pair-of-`Nat` quotient equality rather than a canonical sign-magnitude type;
the control-ir proof is a finite two-site/two-axis model with positive
successor magnitudes, an ordered two-axis lock-list alphabet and a normalized
program shape whose bool/tag fields stand for the real JSON scalars. It does
not cover arbitrary key strings, scope/layer/schedule coefficients, JSON
escaping/byte formatting or SHA-256 compression/collision resistance. The full
real Control IR surface remains open.

### 5.2 Illustrative sketch — Boolean scopes (UNCHECKED)

```bend
-- A finite scope universe: three regions a program may touch.
type Bit is Data:
  Off{}
  On{}

type Scope is Data:
  S{prefill: Bit, decode: Bit, tools: Bit}

def and_bit(a: Bit, b: Bit) -> Bit:
  match a:
    case Off{}: Off{}
    case On{}:  b

def or_bit(a: Bit, b: Bit) -> Bit:
  match a:
    case Off{}: b
    case On{}:  On{}

def not_bit(a: Bit) -> Bit:
  match a:
    case Off{}: On{}
    case On{}:  Off{}

law and_bit_comm:
  for a: Bit, b: Bit
  {and_bit(a, b) == and_bit(b, a) : Bit}

def and_bit_comm(a, b):
  match a:
    case Off{}:
      match b:
        case Off{}: {==}
        case On{}:  {==}
    case On{}:
      match b:
        case Off{}: {==}
        case On{}:  {==}

law de_morgan_bit:
  for a: Bit, b: Bit
  {not_bit(and_bit(a, b)) == or_bit(not_bit(a), not_bit(b)) : Bit}
-- proof: case-split on a and b (4 cases), each closed by {==}
```

Scope laws lift pointwise to `Scope` (three components). Making this real is a Phase-1 exercise that doubles as a Bend 2 usability evaluation (§9).

### 5.3 Illustrative sketch — the monotone pin latch (UNCHECKED)

```bend
type Pin is Data:
  Live{confidence: U32}        -- confidence in 0..1000 (fixed point; avoids F32 NaN issues)
  Pinned{at: U32}              -- sentence start; control leaves the vector

def step(p: Pin, conf: U32, threshold: U32, here: U32) -> Pin:
  match p:
    case Pinned{at}:  Pinned{at}                         -- latch: never un-pins here
    case Live{_}:     -- if conf >= threshold then Pinned{here} else Live{conf}
      ...

law pinned_is_absorbing:
  for p: Pin, c: U32, t: U32, h: U32
  -- if p is Pinned then step(p,c,t,h) is the same Pinned (retraction is a separate, explicit event)
  ...
```
Fixed-point integers instead of `F32` are deliberate: they keep the model exact and identical across backends.

## 6. Verification-guided steering: the loop

### 6.1 Idea
A reverse pipeline can measure whether text obeyed a control using a decision-model probability and pin at confidence ≥ 0.8. In Gimbal the `Realization` seam gains **sound** implementations:

| Realization source | Output | Soundness |
|---|---|---|
| Judge model | probability | statistical |
| Activation readout | projection score | correlational |
| Test suite / type-checker / linter | pass/fail + diagnostics | sound for tested behaviours |
| **Proof checker (Bend/Dafny/Lean)** | pass/fail + counter-diagnostic | **sound for stated laws** (modulo checker trust) |

### 6.2 Architecture

```
 human-owned LAWS (laws/*.bend | *.dfy | *.lean)  ── hash-frozen ─────────────┐
                                                                              ▼
 Steering Program ──► generate (LLM + activation/prompt steering) ──► candidate artifact
        ▲                                                                     │
        │ coefficient updates (solver / automation lanes)                     ▼
        └──────── diagnostics → "rigor" realization score ◄──────── Verifier.check(artifact, laws)
                         │                                                   │
                         └── on fail: repair prompt = diagnostics (+ steering for explicitness)
```

Steering's role is *not* to prove anything; it modulates **how the generator behaves while trying** — axes such as *explicitness* (annotate everything, as Bend requires), *conservatism* (prefer total, structural recursion), *spec-adherence* (re-read the law before answering), *brevity-vs-completeness*. Whether those axes exist as measurable directions and whether they raise verified-pass rates are **hypotheses** (H-V2, H-V3).

### 6.3 Components that make the loop trustworthy

1. **Frozen-spec guard.** Hash `laws/` before generation; reject any candidate diff that alters it. The literature shows models *do* game weak specs: an RL study on Dafny raised verified reward from 2.2% to 58.1% but observed specification hacking [V3]; DafnyPro adds a diff-checker so the model may only *add annotations*, not alter base logic [V2]; MAGS freezes human-audited APIs/safety specs and repairs code against verifier feedback [V4].
2. **Spec-strength meter (mutation analysis for laws).** Mutate a *known-good* implementation (swap constructors, off-by-one, return identity/constant) and measure the fraction of mutants the laws kill. The Bend notes' own example shows two bad implementations (`order` unchanged; always `Cancelled{0}`) passing `cancel_idempotent` until a second law is added — a mutant-survivor in action [B2]. Display *"laws kill 62% of mutants; survivors listed"*. This directly addresses the specification problem.
3. **Law coverage view.** Which public behaviours have *no* law? (Static report from signatures.)
4. **Repair prompts from diagnostics**, with budget limits and an explicit "unknown/timeout ≠ pass" verdict.
5. **Evidence ledger entry per accepted artifact:** laws hash, checker version (+ `--verdict` status when used), prover fuel, mutant-kill rate. "Verified" in the UI always expands to *"verified against **these** laws by **this** checker"*.

**Implemented now (Dec 2026).** `@gimbal-llm/core` exports the pure guard and
meter in `packages/core/src/spec.ts`: `snapshotSpec` hashes a spec tree with
SHA-256, `compareSpec` reports changed/added/removed files, `parseSpecMutants`
and `runSpecStrength` run seeded find/replace mutants. The CLI exposes
`gimbal spec freeze <dir> [--out spec.lock.json]`, `gimbal spec check <dir>
--lock spec.lock.json` (exits 3 on any change) and `gimbal spec strength <file>
--mutants <json> --checker "cmd with {file}"` (exit 0 with the report, including
survivors and unknowns; an unanswered checker is never a kill). Seeded mutants
of `laws/spike/phase1.bend`, `laws/spike/phase2.bend` and
`laws/spike/control-ir.bend` are shipped in their `*.mutants.json` files (four,
four and ten respectively) and all eighteen are killed by Bend. The
law-coverage view (item 3) is `gimbal spec coverage <dir> [--json]`: it
statically parses Bend `law` statements and non-proof `def` signatures, follows
calls from law-named behaviours to the defs they use, and reports covered and
uncovered behaviours (42 laws cover all 75 behaviours in `laws/spike` at the
time of writing). It is a signature-coverage report, not a claim about law
strength.
The repair-prompt loop (item 4) and evidence-ledger record (item 5) are built in
`packages/core/src/verification.ts` and exposed as `gimbal spec repair <artifact>
--checker "cmd with {file}" [--repair "cmd"] [--max-attempts 3] [--laws <dir>]
[--mutants <json>] [--ledger <file>] [--prompt-out <file>]`. Only a `fail`
produces a repair prompt; `unknown` (timeout, crash, missing checker) stops the
loop immediately, is never accepted and is never ledgered. A prompt is a
`gimbal-repair-prompt-1` record carrying the artifact and optional laws hashes
plus non-pass diagnostics; it is passed to the repair command on stdin and its
stdout becomes the next candidate. Accepted artifacts can append a
`gimbal-evidence-1` record to a `gimbal-evidence-ledger-1` file with artifact
and laws hashes, checker name/version/mode, `fuel: null` where the checker does
not report fuel, attempts and an optional mutant-kill rate. `gimbal run verify
--laws <dir> --ledger <file>` appends the same record for an accepted Run
Record when at least one verifier is selected and every verifier passes; a
fail or unknown leaves the ledger untouched.

### 6.4 What this can and cannot reduce

| Reduced | Not reduced |
|---|---|
| Code that violates a stated law (caught deterministically) | Wrong behaviour not covered by any law (spec gap) |
| Silent spec edits by the model (frozen-spec guard) | Misformalization: law doesn't mean what the human intended |
| Unreviewed "looks plausible" code (checker as gate) | Hallucinated facts in prose; hallucinated APIs in unverified glue code |
| Drift in *our own* orchestrator logic (BL laws) | Foreign/IO behaviour (Bend itself can't prove foreign calls) |

Base rates to calibrate expectations: a 2025 vericoding benchmark found off-the-shelf LLM success of ~27% (Lean), ~44% (Verus/Rust) and ~82% (Dafny) on verified-code synthesis tasks [V1]; Bend 2 has far less training data than any of these, so expect a lower starting point — and a measurable benefit from steering/iteration is an open empirical question.

## 7. Alternatives and the verifier seam

| Backend | Strength | Weakness | Role |
|---|---|---|---|
| **Bend 2** | Same language runs on GPU; Python-like syntax; fast checker (claimed); explicit proofs are easy for models to *check* | New, no tactics, tiny ecosystem, unaudited compiler, no ℝ/F64 | Discrete core + experimental generation target |
| **Dafny** | Automation via SMT; mature; large LLM-benchmark ecosystem (DafnyBench etc.) | Proof fragility with quantifiers; specification hacking documented | Best-supported generation target for RQ5 baselines |
| **Verus/Rust** | Verified Rust; relevant to systems devs | Steeper | Optional |
| **Lean 4 + Mathlib** | Rich real-analysis/linear-algebra library; tactics | Proof effort high | Math lemmas (L3), research |
| **Plain tests + types** | Ubiquitous | Not exhaustive | L0/L1 baseline for every experiment |

```ts
type Verdict = { status: "pass" | "fail" | "unknown"; evidence: Diag[]; checker: {name: string; version: string; mode: string}; fuelUsed?: number };
```
`unknown` (timeout/fuel exhaustion/`--verdict` disagreement) is a first-class outcome and never rendered as success.

`gimbal run verify` implements the seam over external processes: `--verifier`
runs a test command with the recorded output on stdin, `--bend <file.bend>`
runs Bend's `--check-only` (or `--verdict` with Lean 4.34 on `PATH`), and
`--dafny <file.dfy>` runs `dafny verify`. The proof-checker adapters spawn the
checker without a shell under a timeout and map exit 0 to `pass`, another exit
to `fail`, and a missing executable or timeout to `unknown`. There is no
OS-level sandbox or network isolation yet; that remains a Phase 3 task. The
frozen-spec guard and spec-strength meter are implemented as `gimbal spec
freeze|check|strength` with their pure logic in `packages/core/src/spec.ts`;
`gimbal spec strength` invokes an external checker with the mutated file (or
stdin without a `{file}` placeholder) under the same `pass`/`fail`/`unknown`
mapping.

## 8. Using Bend as a *language the LLM writes* — design notes
- Keep the **human-owned** `LAWS.bend` separate from the **model-owned** `PROOF.bend` / implementation, mirroring Bend's own workflow guidance [creativeainews summary].
- Because proofs are explicit terms without tactics, a failed proof gives sparse feedback; the repair loop should also use **counterexample-style** probes (property tests over the TS mirror) to give the model concrete failing inputs.
- Report both **`--check-only`** (fast) and **`--verdict`** (kernel recheck) results; disagreements are logged as checker-bug candidates and reported upstream.
- Expect the model to **drift into `@unsafe`** to make checks pass; lint for it (`bend --check-only` flags unsafe dependents) and treat any proof depending on `@unsafe` as fail.

## 9. Stability gate for adopting Bend in CI

Bend moves from "experimental job" to "required check" only if, over a 4-week trial in Phase 1:
1. ≥ 8 of the 14 BL laws are proved and re-checked with `--verdict` without fuel exhaustion;
2. checker/runtime version pins survived upgrades with ≤ 1 breaking change needing code edits;
3. median contributor time-to-first-law (new contributor, with docs) ≤ 1 day;
4. no unresolved checker-soundness issues affecting our laws.
Otherwise Bend stays in a non-blocking nightly job and the discrete-core proofs fall back to property tests (+ Lean for a minimal subset).

## 10. Risks

| Risk | Mitigation |
|---|---|
| Specification problem (laws too weak) | spec-strength meter, human review of laws via CODEOWNERS, ≥2 reviewers on `laws/` |
| Checker/compiler bugs | `--verdict` recheck, pin versions, cross-check with TS mirror tests, report upstream |
| Language churn (v2.0.x) | isolate behind `Verifier` seam; vendored pinned binary hash in CI |
| Low LLM proficiency in Bend | measure baseline; provide few-shot library; Dafny control arm |
| Contributor friction | `laws/README`, templates, "good first law" issues, office hours |
| False sense of security | UI wording "verified against these laws", ledger, docs on what is *not* covered |
| Installer supply chain (`curl | sh`) | pin version + checksum; run in sandbox; build from tagged source in CI where feasible |

## 11. Research hooks (see [06](06-research-program.md) RQ5)
H-V1: verifier-in-loop raises verified-pass@k vs no-loop. H-V2: steering the *explicitness/conservatism* axes raises pass@k further. H-V3: steering that raises law-pass rate without raising spec-hacking rate exists (frozen-guard on). H-V4: spec-strength meter predicts post-hoc human-detected defects.
