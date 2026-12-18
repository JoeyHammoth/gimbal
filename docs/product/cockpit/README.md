# Cockpit

The Cockpit is a browser instrument panel over the same steering program the CLI
compiles: a rail of calibrated axes, the Gram matrix, the norm budget and the
text the program renders to.

**Status:** a demo, not a workbench. It runs the compiled `@gimbal-llm/core` in the
browser against a synthetic six-axis pack. No model is called, no file is loaded
from disk, and nothing is saved between visits. A Run Record can be pasted into
the run drawer, where it is checked against the panel rather than executed. The
numbers it shows are computed exactly; the pack is not a measurement of a real
model, and the panel says so.

Open the Cockpit demo from the [site home](../index.html) — or run it locally:

```console
$ pnpm build
$ pnpm site
$ node scripts/serve-site.mjs --check
site: / 200, /cli/ 200, /cockpit/ 200, /app/index.html 200, /core/index.js 200
```

`pnpm serve` starts the same server and stays up; open
`http://localhost:4321/app/index.html`. The `--check` form asks once for each
published path and exits, which is what the docs check replays. It tests that the
files are served, not that the panel renders — the browser smoke test covers
wiring.

## The panel

| Zone | What it shows |
|---|---|
| **Axes rail** | One row per axis: coefficient in σ, its layer, whether σ is calibrated, and a **flip** toggle. The slider spans −2σ to +2σ in 1/8σ steps. |
| **Program** | The compiled program as text, and the prompt the steered request would carry. The text is the file; the controls are a view of it. |
| **Inspector** | κ for the pack, the closest pair's angle, text coverage, the verifier lane, the Gram matrix as a heat map, the applied terms, the A/B/n compare lane, the targets bar, the sweep strip, and the run drawer. |
| **Budget bar** | Worst-case norm against the cap, coloured by whether the program is over. |

The bar's text, fill, colour and the note's "over budget" line are all compared
with `gimbal check --mean-norm 1`, including the verdict: the check exports once
with every coefficient at its maximum, where the CLI fails the budget, and
requires the panel to say so too.

The heat map draws cosines between axes. A red outline marks a pair closer than
the CLI's 20° angle threshold (`DEFAULT_MIN_ANGLE_DEG`), the same rule
`gimbal axes check` warns on, so the picture and the report cannot disagree about
which pairs are close; the site check compares the outline count with the CLI's
warning. That is a geometric warning, not evidence that the behaviours
interfere. The response matrix, which measures interference, is estimated by the
CLI; the panel can load an observations file or the report
`gimbal matrix --json` prints, and then solves readout targets through it. The
page never measures that matrix, and it recomputes the report's summary from `M`
rather than trusting the labels in the file.

## Controls

| Control | Effect |
|---|---|
| Slider | Sets that axis's coefficient; a change adds the axis to the program's order. |
| Lock (🔒/🔓) | Pins the axis so orthogonalization never modifies it. `caution` starts locked. |
| **Orthogonalize** | Runs the selected mode with the current order and locks, then shows κ before → after and the collateral each axis loses. The result stays in the note line until the next change. |
| **modified-gs / lowdin** | Switches the orthogonalization mode; the button label is the current mode. |
| **bound axis** | Chooses the axis the guardrail bounds, from the pack's own axes. Picking one while the guardrail is on moves it there; the switch below is labelled with the axis it would bound. |
| **clamp ⟨axis⟩** | Adds a guardrail term that keeps the chosen axis inside the band below. It bounds the axis rather than pushing it, so the budget leaves it out; a prompt cannot carry it, which is what the coverage readout reports. |
| **clamp band** | Sets that band's half-width, from ±0.5σ to ±2.5σ in 0.5σ steps (default ±1.5σ). The value is shown beside the slider, and the exported clamp term and the Applied readout carry the band the reader set. |
| **flip** | Reflects that axis (G1) instead of pushing it: the coordinate along the axis is mirrored and its magnitude kept. It adds a `flip` term, which the budget ignores (a reflection is not a push) and a prompt can carry, so the coverage line does not change. Flip twice to remove it; reset clears every flip. |
| **rotate / angle / rot ⟨n⟩°** | The dial (G2): two axes and a 0°–90° angle in 5° steps. The button adds one `rot` term at that angle; 0° adds nothing, because it is the identity. A rotation is norm-preserving but a prompt cannot carry it, so the coverage line names it. Changing an axis or the angle updates the program without moving a slider. |
| **pin program** | Snapshots the compiled program as A, B, …; the live program is `now`. Later slider, lock and clamp changes show as exact tick differences per axis. Reset clears the pins, and orthogonalizing clears them because the pack changes. |
| **target field** | One number per axis. Without a matrix it is a coefficient in σ and 1/8σ steps, and the line below measures the exact tick gap. With a matrix loaded it is a readout target, and the line reports the solved controls, residual and reachability. |
| **load matrix / synthetic matrix** | Loads observations.json or a `gimbal matrix --json` report into a response matrix for this pack, or fills the box with observations the page computes through the exact core (one unit push per axis, labelled synthetic). A file for other axes, in another order, is refused instead of permuted, and the matrix line says which input it read. |
| **load a saved JSON file** | Reads a `.json` file the reader picks (or drops on the box) and runs it through the same loader as the text. The browser reads the file locally; nothing is uploaded, a refusal names the file in the note, a report for another pack's axes is refused rather than permuted, and a successful load names the file in the matrix line too. |
| **clear matrix** | Drops the matrix without resetting the panel: coefficients, targets and the text in the box stay, and the targets go back to coefficients. With nothing loaded it says so instead of clearing anything. |
| **apply targets** | Sets each slider to its target (a zero target clears that axis), then the line reads `target met · residual 0 ticks`. With a matrix loaded it applies the decoupler's controls, not the readout the reader typed. |
| **reset** | Restores the demo pack, clears coefficients, locks, flips and the dial, and re-locks `caution`. |
| **Export .steer.yaml** | Downloads the current program as `review-bot.steer.yaml`, including the demo pack's hash. Disabled while no coefficient has moved, because an empty program is not a file `gimbal check` accepts; the [CLI reference](../cli/README.md) shows that check. |
| **copy** | Copies the full program id. The bar shows all 64 characters; the same value is in `data-program-id`. |

Keyboard: Tab reaches each lock and slider, and the arrow keys adjust a slider
without losing focus across the re-render. The budget refusal is visible text, not
only a colour.

## What the numbers mean

- **κ** is the condition number of the pack's Gram matrix. `∞` means an axis is
  linearly dependent on the others. κ and the closest pair are checked against
  `gimbal axes check` for both the demo pack and the orthogonalized one, so a
  second implementation or a stale readout fails.
- **Closest pair** is the smallest principal angle between two axes, in degrees.
- **Budget** is `budgetOf(program, pack, { meanNorm: 1, maxBudgetFrac: 1.5 })`:
  the worst-case norm of the program against a cap of 1.50, with coefficients in
  σ units. Over-budget programs render a refusal instead of a clean apply. The
  bar's number and fill are checked against `gimbal check --mean-norm 1` at each
  export, so the panel cannot show a second, plausible arithmetic.
- **Text coverage** counts the terms a prompt cannot carry: a `clamp` or a
  `rot`, which a text instruction has no way to express. With the guardrail on,
  the line reads `1 not expressible: clamp(warm)` for the axis the reader bound;
  the export check compares that form with `gimbal prompt` on the downloaded
  file, so both forms are checked against the CLI instead of one agreeing with
  itself. The panel's tests pin the wording for a clamp and a rotation through
  the same function the page uses. That export runs with a non-default band
  (±2σ) on an axis other than the default, requires the file to carry both and
  `gimbal check --json`'s program id to equal the panel's, and the check fails
  if no downloaded file carried an inexpressible term at all — otherwise it
  could pass while only ever comparing the empty form with itself.
- **Compare** is a comparison of programs, not of model output. Each pinned
  program and `now` is reduced to exact signed tick totals per axis; a clamp,
  ablation or rotation is listed as an operation rather than folded into a
  coefficient. Two programs are equal only when their ids and every axis total
  and operation list match, so changing a clamp band or a lock ordering shows up
  even when no slider moved. Pins are cleared when the pack changes, because
  σ-units on two packs have no common meaning.
- **Run drawer** opens a Run Record pasted as JSON. It is read by the CLI's
  `parseRunRecordJson`, then checked against the program on screen and the demo
  pack: a matching record lists its run id, backend, seed, params, output length
  and readouts, and says `matches this program and pack`. A record naming
  another program or pack is a mismatch with the problem in words, malformed
  JSON is refused before a row is drawn, and moving a slider re-checks the open
  record rather than leaving a stale pass. Reset closes the drawer, because it
  changes the pack.
- **Targets** have two modes, and the line reports which one ran in `data-mode`. Without a matrix the fields are coefficients: the line shows the exact signed tick gap per axis and the summed absolute residual, zero only when every tick matches. With a matrix they are readout targets: `solveTargets` returns the controls, the residual and whether every control fits the panel's ±2σ range. The matrix is supplied by the reader as observations, as the `gimbal matrix --json` report (whose summary is recomputed from `M`), or as a labelled synthetic example; it is never measured by the page, so a solved target is arithmetic over that matrix — not evidence about a model. Without a matrix the panel does not invent one from the pack geometry, which would turn a synthetic demo into a behavioural result.
- **Sweep strip** plots nine synthetic dose points: realization rising to a peak near 1σ and falling while fluency drops past a cliff. The front count, saturation strength and fluency cliff are computed by the core's `sweepReport`; the site check compares them with `gimbal sweep` on the committed `examples/cockpit/sweep.json`, so the strip cannot show a second arithmetic. The vertical marker is the largest coefficient on screen. The points are an illustration, not a measurement: no model was run, and the line says so.
- **Collateral** after orthogonalization is the fraction of an axis removed to make the set orthonormal. A locked axis reports 1.000 and is not modified.

## Limits worth knowing

- **The exported file names the demo pack's hash.** `gimbal check` against a real
  pack will report a hash mismatch and exit 3 — that is the intended guard, not a
  bug in the export. Run without `--pack`, `gimbal check review-bot.steer.yaml`
  accepts the downloaded file, and the site check does exactly that.
- **A locked axis is always ordered.** The compiler drops a lock whose axis is not
  in `order`, so the panel adds every locked axis to the order it exports; without
  that, the file would silently lose the lock the panel shows as on.
- **The panel follows the OS scheme.** A light palette is the default and
  `prefers-color-scheme: dark` switches to the dark one. `color-scheme: light
  dark` makes the browser's own chrome — scrollbars, the prompt textarea, range
  parts, a default button's text colour — follow the same choice. Both palettes
  are checked for WCAG AA text contrast in CI, at normal text, at 400% in two
  narrow widths with the authored size deciding the ratio, with hover and focus
  forced so a colour that exists only under the pointer is measured, and under
  `prefers-contrast: more` — which raises `--ink-dim` for a reader who asks for
  it. The unlocked locks' `filter: grayscale(1) opacity(0.75)` is applied to
  their text before it is measured; the glyph itself is an emoji painted by the
  font, so the number is about the button's text colour, not the emoji.
- **The panel cannot build a pack.** It ships with `demoPack()` in
  `packages/cockpit/src/instrument.ts`. It can load observations or a
  `gimbal matrix --json` report for that pack, from the box, a picked file or a
  dropped file; a matrix for another pack is refused, and the page never runs a
  model to measure one.
- **Orthogonalization is a preview.** It changes the panel's copy; nothing is
  written anywhere except the downloaded `.steer.yaml`.
- **The compare lane compares files.** It shows that two compiled programs ask
  for different interventions, not that a model responds differently; there is
  no backend output to compare. The lane's hint says so.
- **The targets bar measures, or solves, what you gave it.** Without a matrix it compares coefficients in ticks. With one loaded it solves readout targets through that matrix; the page never measures the matrix itself, so a solved target is arithmetic over supplied observations, not a model result. `gimbal solve` performs the same solve from a file.
- **The sweep strip is synthetic.** Its nine points are committed as an illustration of the trade-off's shape, and the line beside the canvas says no model was run. It is not evidence about fluency and does not become evidence by being drawn.
- **The run drawer checks identifiers, not output.** It confirms that a record
  names the program and pack on screen and summarises the recorded output by
  length. It never re-runs a model, and a verified record is not a judgement
  that the output is good — the site check requires a matching record to verify
  and another program's record to be refused.
- **No model and no backend.** "Applied" reports the compiled terms, not a
  generated response. The verifier lane says so: `program-laws` is a real check
  of the compiled program, and `backend-output` is `unknown` because nothing was
  generated to check. The site check requires both rows and their verdicts, so a
  lane that silently dropped the unknown row would fail.
- **The browser smoke test checks wiring, not appearance:** the import map under
  the Pages sub-path, the element ids, a keyboard adjustment and the budget
  refusal. The site check adds a tab order with a visible ring on every stop, a
  skip link that must land focus in `#main`, light- and dark-mode contrast
  measurements at normal text, at 400% in two narrow widths, with hover and
  focus forced on every control, and under `prefers-contrast: more` in both
  schemes at 400% in both widths, a filtered-colour pass that applies the `filter`
  on the dimmed locks before measuring them and checks the filter model against
  swatches the browser paints itself (grayscale, opacity, brightness, contrast,
  saturate, sepia, hue-rotate, invert), a visited-link pass that reads the
  `:visited` colour from the stylesheet and measures it on the backgrounds prose
  links are painted on (page, quote and table head where those links occur), in both schemes, at 400% text in both widths, and under
  `prefers-contrast: more` at normal and 400% text, and requires it to differ
  from the ordinary link colour,
  a touch tap and drag on the controls, reduced
  motion on every page (a planted transition and animation must stop, and the
  panel's own animation has to be named and stop too), forced colours on their
  own and at 400% text, a keyboard-only
  pass at 400% text in a 320px layout (every stop on screen with its ring, and
  in the panel a slider that still moves and keeps focus), an inspector readout
  check that no word breaks at 1600px, 1280px,
  1024px, 390px or 320px at normal or 200% text, a no-overflow pass over every
  page at 320px with doubled or quadrupled text, a check that the program block
  wraps rather than scrolling sideways, the page's accessibility tree (every
  control named),
  and an export round trip: **copy** must
  put the full program id on the
  clipboard and say `copy blocked` when the write is rejected, then return to
  `copy`; the download must carry the same id, pass `gimbal check --pack` against
  the demo pack, and report a measured budget under `--mean-norm`. The
  Orthogonalize note must keep its κ and collateral numbers until the next
  change, those numbers must equal `gimbal axes ortho`'s in both modes, and a
  second export after reset and Orthogonalize must match the orthogonalized
  pack's hash and report its own measured budget.
  Neither test judges how the panel looks.

The command line that produces and checks the same programs is documented in the
[CLI reference](../cli/README.md).
