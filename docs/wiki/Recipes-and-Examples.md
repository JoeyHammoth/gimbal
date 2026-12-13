# Recipes and examples

Runnable examples against the committed synthetic pack. No model is called.
Commands assume the repository root and `pnpm build` already run.

## Inspect a pack

```bash
pnpm steer axes check examples/review-bot/pack.json
```

Reports the axes, κ, the closest pair and a policy verdict. The example fails on
purpose (κ 25.6, closest pair 37°).

## Preview an orthogonalization

```bash
pnpm steer axes ortho examples/review-bot/pack.json \
  --order caution,terse,formal --lock caution
```

Prints κ before → after and the collateral each axis loses. It is a preview: add
`--out orthogonalized.json` to write the result.

## Compile the grammar, then check the file

```bash
pnpm steer steer "+0.8σ terse !formal @prefill L12..16" \
  --pack examples/review-bot/pack.json
pnpm steer check examples/review-bot/review-bot.steer.yaml \
  --pack examples/review-bot/pack.json --mean-norm 1
```

The first prints the program id and budget; the second validates the committed
program against the same pack and prints `RESULT pass`.

## Estimate the response matrix

```bash
pnpm steer matrix examples/review-bot/observations.json
pnpm steer solve examples/review-bot/observations.json \
  --target terse=0.8,formal=0.2
```

`matrix` estimates `M`, κ, leakage and dead knobs. `solve` inverts it and says
whether the target is reachable. These are estimates from observations, not a
model run.

## Compare two programs by exact ticks

```bash
pnpm steer compare \
  examples/review-bot/review-bot.steer.yaml \
  examples/review-bot/clamped.steer.yaml
```

Every difference is one tick; nothing is rounded to σ for display. A clamp is
named as an operation on its axis, so a guardrail never appears as a zero.

## Run conformance over HTTP

In one shell:

```bash
pnpm steer serve --port 8787
```

In another:

```bash
pnpm steer conformance --url http://127.0.0.1:8787
```

The server is model-free; the report says so. `--break <id>` serves a deliberately
broken server, and `gimbal serve --break` accepts the ids listed in the
[CLI reference](https://joeyhammoth.github.io/gimbal/cli/).

## Export a program from the Cockpit

Open the [demo](https://joeyhammoth.github.io/gimbal/app/index.html), move a
coefficient, optionally add a clamp, then **Export .steer.yaml**. Validate the
download against the demo pack:

```bash
pnpm steer check ./review-bot.steer.yaml \
  --pack examples/review-bot/pack.json --mean-norm 1
```

The panel's budget and the command's `RESULT` must agree; the site check compares
them at export time.
