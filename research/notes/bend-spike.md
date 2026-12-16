# Bend 2 spike (Phase 0, task 0.9)

**Date:** 2026-12-05
**Tool:** Bend 2.0.40, prebuilt `bend-2.0.40-darwin-x64.tar.gz` from the
HigherOrderCO/Bend release page. No Rust toolchain, no build.
**Files:** `laws/spike/phase0.bend`, `laws/spike/phase1.bend`, `laws/spike/phase2.bend`, `laws/spike/control-ir.bend`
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
Phase 1 task 1.10, where the trial also collects contributor friction. The
Phase 1 extension in section 5 adds the scope lift, finite BL-4/BL-5 models and
the measured friction from writing them.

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

## 5. Phase 1 extension (2026-12-15)

`laws/spike/phase1.bend` adds nine checked laws to the Phase 0 spike:

| Check | Command | Result |
|---|---|---|
| Default checker | `bend laws/spike/phase1.bend --check-only` | **`ALL PROOFS CHECK`** |
| Proven kernel | `bend laws/spike/phase1.bend --verdict` | **`ALL PROOFS CHECK`** (Lean 4.34.0, 2026-12-15) |
| Seeded mutants | `gimbal spec strength laws/spike/phase1.bend --mutants laws/spike/phase1.mutants.json --checker "bend {file} --check-only"` | **4 of 4 killed** (100%), 0 survived, 0 unknown |

What `phase1.bend` proves:

- **BL-1 scope lift** — `Scope{prefill, decode, tools}`; `scope_and` commutes and
  is idempotent, and De Morgan holds with `scope_not`/`scope_or`. The proof
  reuses pointwise Boolean lemmas through `Equal.cong`/`Equal.trans`, so it is
  three field-by-field lifts rather than a 64-way case split.
- **BL-4 merge, finite group model** — one keyed term over the cyclic
  coefficient group `Z/3` (T0, T1, T2): `merge` commutes and associates and
  `merge(p, inverse(p)) == zero()`.
- **BL-5 tick magnitudes over Nat** — `tick_magnitude_add` is unbounded `Nat`
  addition; zero, commutativity and associativity are proved by induction, so
  magnitude accumulation has no fixed-width overflow.

Limits, stated rather than hidden: BL-4 uses a finite coefficient group, not
the full signed ℤ-lattice, and BL-5 covers magnitude laws rather than
opposite-sign cancellation or the full Control IR. The stability gate (doc 05
§9: ≥8 of 14 BL laws, a 4-week trial, more than one contributor's friction
notes) is still open.

Measured friction from this extension:

1. **Affine reuse needs an explicit reusable binding.** Reusing a `Nat` variable
   in two rewrites fails with `consumed more than once`; the working form is a
   local `+pp = p` binding. Proof defs that fill a law cannot take a return
   annotation, so helper proofs are ordinary `def`s with explicit return types
   and laws call them.
2. **Nested `match` on extracted fields is restricted.** After matching a
   `Program` and extracting `a`, a second `match a b` is refused; nested
   constructor patterns in one match (`Program{T0{}} Program{T0{}}`) work.
3. **No tactics means `Equal.cong`/`Equal.trans` chains are written by hand.**
   This is verbose but predictable; no fuel exhaustion was observed on the
   finite models or the Nat inductions.

## 6. Phase 2 extension: full signed ℤ-lattice (2026-12-15)

`laws/spike/phase2.bend` adds ten laws over signed coefficients, removing the
finite Z/3 and magnitude-only limits of phase1:

| Check | Command | Result |
|---|---|---|
| Default checker | `bend laws/spike/phase2.bend --check-only` | **`ALL PROOFS CHECK`** |
| Proven kernel | `bend laws/spike/phase2.bend --verdict` | **`ALL PROOFS CHECK`** (Lean 4.34.0, 2026-12-15) |
| Seeded mutants | `gimbal spec strength laws/spike/phase2.bend --mutants laws/spike/phase2.mutants.json --checker "bend {file} --check-only"` | **4 of 4 killed** (100%), 0 survived, 0 unknown |

What `phase2.bend` proves:

- **Signed coefficient group** — `Coeff{pos, neg}` represents the integer
  `pos - neg`; the equality used in laws is the quotient relation
  `a.pos + b.neg == b.pos + a.neg`. Componentwise `coeff_add` commutes and
  associates, `coeff_zero` is the identity, every `a` cancels with
  `coeff_negate(a)`, negation is an involution, and explicit opposite-sign
  addition `Coeff{m, 0} + Coeff{0, m}` is equivalent to zero.
- **BL-4 over the signed lattice** — `SignedProgram` lifts the coefficient
  laws to keyed merge/inverse/zero: `signed_merge` commutes and associates,
  `signed_merge_zero` holds, and `signed_merge(p, signed_invert(p))` is
  equivalent to `signed_zero_program()`.

Limits, stated rather than hidden: the representation is a pair of `Nat`s with
quotient equality, not a canonical sign-magnitude type; at the phase2 stage the
full Control IR surface had no Bend proof (phase3 adds the finite normalizer
model), and the stability gate in docs/05 §9 remains open.
The four seeded phase2 mutants are: replacing `coeff_negate` with identity,
dropping the right negative component in `coeff_add`, making `coeff_zero`
`(1, 0)`, and making `signed_invert` the identity. Bend kills all four.

## 7. Phase 3 extension: Control IR model, ordered locks and canonical serialization (2026-12-15)

`laws/spike/control-ir.bend` now has nineteen laws. The seven normalizer laws
cover equal-key `add` merging, ablation suppressing an addition, zero-add drop,
duplicate ablate/flip/clamp/rot normalization, lock filtering to the order, and
`normalize` idempotence over a two-site program. Twelve further laws extend the
finite model:

- **Arbitrary ordered lock lists** over a two-axis alphabet (`List<LockAxis>`,
  arbitrary length): first-occurrence dedupe preserves membership, the
  order-preserving filter preserves membership iff the element is in both the
  locks and the order, and normalized locks have the same membership. Seven
  stronger laws cover the list invariants: `normalize_locks` is idempotent as an
  exact list equality (`normalize_locks(normalize_locks(locks, order), order) ==
  normalize_locks(locks, order)`), and `index_order_preserved` states that when
  normalized locks contain both axes, the first-occurrence index order
  (A-before-B or B-before-A) in the output implies the same order in the input.
  Supporting laws prove `lock_nodup(normalize_locks(...)) == True`, dedupe is
  the identity on a disjoint no-duplicate accumulator
  (`control_ir_ordered_locks_dedupe_seen_identity_on_nodup`),
  `control_ir_lock_index_present`, and the index-order characterisations
  `control_ir_ordered_locks_index_lt_A_B` and
  `control_ir_ordered_locks_index_lt_B_A`. The index-order law still covers only
  the two-axis alphabet.
- **Canonical serialization / `programId`** for a normalized program shape
  with fixed JSON field order (`pack`, `metric`, `order`, `locks`, term tokens):
  a token encoding followed by a decoder proves
  `dec_prog(canonical_json(p)) == DProgOk{p}`. A `Digest` of those canonical
  tokens decodes back to the program (`decode_program_id(program_id(p)) ==
  DProgOk{p}`), giving a deterministic injectivity witness on the model.

| Check | Command | Result |
|---|---|---|
| Default checker | `bend laws/spike/control-ir.bend --check-only` | **`ALL PROOFS CHECK`** |
| Proven kernel | `bend laws/spike/control-ir.bend --verdict` | **`ALL PROOFS CHECK`** (Lean 4.34.0, 2026-12-16) |
| Seeded mutants | `gimbal spec strength laws/spike/control-ir.bend --mutants laws/spike/control-ir.mutants.json --checker "bend {file} --check-only"` | **10 of 10 killed** (100%), 0 survived, 0 unknown |
| Coverage | `gimbal spec coverage laws/spike` | 4 files, 42 laws, 75 behaviours, 100% |
| Real ledger run | `gimbal spec repair laws/spike/control-ir.bend --checker "bend {file} --check-only" --laws laws/spike --mutants laws/spike/control-ir.mutants.json --ledger /tmp/ledger.json --json` | accepted, `checker.version` `bend 2.0.40`, `mutantKillRate` 1, ledger entry appended |

What `control-ir.bend` proves:

- **Merge and commutativity** — `coeff_add` on successor-magnitude positive
  ticks commutes; `normalize_site` combines two same-key adds and the
  `control_ir_merge_commutes` law compares both input orders.
- **Ablation wins and zero drops** — `pick_add` returns zero whenever the site
  is ablated and preserves the merged coefficient otherwise;
  `control_ir_ablate_suppresses_add` and `control_ir_drops_zero_add` hold for
  every coefficient/flag.
- **Duplicate op dedupe** — ablate/flip/clamp/rot duplicate flags normalize to
  `Dup{Bool.or(a, b), False{}}`; `normalize_dup_idem` and
  `normalize_ops_idem` establish the canonical flag shape.
- **Finite Boolean locks and BL-3** — `filter_locks` keeps only locks in the
  order; `normalize_program_idem` proves
  `normalize_program(normalize_program(p)) == normalize_program(p)` over a
  program with two keyed sites, order and Boolean locks.
- **Ordered locks** — `lock_contains` membership is preserved by
  `dedupe_locks`, exact for `filter_locks_list` (in locks and in order), and
  therefore exact for `normalize_locks`; all proved over arbitrary
  `List<LockAxis>` by structural induction. Exact idempotence of
  `normalize_locks` is proved at the list level, and `index_order_preserved`
  proves first-occurrence index order is unchanged when both axes are present,
  through the `LockIndex` result and supporting nodup/index lemmas.
- **Canonical JSON/programId** — `NormProg` is encoded to a token stream in
  fixed field order and decoded back; the decoder round-trip proves canonical
  encoding injective on this model, and `Digest` decode gives the `programId`
  witness.

Limits, stated rather than hidden: the model has two representative sites and
an arbitrary-key map is represented by those two slots; coefficients are
positive successor magnitudes (the full signed ℤ-lattice is phase2.bend); the
lock alphabet has two axes; scopes, layers, schedules, arbitrary `AxisId`
strings, JSON escaping/byte-level formatting and SHA-256 compression/collision
resistance are not modelled. `Digest` wraps the canonical token list;
collision resistance of the real hash remains an external cryptographic
assumption.

The ten seeded mutants are: `coeff_add` returning the left tick, `pick_add`
ignoring ablation, `normalize_dup` keeping the duplicate slot, `filter_locks`
keeping locks not in the order, `lock_insert_new` dropping an unseen element,
`filter_locks_list` ignoring the order, `prepend_axis` dropping a decoded axis,
`finish_add_res` returning an Ablate term for an Add token, `normalize_locks`
appending a duplicate A when A is present, and `index_lt_res` returning True
whenever both indices are present. Bend kills all ten.

Friction observed in this extension: Bend does not infer an unannotated
constructor-valued `let` in a proof, so equality-chain intermediate values need
`+name : Type = ...`; reusing a matched field in both a computation and a proof
needs a `+field` binding; a `match` cannot scrutinize a computed expression or
be nested after local statements, so list predicates use small helper defs that
match a Boolean or result parameter; and `List` values passed through helper
proofs need explicit reusable quantities (`+List<Axis>`). The `--verdict` run
took under a second with Lean 4.34.0.
