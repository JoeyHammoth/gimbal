# Contributing to Gimbal

Thanks for looking. This project is small, and the useful contributions are
narrow: a failing test, a law with a witness, a measurement, or a fix that makes
a claim smaller.

## Setup

```console
$ pnpm install
$ pnpm build      # core, CLI, Cockpit
$ pnpm check      # typecheck + tests, exactly what CI runs
```

Node 20+ and pnpm 9. Everything runs offline after install; no API key is needed
for the tests, and none should ever be committed.

## What a good change looks like

1. **A test that fails first.** New algebra needs a property test and, for the
   discrete core, a law or a justification. A feature that only works on one
   example is not a guarantee.
2. **A guarantee in the doc comment.** Say what the function promises, what it
   costs, and what it refuses. If you cannot state it in two sentences, the
   abstraction is probably not earning its place.
3. **An evidence level.** If you touch a feature card in
   [`docs/09`](docs/09-lawful-steering-specification.md), keep its evidence level
   honest: **E0** idea, **E1** math exact, **E2** toy model, **E3** replicated,
   **E4** shipped and measured.
4. **Docs for user-visible change.** The CLI help, `README.md` and the relevant
   Diátaxis page in `docs/`. Docs and code are checked together; a stale example
   is a bug.

## Small, reviewable pull requests

- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- One concern per PR. A refactor and a behaviour change in the same diff is two PRs.
- Branch from `main`, PR back to `main`. Keep the branch short-lived.
- Required checks are `ci`, `deps` and (for `laws/`) `laws`. Review comes from
  [CODEOWNERS](CODEOWNERS).

## Research contributions

- Experiments use the pre-registration template in `research/prereg/`.
- Exploratory work is labelled `research:exploratory`; confirmatory work is
  labelled `research:preregistered` and is not edited after it starts.
- Results land in `research/results/` with the run artifacts, the seeds and the
  pack hash. A result without those is not a result.
- A negative result is a contribution. It is published and kept.

## Law contributions

A law is a claim about the *discrete* core: quantization, scopes, merges, undo,
locks, ordering. Write the law in `laws/` (Bend 2) **and** as a property test in
`packages/core/test/`. If the two disagree, the property test is the one CI gates
on today, and the disagreement is itself an issue.

Rules for laws: one behaviour per law; name the failure it rules out; state the
strength (a weak law can be satisfied by wrong code, so weak laws need a
counterexample test).

## Sign your commits (DCO)

This project uses the Developer Certificate of Origin, not a CLA. Sign off with:

```console
$ git commit -s -m "fix(core): clamp keeps the projection in range"
```

The `Signed-off-by` line is your statement that you wrote it or have the right to
contribute it. A missing sign-off is the one thing that will always be sent back.

## AI-assisted contributions

Allowed, and disclosed.

- Say in the PR which tool you used and how much of the change it produced.
- **You** are accountable for correctness, licensing and security. "The model
  wrote it" is not a review.
- No unreviewed generated code, no secrets in prompts, no private data in context.
- Generated tests that pass without exercising the behaviour are worse than no
  test; check that a test fails when the behaviour is removed.

## Security-sensitive areas

`packages/core` (budget and clamp), `packages/cli` (file and path handling),
`.github/workflows/`, and anything handling an endpoint URL or a key need a second
reviewer from `@security` (see [SECURITY.md](SECURITY.md)).

## Review expectations

First response within a week. If a PR goes stale for 30 days with no activity, it
is closed with a note saying how to reopen it. Nobody is expected to work for free
on a PR they did not open.

## Where to ask

- Questions and ideas: GitHub Discussions (see [SUPPORT.md](SUPPORT.md)).
- Bugs and features: the issue templates.
- Vulnerabilities: **not** a public issue — see [SECURITY.md](SECURITY.md).
