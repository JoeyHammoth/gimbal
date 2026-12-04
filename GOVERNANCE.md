# Governance

Gimbal is maintainer-led today (BDFL-lite). This document says how decisions are
made, who can make them, and how that changes as the project grows.

## Principles

1. **Open by default.** Roadmap, research and design happen in public. Private
   channels exist for vulnerabilities and conduct reports only.
2. **Low friction to contribute, high friction to ship something unverified.**
3. **Honest claims.** Evidence levels, "known not to work" pages, stated limits.
4. **Free to run.** No required paid service.
5. **Decisions are written down.** An ADR, an RFC, or an issue — never only in chat.

## Roles

| Role | Can | How to get it |
|---|---|---|
| **Contributor** | Open issues and PRs | Show up |
| **Triager** | Label, triage, close stale issues | Invited by a maintainer after sustained, careful triage |
| **Maintainer** | Merge, release, decide | Invited after sustained, high-quality contribution and review |
| **Security lead** | Own advisories, hold the keys | Appointed by the maintainers; may not be the sole release signer |
| **Research steward** | Own `research/` integrity | Appointed; **cannot approve their own pre-registration** |
| **Docs owner** | Own `docs/` and the site | Appointed |

Requirements for a new maintainer: sustained contribution over at least two months,
review judgement shown on someone else's PR, and no unreviewed merge.

## Decisions

- **Ordinary change:** a PR with one approving review and green checks.
- **Design change:** an ADR in `docs/adr/` merged before the implementation.
- **Change to the Control IR, the pack format, the wire protocol or an evidence
  gate:** an RFC in `rfcs/`, open for at least 7 days.
- **Consensus first, vote second.** Lazy consensus: a proposal with no objection
  after 7 days passes. If someone objects, discuss for 7 more days, then a simple
  majority of maintainers decides. A maintainer who is absent does not block.
- **Vetoes:** a maintainer may veto a change only on grounds of **safety or
  evidence integrity**, and must write the reason in the thread.

## Independence rules

- The **research steward** cannot approve their own pre-registration, and cannot
  change an evidence gate in the same RFC that promotes their own result.
- The **security lead** cannot be the only approver of a change to the budget,
  clamp or secret handling.
- `laws/`, `research/`, `packages/core` and `.github/workflows/` require two
  approvals ([CODEOWNERS](CODEOWNERS)).
- Funding never buys a change to an evidence gate or to the safety policy.

## Becoming a maintainer, and stepping down

- Ask, or be asked. Either is fine.
- Stepping down is normal and should be announced in an issue. Access is removed
  after 90 days of inactivity, and restored on request.
- An emeritus list in [MAINTAINERS.md](MAINTAINERS.md) records past maintainers.

## Conflicts

1. Talk in the issue.
2. If that fails, ask a maintainer not involved to mediate.
3. If still unresolved, the maintainers vote; the outcome and the reasons are
   recorded in the ADR or RFC.

A maintainer with a financial or research interest in an outcome must say so and
recuse from the decision.

## Forking

Forking is allowed by the license and by this document. If you fork, change the
name (see [TRADEMARK.md](TRADEMARK.md)) and say which project you forked. We will
link to active forks from the README if asked. A fork is not a hostile act.

## Changing this document

A PR to this file, open for 14 days, approved by two maintainers.

## Funding

Not yet. When it exists (sponsors, grants, in-kind compute), the maintainers
decide together, the accounts are public to the maintainers, and the spending
policy is published in this file. Funding decisions are recorded in an ADR.
