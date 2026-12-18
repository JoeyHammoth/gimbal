# `gimbal` command line

The CLI compiles steering programs, checks Axis Packs, estimates the response
matrix from observations, and verifies Run Records. It reads files and writes
stdout, so a CI job can branch on its exit code.

The CLI and the [Cockpit](../cockpit/README.md) read the same packs and
programs: one is a shell over files, the other a panel over the same files.

| [CLI](#commands) | Cockpit panel |
|---|---|
| Compiles and checks steering programs | Draws the same programs as live controls |
| JSON output for pipelines | Export and clipboard for one program |

> The [Cockpit](../cockpit/README.md) is the graphical projection of the same
> programs; this page covers the commands and the files they read.

**Status:** version `0.1.1`, published as `@gimbal-llm/cli` on npm. There is no
model backend and no network access in any command: the CLI computes over files
you give it. The example pack in the repository is synthetic, so its numbers are
exact but they are not measurements of a real model.

## Run it

The published package installs the `gimbal` command:
`npm install -g @gimbal-llm/cli`. From a checkout, run:

```console
$ pnpm install
$ pnpm build
$ node packages/cli/bin/gimbal.mjs help
```

`pnpm steer` is the same entry point, with arguments passed through. From a
checkout, for a shorter invocation, alias it from the repository root:

```console
$ alias gimbal="node $PWD/packages/cli/bin/gimbal.mjs"
$ gimbal version
0.1.1
```

## Two files

| File | What it is |
|---|---|
| Axis Pack (`pack.json`) | The axes, their layer, σ calibration and provenance. Hashing it gives the `pack` field a program records. |
| Steering program (`.steer.yaml`) | Terms, order, locks, metric. Its `pack` field is the pack hash it was written against. |

The CLI never edits a pack in place. `axes ortho` prints a preview and only
writes when you pass `--out`; `axes source` writes only with `--out`.

## Commands

The table is generated from `gimbal help` by
`node scripts/sync-cli-docs.mjs`; CI runs the same script with `--check`, which
fails on a stale table and on any console example below whose output differs.

<!-- commands:begin (generated from `gimbal help`; run `node scripts/sync-cli-docs.mjs`) -->
| Command | What it does | Options |
|---|---|---|
| `init [dir]` | Scaffold .steer.yaml | `[--force]` |
| `axes check <pack.json>` | Gram matrix, kappa, principal angles | `[--min-angle 20] [--max-kappa 10] [--signature pack.sig.json] [--public-key key.pem] [--json]` |
| `axes ortho <pack.json>` | Orthogonalize with locks (pure preview) | `[--order a,b] [--lock a] [--mode gs\|modified-gs\|lowdin] [--out orthogonalized.json\|.safetensors] [--json]` |
| `axes source <source.json>` | Record a source's provenance into a pack | `[--id name] [--out pack.json] [--json]` |
| `steer "<grammar>"` | Compile a steering program | `[--pack pack.json] [--prompt "text"] [--json]` |
| `matrix <observations.json>` | Estimate the response matrix M | `[--json]` |
| `solve <observations.json>` | Solve for controls that hit a target | `--target terse=0.8,formal=0.2 [--json]` |
| `check <file.steer.yaml>` | Validate a program without generating | `[--pack pack.json] [--mean-norm 1] [--max-budget-frac 1.5] [--json]` |
| `prompt <file.steer.yaml>` | Render the program for a prompt backend | `[--pack pack.json]` |
| `run show <record.json>` | Summarise a Run Record | `[--json]` |
| `run verify <record.json>` | Check a record against its program and pack | `--steer <file.steer.yaml> --pack <pack.json> [--verifier "cmd"] [--bend <file.bend> [--verdict]] [--dafny <file.dfy>] [--laws <dir>] [--ledger <file>] [--timeout 10000] [--json]` |
| `run diff <a.json> <b.json>` | Compare two Run Records and their metrics | `[--json]` |
| `run replay <record.json>` | Print the deterministic replay inputs | `--steer <file.steer.yaml> --pack <pack.json> [--prompt "text"] [--json]` |
| `spec freeze <dir>` | Write a frozen-spec lock over a spec tree | `[--out spec.lock.json]` |
| `spec check <dir>` | Refuse any change to a frozen spec tree | `--lock spec.lock.json [--json]` |
| `spec strength <file>` | Measure how many seeded mutants a checker kills | `--mutants mutants.json --checker "cmd with {file}" [--timeout 10000] [--json]` |
| `spec coverage <dir>` | Report which Bend behaviours have no law | `[--json]` |
| `spec repair <artifact>` | Check and repair an artifact within a budget | `--checker "cmd with {file}" [--repair "cmd"] [--max-attempts 3] [--laws <dir>] [--mutants <json>] [--ledger <file>] [--prompt-out <file>] [--checker-name name] [--checker-version version] [--timeout 10000] [--json]` |
| `sweep <points.json>` | Dose–response summary and Pareto front | `[--cliff 0.5] [--json]` |
| `compare <a> <b> [<c>…]` | Compare compiled programs by exact ticks | `[--json]` |
| `interaction <pack.json>` | G4 interaction map and G5 order defect | `[--runner "cmd"] [--url <gsp-server>] [--timeout 10000] [--json] [--compare <gsp-server> [--max-delta <n>]]` |
| `serve` | Run the model-free GSP reference server | `[--port 8787] [--break bug-id]` |
| `conformance --url <url>` | Run the GSP suite against an HTTP server | `[--tolerance 1e-9] [--timeout 10000] [--json]` |
| `key inspect <key.pem>` | Print a public key's type and fingerprint |  |
| `pack sign <pack>` | Sign a pack with an Ed25519 key | `--key <key.pem> [--key-id name] [--out pack.sig.json] [--sigstore bundle.json]` |
| `pack verify <pack>` | Check a pack's signature against a key | `--public-key <key.pem> [--signature pack.sig.json] [--sigstore bundle.json] [--allow-unsigned] [--json]` |
| `bench <config.yaml>` | Plan an experiment from a prereg config | `[--runs dir] [--out plan.json] [--json] [--execute (--runner "cmd" \| --url <gsp-server>) --pack pack.json --out dir] [--compare <gsp-server> [--max-delta <n>]]` |
<!-- commands:end -->

Conformance failures exit `3` from `axes check`, `solve`, `check`, `run verify`,
`run replay`, `pack verify`, `conformance`, `bench --runs` and `bench --execute`
(a cell with no acceptable record). Any command can exit `4` for a
coded `GIMBAL_E_*` error; `steer` does when the compiled program is over budget.

## A pack that fails, on purpose

The example pack locks at κ 25.6 with a closest pair of 37°, so `axes check`
reports a failure and exits 3. This is the intended behaviour, not a broken file:

```console
$ gimbal axes check examples/review-bot/pack.json
pack        review-bot/synthetic  (toy-review-2b (synthetic; no model was run) L14)
hash        sha256:dcbb729c6863…
axes        5 (5 calibrated)
kappa       25.615   closest pair 37.3°
policy      max kappa 10.0 · min angle 20°
RESULT      fail
$ echo $?
3
```

Orthogonalizing previews the collateral instead of hiding it:

```console
$ gimbal axes ortho examples/review-bot/pack.json --order caution,terse,formal --lock caution
mode        modified-gs
order       caution, terse, formal, hedging, warm
kappa       25.615 -> 1.000
min angle   37.3° -> 90.0°

axis        collateral  removed  note
caution          1.000    0.000  locked
terse            0.999    0.001  loses 0.1%
formal           0.917    0.083  loses 8.3%
hedging          0.957    0.043  loses 4.3%
warm             0.407    0.593  loses 59.3%
```

A high collateral fraction is information. `warm` loses most of itself when the
higher-priority axes are fixed; the command still exits 0 because orthogonalizing
is a preview, not a conformance check.

## Behaviour is measured separately

Geometry says axes overlap; it does not say behaviour interferes. `matrix` reads
observations and estimates that separately:

```console
$ gimbal matrix examples/review-bot/observations.json
axes        caution, terse, formal, warm

M           (readout per unit of control)
  caution        1.00     0.34     0.05    -0.00
  terse          0.20     0.72     0.18    -0.00
  formal         0.00     0.10     0.90     0.00
  warm          -0.00     0.00    -0.00     0.01

kappa       119.880
leakage     0.170 (behavioural interference)
effective   4 degrees of freedom
dead knobs  warm
```

The same estimate is a JSON report the Cockpit loads as-is. The numbers are
unrounded, which is what the panel recomputes κ, leakage and the dead knobs
from:

```console
$ gimbal matrix examples/review-bot/observations.json --json
{
  "axes": [
    "caution",
    "terse",
    "formal",
    "warm"
  ],
  "m": [
    [
      1.0000000000000004,
      0.33999999999999986,
      0.05000000000000063,
      -1.3877787807814457e-16
    ],
    [
      0.20000000000000023,
      0.7200000000000001,
      0.18000000000000035,
      -3.0357660829594124e-17
    ],
    [
      5.689893001203927e-16,
      0.09999999999999962,
      0.9000000000000007,
      0
    ],
    [
      -1.951563910473908e-18,
      7.282053872670709e-19,
      -2.168404344971009e-19,
      0.010000000000000002
    ]
  ],
  "kappa": 119.8797212553118,
  "leakage": 0.1702556135151187,
  "deadKnobs": [
    "warm"
  ],
  "unreachableTargets": [],
  "effectiveRank": 4
}
```

`solve` inverts M for a target readout and says whether the answer is reachable:

```console
$ gimbal solve examples/review-bot/observations.json --target terse=0.8,formal=0.2
axis        control   predicted   target
caution      -0.414       0.000    0.000
terse         1.204       0.800    0.800
formal        0.088       0.200    0.200
warm         -0.000      -0.000    0.000

residual    0.000
control     max 1.204 of 4.000 allowed
RESULT      reachable
```

## Comparing programs

`compare` compiles each file by the same path `check` uses and prints one column
per program of exact signed tick totals. A clamp, ablation or rotation is named
as an operation on its axis, so a guardrail is never shown as a zero coefficient:

```console
$ gimbal compare examples/review-bot/review-bot.steer.yaml examples/review-bot/clamped.steer.yaml
pack        sha256:dcbb729c6863…
programs    A fd77069141e0…  B 4b868413b99a…
axis        A             B
caution     +2t           +0t clamp(-12t..12t)
formal      -2t           +0t
terse       +6t           +6t
RESULT      differ on caution, formal
```

One tick is a difference, and nothing is rounded to σ for display. Two programs
compiled against different packs are refused with exit 4 rather than compared,
because σ has no common meaning across packs. A difference is the answer, not a
failure, so the command exits 0; `--json` returns the same comparison as data.
The table is a comparison of programs, not of model output: no model is run.

## Interaction and order

`interaction` implements G4's interaction defect and G5's order defect over a
compiled pack. It runs the exact core on a synthetic probe — one activation per
axis, scaled so a clamp at ±1σ actually fires — so it measures the estimator,
not a model. The matrix is symmetric and δ(p, 0) is zero by construction; the
command fails if either law breaks.

```console
$ gimbal interaction examples/review-bot/pack.json
axes        caution, formal, hedging, terse, warm
probe       synthetic · sum of σ-scaled axis directions (no model was run)
matrix      δ(p_i, p_j) = ||B(p_i + p_j) - B(p_i) - B(p_j) + B(0)||
             caution   formal  hedging    terse     warm
  caution      0.052    0.525    0.324    0.075    0.377
  formal       0.525    0.397    0.192    0.699    0.521
  hedging      0.324    0.192    0.682    0.075    1.007
  terse        0.075    0.699    0.075    0.514    0.103
  warm         0.377    0.521    1.007    0.103    0.083

max defect  1.007
symmetric   yes
zero        yes
order       max commutator 0.000 (same-site programs commute exactly)
note        exact core over a synthetic probe; no model was run
RESULT      pass
```

The large `hedging`/`warm` entry is the same overlap the Gram panel warns about,
made non-additive by the clamp. It is a fact about the compiled programs, not
evidence that a model behaves additively or otherwise.

`--runner "cmd"` replaces the synthetic probe. The command receives each probe
program on stdin as JSON (`{kind: "interaction", pack, position, program}`) and
writes one Run Record on stdout; its readouts are what the estimator sees. The
matrix is therefore a measurement by the runner, and the command says so. A
record naming another program or pack is refused by name. G5 is reported as not
measured in this mode: the merges are there for δ, and comparing two declared
orders is a separate measurement the command does not claim.

```text
$ gimbal interaction examples/review-bot/pack.json --runner "node runner.mjs"
probe       runner · node runner.mjs (runner-supplied readouts; gimbal ran no model)
max defect  1.007
symmetric   yes
zero        yes
order       not measured: the merges are for δ, not a comparison of declared orders
note        readouts supplied by the runner; gimbal ran no model
```

No model has supplied readouts to this command yet; a runner that does is the
next step, and its numbers would be measurements of that backend.

`--url <base>` measures the same laws against a GSP v0 server over HTTP. It
posts each probe program and each pairwise merge to `/gsp/v0/apply` with the
panel's synthetic probe activation, reads δ from the activations the server
returns, and refuses an answer that names another program, has the wrong width,
reports a clamp on an axis the pack does not have or on one the program has no
`clamp` term for, or is not finite. `gimbal serve` is the model-free reference;
a real steering server needs no runner script, only the route. The readouts are the server's,
so the output names the URL and says gimbal ran no model. `--runner` and
`--url` are alternatives, not a combination.

`--compare <base>` asks a second server the same programs and diffs the two
interaction maps entry by entry (`second − first`), naming the pair with the
largest difference. `--max-delta <n>` gates that comparison: the command exits 3
when the largest entry difference is above `n`, and `RESULT` reports the gate
together with the estimator's own symmetry and zero-on-empty laws. A difference
is a fact about two transports, not an effect; the two reference servers below
agree exactly, so every entry is zero.

Every answer also carries the clamps that fired and the budget the server used.
Those are compared per program — one entry per probe program, per merge and for
the empty program — and the command says how many agree (`reports`). A budget
difference is printed per program as a `report` line naming the field that
changed, with both values. A difference in the clamp set alone is counted on one
`clamps` line instead: the clamp sets differ from program to program, so one row
each would be a page for a single fact, and every program's pair stays in
`--json`. A budget above its own cap is marked `(over cap)`, and an `over` line
counts those programs on each server even when the two agree: an overrun is one
server's claim about itself, not a difference. These fields are reported, not
gated by `--max-delta`, which is about δ: two servers can agree on every map
entry and still report different budgets.

```console
$ gimbal interaction examples/review-bot/pack.json --url http://127.0.0.1:8787 --compare http://127.0.0.1:8788 --max-delta 0
axes        caution, formal, hedging, terse, warm
probe       server · http://127.0.0.1:8787 (activations from the server; gimbal ran no model)
matrix      δ(p_i, p_j) = ||B(p_i + p_j) - B(p_i) - B(p_j) + B(0)||
             caution   formal  hedging    terse     warm
  caution      0.052    0.525    0.324    0.075    0.377
  formal       0.525    0.397    0.192    0.699    0.521
  hedging      0.324    0.192    0.682    0.075    1.007
  terse        0.075    0.699    0.075    0.514    0.103
  warm         0.377    0.521    1.007    0.103    0.083

max defect  1.007
symmetric   yes
zero        yes
order       not measured: the merges are for δ, not a comparison of declared orders

compare     http://127.0.0.1:8788 · largest |Δ| 0.000
tolerance   --max-delta 0 · largest |Δ| 0.000000 (caution/caution) · within
delta       second server − first server per matrix entry (each entry is δ for its own pair; a difference is not an effect)
             caution   formal  hedging    terse     warm
  caution      0.000    0.000    0.000    0.000    0.000
  formal       0.000    0.000    0.000    0.000    0.000
  hedging      0.000    0.000    0.000    0.000    0.000
  terse        0.000    0.000    0.000    0.000    0.000
  warm         0.000    0.000    0.000    0.000    0.000
reports     31 of 31 programs agree on clamps and budget
over        29 of 31 programs report a budget over its cap on the first server, 29 on the second
note        activations returned by http://127.0.0.1:8787; gimbal ran no model
RESULT      pass
```

A server can agree on every readout and every budget and still report a
different guardrail: `--break silent-clamp` applies the clamp but reports none.
The maps below are identical and no tolerance is declared, so the comparison
passes; `reports` says how many programs agree, and one `clamps` line counts the
rest. Only `clamps` is named, because only the clamp set changed — printing an
equal budget beside it would invite reading the unchanged number as the
observation.

<!-- replay: gsp-server 8796 break=silent-clamp -->

```console
$ gimbal interaction examples/review-bot/pack.json --url http://127.0.0.1:8787 --compare http://127.0.0.1:8796
axes        caution, formal, hedging, terse, warm
probe       server · http://127.0.0.1:8787 (activations from the server; gimbal ran no model)
matrix      δ(p_i, p_j) = ||B(p_i + p_j) - B(p_i) - B(p_j) + B(0)||
             caution   formal  hedging    terse     warm
  caution      0.052    0.525    0.324    0.075    0.377
  formal       0.525    0.397    0.192    0.699    0.521
  hedging      0.324    0.192    0.682    0.075    1.007
  terse        0.075    0.699    0.075    0.514    0.103
  warm         0.377    0.521    1.007    0.103    0.083

max defect  1.007
symmetric   yes
zero        yes
order       not measured: the merges are for δ, not a comparison of declared orders

compare     http://127.0.0.1:8796 · largest |Δ| 0.000
delta       second server − first server per matrix entry (each entry is δ for its own pair; a difference is not an effect)
             caution   formal  hedging    terse     warm
  caution      0.000    0.000    0.000    0.000    0.000
  formal       0.000    0.000    0.000    0.000    0.000
  hedging      0.000    0.000    0.000    0.000    0.000
  terse        0.000    0.000    0.000    0.000    0.000
  warm         0.000    0.000    0.000    0.000    0.000
reports     1 of 31 programs agree on clamps and budget
clamps      30 of 31 programs report a different clamp set and the same budget
over        29 of 31 programs report a budget over its cap on the first server, 29 on the second
note        activations returned by http://127.0.0.1:8787; gimbal ran no model
RESULT      pass
```

The empty program is the one that agrees: it installs no clamp, so the second
server has nothing to drop. `--json` carries the same per-program difference,
with `overBudget` beside each server's `budgetUsed` and `budgetCap`.

## A model-free GSP reference server

`gimbal serve` starts an HTTP server that answers the GSP v0 conformance
protocol from the exact core: `GET /gsp/v0/health` and `POST /gsp/v0/apply`, the
latter taking the program, pack, activation and position as JSON. It is a
transport, not a model backend; its health document says no model is run.

```text
$ gimbal serve --port 8787
serving     reference on http://127.0.0.1:8787
protocol    gsp/0
model       none (deterministic core; no model is run)
routes      GET /gsp/v0/health · POST /gsp/v0/apply
```

The block above is not replayed by the docs check, because the command does not
exit; `pnpm conformance` replays the same server over HTTP on an ephemeral port
instead.

In another shell, `gimbal conformance --url http://127.0.0.1:8787` runs the same
nine laws the in-process suite runs, over the wire, and exits 3 if any fails.
The docs check starts the server for this page, so the transcript is replayed:

```console
$ gimbal conformance --url http://127.0.0.1:8787
server      http://127.0.0.1:8787
protocol    gsp/0 · gsp/0 · none (deterministic core; no model is run)
tolerance   1e-9
checks      9 of 9 passed
RESULT      pass
note        the suite checks the wire and the laws; it runs no model
```

The same server is what `interaction --url` measures. The docs check starts
`gimbal serve` for this page, so the transcript below is replayed rather than
pasted:

<!-- replay: gsp-server 8787 -->

```console
$ gimbal interaction examples/review-bot/pack.json --url http://127.0.0.1:8787
axes        caution, formal, hedging, terse, warm
probe       server · http://127.0.0.1:8787 (activations from the server; gimbal ran no model)
matrix      δ(p_i, p_j) = ||B(p_i + p_j) - B(p_i) - B(p_j) + B(0)||
             caution   formal  hedging    terse     warm
  caution      0.052    0.525    0.324    0.075    0.377
  formal       0.525    0.397    0.192    0.699    0.521
  hedging      0.324    0.192    0.682    0.075    1.007
  terse        0.075    0.699    0.075    0.514    0.103
  warm         0.377    0.521    1.007    0.103    0.083

max defect  1.007
symmetric   yes
zero        yes
order       not measured: the merges are for δ, not a comparison of declared orders
note        activations returned by http://127.0.0.1:8787; gimbal ran no model
RESULT      pass
```
`--tolerance <n>` declares the numeric slack (default `1e-9`) and the report
prints it, so a pass never hides its tolerance. A real backend that rounds
activations — bf16, or a serialization round-trip — fails the exact default and
can pass at a stated tolerance; `gimbal serve --break quantized-activation` is
the deliberately rounded server CI checks both ways. `gimbal serve --break
stale-program-id` serves one of the other broken servers instead; CI uses that
pair to prove the HTTP path still catches a bug by name. The suite is not
evidence about a hosted backend, which has not run it.

`--json` returns the report as data: `server`, `tolerance`, `checks` (each with
`id`, `ok` and `detail`), `ok`, `failed` (the ids that did not pass) and
`health` (the `/gsp/v0/health` document, or `null` when that route could not be
read). The nine check ids are `program-id`, `empty-is-identity`,
`add-moves-by-sigma`, `scope-selects-positions`, `clamp-bounds-and-reports`,
`budget-matches-core`, `merge-is-sequential`, `ablation-is-idempotent` and
`deterministic`, so a failure names a law rather than only a count.

Fourteen deliberately broken servers stand behind the suite, each changing one
guarantee; `gimbal serve --break <id>` serves one. A test compares this table
with the ids the CLI accepts, so a server cannot be added or renamed without the
page changing:

| `--break` | The guarantee it breaks |
|---|---|
| `stale-program-id` | names an empty program |
| `half-budget` | halves the norm it used |
| `inflated-cap` | doubles the cap it claims |
| `double-budget` | doubles the norm it used |
| `silent-clamp` | applies the clamp and reports none |
| `drops-last-term` | applies every term but the last |
| `ignores-scope` | applies every term at every position |
| `quantized-activation` | rounds every activation to 1/1024 |
| `short-activation` | returns the first three components |
| `unknown-clamp` | names a clamp outside the pack |
| `phantom-clamp` | names a clamp the program never installed |
| `jitter` | adds a 1e-6 offset with alternating sign |
| `half-ablation` | removes half the projection and calls it ablated |
| `bias-axis` | adds a constant push on another axis |

## Grammar

Terms are separated by whitespace. There is no comma separator: commas between
terms are read as part of the axis name, which is reported as an error.

| Form | Meaning |
|---|---|
| `+0.8σ terse` | Add 0.75σ of `terse` (coeff is stored in 1/8σ ticks, so it rounds to 6t). |
| `!formal` | Ablate `formal` on the selected layers. |
| `flip(terse)` | Reverse the sign of the axis direction. |
| `clamp(terse, 0, 1)` | Clamp the axis contribution to a range. |
| `rot(terse, formal, 30°)` | Rotate between two axes. |
| `@prefill` | Scope: prefill only (`@decode` for decode only). |
| `L12..16` | Layer range; a single `L14` or `all layers` also parse. |

Scope and layer tokens modify the term they follow, so `!formal @prefill L12..16`
scopes the ablation, not the term written before it.

```console
$ gimbal steer "+0.8σ terse !formal @prefill L12..16" --pack examples/review-bot/pack.json
program     f8d253fadef6…
pack        sha256:dcbb729c6863…
order       terse -> formal
locks       (none)

term        !formal L12..16 @prefill
term        terse +6t (0.750σ) all layers

budget      0.810 of 1.500 (54%)
```

`prompt` renders the same program as the text a prompt backend receives:

```console
$ gimbal prompt examples/review-bot/review-bot.steer.yaml --pack examples/review-bot/pack.json
[[gimbal controls
pack: toy-review-2b (synthetic; no model was run) L14
units: sigma
- caution: +0.25, slight (scope: decode)
- formal: -0.25, slightly reduced (scope: decode)
- terse: +0.75, moderate (scope: decode)
]]
```

`steer --prompt "…"` appends that block to its compiled summary. A term a prompt
cannot carry is named rather than silently dropped, by `steer --prompt` and by
`prompt` alike:

```console
$ gimbal steer "clamp(caution, -1.5, 1.5) +0.75σ terse" --pack examples/review-bot/pack.json --prompt "Review this diff for race conditions."
program     4b868413b99a…
pack        sha256:dcbb729c6863…
order       caution -> terse
locks       (none)

term        terse +6t (0.750σ) all layers
term        clamp(caution, -12t, 12t) all layers

budget      0.810 of 1.500 (54%)

[[gimbal controls
pack: toy-review-2b (synthetic; no model was run) L14
units: sigma
- terse: +0.75, moderate
- caution: stay between -1.5 and 1.5
]]

--- prompt ---
Review this diff for race conditions.
not expressible as text: clamp(caution)
```

A program in a file checks the same way, and reports the budget against the pack
hash it names:

```console
$ gimbal check examples/review-bot/review-bot.steer.yaml --pack examples/review-bot/pack.json --mean-norm 1
file        examples/review-bot/review-bot.steer.yaml
program     fd77069141e0…
terms       3
metric      euclid
order       caution -> terse -> formal
locks       caution
budget      1.343 of 1.500 (90%)
RESULT      pass
```

## A guardrail in a file

A `clamp` is written to the file with its bounds in σ, and the Cockpit's
**Export** writes that same term. `examples/review-bot/clamped.steer.yaml` is
committed in that shape — one push and one guardrail — so the commands below run
on a real exported file rather than on a quoted one:

```console
$ cat examples/review-bot/clamped.steer.yaml
# clamped.steer.yaml — one push and one guardrail, as the Cockpit exports it
version: 1
backend: { kind: prompt }
pack: dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b
metric: euclid
order: [caution, terse]
locks: []
terms:
  - { op: add, axis: terse, coeff: +6t }
  - { op: clamp, axis: caution, lo: -1.5, hi: 1.5 }
```

That file is the program the grammar example above compiled: `steer` printed
`4b868413b99a…` and `check` reads the same id from the file. The budget is the
0.75σ push only — 0.81 is 0.75 × `terse`'s σ of 1.08 — because a clamp bounds
the axis instead of pushing it:

```console
$ gimbal check examples/review-bot/clamped.steer.yaml --pack examples/review-bot/pack.json --mean-norm 1
file        examples/review-bot/clamped.steer.yaml
program     4b868413b99a…
terms       2
metric      euclid
order       caution -> terse
locks       (none)
budget      0.810 of 1.500 (54%)
RESULT      pass
```

`prompt` states the band in words and names the term it cannot carry as text, so
the rendered prompt is not mistaken for the whole program:

```console
$ gimbal prompt examples/review-bot/clamped.steer.yaml --pack examples/review-bot/pack.json
[[gimbal controls
pack: toy-review-2b (synthetic; no model was run) L14
units: sigma
- terse: +0.75, moderate
- caution: stay between -1.5 and 1.5
]]

not expressible as text: clamp(caution)
```

## Packs in either container

`axes check`, `axes ortho`, `steer`, `check`, `prompt` and `run` read a pack by
its bytes, so `pack.json` and `pack.safetensors` are interchangeable. `axes ortho
--out pack.safetensors` writes the binary container; any other extension writes
JSON. Both carry the same content address, which is what the program and the Run
Record cite.

## Running a verifier

`run verify` can also run a command against the recorded output. The command
gets the output on stdin; exit `0` is `pass`, any other exit is `fail`, and a
timeout or a command that cannot start is `unknown` — the check did not answer,
so it is not called a failure:

```console
$ gimbal run verify examples/review-bot/run.synthetic.json --steer examples/review-bot/review-bot.steer.yaml --pack examples/review-bot/pack.json --verifier "node examples/review-bot/verify-output.mjs" --timeout 5000
program     ok  fd77069141e0…
pack        ok  sha256:dcbb729c6863…
program→pack ok  dcbb729c6863…
verifier    command:pass  exit 0
```

The example command is the reader's; nothing in the repository runs a model or
ships a verifier for one. `--json` adds a `verifiers` list when a command was
run.

Two proof-checker adapters sit behind the same seam. `--bend <file.bend>` runs
`bend <file.bend> --check-only`; add `--verdict` to recheck with the
Lean-proved kernel, which needs Lean 4.34 on `PATH`. `--dafny <file.dfy>` runs
`dafny verify <file.dfy>`. Each checker is spawned without a shell with its file
as the argument, under the same `--timeout`: exit `0` is `pass`, another exit
is `fail`, and a missing executable, missing file or timeout is `unknown`. The
evidence names the mode (`--check-only`, `--verdict` or `verify`). The flags can
be combined with each other and with `--verifier`; any `fail` makes the command
exit `3`, while `unknown` is reported and is neither a pass nor a failure.

```bash
gimbal run verify examples/review-bot/run.synthetic.json \
  --steer examples/review-bot/review-bot.steer.yaml \
  --pack examples/review-bot/pack.json \
  --bend laws/spike/phase0.bend --verdict --timeout 120000
```

Adding `--laws <dir> --ledger <file>` appends a `gimbal-evidence-1` record to
the ledger only when the Run Record checks and at least one selected verifier
passes every report. The record carries the artifact hash, laws-tree hash,
program id, pack hash, checker id/name/version/mode (and `fuel: null` where the
checker reports no fuel), attempts and `mutantKillRate: null` when no mutant run
was requested. `--ledger` requires `--laws` and at least one verifier; a `fail`
or `unknown` leaves an existing ledger untouched. The `--json` report includes
`checker` metadata on each verifier and, when requested, `ledger.written`.

## Frozen specs, spec strength and law coverage

`spec freeze <dir> [--out spec.lock.json]` writes a `gimbal-spec-lock-1` snapshot
whose files are sorted and SHA-256 hashed. `spec check <dir> --lock
spec.lock.json` exits 3 on any changed, added or removed file; `--json` carries
the changed/added/removed paths. `spec strength <file> --mutants mutants.json
--checker "cmd with {file}"` applies each seeded find/replace mutant to the
source, passes the mutated file to the checker (or its stdin when the command
has no `{file}` placeholder) under `--timeout`, and reports `killed` (`fail`),
`survived` (`pass`), `unknown` (timeout, throw, missing pattern or unchanged
source) and the kill rate. Unknown is never counted as a kill. The committed
`laws/spike/phase1.mutants.json` and `laws/spike/phase2.mutants.json` each
have four mutants of the Bend spike, and `laws/spike/control-ir.mutants.json`
has ten; Bend's checker kills all eighteen.

```bash
gimbal spec freeze laws/spike --out /tmp/spike.lock.json
gimbal spec check laws/spike --lock /tmp/spike.lock.json
gimbal spec strength laws/spike/phase1.bend \
  --mutants laws/spike/phase1.mutants.json \
  --checker "bend {file} --check-only" --timeout 120000
```

`spec coverage <dir> [--json]` is the static law-coverage view from docs/05
§6.3: it parses Bend `law` statements and non-proof `def` signatures, follows
calls from a law-named behaviour to the defs it uses, and reports the laws,
proof defs, behaviours, covered count, coverage rate and any uncovered
`file:name` gaps. It exits 0 even when gaps remain; the JSON `ok` field says
whether any do. Signature coverage is not proof strength — that is `spec
strength` — and the meter alone is a local report; `spec repair --mutants ...`
can record its kill rate in an evidence-ledger entry for an accepted artifact.

`spec repair <artifact> --checker "cmd with {file}" [--repair "cmd"]
[--max-attempts 3] [--laws <dir>] [--mutants <json>] [--ledger <file>]
[--prompt-out <file>] [--checker-name name] [--checker-version version]` runs a
bounded check → prompt → repair loop. A checker exit `0` accepts the candidate;
exit non-zero is `fail` and builds a `gimbal-repair-prompt-1` prompt carrying
the artifact hash, optional laws hash, remaining attempt count and non-pass
diagnostics. The repair command receives that prompt text on stdin and its
full stdout becomes the next candidate. `unknown` (timeout, crash, missing
checker) stops immediately without calling the repair command and is never
accepted or ledgered. `--prompt-out` writes the last generated prompt JSON
even when `--repair` is omitted. An accepted candidate with `--ledger` (which
requires `--laws`) appends a `gimbal-evidence-1` record with checker
metadata, attempts and the optional mutant-kill rate; if `--mutants` is given,
the field is `null` rather than a guessed value when no accepted candidate was
measured. The exit code is `0` for accepted or `unknown`, `3` for a failed
budget; `RESULT` prints `pass`, `failed` or `unknown` accordingly.

```bash
gimbal spec repair laws/spike/phase2.bend \
  --checker "bend {file} --check-only" \
  --laws laws/spike --max-attempts 3 --prompt-out /tmp/repair.prompt.json
```

```console
$ gimbal spec coverage laws/spike
spec        laws/spike
files       4
laws        42
proofs      127
behaviours  75
covered     75
coverage    100%
RESULT      pass
```

## Signing a pack

`pack sign <pack> --key <private-key.pem>` writes a detached
`<pack>.sig.json` in `gimbal-signature-1`. The signed statement is canonical
JSON — `{format, algorithm, packHash, packId}` — so the signature binds both the
content address and the pack id, and cannot be moved to another pack that
happens to share vectors. The bundle records the signer's key id and the
SHA-256 fingerprint of the key's SPKI DER, but not the key itself.

`pack verify <pack> --public-key <public-key.pem>` checks the binding, the
fingerprint and the Ed25519 signature. A bundle for another pack, a different
key, a truncated or invalid signature fails with exit 3, and so does an unsigned
pack unless `--allow-unsigned` is passed. The synthetic example pack is unsigned,
and `pack verify` says that instead of inventing trust. `--json` reports `state`,
`keyMatches`, `signatureValid` and the problems.

### The published release key

`keys/gimbal-release.pub.pem` is the public half of the 0.x release key, and
`keys/README.md` publishes its fingerprint. `key inspect` reads a key back so a
reader can compare rather than trust a copied string:

```console
$ gimbal key inspect keys/gimbal-release.pub.pem
type        ed25519
fingerprint sha256:c7253bdcc66f11ad08fafa0a1e8177966a23494a1b93dc38cfc6807f5072eece
```

The private half is not in this repository, and **no pack here is signed with
it**. A published key is a way to compare a signature, not evidence that an
artifact was signed.

### A Sigstore-shaped bundle

`pack sign --sigstore <bundle.json>` writes the same statement in Sigstore's
bundle envelope: the media type
`application/vnd.dev.sigstore.bundle+json;version=0.3`, a `SHA2_256` digest, a
standard-base64 Ed25519 signature, and a public-key *hint* rather than the key.
`pack verify --sigstore <bundle.json> --public-key <key.pem>` checks the digest
against this pack's statement, the hint against the supplied key's fingerprint,
and the signature. It exits 3 for another pack, another key or a damaged
signature, and 2 without a key, because a hint is not a key.

`cosign` has not been run against a bundle. The shape is written and verified by
this CLI; cross-tool compatibility is unverified until someone records the
output of a real `cosign verify-blob`.

`gimbal axes check <pack> --signature <bundle.json>` reports the same envelope
beside the Gram report, and adding `--public-key` also checks the fingerprint and
the signature. Without a key the line reads `binding ok · not verified`, and a
supplied bundle that does not bind or verify exits 3. With no `--signature` the
command does not look at signatures at all, so its result is about geometry
alone; it never calls an unsigned pack verified.

## Planning and running a bench

`bench <config.yaml>` reads the pre-registration shape: `id`, `seed_set`,
`models`, `backend`, `axes_pack`, `conditions`, `grid`, `metrics` and an
optional `out`. It validates the pack address (64 hex; a `sha256:` prefix is
accepted), then builds one content-addressed cell per model × condition × seed ×
coefficient × layer and prints the count. Planning calls no model.

`--runs <dir>` reads Run Records from a directory and exits 3 until every cell
has exactly one record. Matching is by the `bench` and `cell` params, so a record
from another experiment is reported as unrelated rather than counted; a missing
cell stays missing, and a duplicated cell fails. `--out` writes the plan for
provenance. The committed `research/bench/smoke.yaml` is the plan CI checks, and
a raw-units condition is labelled as uncalibrated.

`--execute --runner "cmd" --pack <pack.json> --out <dir>` runs every cell
through a command: the cell, the compiled program and the pack go to its stdin
as JSON, and it must write one Run Record to stdout. The CLI parses the record,
requires its `programId` and `packHash` to be the cell's program and pack, and
requires its `params` to name this bench and this cell; anything else is a
failure for that cell, not a record. It writes `<cellId>.json` and a
`plan.json` into the directory, then applies the same coverage check. A
raw-units cell is refused rather than given an invented σ coefficient, so a
config with a raw condition can execute only its sigma cells.

The shipped runner, `examples/review-bot/bench-runner.mjs`, is a **reference**
backend: it applies the compiled program to a synthetic activation with the same
core the conformance suite uses, and every record it writes says no model was
run. A real bench needs a runner that talks to a model; the seam is the same.

`--execute --url <gsp-server>` runs the same grid over the GSP transport instead:
each cell's program is applied by the server to the zero activation, and the
answer is written to `gsp-readouts.json` as one readout per axis, with the
clamps and budget the server reported. The report names its axes, carries
`planned`, `answered` and `complete`, and adds one `summary` row per axis (min,
max and mean across the cells that answered). A cell the server refuses, answers for a program other than the cell's, or
answers with an activation of the wrong width, fails by name rather than being
projected onto the pack's axes; a grid that is not fully answered is
`complete: false` and exits 3 — a missing cell is never read as a
finished run. These are **readouts, not Run Records**: a GSP response carries no
generation, model revision or timings, so nothing here is offered as an
auditable run and no model is run. The zero activation makes each answer the
program's steering vector, a transport check over the whole grid rather than a
behavioural measurement; the summary's range spans different programs, so it
describes the transport, not an effect.

Terminal output carries each cell's readouts as well as that range: one row per
cell and one column per axis, in the pack's order. The range is a summary a
reader should be able to re-check against the values, so the values are printed
rather than only the summary.

A server that returns an activation of the wrong width, or reports a clamp on an
axis the pack does not have, is refused before anything is read from it. The
activation is not padded or truncated, and an unknown name does not enter the
report as if it were an axis the cell clamped. `--break short-activation` is
that transport: it returns the first three components, so both cells fail by
name and nothing is read from a partial answer:

<!-- replay: gsp-server 8791 break=short-activation -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8791 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-short
wrote       /tmp/gimbal-bench-gsp-short/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    0 of 2 cells
problem     sigma_gs/seed 7/-1σ/L14: server returned 3 activations, not 8
problem     sigma_gs/seed 7/1σ/L14: server returned 3 activations, not 8
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    0 of 2 cells answered
$ echo $?
3
```

`--compare <gsp-server>` sends the same program and probe to a second server and
reports two things: the signed difference per cell (second server − first) and,
per axis, the largest absolute difference and the mean signed difference across
the cells both answered. Both are labelled as spanning different programs, so a
difference describes how two transports disagree, not a behavioural effect. A
difference is **reported, not failed** unless a tolerance is declared: two
servers that disagree still exit 0 by default, because the disagreement is the
measurement. A cell the second server does not answer, or answers for another
program, is a failure: it leaves `complete: false` and exits 3, so a comparison
that only half ran cannot read as agreement. `--max-delta <n>` turns the report
into a gate: the comparison exits 3 when any axis's largest absolute difference
is above `n`, while `complete` still says whether every cell answered. It needs
`--compare`, and the tolerance line prints the largest difference at six
decimals, so a gate at `0` can fail on a difference the three-decimal delta
table rounds to zero.

The second server's answer is more than its activation. Each cell also reports
the clamps that fired and the budget it used, so the comparison says how many
cells agree on those (`reports`) and prints each disagreement as the field that
changed — `clamps`, `budget`, or both — with each server's value. A budget above
its own cap is marked `(over cap)`, and an `over` line counts those cells on each
server; it is printed even when the two agree, because the overrun is one
server's claim about itself. These fields are reported, not gated by
`--max-delta`, which is about readouts: a transport can agree on the numbers and
still report a different budget.

A clamp report is checked against the program, not only the pack. A bench cell's
program is a push with no clamp term, so any axis a server calls clamped is a
guardrail the cell never installed; `--break phantom-clamp` is that server in
`gimbal serve`. The pack check is narrower and separate: `--break unknown-clamp`
appends `god-mode` to every report, and the comparison refuses each cell by name
instead of letting the name into the readout file:

<!-- replay: gsp-server 8792 break=unknown-clamp -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8787 --compare http://127.0.0.1:8792 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-clamp
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8787
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8787
wrote       /tmp/gimbal-bench-gsp-clamp/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
problem     sigma_gs/seed 7/-1σ/L14: compare server http://127.0.0.1:8792 reported a clamp on "god-mode", which is not in the pack
problem     sigma_gs/seed 7/1σ/L14: compare server http://127.0.0.1:8792 reported a clamp on "god-mode", which is not in the pack
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061

compare     http://127.0.0.1:8792 · 0 of 2 cells matched · largest |Δ| 0.000
$ echo $?
3
```

The same rule holds for a name the pack does know: `--break phantom-clamp`
appends `terse` to every report, and a cell's program has no `clamp` term on
`terse`, so the comparison refuses the cell for a guardrail the program never
installed. The transcript is replayed against that server:

<!-- replay: gsp-server 8793 break=phantom-clamp -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8787 --compare http://127.0.0.1:8793 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-phantom
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8787
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8787
wrote       /tmp/gimbal-bench-gsp-phantom/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
problem     sigma_gs/seed 7/-1σ/L14: compare server http://127.0.0.1:8793 reported a clamp on "terse", but the program has no clamp term on it
problem     sigma_gs/seed 7/1σ/L14: compare server http://127.0.0.1:8793 reported a clamp on "terse", but the program has no clamp term on it
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061

compare     http://127.0.0.1:8793 · 0 of 2 cells matched · largest |Δ| 0.000
$ echo $?
3
```

Two budget mutations fail differently, and the `over` line tells them apart.
`--break inflated-cap` claims a cap twice the configured one while spending the
same norm, so its 1.080 sits under a 3.000 cap; `--break double-budget` reports
twice the norm it used, so 2.160 lands above the real 1.500 cap. Compared
against each other the readouts still agree exactly and nothing is gated, but
the `budget` field is named with both values and the `over` line counts only
the server that claimed the overspend:

<!-- replay: gsp-server 8794 break=inflated-cap -->
<!-- replay: gsp-server 8795 break=double-budget -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8794 --compare http://127.0.0.1:8795 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-over
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8794
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8794
wrote       /tmp/gimbal-bench-gsp-over/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061

compare     http://127.0.0.1:8795 · 2 of 2 cells matched · largest |Δ| 0.000
delta       second server − first server per cell (each row is its own program; a difference is not an effect)
cell                     caution  formal  hedging  terse   warm
sigma_gs/seed 7/-1σ/L14    0.000   0.000    0.000  0.000  0.000
sigma_gs/seed 7/1σ/L14     0.000   0.000    0.000  0.000  0.000
reports     0 of 2 cells agree on clamps and budget
over        0 of 2 cells report a budget over its cap on the first server, 2 on the second
report      sigma_gs/seed 7/-1σ/L14: budget first 1.080/3.000 · second 2.160/1.500 (over cap)
report      sigma_gs/seed 7/1σ/L14: budget first 1.080/3.000 · second 2.160/1.500 (over cap)
```

Both mutations leave every readout untouched, so the command exits 0: an
overrun is a claim to report, not a failure that stops the grid. The report this
comparison wrote is committed at `examples/review-bot/gsp-over-cap.json`, and a
test reads it back: every `cells[*].overBudget` is `false` at 1.080 of 3.000,
while every `compare.cells[*].overBudget` is `true` at 2.160 of 1.500.

The transcript below is replayed by the docs check against the reference server
this page starts, so the grid is executed rather than pasted:

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8787 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-docs
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8787
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8787
wrote       /tmp/gimbal-bench-gsp-docs/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061
```

`terse` spans ±1.08 because it is the axis the grid pushes: the remaining axes
only pick up the pack's own overlap with it, and their range is the same overlap
seen from the other side. CI runs this grid over HTTP in
`scripts/check-bench.mjs`, so a cell that stops answering fails the build.

The same grid against two servers shows what `--compare` adds. Here both are the
reference server, so the difference must be exactly zero; a page below shows the
number rather than claiming the transports agree:

<!-- replay: gsp-server 8788 -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8787 --compare http://127.0.0.1:8788 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-compare
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8787
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8787
wrote       /tmp/gimbal-bench-gsp-compare/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061

compare     http://127.0.0.1:8788 · 2 of 2 cells matched · largest |Δ| 0.000
delta       second server − first server per cell (each row is its own program; a difference is not an effect)
cell                     caution  formal  hedging  terse   warm
sigma_gs/seed 7/-1σ/L14    0.000   0.000    0.000  0.000  0.000
sigma_gs/seed 7/1σ/L14     0.000   0.000    0.000  0.000  0.000
reports     2 of 2 cells agree on clamps and budget
```

The server below is deliberately broken: `--break quantized-activation` rounds
every activation component to 1/1024, the same bug `conformance --tolerance`
checks both ways. Comparing it with the reference server at `--max-delta 0`
fails on a difference the delta table prints as `0.000`, so the gate is reading
the values rather than the formatted text:

<!-- replay: gsp-server 8789 break=quantized-activation -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8787 --compare http://127.0.0.1:8789 --max-delta 0 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-rounded
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8787
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8787
wrote       /tmp/gimbal-bench-gsp-rounded/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061

compare     http://127.0.0.1:8789 · 2 of 2 cells matched · largest |Δ| 0.000
tolerance   --max-delta 0 · largest |Δ| 0.000323 (formal) · outside
delta       second server − first server per cell (each row is its own program; a difference is not an effect)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.000  -0.000   -0.000   0.000  -0.000
sigma_gs/seed 7/1σ/L14     0.000   0.000    0.000  -0.000   0.000
reports     2 of 2 cells agree on clamps and budget
RESULT      fail
$ echo $?
3
```

A comparison can also fail on the second server's name for a program rather than
on its numbers. `--break stale-program-id` answers with the id of an empty
program; the first server answers every cell, so the readout table is complete,
but no cell matches the second server and the command exits 3:

<!-- replay: gsp-server 8790 break=stale-program-id -->

```console
$ gimbal bench research/bench/gsp.yaml --execute --url http://127.0.0.1:8787 --compare http://127.0.0.1:8790 --pack examples/review-bot/pack.json --out /tmp/gimbal-bench-gsp-mismatch
cell        sigma_gs/seed 7/-1σ/L14 → readouts from http://127.0.0.1:8787
cell        sigma_gs/seed 7/1σ/L14 → readouts from http://127.0.0.1:8787
wrote       /tmp/gimbal-bench-gsp-mismatch/gsp-readouts.json
bench       gsp-001
backend     prompt
pack        sha256:dcbb729c6863…
cells       2 (1 models × 1 conditions × 1 seeds × 2 coefficients × 1 layers)
metrics     fluency
note        plan only; no model was run

executed    2 of 2 cells
problem     sigma_gs/seed 7/-1σ/L14: compare server http://127.0.0.1:8790 answered for program a452933281c9…, not a1be8e967b56…
problem     sigma_gs/seed 7/1σ/L14: compare server http://127.0.0.1:8790 answered for program a452933281c9…, not 8f1034922405…
note        the server returned readouts for each program; these are not Run Records, and no model was run

readouts    2 of 2 cells answered
axis         min       max      mean   (across the answered cells; each is its own program)
caution       -0.038     0.038     0.000
formal        -0.364     0.364     0.000
hedging       -0.036     0.036     0.000
terse         -1.080     1.080     0.000
warm          -0.061     0.061     0.000

readouts    per cell (each row is its own program, each column is one axis)
cell                     caution  formal  hedging   terse    warm
sigma_gs/seed 7/-1σ/L14   -0.038  -0.364   -0.036  -1.080  -0.061
sigma_gs/seed 7/1σ/L14     0.038   0.364    0.036   1.080   0.061

compare     http://127.0.0.1:8790 · 0 of 2 cells matched · largest |Δ| 0.000
$ echo $?
3
```

CI runs the same comparison between two reference servers in
`scripts/check-bench.mjs`: every delta must be exactly zero, so a compare that
never reads the second answer fails rather than passing as agreement. It also
compares the reference server with the rounded one at `--max-delta 0`, which
must exit 3 on a difference below the printed precision; a gate that read the
table text instead of the values would pass there.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The command did what was asked. |
| 2 | Usage error: bad flag, missing file, unknown command. |
| 3 | Conformance failure: the pack, budget or record did not pass. |
| 4 | A coded `GIMBAL_E_*` error, e.g. an axis the pack does not have. |

Errors go to stderr with a hint where one exists:

```console
$ gimbal steer "+0.8σ terse," --pack examples/review-bot/pack.json
gimbal: GIMBAL_E_PACK: unknown axis "terse,"
        this pack has: caution, formal, hedging, terse, warm
$ echo $?
4
```

## JSON output

`axes check`, `axes ortho`, `axes source`, `steer`, `matrix`, `solve`, `check`,
`run show`, `run verify`, `run diff`, `run replay`, `sweep`, `compare`, `pack
verify` and `bench` accept `--json`.
The exit code is unchanged: a failing check still exits 3, so a pipeline can use
the JSON for the report and the status for the gate.

## What is not here

- **No model is run.** `steer`, `prompt` and `check` compile and render; nothing
  contacts a backend.
- **No pack is built.** Packs come from `gimbal_lab` in `python/` (see the
  repository). The published example is synthetic and says so in its `model`
  field.
- **`run replay` prints inputs; it does not regenerate a response.** It verifies
  that the recorded program, pack, prompt and seed are the ones supplied.
- **No private signing key.** A public release key and a fingerprint are
  published, and signing works, but the private half is not here and no pack in
  the repository is signed with it. `cosign` compatibility is unverified.
- **No model runs a bench.** `--execute --runner` runs a runner command and
  checks its records; the shipped runner is synthetic. `--execute --url` writes
  the server's readouts, not Run Records. A real bench needs a backend and a real
  pack, and a raw-units condition is refused rather than guessed at.
- **No `run record` command exists.** Records are produced by the evaluation
  harness, not the CLI.

The Cockpit is the graphical projection of the same programs; see the
[Cockpit documentation](../cockpit/README.md).
