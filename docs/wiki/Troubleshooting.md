# Troubleshooting

The [docs site](https://joeyhammoth.github.io/gimbal/cli/) is canonical. These are
the failures people hit first.

## `gimbal: command not found`

Install the published CLI with `npm install -g @gimbal-llm/cli`, or run the
checkout entry point:

```bash
pnpm steer help
```

or alias it once per shell:

```bash
alias gimbal="node $PWD/packages/cli/bin/gimbal.mjs"
```

## Tests fail after a clean checkout

`pnpm check` runs typechecks and tests but does **not** build. Tests run against
compiled output, so run both, in this order:

```bash
pnpm build
pnpm check
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | The command ran and its result is the answer, including a reported difference. |
| `2` | Usage error: a missing argument or flag. |
| `3` | A conformance-style check failed, a signature did not verify, or a record has no acceptable answer. |
| `4` | A coded `GIMBAL_E_*` error (a bad pack or parse failure, an over-budget program, a refused comparison). |

Exit `3` is a result, not a crash. Paste the whole output, including the `RESULT`
line and the code; a coded error is information.

## `axes check` says `fail`

That is a conformance verdict on the pack. Read the κ and the closest pair; the
policy line prints the thresholds. `--min-angle` and `--max-kappa` change the
policy for that run, not the geometry. `axes ortho` previews the repair and shows
the collateral each axis loses.

## `steer` exits 4 with `GIMBAL_E_BUDGET`

The compiled program is over the pack's norm budget. Shorten the coefficients,
remove a term, or raise the budget for that invocation (`check` takes
`--max-budget-frac`). An over-budget program is refused rather than quietly
applied.

## The docs replay fails

`node scripts/sync-cli-docs.mjs --check` regenerates the command table and replays
every console block on the product pages. It needs ports 8787–8796 free, because
it starts the reference and deliberately broken GSP servers. Stop anything using
those ports and rerun. `pnpm build && pnpm site` must run first.

## The site check cannot find Chrome

`node scripts/check-site.mjs` drives a real Chromium browser over the DevTools
protocol. Install Chrome/Chromium, or set `CHROME_PATH` to its binary. It also
needs `pnpm build && pnpm site` first.

## Where to report it

- A reproducible bug: [issue templates](https://github.com/JoeyHammoth/gimbal/issues/new/choose).
- A question: [Discussions](https://github.com/JoeyHammoth/gimbal/discussions).
- A vulnerability: **not** a public issue; follow
  [SECURITY.md](https://github.com/JoeyHammoth/gimbal/blob/main/SECURITY.md).
