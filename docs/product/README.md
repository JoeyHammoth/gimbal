# Product developer documentation

This directory is the **only** source for the published site
(`scripts/build-site.mjs`):

```
docs/product/cli/        Markdown for the `gimbal` command line
docs/product/cockpit/    Markdown for the Cockpit instrument panel
docs/product/tutorials/  Markdown for the guided tutorial
```

Each section is optional. A section with no files is rendered on the landing
page as “No developer documentation yet”. Every section has a page today; the
builder still tolerates an empty or missing one.

The built Cockpit is published beside the docs at `/app/`, with the core build at
`/core/`. `pnpm build` must run before `pnpm site`, because the builder copies
those artifacts rather than compiling them.

Rules for pages here:

- These are user-facing developer docs: how to install and use the CLI, how to
  read the Cockpit, what an error means. Not design rationale.
- The project documents one level up (`docs/01`–`docs/11`, ADRs, roadmap,
  research) stay in the repository and are **not** published.
- Link with relative paths. CI fails on an absolute `/` link, because Pages
  serves the site under `/gimbal/`.
- A page's command table, where it has the `commands:begin` / `commands:end`
  markers, is generated from `gimbal help`. Run `node scripts/sync-cli-docs.mjs`
  after changing the CLI; CI runs it with `--check`, which fails on a stale table
  and replays every console block on every page in this directory — output and
  exit status. Lines that only install, build or serve are skipped, since they
  are a local recipe rather than a transcript. The script has its own tests:
  `node --test scripts/sync-cli-docs.test.mjs`.
- A page named `README.md` becomes that section's `index.html`; any other file
  becomes `<name>.html`.
- CI loads every published page in headless Chrome (`node scripts/check-site.mjs`,
  after `pnpm build && pnpm site`; it needs a Chromium browser, because it
  speaks the DevTools protocol): one `h1` per page, no horizontal overflow at
  1280px, 1024px, 390px and 320px, no visible control under 24px, no console
  errors, and every internal link resolving; at 1280px, 1024px and 390px it also
  doubles the text size and requires no horizontal overflow, and at 320px it
  doubles the text with a desktop viewport so the layout stays 320px wide, and
  checks every page, including the panel, at 400% text. Forced colours are
  emulated on every page (essential content stays visible, table cells keep
  their borders), including at 400% text in a 320px layout, where a rule that
  hides a control only under both would otherwise slip through; so is
  `prefers-reduced-motion`, after a transition and an animation are planted on
  `#main`: the stylesheet's opt-out must stop both, and without that planted
  pair a page with no motion would pass for the wrong reason. The panel's program blocks must wrap instead of scrolling
  sideways, and every page's accessibility tree must expose one main landmark,
  named navigation landmarks and no control without a name.   It tabs through
  every page (skip link first, a focus ring on every stop, no trap), repeats
  that on every page at 400% text in a 320px layout (every stop on screen, no
  sideways scroll), and in the panel also requires a slider to still move with
  the arrow keys and keep focus. A table scrolls on its own, so a link near the
  right edge of a wide cell may extend past the viewport while a reader can
  still scroll to it: that stop is accepted only when the table has been
  scrolled to show the link's start. A link wider than the table's own box can
  never show its start and its end at once, so it is accepted while it still
  overlaps that box, and rejected once the scroll has left it behind. The rule
  lives in `scripts/focus-visibility.mjs` with its own tests. Each page also
  plants a link inside a 200px scroller, a link wider than that box with its
  start scrolled away, and the same link without a scroller, so the pass does
  not depend on a page happening to contain such a link. Every docs table is
  also measured at 400% text in a 320px layout: scrolled to its end, its last
  cell's right edge must arrive inside the table's box, and every link in a cell
  must be readable end to end — its start and its end each brought into view,
  because at 400% text a link can be wider than the phone — so a table that
  stretches instead of scrolling cannot hide its right-hand column; a cell wider than a phone only has to bring its right
  edge inside, since no layout can show the whole of it. A cell that cuts its
  own text off (`overflow: hidden` or `clip`) fails as well: the table's
  scroll cannot bring back what the cell hid. Each page that runs the pass
  must have at least one link in a table, because a page with none would
  exercise the link rule nowhere. Then it activates that
  skip link,
  which must move focus into `#main`. It measures every text colour against its
  painted background in both light and dark mode, and fails under WCAG AA
  (4.5:1, or 3:1 for large text); a gradient or scroll shadow is measured
  against every colour it declares, worst case, and a text element that is
  neither measured nor genuinely invisible (the parked skip link, a hidden or
  zero-size node) fails the pass, so a probe that skips a category cannot
  report a smaller number and pass; the same measurement runs at 400% text in both
  a 320px and a 390px layout, judged by the size the page was authored at, so
  enlarging text cannot relax the ratio; it runs once more with `:hover`,
  `:focus` and `:focus-visible` forced on every interactive element, because a
  colour that only appears under the pointer is otherwise never measured;   text under a `filter` is measured with that filter applied (grayscale, opacity,
  brightness, contrast, saturate, sepia, hue-rotate and invert, each compared
  with a swatch the browser paints itself; an unknown filter, or an angle in a
  unit the model cannot read, fails rather than being ignored; the parser and
  arithmetic live in `scripts/filter-model.mjs` and have their own Node tests);
  a visited prose link's colour is read from the stylesheet, because the browser
  reports only the unvisited colour to script, and measured against every
  background the link is painted on (the page, a quote and a table head where
  they occur), in both schemes, at 400% text in a 320px
  and a 390px layout, and again under `prefers-contrast: more` at normal and
  400% text; a visited rule must also differ from the ordinary link colour, so
  the state stays visible;
  the parsing, ratio and `var()` resolution behind that measurement have their
  own Node tests; and both light and dark mode are measured again under that preference
  at 400% text in both a 320px and a 390px layout, which fails if the palette
  ignores the preference; the Cockpit must declare both schemes in
  `color-scheme`. On the Cockpit it taps a lock, drags a slider by touch, checks
  reduced motion and forced colours, requires every word in the inspector
  readouts to stay whole at 1600px, 1280px, 1024px, 390px and 320px at normal and
  200% text, requires no code word in a table to split at 320px except after a
  hyphen, screenshots a fitting and a scrolling code block in both schemes and
  measures their edge pixels (a block that fits must show no shade, a scrolling
  one must), and validates the exported `.steer.yaml`:
  the copy button must put the panel's full program id on the clipboard and say
  `copy blocked` when the write is rejected, then return to `copy`; the download must carry the same id, pass `gimbal check --pack` against the
  demo pack, and report a measured budget under `--mean-norm`, with the panel's
  budget number and fill equal to that measurement; a second export after reset and
  Orthogonalize must match the orthogonalized pack and report its own budget;
  and the Orthogonalize note's numbers must equal `gimbal axes ortho`'s in both
  modes, while κ and the closest pair must equal `gimbal axes check`'s for both
  the demo and the orthogonalized pack, and the coverage line must equal `gimbal prompt`'s "not expressible as text" list. A clamp is a term a prompt cannot carry, so the panel has a **bound axis** select and a **clamp ⟨axis⟩** switch: with the guardrail on, the coverage line reads `1 not expressible: clamp(sycophancy)` for the axis the reader chose, and the export check compares that form with the CLI too, rather than the page ever showing only "all terms expressible". The select offers the pack's own axes, and the check picks `sycophancy`, then moves the guardrail to `warm` while it is on and requires the coverage line, the Applied readout and the program id to follow. A **clamp band** slider sets the half-width (±0.5σ to ±2.5σ, default ±1.5σ); the export check moves it to ±2σ, requires the downloaded file to carry that axis and band and `gimbal check --json`'s program id to equal the panel's, and fails if no export carried an inexpressible term at all. The panel's Node tests pin the same wording for a clamp and a rotation through the function the page uses. Each export's budget verdict is compared
  with `gimbal check`'s `RESULT` line, not only its numbers — a fourth export
  with every coefficient at its maximum is the failing case — and the heat
  map's outline count must agree with `gimbal axes check`'s warning. No page may print literal Markdown backticks in prose. Add
  `--url <base>` to run the same checks against the deployed site; the export
  check then validates a downloaded file with the local CLI. The deployed site
  carries `build.json` with the commit it was built from, and `--url` stops
  before measuring anything when that commit is not this checkout: a deploy that
  has not finished is a stale build, not a page that disagrees with the CLI. A daily `live site`
  workflow runs exactly that against `https://joeyhammoth.github.io/gimbal/`, so
  a deploy that broke a page shows up without a reader finding it, and a failing
    scheduled run opens one issue (or comments on the open one) rather than
  failing silently, and a run that passes closes it again. Dispatch it with
  `force_fail: true` to watch that alert
  work, since no one wants a real outage to be the first test of it. The
  schedule trigger itself is not yet verified here. A temporary five-minute
  cron on `main` produced no run in twenty minutes, the daily cron restored in
  #83 produced none at its first fire, 05:43 UTC on 2026-12-07 (checked at
  07:10, 11:23 and 12:12 UTC, 6h29m later), and at those times
  `gh run list --event schedule` was empty for the whole repository — five
  workflows declare a cron and three were due that morning: `codeql` 04:23,
  `live site` 05:43, `stale` 07:11. So the daily run
  and its failure alert stay untested until a   scheduled run appears, and the
  miss is not specific to `live-check.yml`. The watchdog's allowance starts at the
  workflow's creation (2026-12-06T10:48 UTC), so it cannot flag that miss
  before 22:48 UTC. A
  `schedule watchdog` workflow runs on every push to `main` and on demand,
  asks GitHub when each workflow with a cron last ran, and files its own issue
  when any is older than that schedule's allowance — its longest gap plus 12
  hours, so 36 for a daily job and 180 for a weekly one — or when it has never
  fired and the workflow itself is older than the allowance, closing the issue
  once the runs are recent again. It can only speak when it is triggered,
  so a repository with no pushes and no schedule stays silent.
