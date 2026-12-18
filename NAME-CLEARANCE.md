# Name clearance — Gimbal

**Status:** registry search complete (2026-12-05); trademark search **not** done.
**Scope:** this is a record of public registry and search checks, not legal advice.

The working name **Gimbal** stays as the project's brand. It cannot be used as the
bare package name on any major registry, and one prior software project with the
same name is prominent enough that the package names must be distinctive.

## 1. Registry checks (2026-12-05)

| Registry | Name | Result |
|---|---|---|
| npm | `gimbal` | **taken** — `0.0.0`, "a game - pre release" |
| npm | `gimbal-steer` | free (404) |
| npm | `@gimbal-llm/*` | scope owned; `@gimbal-llm/core` and `@gimbal-llm/cli` published |
| PyPI | `gimbal` | **taken** — `0.1.1`, a molecular toolkit ("importing, creating, editing and querying molecula…") |
| PyPI | `gimbal-steer` | free (404) |
| crates.io | `gimbal` | **taken** — `0.1.0` |
| crates.io | `gimbal-steer` | free (404) |
| GitHub | `gimbal` in repo name | **2,270 repositories**; the best known is `projectcontour/gimbal` (≈650★), a CNCF ingress load-balancing platform |
| Docker Hub | `gimbal` | many images (`moduscreate/gimbal`, `stevesloka/gimbal`, `fanhaozzu/gimbal`, …) |
| Homebrew | `gimbal` | free — no formula and no cask |
| Domains | `gimbal.dev`, `gimbal.ai` | **registered** (RDAP: 2021-03-13); no purchase path |
| Domains | `getgimbal.com` | **registered** (RDAP: 2025-07-26) |
| Domains | `gimbal.run` | **registered** (RDAP: 2026-11-01) |
| Domains | `gimbal.tools`, `gimbal.steer` | no RDAP record found; indicative only — confirm at a registrar |

Search-engine saturation for "gimbal" is total (the hardware meaning dominates);
"gimbal steering" and "gimbal llm" return nothing relevant, so the phrase, not the
word, is what can be owned.

## 2. Decision

1. **Brand:** "Gimbal" for the project, repository and documentation. The README
   already says the name is a common English word and the docs site is a project
   page, not a product claim.
2. **npm:** publish under the free scope `@gimbal-llm/*` (`@gimbal-llm/core`,
   `@gimbal-llm/cli`, `@gimbal-llm/cockpit`). The CLI binary is still `gimbal`,
   which is a command inside our package and does not claim the bare npm name.
3. **PyPI:** `gimbal-steer` (`pip install gimbal-steer`), not `gimbal`.
4. **crates.io:** `gimbal-steer` if a Rust component is ever published.
5. **Docker:** publish as `ghcr.io/joeyhammoth/gimbal`, never as a bare Docker Hub
   `gimbal` image.
6. **Never** publish a package under the bare name on npm, PyPI or crates.io; the
   collisions above are real and one of them is an active CNCF project.

The repository `package.json` is `private: true`. The public packages are
published as `@gimbal-llm/core` and `@gimbal-llm/cli`; `@gimbal-llm/cockpit`
stays private. This file is the source of truth for the names.

## 3. Alternates, if a trademark conflict appears

**Binnacle** (the housing of a ship's compass), **Eigenhelm**, **Orthant**. Keep
the nautical theme only if the name itself survives counsel's review.

## 4. What is still outstanding

- **Trademark search**: USPTO (TESS successor), EUIPO, WIPO Global Brand DB, in
  software/AI classes 9 and 42. The public search APIs need a key or interactive
  session, so this was not done here. Do it before any announcement, and consult
  counsel if anything in class 9/42 is close.
- **App stores and product directories**: check once there is a GUI artifact.
- **Domain purchase**: `gimbal.dev`, `gimbal.ai`, `getgimbal.com` and `gimbal.run`
  are registered. `gimbal.tools` and `gimbal.steer` show no RDAP record, which is
  not a reservation: confirm at a registrar, then buy the one the site will use
  before announcing.

Re-run this file's §1 at each release that publishes a new package name, and
record the date.
