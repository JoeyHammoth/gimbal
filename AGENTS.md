# Notes for coding agents

Read this before changing code. It describes what this repository promises and how
to avoid weakening it.

## The one rule

Every public function either computes something **exact**, measures something
**empirical** and labels it, or **refuses** with a coded error. Nothing guesses.
If you add a function that cannot state a guarantee in its doc comment, do not add
it to `packages/core`.

Corollary: never turn a refusal into a default. A missing `sigma`, an unknown axis,
an unreachable target and an over-budget program all fail loudly today. Keeping
them failing is a feature.

## Layout

| Path | Rule |
|---|---|
| `packages/core/src/` | Pure: no I/O, no network, no `process`, no `Date.now`. Isomorphic (Node and browser). **Zero runtime dependencies.** |
| `packages/core/test/` | `node:test` + `node:assert/strict`. Every guarantee gets a law-style test. |
| `packages/cli/` | I/O lives here. Exit codes are the contract: `0` ok, `2` usage, `3` conformance, `4` coded error. |
| `packages/cockpit/` | Static ESM, DOM only, no framework. Import `@gimbal-llm/core` by package name; the site supplies the import map. |
| `docs/` | Prose. Update it with the code, in the same PR. |
| `scripts/` | Build and maintenance. No dependency except `marked`. |

## Style

- TypeScript strict, ESM, `.js` extensions in relative imports.
- Immutable by default: return new arrays, never mutate an argument. Pure previews
  (orthogonalize, solve) must be cancellable without consequences.
- Numbers: `number` is fine; booleans are not coefficients. Coefficients are
  integer **ticks** (`sigma / 8`) so programs hash and diff exactly.
- Names follow the domain language in `docs/09`: *axis*, *pack*, *program*, *term*,
  *scope*, *lock*, *collateral*, *budget*, *dead knob*, *unreachable target*.
  Do not introduce synonyms.
- Comments explain *why* and *what is guaranteed*, not *what the line does*.
- Errors: `fail("GIMBAL_E_*", message, hint)` from `packages/core/src/errors.ts`.
  Never throw a bare string, and never add a code that is not in the catalog.

## Tests

- A test that would pass with the behaviour removed is not a test. Break the
  implementation on purpose and check the test fails.
- Property-style: check the law (`R(R(h)) == h`, idempotence, orthonormality to a
  stated tolerance), not one arrangement of one example.
- Tolerances are explicit. `1e-9` for floating-point laws, and never `==` on a
  computed float.
- `pnpm check` must pass before a PR. `pnpm build` before `node --test`, because
  tests run on compiled output.

## Honesty rules

- Do not claim a speedup, a quality gain or a model behaviour without a
  measurement in the PR, with the command that produced it.
- Do not raise an evidence level (E0–E4) in `docs/09` in the same PR that adds the
  evidence; cite the run record.
- Do not describe a synthetic demo pack as a model result. Its id says
  `.../synthetic` for a reason.
- Do not add a "known good" claim to the docs that the tests do not check.

## Commits

Conventional Commits, signed off (`git commit -s`), one concern per commit. The
subject says why. Do not add AI attribution trailers: the human submitter is
accountable, and `CONTRIBUTING.md` asks for disclosure in the PR instead.
