## What this changes

<!-- One paragraph. The problem, and the smallest change that fixes it. -->

## Why

<!-- The issue or spec. "feat: add X" is not a reason. -->

## Evidence

<!-- Delete what does not apply. Do not claim a measurement you did not make. -->

- [ ] No behaviour change (refactor, docs, CI)
- [ ] Exact change: a property test covers it (`packages/core/test/…`)
- [ ] Measured change: here is the command and the numbers
- [ ] Empirical claim: not measured, and the docs say so

**If you measured something, paste the command and the result:**

```console
$ pnpm check
# …
```

## Checklist

- [ ] `pnpm build && pnpm check` passes locally
- [ ] A test fails when the behaviour is removed (not just passes when it is present)
- [ ] New algebra has a property test; new discrete laws have a law or a justification
- [ ] Docs updated for user-visible change (CLI help, README, `docs/`)
- [ ] No evidence level was raised in `docs/09` without a run record
- [ ] No secrets, keys or private data in code, tests, fixtures or prompts
- [ ] Commits are signed off (`git commit -s`) — DCO, not a CLA
- [ ] Conventional Commit subjects, one concern per PR

## AI assistance

<!-- Required if a model wrote part of this. Delete if not applicable. -->

- Tool and extent:
- What I verified myself:
