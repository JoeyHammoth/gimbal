# 08 — Open-Source Governance, Policies, CI/CD & Documentation Site

**Side:** Product · This is a plan and set of templates, not legal advice. Have a lawyer review license, trademark and model-license questions before the first release.

## 1. Principles
1. **Open by default, safe by design.** Public development, public roadmap, public research; private channels only for vulnerabilities and code-of-conduct reports.
2. **Low friction to contribute, high friction to ship unsafe or unverified things.**
3. **Honest claims.** Evidence badges, "known not to work" pages, explicit limits.
4. **Free to run.** No required paid service; sustainability comes later (sponsors/grants).
5. **Attribution.** Credit prior art and the literature. The MIT notice for any reused code lives in `NOTICE`; per-file provenance in `THIRD_PARTY_NOTICES.md`.

## 2. Licensing

| Artifact | License | Why |
|---|---|---|
| Code (TS, Python, workflows) | **Apache-2.0** | Patent grant; permissive; compatible with the MIT-licensed prior art (notice kept in `NOTICE`) and with Bend (Apache-2.0) |
| Docs, tutorials, research reports, ledger | **CC BY 4.0** | Reuse with attribution |
| Research datasets we create | **CC BY 4.0** (or CC0 for tiny probe sets) | Citable, reusable |
| Third-party datasets | their own license, recorded in dataset manifests | CI check blocks incompatible inclusion |
| **Axis Packs** | **Must be compatible with the base model's license and the training data's license**; manifest `license` field required | Derived artifacts of models (e.g. Gemma, Llama terms) can carry use restrictions — **verify per model** before publishing any pack |
| Trademark (name/logo) | Reserved; permissive "nominative use" policy in `TRADEMARK.md` | Prevent confusing forks |

**Files:** `LICENSE` (Apache-2.0 text), `NOTICE` (project + required attributions), `THIRD_PARTY_NOTICES.md` (the MIT notice with its copyright line, once any code is reused; any other copied code), `LICENSES/` per REUSE spec optionally, `CITATION.cff`.

**Provenance of reused code:** keep original headers; record each copied file and commit hash in `THIRD_PARTY_NOTICES.md`; do not claim authorship of reused code. Courtesy outreach to the author is recommended; his README requests a specific citation for derivative work.

**Contributor rights:** **DCO** (`Signed-off-by`) rather than a CLA to minimize friction; enforced by a GitHub App/Action. Revisit a CLA only if relicensing becomes necessary.

## 3. Governance

**Phase A (now): maintainer-led (BDFL-lite).** Maintainers decide, document decisions as **ADRs** (`docs/adr/NNNN-*.md`), and use **RFCs** (`rfcs/NNNN-*.md`) for anything changing the IR, GSP, pack format, or evidence gates.

**Phase B (≥5 regular contributors):** a small steering group (3–5) with term limits; maintainers vs. committers roles; consensus with lazy-consensus timeout, majority vote as fallback.

**Special roles with independence requirements:**
- **Research steward** — owns `research/` integrity; cannot approve their own preregistration (see [06](06-research-program.md)).
- **Security lead** — owns advisories and disclosure.
- **Laws owners** — CODEOWNERS on `laws/` require ≥2 approvals (spec quality is a safety property, [05](05-formal-verification-bend2.md)).

`GOVERNANCE.md` also covers: how to become a maintainer, how to step down, conflict resolution, how to fork amicably, and how funding decisions are made.

## 4. Contribution policy (`CONTRIBUTING.md` outline)
1. Setup: `make bootstrap`; run `make check` locally.
2. Branching: fork → feature branch → PR to `main`; small PRs; Conventional Commits.
3. Tests: new code needs tests; new algebra needs a property test and (for the discrete core) a law or a justification.
4. Docs: user-visible change ⇒ docs updated (Diátaxis page).
5. **Research contributions:** use the prereg template; exploratory work labelled; no changes to `research/results/` without the run artifacts.
6. **AI-assisted contributions:** allowed, with disclosure in the PR (tool and extent); the human submitter is accountable for correctness, licensing and security; no unreviewed generated code; no secrets or private data in prompts. (A precedent worth copying: an AI assistant with a human in the loop for judgement calls that a test cannot check; `AGENTS.md` documents house style for coding agents.)
7. Review SLA: first response within a week; stale PR policy documented.
8. Security-sensitive areas (`gimbal-serve`, pack loader, verifier sandbox, Cockpit rendering) require a second reviewer from `@security`.

## 5. Code of Conduct and community health files
- `CODE_OF_CONDUCT.md`: Contributor Covenant (current version), with named private reporting contact(s) not on the maintainer-only path for conflicts of interest.
- `SUPPORT.md`: where to ask (Discussions for Q&A; Issues for bugs/features), response expectations, "not a hosted service".
- `.github/ISSUE_TEMPLATE/`: bug, feature, **research proposal**, **law proposal**, security (redirects to advisories).
- `PULL_REQUEST_TEMPLATE.md`: checklist (tests, docs, evidence level impact, license, AI disclosure).
- `CODEOWNERS`, `MAINTAINERS.md`, `RELEASING.md`, `ROADMAP.md` (links to [07](07-roadmap-and-implementation-plan.md)), `CHANGELOG.md`.
- GitHub Discussions categories: Q&A, Ideas, Research, Show & Tell, Security-adjacent (public, non-vulnerability).

## 6. Security policy

### 6.1 `SECURITY.md` outline
- Supported versions table.
- **Report privately** via GitHub **private vulnerability reporting** (security advisories) and a security email; do not open public issues for vulnerabilities.
- Triage SLA targets: acknowledge ≤ 3 business days; initial assessment ≤ 10; coordinated disclosure typically ≤ 90 days.
- Scope: Cockpit (XSS, key handling), `gimbal-serve`, pack loader, verifier sandbox escape, supply chain, GSP protocol flaws, **steering-misuse findings** (see 6.3).
- Safe harbor statement for good-faith research.
- CVE/GHSA publication process; credit policy.

### 6.2 Threat model summary
See [04 §10](04-architecture-and-infrastructure.md#10-security-architecture). Maintained as `docs/security/threat-model.md` with STRIDE tables per component and reviewed each phase.

### 6.3 Steering-misuse policy (specific to this project)
Activation steering can erode safety behaviour: a 2026 study reports that mid-layer steering at coefficients around twice the mean activation norm raised compliance on harmful prompts, and that benign SAE-feature steering through a hosted API also degraded refusals [L19, via a vulnerability-database summary]. Therefore:
1. Reference server **enforces `max_budget_frac`** (default conservative; value set by RQ8) and per-axis caps; the public demo server permits **no arbitrary vector upload**.
2. We **do not publish packs targeting refusal/safety behaviours** (including ablation of refusal directions). Research on this is done privately and disclosed responsibly.
3. Docs include a **Responsible Use** page; the Cockpit shows the budget and warns beyond default caps.
4. Findings about misuse of the project's tooling go through the security process, not public issues.

### 6.4 Secrets and keys
Never commit secrets (secret scanning + push protection on). Users' API keys stay client-side (memory by default). CI secrets limited to dispatch-only benchmark workflows on the main repo; never exposed to fork PRs.

### 6.5 Dependency management and Dependabot

**Goals:** keep ~40 JS and Python dependencies patched without noisy PRs; reduce exposure to malicious fresh releases; keep deliberately pinned components (vLLM/EasySteer, Bend, Lean toolchain) under *explicit* control rather than silently drifting.

#### 6.5.1 Repository settings (not expressible in `dependabot.yml`)
Enable in **Settings → Advanced Security** (names may vary by UI version): dependency graph, **Dependabot alerts**, **Dependabot security updates** (grouped), secret scanning + push protection, private vulnerability reporting. Dependabot alerts are configured in repository/organization settings, not in the YAML file.

#### 6.5.2 `.github/dependabot.yml`

```yaml
# .github/dependabot.yml  — validate with Dependabot's "last checked" log after first merge
version: 2

updates:
  # ── JavaScript / TypeScript (pnpm workspace; lockfile at repo root) ──────────────
  - package-ecosystem: "npm"
    directory: "/"                       # pnpm-lock.yaml at root; if workspace packages are
                                         # not discovered, switch to:
                                         # directories: ["/", "/packages/*", "/docs"]   (verify)
    schedule: { interval: "weekly", day: "monday", time: "04:00", timezone: "Etc/UTC" }
    open-pull-requests-limit: 10
    cooldown:                            # delay fresh releases (version updates only; verify security-update behavior in current docs)
      default-days: 7
      semver-major-days: 14
    labels: ["dependencies", "javascript"]
    commit-message: { prefix: "deps", prefix-development: "deps-dev", include: "scope" }
    groups:
      npm-dev-minor-patch:
        applies-to: version-updates
        dependency-type: "development"
        update-types: ["minor", "patch"]
      npm-prod-minor-patch:
        applies-to: version-updates
        dependency-type: "production"
        update-types: ["minor", "patch"]
      npm-security:
        applies-to: security-updates
        patterns: ["*"]
    ignore:
      - dependency-name: "@types/node"   # follow the Node LTS major we support, by hand
        update-types: ["version-update:semver-major"]
      - dependency-name: "react"         # majors via planned upgrade PRs (ADR)
        update-types: ["version-update:semver-major"]
      - dependency-name: "react-dom"
        update-types: ["version-update:semver-major"]

  # ── Python (uv workspace; uv.lock at repo root) ───────────────────────────────────
  - package-ecosystem: "uv"
    directory: "/"
    schedule: { interval: "weekly", day: "monday", time: "04:30", timezone: "Etc/UTC" }
    open-pull-requests-limit: 10
    cooldown: { default-days: 7, semver-major-days: 14 }
    labels: ["dependencies", "python"]
    commit-message: { prefix: "deps", prefix-development: "deps-dev", include: "scope" }
    groups:
      py-dev-minor-patch:
        applies-to: version-updates
        dependency-type: "development"
        update-types: ["minor", "patch"]
      py-prod-minor-patch:
        applies-to: version-updates
        dependency-type: "production"
        update-types: ["minor", "patch"]
      py-security:
        applies-to: security-updates
        patterns: ["*"]
    ignore:
      # Reproducibility-critical: upgrades happen as planned, benchmarked changes, never as drive-by PRs.
      - dependency-name: "vllm"
      - dependency-name: "easysteer"
      - dependency-name: "torch"
        update-types: ["version-update:semver-major"]
      - dependency-name: "transformers"
        update-types: ["version-update:semver-major"]

  # ── GitHub Actions (workflows pinned by commit SHA; Dependabot updates the SHAs) ──
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule: { interval: "weekly", day: "tuesday", time: "04:00", timezone: "Etc/UTC" }
    cooldown: { default-days: 7 }
    labels: ["dependencies", "ci"]
    commit-message: { prefix: "ci" }
    groups:
      actions-all:
        applies-to: version-updates
        patterns: ["*"]
      actions-security:
        applies-to: security-updates
        patterns: ["*"]

  # ── Containers (images pinned by digest) ───────────────────────────────────────────
  - package-ecosystem: "docker"
    directories: ["/docker/*"]
    schedule: { interval: "weekly", day: "wednesday", time: "04:00", timezone: "Etc/UTC" }
    cooldown: { default-days: 7 }
    labels: ["dependencies", "docker"]
    commit-message: { prefix: "docker" }
    ignore:
      - dependency-name: "vllm/vllm-openai"   # pinned with EasySteer; see pinned-canary workflow
      - dependency-name: "nvidia/cuda"

  # ── Dev containers ─────────────────────────────────────────────────────────────────
  - package-ecosystem: "devcontainers"
    directory: "/"
    schedule: { interval: "monthly" }
    labels: ["dependencies", "devcontainer"]
```

Notes: (1) review ownership comes from **CODEOWNERS** (the old `reviewers` key is deprecated); (2) cooldown values are a security trade-off — **7 days** blunts "malicious release caught within days" scenarios while security fixes remain prioritized; (3) group *security* updates separately so a critical fix never waits for a batch; (4) keep `ignore` rules *narrow* and documented — each has an owner and a re-evaluation date in `docs/adr/0007-dependencies.md`; (5) Dependabot supports the `uv` ecosystem and cooldown for it, but confirm feature parity at Phase 0 and fall back to `pip` or Renovate if not.

**Status (Dec 2026):** npm and GitHub Actions are configured. The lab's `python/pyproject.toml` is covered by a `pip` entry at `/python`; there is no `uv.lock` yet, so the `uv` form above is still the target rather than the current state. The Docker and devcontainer entries arrive with their trees. `.github/dependabot.yml` is the source of truth.

#### 6.5.3 Auto-merge policy (narrow by design)

| Update | Auto-merge? | Condition |
|---|---|---|
| Dev-dependency **patch** (direct) | ✅ | All required checks green |
| Dev-dependency minor | ❌ | human review |
| Any production dependency | ❌ | human review (runtime budget, [04 §13.7](04-architecture-and-infrastructure.md#137-dependency-policy-summary)) |
| GitHub Actions / Docker / devcontainers | ❌ | human review; SHA/digest change reviewed |
| Anything touching `laws/`, `python/gimbal_serve/`, pack loader | ❌ | CODEOWNERS (≥2 for `laws/`) |

```yaml
# .github/workflows/dependabot-automerge.yml
name: dependabot-automerge
on: pull_request
permissions:
  contents: write
  pull-requests: write
jobs:
  automerge:
    if: github.event.pull_request.user.login == 'dependabot[bot]'
    runs-on: ubuntu-latest
    steps:
      - id: meta
        uses: dependabot/fetch-metadata@<sha>      # vX.Y.Z
        with:
          github-token: "${{ secrets.GITHUB_TOKEN }}"
      - name: Auto-merge dev-dependency patch updates
        if: >-
          steps.meta.outputs.update-type == 'version-update:semver-patch' &&
          steps.meta.outputs.dependency-type == 'direct:development'
        run: gh pr merge --auto --squash "$PR_URL"
        env:
          PR_URL: ${{ github.event.pull_request.html_url }}
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```
Auto-merge only completes when branch protection's required checks pass.

#### 6.5.4 Dependency review on every PR

```yaml
# .github/workflows/deps.yml  (excerpt)
name: deps
on: pull_request
permissions: { contents: read }
jobs:
  dependency-review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha>
      - uses: actions/dependency-review-action@<sha>
        with:
          fail-on-severity: high
          deny-licenses: GPL-2.0-only, GPL-3.0-only, AGPL-3.0-only   # verify action input names/SPDX list
          comment-summary-in-pr: on-failure
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha>
      - run: pnpm install --frozen-lockfile --ignore-scripts && pnpm audit --prod --audit-level=high
      - run: uv sync --frozen && uv run pip-audit
```

#### 6.5.5 Components Dependabot cannot manage — scheduled canaries
The weekly **`pinned-canary.yml`** compares the pinned Node.js LTS major and TypeScript major in `package.json` with the latest LTS and npm release, then opens or updates one "Upgrade candidate" issue. The wider plan — Bend (installed from a pinned release), Lean/Mathlib (`lean-toolchain`, `lake-manifest.json`), vLLM/EasySteer and Dafny, with `tools/versions.toml` as the pin ledger — is **planned, not present**; when it lands it should query each project's latest release, compare it with the pin ledger, and attempt a CPU-only import or `bend --check-only laws/` against the candidate. Upgrades remain ordinary PRs with benchmarks attached.

#### 6.5.6 Triage and service levels

| Event | Owner | Target |
|---|---|---|
| Critical/High **security** update PR | Security lead | merge or documented dismissal ≤ 7 days |
| Medium/Low security | Maintainer on rotation | ≤ 30 days |
| Grouped routine updates | Maintainer on rotation | weekly review |
| Major version update | Component owner | planned PR with ADR note and benchmark comparison |
| Alert with no reachable code path | Security lead | dismiss with reason recorded in the alert |
| Suspected malicious release | Security lead | freeze lockfile, pin previous version, GHSA/advisory process (6.1) |

#### 6.5.7 Hardening practices that complement Dependabot
`--ignore-scripts` in CI installs where feasible; lockfile-only installs (`--frozen-lockfile`, `uv sync --frozen`); verify npm provenance/PyPI attestations for new dependencies during review; renovate-style pin-by-digest for containers; SHA-pinned actions with the tag in a trailing comment so Dependabot can still propose bumps; never run untrusted dependency PRs with secrets (Dependabot PRs get read-only tokens and no repository secrets by default).

## 7. Responsible-use, privacy and data policy
- **No telemetry by default.** Optional, opt-in, anonymous event counts (feature usage, errors) with a public schema and a documented opt-out; no prompts/outputs ever collected without explicit per-study consent.
- **Human-subjects research:** consent forms, data minimization, ethics review, withdrawal, retention limits (see RQ4).
- **Datasets:** license + provenance recorded; no personal data; synthetic data labelled.
- **Model outputs:** the Cockpit renders output as text only; no remote content loading.

## 8. Repository files checklist

```
LICENSE  NOTICE  THIRD_PARTY_NOTICES.md  README.md  CITATION.cff
CONTRIBUTING.md  CODE_OF_CONDUCT.md  SECURITY.md  SUPPORT.md  GOVERNANCE.md
MAINTAINERS.md  CODEOWNERS  ROADMAP.md  CHANGELOG.md  RELEASING.md  TRADEMARK.md
AGENTS.md                    # conventions for AI coding agents working in the repo
.github/{ISSUE_TEMPLATE/, PULL_REQUEST_TEMPLATE.md, workflows/, dependabot.yml, FUNDING.yml}
docs/{adr/, security/, …}    rfcs/    research/{prereg/, ledger.yaml, …}    laws/
```

## 9. CI/CD with GitHub Actions

### 9.1 Principles
- **Least privilege:** top-level `permissions: contents: read`; elevate per-job.
- **Pin third-party actions by commit SHA** (comment the tag); Dependabot updates them.
- **Concurrency groups** cancel superseded runs; **path filters** keep PRs fast.
- **No secrets on fork PRs;** use `pull_request` (not `pull_request_target`) for untrusted code.
- Public repos get free standard-runner minutes; no GPU runners — GPU work is manual/self-hosted.

### 9.2 Workflow inventory

These are the twelve workflows that exist in `.github/workflows/`. The required
column says what branch protection asks for, not what a workflow hopes to become.

| Workflow | Trigger | Jobs | Required check? |
|---|---|---|---|
| `ci.yml` | PR, push `main` | `build and test (node 20)` / `(node 22)`: build, typecheck, tests, examples reproducible, dataset manifests, CLI contract; `lab (python 3.11)`: numpy + unittest | **Yes** |
| `docs.yml` | PR touching `docs/**`, `packages/cockpit/**`, `scripts/**` or `README.md`; push `main` | `build`: `pnpm site`, relative-link guard, upload Pages artifact; `deploy`: Pages, `main` only | Yes (build); deploy not required |
| `codeql.yml` | PR, push `main`, weekly Monday 04:23 | `analyze`: CodeQL `javascript-typescript`, `security-and-quality` | Yes |
| `deps.yml` | PR | `dependency-review` (high severity, GPL/AGPL deny-list; warns and skips when the dependency graph is off); `audit`: `pnpm audit --prod --audit-level=high` | Yes |
| `dependabot-automerge.yml` | Dependabot PR | `automerge`: dev-dependency patch updates only ([6.5.3](#653-auto-merge-policy-narrow-by-design)) | No |
| `pinned-canary.yml` | weekly Wednesday 05:37, dispatch | `canary`: compare pinned Node/TypeScript majors, open or update one upgrade-candidate issue ([6.5.5](#655-components-dependabot-cannot-manage--scheduled-canaries)) | No |
| `scorecard.yml` | push `main`, weekly Thursday 06:19, `branch_protection_rule` | `analysis`: OpenSSF Scorecard SARIF | No |
| `stale.yml` | weekly Monday 07:11, dispatch | `stale`: mark and close inactive issues and PRs | No |
| `live-check.yml` | daily 05:43, dispatch (`force_fail`) | `check`: `check-site.mjs --url` against the live Pages URL; open or update one issue on a scheduled failure; close it on a pass | No |
| `schedule-watchdog.yml` | push `main`, dispatch (`force_stale`, `max_age_hours`) | `watch`: for every workflow that declares a cron, fail when GitHub reports it disabled or when its last scheduled run is older than that schedule's longest gap plus 12h; open or close one issue | No |
| `wiki-sync.yml` | push `main` touching `docs/wiki/**`, dispatch | `sync`: copy `docs/wiki/` to the wiki repository when `WIKI_TOKEN` is configured, and skip with a notice otherwise; the docs site stays canonical | No |
| `publish.yml` | release published, dispatch (`dry_run`) | `verify`: build, `pnpm check`, workflow inventory, site build, packed-package install and CLI smoke; `publish`: npm 11.15+ publishes the packed `@gimbal-llm/core` and `@gimbal-llm/cli` tarballs with provenance on release or dispatch with `dry_run: false` | No |

`node scripts/check-workflow-docs.mjs` compares that table with the files in
`.github/workflows/`, and the count in the sentence above it with the same
directory; CI runs it, so a workflow added without a row fails instead of
drifting, and the sentence cannot keep saying a number the directory no longer
matches. The count has to stay a word it can read (`one` to `twelve`) and stay
in that sentence: dropping the sentence fails the check rather than passing it
silently.

There is no lint workflow and no Python lint/typecheck job. The TS build runs
`tsc`, but ESLint, Prettier and ruff are not in CI; do not list them as gates
until they run.

**Scheduled delivery is unverified.** On 2026-12-07 a temporary `*/5 * * * *`
cron sat on `main` from 01:28 to 01:48 UTC. Four fire windows passed,
`gh run list --workflow live-check.yml --event schedule` stayed empty, and the
workflow API reported `state: active`, so no `schedule` event arrived. The daily
cron was restored in #83 (merged 01:48 UTC), and its first fire, 05:43 UTC on
2026-12-07, also produced no run (checked at 07:10, 11:23 and 12:12 UTC, 6h29m
after the fire), so the miss is not confined to the temporary cron. At those
times the repository-wide `gh run list --event schedule` was empty, while
five workflows declare a cron and three were due that morning: `codeql` (04:23,
file added 2026-12-04), `live site` (05:43) and `stale` (07:11, file added
2026-12-04).
No `schedule` event has ever been seen in this repository, so the silence is
not a `live-check.yml` bug; it is either delivery for the repository as a whole
or GitHub's documented delay for schedules. The workflow's creation date is
2026-12-06T10:48 UTC, so the watchdog's 36-hour allowance does not call that
missing before 22:48 UTC; GitHub may delay a schedule, and one past fire is not
yet proof the trigger is dead. The `failure() && schedule` alert step needs a
failing scheduled run. Do not cite the daily check or its alert as working
until a scheduled run appears in the run list; the watchdog can only report
silence once it is itself triggered.

The watchdog's allowance is per schedule rather than one number: `check-schedule
--all` reads the crons out of `.github/workflows/`, takes the longest gap between
a cron's fires (a day for anything without a day field, a week for a single
weekday, 31 days for a day-of-month rule) and adds twelve hours. A daily check is
therefore allowed 36 hours and a weekly one 180, so the weekly jobs are not
reported missing the day after they ran. `--max-age-hours` overrides every
allowance for a dispatch, and a run that discovers no cron at all fails instead
of reporting a green pass over nothing. Coverage is not sensitivity: with the
per-cron allowances, the weekly workflows are not called missing until 180 hours
after their last run (2026-12-11 for `codeql` and `stale`), while the daily
`live site` is flagged from 22:48 UTC on 2026-12-07. A repository-wide silence
is reported by whichever schedule is tightest, not by all five at once.

A workflow GitHub has switched off is reported as `DISABLED` whatever its last
run says: a workflow disabled by hand, or for inactivity, will not fire again,
so a run from an hour ago is history rather than evidence. Without that check a
workflow turned off just after a run reads as healthy and is only called
`MISSING` hours later, as though the cron had failed. The line names the state
and says that `gh workflow enable` turns it back on, so the issue does not send
a reader looking for a delivery problem that is a switch.

**Planned, not present.** These are designs, not workflows: `laws.yml` (Bend,
after the [stability gate](05-formal-verification-bend2.md#9-stability-gate-for-adopting-bend-in-ci)),
`smoke-bench.yml`, `release.yml`, `bench-full.yml`, `pack-lint.yml` and
`labeler.yml`.

### 9.3 Example: `ci.yml` (excerpt)

```yaml
name: ci
on:
  pull_request:
  push: { branches: [main] }
permissions: { contents: read }
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  build:
    name: build and test (node ${{ matrix.node }})
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix: { node: ["20", "22"] }
    steps:
      - uses: actions/checkout@<sha>        # v4
      - uses: pnpm/action-setup@<sha>       # v4
      - uses: actions/setup-node@<sha>      # v4
        with:
          node-version: ${{ matrix.node }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - run: pnpm typecheck
      - run: pnpm test
      - run: node scripts/make-examples.mjs && git diff --exit-code -- examples
      - run: node scripts/check-datasets.mjs
      - run: node packages/cli/bin/gimbal.mjs check examples/review-bot/review-bot.steer.yaml --pack examples/review-bot/pack.json --mean-norm 1
  lab:
    name: lab (python 3.11)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha>
      - uses: actions/setup-python@<sha>
        with: { python-version: "3.11" }
      - run: python -m pip install --disable-pip-version-check numpy
      - run: PYTHONPATH=python python -m unittest discover -s python/tests -v
```

The workflow file is the source of truth; this excerpt shows the shape, not every
step.

### 9.4 Planned: `laws.yml` (not present; Bend steps are placeholders until the spike confirms flags/paths)

```yaml
name: laws
on:
  pull_request: { paths: ["laws/**", "packages/core/**"] }
  schedule: [{ cron: "17 3 * * *" }]
permissions: { contents: read }
jobs:
  bend:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    continue-on-error: true            # flip to false after the stability gate
    steps:
      - uses: actions/checkout@<sha>
      - name: Install pinned Bend
        run: ./scripts/install-bend.sh   # downloads a pinned version, verifies SHA-256; no `curl | sh`
      - name: Check laws (fast path with proof cache)
        run: bend --check-only laws/main.bend      # or bend-cache, per its README
      - name: Kernel recheck (nightly only)
        if: github.event_name == 'schedule'
        run: bend --verdict laws/main.bend
      - name: Mirror property tests
        run: pnpm --filter @gimbal-llm/core test:laws
```

### 9.5 Example: Pages deploy (`docs.yml`)

```yaml
name: docs
on:
  push: { branches: [main] }
  pull_request:
permissions: { contents: read }
concurrency: { group: pages, cancel-in-progress: false }
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha>
      - uses: pnpm/action-setup@<sha>
      - uses: actions/setup-node@<sha>
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - run: pnpm site                           # scripts/build-site.mjs → site/
      # Relative links only; absolute /-paths break under /gimbal/.
      - run: '! grep -rn ''href="/'' site --include="*.html"'
      - uses: actions/configure-pages@<sha>
      - uses: actions/upload-pages-artifact@<sha>
        with: { path: site }
  deploy:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions: { pages: write, id-token: write }
    environment:
      name: github-pages
      url: ${{ steps.d.outputs.page_url }}
    steps:
      - id: d
        uses: actions/deploy-pages@<sha>
```
Scripts and styles are referenced relatively, so the site works under the `/gimbal/` project sub-path with no rewrite pass and no `base` setting to get wrong.

### 9.6 Release and supply chain
- **Conventional Commits** + **Changesets** (npm) / `release-please` equivalent for Python; automated version PRs.
- **npm provenance** via GitHub OIDC in `publish.yml`; the workflow authenticates to npm with the repository secret `NPM_TOKEN` for the `gimbal-llm` org until npm trusted publishing is configured. **PyPI trusted publishing (OIDC)** is the target for Python.
- **SBOM** (CycloneDX) attached to releases; **sigstore/cosign** signatures for Docker images and Axis Packs; Docker images pinned by digest.
- **Dependabot/Renovate** with grouped updates and a weekly cadence; lockfiles committed.
- **Branch protection on `main`:** required checks, linear history, signed commits optional, no force pushes, CODEOWNERS review.
- **Reproducibility check:** weekly job rebuilds a pack from a pinned config and compares hashes.

**Status (Dec 2026):** `.github/workflows/publish.yml` publishes
`@gimbal-llm/core` and `@gimbal-llm/cli` on a published GitHub release or a
manual dispatch with `dry_run: false`. It runs `pnpm check`, builds the site and
installs the packed tarballs before publishing with provenance. If npm stages a
release, a maintainer approves it with 2FA (`npm stage approve <id>` or the
Staged Packages tab). The private `@gimbal-llm/cockpit` package is not published.
Changesets and automated version PRs are still planned.

## 10. Documentation site (GitHub Pages)

### 10.1 Stack
**A zero-dependency static builder** (`scripts/build-site.mjs`: `marked` renders Markdown, one stylesheet, one layout). The site's mathematics figures — the B₂ root system, the commuting square, the S₃ character table and the collateral bars — are generated in `scripts/site-math.mjs` as HTML and inline SVG with CSS motion only; the B₂ root system they and the README banner both draw comes from `scripts/root-system.mjs`, so the two cannot diverge. The site ships no client-side JavaScript. Alternatives if the docs grow: Astro Starlight (Pagefind search, KaTeX via remark-math/rehype-katex) or VitePress. Decision criteria: math rendering, search, versioned docs, build speed, contributor familiarity; revisit after Phase 0.

URL plan: `https://<org>.github.io/gimbal/` → landing + docs; `/app/` → Cockpit; `/research/` → ledger dashboard and reports; `/api/ts/` and `/api/py/` → generated reference.

**Status (Dec 2026):** the deployed site publishes **developer documentation for the product only** — the tutorial, the `gimbal` CLI and the Cockpit — from `docs/product/{tutorials,cli,cockpit}/`, and hosts the Cockpit demo at `/app/` with the core build at `/core/`. The tutorial is
["Your first steering vector"](product/tutorials/README.md). The project documents in `docs/` (research, mathematics, roadmap, governance, ADRs) are not published. `/research/` and the generated `/api/ts/`, `/api/py/` reference are still targets, not the current deployment.

### 10.2 Information architecture (Diátaxis)

| Section | Content |
|---|---|
| **Tutorials** | "Your first steering vector (15 min, no GPU)", "Steer a code reviewer", "Orthogonalize two axes", "Verify against a law" |
| **How-to guides** | Build an Axis Pack; connect Neuronpedia; run the reference server on Modal/local; add a backend; write a law; run a preregistered bench; port a pack |
| **Reference** | CLI, grammar (EBNF), `.steer.yaml` schema, GSP v0, Axis Pack format, Control IR, metrics registry, seams, error catalog |
| **Explanation** | What *lawful steering* means (09 distilled: laws, tiers, defects); why gimbal lock; normalization vs σ; orthogonality ≠ independence; the algebra and its specification cards (02, 09, with proofs/sketches); the math-library oracle strategy (10); prompting vs steering evidence; what verification can/can't do |
| **Research** | RQs, preregistrations, reports, **evidence ledger** table, "Known to work / known not to work", datasets, replication guide |
| **Project** | Roadmap, governance, security, responsible use, contributing, FAQ, citations |
| **Interactive** | In-docs widgets (Gram heatmap demo, rotation-plane demo, GS step-by-step) built as small embedded components |

### 10.3 Docs quality bar
- Every user-visible feature has: a how-to, a reference entry, and (if non-obvious) an explanation page with its evidence badge.
- Executable examples are tested in CI (doctest-style) so docs cannot drift from code.
- Link check, spellcheck, accessibility check (axe) in `docs.yml`.
- Versioned snapshots per minor release; "latest" and "next" channels.
- Contributor docs: architecture tour, "anatomy of a seam", debugging guide, glossary (σ-unit, Gram, κ, lock, scope, pack, program, run record, law).

## 11. Community and sustainability
- Channels: GitHub Discussions first; optional Discord/Matrix once volume justifies; monthly community call; quarterly "state of the evidence" post from the ledger.
- Funding path (later): GitHub Sponsors/Open Collective, research grants, in-kind compute credits (cloud/academic programs); funding never buys changes to evidence gates or safety policy (stated in GOVERNANCE).
- Recognition: contributors page; research co-authorship criteria (substantive contribution to design, experiment, or analysis) in `CONTRIBUTING.md`.

## 12. Policy checklist (ready for Phase 0)
- [ ] LICENSE/NOTICE/THIRD_PARTY_NOTICES/CITATION
- [ ] CONTRIBUTING (+ DCO bot), CODE_OF_CONDUCT, SUPPORT, GOVERNANCE, MAINTAINERS
- [ ] SECURITY + private vulnerability reporting enabled, secret scanning + push protection on
- [ ] Responsible Use + steering-misuse policy
- [ ] Branch protection, CODEOWNERS (`laws/`, `research/`, `python/gimbal_serve/`, `packages/cockpit/`)
- [ ] Issue/PR templates incl. research + law proposals
- [ ] CI workflows: ci, docs, codeql, deps; scorecard
- [ ] Pages enabled (Source: GitHub Actions)
- [ ] Dependabot configured per [6.5](#65-dependency-management-and-dependabot): `dependabot.yml`, alerts + security updates enabled, auto-merge workflow, dependency-review, pinned-canary (currently Node/TypeScript majors; the wider pin ledger is planned)
- [ ] TRADEMARK.md and name clearance record

## 13. Name clearance
Working name **Gimbal** is a common English word used by many products (hardware, software, crypto-adjacent projects); a quick search during this pass found no dedicated LLM-steering project of that name, but that search was **not** a legal or registry check. Before announcing:
1. Search GitHub (org/repo names), npm, PyPI, crates.io, Docker Hub, Homebrew, domain registrars.
2. Trademark search (USPTO TESS-successor, EUIPO, WIPO Global Brand DB) in software/AI classes; consult counsel if any conflict.
3. Check app-store/product-name collisions and search-engine saturation (consider a distinctive package name such as `gimbal-steer` / `@gimbal-llm/*` with brand "Gimbal").
4. Alternates ready: **Binnacle** (the housing of a ship's compass — the nautical theme already in the name), **Eigenhelm**, **Orthant**.
5. Record the outcome in `NAME-CLEARANCE.md`.
