<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JoeyHammoth/gimbal/main/.github/assets/banner-dark.svg">
    <img alt="Gimbal: steer by laws, not by vibes." src="https://raw.githubusercontent.com/JoeyHammoth/gimbal/main/.github/assets/banner-light.svg" width="100%">
  </picture>
</p>

# Gimbal wiki

Lightweight community notes for **Gimbal**: a library, CLI and instrument panel
for steering language models with calibrated axes, measured independence and laws
that have a named witness. This wiki is for questions, troubleshooting and
recipes. The **canonical documentation is the docs site**, not this wiki.

## Start here

| You want | Go to |
|---|---|
| Install and run the CLI | [CLI reference](https://joeyhammoth.github.io/gimbal/cli/) |
| Use the browser panel | [Cockpit guide](https://joeyhammoth.github.io/gimbal/cockpit/) · [live demo](https://joeyhammoth.github.io/gimbal/app/index.html) |
| Understand the algebra | [`docs/02`](https://github.com/JoeyHammoth/gimbal/blob/main/docs/02-mathematical-foundations.md) and [`docs/09`](https://github.com/JoeyHammoth/gimbal/blob/main/docs/09-lawful-steering-specification.md) |
| Read the code | [Repository](https://github.com/JoeyHammoth/gimbal) · [`AGENTS.md`](https://github.com/JoeyHammoth/gimbal/blob/main/AGENTS.md) |
| Report a bug or ask a question | [Issues](https://github.com/JoeyHammoth/gimbal/issues/new/choose) · [Discussions](https://github.com/JoeyHammoth/gimbal/discussions) |

## Wiki pages

- [[FAQ]]
- [[Troubleshooting]]
- [[Recipes-and-Examples]]
- [[Glossary]]

## Status in one paragraph

Version `0.1.1`. `@gimbal-llm/core` and `@gimbal-llm/cli` are published on npm;
the Cockpit is a private demo. The core, CLI, Cockpit and docs site are built and
tested; the Python lab is a tested scaffold.
No model backend is shipped and no model has been run, so every number in the
demo comes from a **synthetic** pack and is exact rather than empirical. Nothing
in the repository is above evidence level **E2**. The status table is in the
[repository README](https://github.com/JoeyHammoth/gimbal#what-is-built-and-what-is-not);
the document map is in
[`docs/README.md`](https://github.com/JoeyHammoth/gimbal/blob/main/docs/README.md).

## Build it

```bash
pnpm install
pnpm build
pnpm check
```

Node.js 20 or newer and pnpm 9. `pnpm check` typechecks and runs the property
tests; it does not build, so run `pnpm build` first when a test reads compiled
output.
