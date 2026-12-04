# Support

Gimbal is a library, not a hosted service. Nobody is on call, and there is no SLA.

## Where to ask

| You have | Go to |
|---|---|
| A question ("how do I…", "why does κ…") | [GitHub Discussions → Q&A](https://github.com/JoeyHammoth/gimbal/discussions) |
| A reproducible bug | [Issues → Bug report](https://github.com/JoeyHammoth/gimbal/issues/new/choose) |
| A feature or design idea | [Issues → Feature request](https://github.com/JoeyHammoth/gimbal/issues/new/choose) |
| A research proposal or result | [Issues → Research proposal](https://github.com/JoeyHammoth/gimbal/issues/new/choose) |
| A new law | [Issues → Law proposal](https://github.com/JoeyHammoth/gimbal/issues/new/choose) |
| A vulnerability | **Not an issue.** See [SECURITY.md](SECURITY.md) |
| A conduct report | **Not an issue.** See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) |

## Before you open an issue

1. `pnpm build && pnpm check` on the latest `main`.
2. Search existing issues and discussions.
3. Reduce the case: the smallest pack, program or command that shows it.

Include: version or commit, Node and OS, the exact command, the full output
including the `GIMBAL_E_*` code, and what you expected instead. A coded error is
information — paste it rather than paraphrasing.

## Response expectations

- Issues and discussions: best effort, usually within a week.
- Pull requests: see [CONTRIBUTING.md](CONTRIBUTING.md).
- Security: the timelines in [SECURITY.md](SECURITY.md).
- Silence is not refusal. If you need a decision, ask for one in the thread; a
  maintainer will say yes, no, or not yet, with a reason.

## What is not supported

- Models or endpoints we do not ship, including your own server's correctness. We
  can help you write the conformance test, not debug your inference stack.
- Interpretations of a steer on your model: that is a measurement, and it belongs
  in `research/`, with the run record.
- Backports to pre-release branches.
- Private consulting through the issue tracker.
