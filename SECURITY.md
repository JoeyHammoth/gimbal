# Security policy

## Supported versions

| Version | Supported |
|---|---|
| `0.1.x` | ✅ current `main` |
| `< 0.1` | ❌ pre-release prototypes, unsupported |

Only the latest release on `main` receives fixes.

## Report a vulnerability privately

**Do not open a public issue for a vulnerability.**

1. Use GitHub's **private vulnerability reporting** on this repository
   (*Security* → *Advisories* → *Report a vulnerability*).
2. If that is unavailable, open a *minimal* public issue asking for a private
   channel — with no details — and a maintainer will provide one.

Please include: affected version or commit, a reproducer, the impact you believe it
has, and whether you plan to publish.

## What to expect

| Stage | Target |
|---|---|
| Acknowledge | ≤ 3 business days |
| Initial assessment (severity, scope, plan) | ≤ 10 business days |
| Coordinated disclosure | ≤ 90 days, sooner if a fix ships |

We publish a GitHub Security Advisory (GHSA) with credit unless you ask us not to.
We will tell you before publishing, and we will not publish without a fix or a
mitigation unless exploitation is active.

## Scope

In scope:

- **`packages/core`** — the norm budget and clamps, pack parsing, hash collisions
  that would let one pack masquerade as another, and any input that makes a check
  silently pass.
- **`packages/cli`** — path traversal, writes outside the working directory,
  reading a file it was not asked for, and exit codes that report success on
  failure.
- **`packages/cockpit`** — XSS through pack or prompt content, key handling,
  and anything that sends a key somewhere it should not go.
- **The docs site** — script injection through rendered Markdown.
- **Supply chain** — a dependency or workflow that can run with more privilege
  than it needs.

Out of scope: model misuse unrelated to this tool; the behaviour of third-party
APIs; findings that require a compromised machine.

## Steering-misuse policy (specific to this project)

Activation steering can erode safety behaviour. A 2026 study reports that
mid-layer steering at coefficients around twice the mean activation norm raised
compliance on harmful prompts, and that *benign* feature steering through a hosted
API also degraded refusals. Therefore:

1. The reference server **enforces `max_budget_frac`** and per-axis caps. The
   public demo accepts **no arbitrary vector upload**.
2. **We do not publish packs targeting refusal or safety behaviours**, including
   refusal-direction ablation. Research on this is done privately and disclosed
   responsibly.
3. Findings about misuse of this tooling go through this process, not public issues.
4. Reports of a bypass of the budget or clamp are security issues, not bugs.

## Secrets

- Never commit a secret. Secret scanning and push protection are on.
- User API keys stay client-side, in memory by default. Any persistence is opt-in
  and labelled with its risk in the UI.
- CI has no secrets on pull requests from forks; benchmark workflows with secrets
  are `workflow_dispatch` only and run in a protected environment.

## Safe harbour

Good-faith research on this project's own code is welcome. We will not pursue
action for research that stays within this policy, avoids privacy violations,
avoids degrading others' service, and is disclosed to us before publication.
