# Your first steering vector

Fifteen minutes, no GPU, no model, no network. You will read a five-axis Axis
Pack, resolve its overlap, compile one steering program from the grammar, check
its `.steer.yaml`, and render it for a prompt backend.

Everything here is computed exactly over the repository's **synthetic** example
pack. Its id is `review-bot/synthetic` and its model string says no model was
run; the numbers are real arithmetic, not measurements of a language model.

## 1. Build and inspect the pack

From the repository root:

```console
$ pnpm install
$ pnpm build
$ alias gimbal="node $PWD/packages/cli/bin/gimbal.mjs"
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

An **Axis Pack** holds one calibrated direction per axis; here the five axes are
`caution`, `formal`, `hedging`, `terse` and `warm`. `axes check` measures the
pack itself: the Gram matrix's condition number κ is 25.615 and the closest pair
is only 37.3° apart, so the default policy refuses it. Two axes that close are
nearly the same knob, whatever they are named. The failure is the lesson, not a
broken example.

## 2. Resolve the overlap

Orthogonalization removes the shared component. Lock `caution` so the procedure
never modifies it, and give the order that decides who loses a component:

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

`collateral` is the cosine left with the original axis: 1.000 means untouched.
`warm` loses 59.3% of its direction because it overlapped the higher-priority
axes. That is the trade the locks and order exist to make explicit. It is a
statement about geometry, not evidence that behaviours interfere; the response
matrix would measure that.

## 3. Compile your first program

A steering program is a small exact expression. This one pushes `terse` by
0.8σ, removes the `caution` component, and applies the term in the decode scope:

```console
$ gimbal steer "+0.8σ terse ⟂ caution @decode" --pack examples/review-bot/pack.json
program     4446e9c7733d…
pack        sha256:dcbb729c6863…
order       caution -> terse
locks       (none)

term        terse +6t (0.750σ) all layers @decode

budget      0.810 of 1.500 (54%)
```

Coefficients live on a ℤ-lattice of 8 ticks per σ, so `+0.8σ` rounds to 6 ticks
(0.750σ) and programs hash and compare exactly. `⟂ caution` is not a lock: it
adds `caution` before `terse` in the orthogonalization order. The budget line
uses the pack's σ calibration and the default cap.

## 4. Read the file and check it

The same program is written as a `.steer.yaml`. Open
`examples/review-bot/review-bot.steer.yaml`:

```yaml
version: 1
backend: { kind: prompt, model: any-chat-model }
pack: dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b
metric: euclid
order: [caution, terse, formal]
locks: [caution]
terms:
  - { axis: caution, coeff: +2t, scope: decode }
  - { axis: terse, coeff: +6t, orthogonalize_against: [caution], scope: decode, layers: [12, 16] }
  - { axis: formal, coeff: -2t, scope: decode }
targets:
  readouts: { terse: 0.8, formal: 0.2 }
verify: { laws: laws/review.bend, tests: ["pnpm test"], freeze_spec: true }
```

Check it against the pack, including the norm budget:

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

`check` validates the program and its pack hash; it does not generate anything.
`--mean-norm 1` lets it compute the budget, and the result is a pass at 90% of
the cap.

## 5. Render the prompt backend

The prompt backend turns the program into text a chat model can follow:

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

That is a prompt chunk, not a model's answer: no model was called, and a term
the prompt cannot express (such as a clamp) would be listed beside it. The
[CLI reference](../cli/README.md) covers the rest of the loop: `run` records,
`run replay`, `run verify` with a test or proof checker, `matrix` and `solve`,
and `interaction`.

## 6. Open the panel

The [Cockpit guide](../cockpit/README.md) explains every control, and the
[Cockpit demo](../app/index.html) runs the same compiled core in the browser.
Move a coefficient, lock an axis, orthogonalize the pack, and export the result
as a `.steer.yaml` that `gimbal check` accepts.

## What was real

| Part | What it was |
|---|---|
| Axis vectors | Synthetic directions; not extracted from a model |
| κ, collateral, ticks, budget, program id | Exact arithmetic over the files |
| Prompt output | Rendered text; no model generated a response |
| Real activation backend | Not built; no model has been run (see the [CLI reference](../cli/README.md)) |

The project documents the mathematics, research programme and what would end
the project in the [repository](https://github.com/JoeyHammoth/gimbal); they
are not part of this published site.
