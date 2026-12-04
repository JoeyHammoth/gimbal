# Product developer documentation

This directory is the **only** source for the published site
(`scripts/build-site.mjs`):

```
docs/product/cli/       Markdown for the `gimbal` command line
docs/product/cockpit/   Markdown for the Cockpit instrument panel
```

Each section is optional. A section with no files is rendered on the landing
page as “No developer documentation yet”, which is the current state: the CLI and
Cockpit exist and are tested, but neither has developer documentation written.

Rules for pages here:

- These are user-facing developer docs: how to install and use the CLI, how to
  read the Cockpit, what an error means. Not design rationale.
- The project documents one level up (`docs/01`–`docs/11`, ADRs, roadmap,
  research) stay in the repository and are **not** published.
- Link with relative paths. CI fails on an absolute `/` link, because Pages
  serves the site under `/gimbal/`.
- A page named `README.md` becomes that section's `index.html`; any other file
  becomes `<name>.html`.
