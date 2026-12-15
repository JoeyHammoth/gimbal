# Bend 2 spike (Phase 0, task 0.9)

**Date:** 2026-12-05
**Tool:** Bend 2.0.40, prebuilt `bend-2.0.40-darwin-x64.tar.gz` from the
HigherOrderCO/Bend release page. No Rust toolchain, no build.
**Files:** `laws/spike/phase0.bend`
**Question:** can Bend 2 state and check the two laws the roadmap asks for —
BL-1 (scope algebra is a Boolean ring) and BL-3 (program normal form is
idempotent) — and what does it cost to do so?

## 1. Result

| Check | Command | Result |
|---|---|---|
| Default checker | `bend laws/spike/phase0.bend --check-only` | **`ALL PROOFS CHECK`** |
| Proven kernel | `bend laws/spike/phase0.bend --verdict` | **`ALL PROOFS CHECK`** (Lean 4.34.0, 79 s; first recorded 2026-12-15) |

What is actually proved in the passing run:

- **BL-1, base case** — `Bool` is a Boolean ring: `and` commutes, `and` is
  idempotent, De Morgan holds. Four-way case analysis, each branch closed by
  `{==}`.
- **BL-3, smallest interesting model** — a program is `{ablated, coeff}`;
  normalization zeroes `coeff` when `ablated` is true; `normalize` is idempotent.
  This is the one behavioural case that matters in `canonicalize` (ablation
  suppresses an addition), not the whole Control IR.

Not proved here: the lift of BL-1 to three-bit scopes, and BL-3 over the real
IR (merge on equal term keys, order/lock dedupe, schedule keys). Those are
Phase 1 task 1.10, where the trial also collects contributor friction.

The `--verdict` arm passed on 2026-12-15 with Lean 4.34.0 (commit
`293d5d0c0c3f3dded4688b3ccd6a33939ac5102b`) on `PATH`. The run took 79 seconds
wall time and printed `ALL PROOFS CHECK`; Bend was still 2.0.40. This promotes
the kernel result from **unknown** to **pass for these two laws**, and does not
by itself close the stability gate in `docs/05` §9.

## 2. Friction, measured

The spike was written against the real compiler, so these are observed, not
predicted:

1. **The sketch syntax in `docs/05` is wrong in three places.** `for a: Bool, b:
   Bool` is rejected — each parameter needs its own `for` line. Constructors are
   positional (`Prog{True{}, 0n}`), not named. The docs' `law … {…}` bodies are
   otherwise close.
2. **Errors are terse but locative.** The checker printed the exact line and
   caret for each syntax error, with no suggestion; two iterations were enough
   to converge.
3. **No `F64`.** Nothing in the steering numerics can move to Bend; the useful
   target really is the discrete core, as `docs/05` §3 says.
4. **Install is a tarball, not a toolchain.** The release binary runs directly on
   macOS x64. That makes CI adoption cheap (download + SHA pin) but also means
   the compiler is an unaudited binary, which the trust section of `docs/05`
   already flags.

## 3. Effect on the plan

- Task 0.9's exit criterion — "decides how much of §5 of doc 05 is feasible" —
  is met for the Boolean and normal-form fragments: **feasible**, at roughly the
  cost of writing one careful case split per law.
- Phase 1 task 1.10 ("prove ≥4 laws; collect contributor-friction notes") now
  starts from a passing file rather than from a sketch; the next laws to attempt
  are BL-4 (merge) and BL-5 (tick arithmetic on ℕ), then the 3-bit scope lift.
- The stability gate (`docs/05` §9) stays open: the `--verdict` arm has now run
  and passed on the spike file with Lean 4.34.0, but the gate also asks for ≥ 8
  of the 14 BL laws, a 4-week trial and more than one contributor's friction
  notes.

## 4. Reproduction

```bash
curl -sSL -o bend.tar.gz \
  https://github.com/HigherOrderCO/Bend/releases/download/v2.0.40/bend-2.0.40-darwin-x64.tar.gz
tar xzf bend.tar.gz
./bend/bin/bend laws/spike/phase0.bend --check-only
```

On Linux use `bend-2.0.40-linux-x64.tar.gz`; on arm64 use the `arm64` asset.
Pin the version: Bend 1 programs do not carry over, and 2.x is still moving.

`--verdict` looks for `lean` on `PATH`. The passing run used the prebuilt
Lean 4.34.0 archive:

```bash
curl -sSL -o lean.zip \
  https://github.com/leanprover/lean4/releases/download/v4.34.0/lean-4.34.0-darwin.zip
unzip -q lean.zip -d lean-tool
export PATH="$PWD/lean-tool/lean-4.34.0-darwin/bin:/tmp/bend-tool/bend/bin:$PATH"
lean --version   # Lean (version 4.34.0, ...)
bend laws/spike/phase0.bend --verdict
```
