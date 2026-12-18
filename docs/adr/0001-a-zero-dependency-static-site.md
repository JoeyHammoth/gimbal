# ADR 0001 — Build the docs site with a zero-dependency static builder

**Status:** accepted (5 Dec 2026) · **Supersedes:** the doc-site stack proposal in
[08 §10.1](../08-open-source-governance-ci-docs-site.md)

## Context

The plan proposed Astro Starlight for the documentation site. The site must:

- render the Markdown in `docs/` with tables and code, including the mathematics;
- deploy to GitHub Pages under the `/gimbal/` sub-path on every push to `main`;
- build inside CI minutes that a public repository gets for free;
- stay auditable by a reader who wants to know what code runs on their machine.

Starlight brings search (Pagefind) and KaTeX, and brings a large dependency tree
into a repository whose shipped library has **zero runtime dependencies**. That
mismatch is the actual cost: a docs build that pulls hundreds of packages to
render text, and a supply-chain surface that Dependabot then has to babysit.

## Decision

Build the site with `scripts/build-site.mjs`:

- **`marked`** renders Markdown (one dependency, MIT, no postinstall).
- One handwritten stylesheet (`scripts/assets/style.css`), light and dark.
- One layout function, a sidebar generated from `docs/` file names.
- Relative links only, so the `/gimbal/` sub-path needs no `base` setting.
- The Cockpit and the core are copied in as plain ESM; an import map resolves
  `@gimbal-llm/core` in the browser without a bundler.

## Consequences

- **Good:** CI builds the site in seconds; the whole site is three files of code;
  a reader can audit every line; no bundler, no client-side framework.
- **Good:** the site cannot drift from the docs, because it is generated from
  them, and CI fails on a stale `.md` link or an absolute link.
- **Bad:** no full-text search, no math typesetting. Mathematics currently
  renders as inline LaTeX source in code spans, which is legible but not pretty.
- **Bad:** heading anchors are generated from the Markdown headings by `marked`;
  a heading rename breaks an inbound link. CI checks internal links, not inbound
  ones.

## When to revisit

If the docs need site search or typeset mathematics, adopt Starlight (or KaTeX as
a single dependency) behind a new ADR. The current decision is optimizing for an
auditable, fast, dependency-light build, not for features.
