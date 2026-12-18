# Changelog

All notable changes are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Pre-1.0, a minor
version may break an interface; the Control IR and the pack format break only with
an RFC and a migration note.

## [Unreleased]

### Added

- The public packages are renamed to the `@gimbal-llm` scope and published to
  npm: `@gimbal-llm/core` (library) and `@gimbal-llm/cli` (the `gimbal`
  command), version `0.1.1`. `@gimbal-llm/cockpit` stays private.
  `.github/workflows/publish.yml` verifies (`pnpm check`, workflow inventory,
  site build, packed-tarball install and CLI contract) and publishes the packed
  tarballs with npm 11.15+ and provenance on a GitHub release or a manual
  dispatch with `dry_run: false`; CI also runs the packed-package check.
  `scripts/check-npm-packages.mjs` packs, installs and smoke-tests both tarballs.
- `gimbal spec repair <artifact> --checker "cmd with {file}" [--repair "cmd"]`
  adds the bounded repair-prompt loop from docs/05 §6.3. A `fail` builds a
  `gimbal-repair-prompt-1` prompt with artifact/laws hashes and diagnostics;
  the repair command receives it on stdin and returns replacement source.
  `unknown` stops immediately without repair; only a `pass` is accepted. An
  accepted artifact with `--ledger <file> --laws <dir>` appends a
  `gimbal-evidence-1` entry (laws hash, checker name/version/mode, fuel `null`
  when unreported, attempts, optional mutant-kill rate from `--mutants`). The
  pure loop and ledger codec are in `packages/core/src/verification.ts`.
- The Python server README and the Phase 2/3 roadmap status now link the
  EasySteer live blocker note (`research/notes/easysteer-live-blocker.md`) for
  the exact missing dependency, host/credential state and unblock prerequisites.
- `laws/spike/control-ir.bend` strengthens the ordered lock-list model with
  seven laws: exact list-level normalization idempotence, index-based order
  preservation over the two-axis alphabet, and supporting no-duplicate,
  index-present, index-order and disjoint-dedupe lemma laws.
  `laws/spike/control-ir.mutants.json` adds two seeded mutants (normalization
  appending a duplicate when an axis is present, and an always-true index
  comparison), and Bend kills all ten (10/10). `laws/spike` coverage is 42 laws
  over 75 behaviours (100%).
- `research/notes/easysteer-live-blocker.md` records the blocked EasySteer
  live GPU follow-up: the exact missing `vllm.steer_vectors` startup failure,
  the current macOS/no-CUDA/no-credential environment, what fake-engine tests
  already cover, and the GPU host, pinned EasySteer/vLLM fork, engine
  `apply_activation` hook, model/licence and credential prerequisites needed to
  unblock it.

- `gimbal run verify --laws <dir> --ledger <file>` appends an evidence entry
  for an accepted Run Record only when at least one verifier runs and all
  verifiers pass; `fail` and `unknown` leave the ledger unchanged. Verifier
  reports now carry checker metadata (name, version when probed, mode, fuel)
  for Bend, Dafny and command adapters.
- `gimbal spec coverage <dir> [--json]` adds the law-coverage view from
  docs/05 §6.3. The pure analyzer in `packages/core/src/spec.ts` parses Bend
  `law` statements and non-proof `def` signatures, follows calls from a
  law-named behaviour to the defs it uses, and reports laws, proof defs,
  behaviours, covered count, coverage rate and uncovered `file:name` gaps. It
  is a static signature report: it exits 0 even with gaps (`ok` in JSON says
  whether any remain) and does not claim a law is strong enough. On
  `laws/spike` it reports 42 laws covering all 75 behaviours.

- `gimbal spec freeze <dir>`, `gimbal spec check <dir> --lock <file>` and
  `gimbal spec strength <file> --mutants <json> --checker "cmd with {file}"`
  implement the frozen-spec guard and spec-strength meter from docs/05 §6.3.
  The guard snapshots a spec tree with sorted SHA-256 file hashes and exits 3
  on any changed, added or removed file. The meter runs seeded find/replace
  mutants through an external checker and reports kills, survivors, unknowns
  and the kill rate; exit 0 is pass, any other exit kills, and a timeout,
  missing pattern or throw stays unknown (never a kill). The pure logic is in
  `packages/core/src/spec.ts`. `laws/spike/phase1.mutants.json` carries four
  seeded mutants of the Phase 1 Bend spike, and Bend kills all four (100%).

- The Python GSP v0 alpha (`python/gimbal_serve`) serves
  `/gsp/v0/health`, `/gsp/v0/capabilities` and `/gsp/v0/apply` with pack-hash
  verification, refusal of over-budget programs (`GIMBAL_E_BUDGET`) and
  optional σ-unit `readouts` plus `residual` on the apply response (now
  preserved by the TS wire codec). `ExactBackend` passes all nine GSP
  conformance checks over HTTP; `EasySteerBackend` lazily imports EasySteer's
  `vllm.steer_vectors` and translates `add` terms into a declarative
  `SteeringSpec`, refusing missing dependencies or unsupported operations
  clearly. It is tested with a stand-in module and attached fake engine; no
  live EasySteer/vLLM engine or model has been run. `modal_app.py` is an
  unexecuted Modal recipe.

- `laws/spike/phase1.bend` extends the Bend spike with nine laws: the BL-1
  three-bit scope lift (pointwise commutes, idempotence, De Morgan via
  `Equal.cong`), BL-4 merge commutes/associates/inverse-zero on a finite Z/3
  coefficient group, and BL-5 Nat tick magnitude zero/commutativity/
  associativity by induction. Both `--check-only` and the Lean 4.34.0
  `--verdict` recheck print `ALL PROOFS CHECK`; limitations (finite Z/3, no
  opposite-sign cancellation, full Control IR surface still open) are recorded in
  `research/notes/bend-spike.md`.

- `laws/spike/phase2.bend` removes the finite-coefficient restriction from the
  Bend spike. A signed coefficient is a pair of `Nat` components (`pos - neg`)
  and equality is the integer quotient relation `a.pos + b.neg == b.pos +
  a.neg`; ten laws prove commutativity, associativity, zero identity, inverse
  cancellation for every signed pair, explicit opposite-sign cancellation
  `(m, 0) + (0, m) ~ (0, 0)`, negation involution, and `SignedProgram`
  merge/inverse/zero. `--check-only` and the Lean 4.34.0 `--verdict` recheck
  print `ALL PROOFS CHECK`; `laws/spike/phase2.mutants.json` carries four seeded
  mutants, all killed by Bend (4/4). The model uses pair-of-`Nat` quotient
  equality rather than canonical sign-magnitude.

- `laws/spike/control-ir.bend` now has nineteen Bend 2 laws for a finite
  Control IR model: seven normalizer laws (same-site add merging and
  commutativity, ablation suppressing add, zero-add drop, duplicate
  ablate/flip/clamp/rot dedupe, lock filtering to order, and `normalize_program`
  idempotence over two keyed sites and two-axis order/locks), ten arbitrary
  ordered lock-list laws over the two-axis alphabet (first-occurrence dedupe
  membership, order-filter membership, normalized-lock membership, exact
  normalization idempotence, index-based order preservation and supporting
  nodup/index/disjoint-set lemmas), and two canonical serialization laws (the
  fixed-order token encoding of a normalized program shape decodes back to the
  original, and a `programId` digest of those bytes decodes back to the
  program). `--check-only` and the Lean 4.34.0 `--verdict` recheck print
  `ALL PROOFS CHECK`; `laws/spike/control-ir.mutants.json` has ten seeded
  mutants, all killed by Bend (10/10). Limits: positive successor ticks (the
  signed lattice is phase2), a two-axis list alphabet, no arbitrary key
  strings/scope/layer/schedule values, no JSON byte escaping and no SHA-256
  compression/collision-resistance proof (hash collision resistance remains an
  external assumption).

- `gimbal run verify` accepts `--bend <file.bend>` (`bend --check-only` by
  default, `--verdict` with Lean 4.34 on `PATH`) and `--dafny <file.dfy>`
  (`dafny verify`) alongside `--verifier`. The adapters spawn the checker in
  `packages/cli/src/verifiers.ts` without a shell under `--timeout`: exit 0 is
  `pass`, another exit is `fail`, and a missing executable, missing file or
  timeout is `unknown` with the mode named in the evidence. A failing checker
  exits 3; an unknown verdict is reported and is neither a pass nor a failure.

- The docs site publishes a tutorials section with "Your first steering
  vector": a fifteen-minute, no-GPU walk through the synthetic example pack,
  orthogonalization collateral, the grammar, `.steer.yaml` check, prompt
  rendering and the Cockpit demo. Its console transcript is replayed by the
  docs check, and the site navigation and landing page link to it.

- The README, wiki and Pages site were rebuilt around the `terminal` preset in
  one `site.config.mjs` manifest: a generated light/dark banner and 1280 × 640
  social preview, a three-step quick start, an on-this-page rail, a CSS-only
  terminal hero, a 404 page, `llms.txt`, wiki sources in `docs/wiki/` and a
  guarded sync workflow. Published URLs are unchanged and the site still ships
  no client-side JavaScript.

- The generated banner and social preview now carry the same B₂ root system as
  the hero, so the README and the site show one picture. A docs test reads the
  landing markup back and fails if a figure or the example pack's documented
  collateral numbers drop out of the build.

- The Pages site gained a mathematics layer drawn in HTML, inline SVG and CSS:
  the B₂ root system behind the hero (eight roots at two lengths, the four
  reflection axes and the eight Weyl chambers), a commuting square, the
  character table of S₃, the short exact sequence behind orthogonalization, and
  the example pack's documented orthogonalization collateral as bars. A commutative-triangle mark sits in both footers and the
  404 draws a square that never closes. No dependency or client-side JavaScript
  was added, and every animation stops under `prefers-reduced-motion: reduce`.

- `interaction --compare` counts a difference that is only the clamp set on one
  `clamps` line instead of one `report` row per program: the clamp sets differ
  from program to program, so the rows stated one fact many times. A budget
  difference still gets its per-program `report` line, and every program's clamp
  set and budget stay in `--json`.

- The CLI page documents the `conformance --json` shape, the nine check ids and
  the fourteen `gimbal serve --break` servers. A docs test compares that table
  with the ids the CLI accepts, so the page cannot drift from the suite.

- `examples/review-bot/gsp-over-cap.json` is the report the over-cap bench
  comparison writes, with `overBudget` on each answer; a test reads it back.

- `gimbal bench --compare` and `interaction --compare` mark a budget above its own
  cap (`(over cap)`) and count those cells or programs on an `over` line, which is
  printed even when both servers agree: an overrun is one server's claim about
  itself, so it is reported rather than gated. Report lines now name only the
  field that changed — `clamps`, `budget`, or both — with each server's value,
  instead of always printing both fields.

- `gimbal bench` and `interaction` JSON reports carry `overBudget` beside each
  answer's `budgetUsed` and `budgetCap`, on both servers' cells and on both
  reports in a comparison. A consumer reads the server's claim about its own cap
  instead of re-deriving it from two numbers, and the flag does not change an
  exit status.

- `--break double-budget` is a seeded server that reports twice the norm it
  used. The conformance suite catches it by `budget-matches-core`, and the CLI
  page replays it beside `--break inflated-cap`: the doubled cap leaves the
  grid's 1.080 under 3.000, while the doubled spend puts 2.160 above the real
  1.500, so the bench `over` line and a bench `budget` report line both have a
  transcript. The seeded set is 14.

- The CLI page replays `--break silent-clamp` against `interaction --compare`:
  the maps agree and only the clamp set differs, so the report names `clamps`
  alone and does not print an equal budget beside it.

- The CLI page replays `--break phantom-clamp` as a compare server, so the
  program-level clamp rule has a transcript beside the pack-level
  `unknown-clamp` one.

- `gimbal bench --execute --url` and `interaction --url` refuse a clamp report on
  an axis the program has no `clamp` term for. The pack check asks whether the
  axis exists; this asks whether the program installed a guardrail on it, so a
  report cannot describe a clamp no cell asked for. `clamp-bounds-and-reports`
  asserts both, and two seeded servers name the guarantees separately:
  `unknown-clamp` reports an axis outside the pack and `phantom-clamp` reports a
  pack axis the program never clamps. The CLI page replays `--break
  unknown-clamp` as a compare server.

- `gimbal interaction --url <a> --compare <b>` reports each program's clamps and
  budget on both servers beside the map difference: `compare.reportsMatched`
  counts the programs that agree and `compare.reports` carries both values for
  every program both servers answered. These are reported, not gated by
  `--max-delta`, which stays about δ.

- `gimbal bench --execute --url <a> --compare <b>` sends each cell's program to a
  second GSP server and reports the signed readout difference per cell and, per
  axis, the largest absolute and mean signed difference over the cells both
  answered. A difference is reported, not failed: two servers that disagree exit
  0. A cell the second server does not answer, or answers for another program,
  fails, so `complete` is false and the command exits 3. Bench's terminal output
  now prints each cell's readouts in a table as well as the per-axis range. The
  docs replay check now refuses a page whose console block calls a local server
  with `--url`/`--compare` without a `<!-- replay: gsp-server <port> -->`
  annotation (and an annotation no block uses), and starts one server per
  annotated port, so the two-server transcript is replayed rather than pasted.

- `gimbal bench --compare --max-delta <n>` gates a comparison on agreement
  instead of only reporting it: the command exits 3 when any axis's largest
  absolute difference is above the declared tolerance, while `complete` still
  describes a fully answered grid. `gsp-readouts.json` carries `compare.maxDelta`
  and `compare.within`, and the terminal prints a tolerance line with the
  largest difference at six decimals plus `RESULT pass|fail`. The docs replay
  check accepts `<!-- replay: gsp-server <port> break=<bug-id> -->`, so a page
  can replay a comparison against a deliberately broken server; the CLI page
  now shows `--break quantized-activation` failing at `--max-delta 0`, and
  `scripts/check-bench.mjs` gates the same rounded server.

- `gimbal interaction --url <a> --compare <b> [--max-delta <n>]` asks a second
  server the same programs and diffs the two interaction maps entry by entry,
  naming the pair with the largest difference. `--max-delta` gates the
  comparison — exit 3 when the largest entry difference is above it — while the
  estimator's symmetry and zero-on-empty laws remain their own gate. `--json`
  carries the difference matrix, the worst pair and the tolerance outcome.

- `gimbal bench --execute --url` refuses a server whose activation is the wrong
  width instead of projecting it onto the pack's axes, and names the transport
  (first or compare server) that gave the answer. The CLI page now replays both
  comparison failure shapes: the rounded server caught by `--max-delta 0`, and a
  `stale-program-id` compare server that matches no cell.

- `gimbal bench --compare` reports the second server's clamp set and budget for
  each cell beside the readout difference: `compare.reportsMatched` counts the
  cells that agree, and every disagreement is printed with both servers' clamps
  and budget. These are reported, not gated by `--max-delta`, which stays about
  readouts.

- `gimbal bench --execute --url` and `interaction --url` refuse a server that
  reports a clamp on an axis the pack does not have, naming the axis and the
  transport instead of letting an unknown name into the report. The seeded
  `short-activation` server returns the first three components; the CLI page
  replays both cells failing on the width rather than a projected readout.

- `gimbal bench --execute --url` reports a per-axis readout summary: `gsp-readouts.json`
  now carries `axes`, `planned`, `answered`, `complete` and one `summary` row
  (min, max, mean across the answered cells) per axis, and the terminal prints
  `readouts <answered> of <planned> cells answered` plus that table. The range
  is labelled as spanning different programs, so it describes the transport, not
  an effect. A grid the server does not fully answer is `complete: false` and
  exits 3 instead of reading as a finished run. `scripts/check-bench.mjs` gates
  CI on the whole sigma grid answering over HTTP, and the CLI page replays a
  `bench --url` transcript against the reference server.

- A declared tolerance for GSP conformance. `runConformance(server, { tolerance })`
  and `gimbal conformance --url <url> --tolerance <n>` state the numeric slack,
  default `1e-9`, and the report carries it, so a pass cannot hide one. The new
  seeded server `quantized-activation` rounds every activation to 1/1024; the
  suite catches it exactly and CI requires it to pass at `1e-2` over HTTP. That
  is the shape a real backend with bf16 activations has, though no real backend
  has run the suite.
- `gimbal interaction <pack> --runner "cmd"` measures G4/G5 from runner-supplied
  readouts instead of the exact core. Each probe program (and each pairwise
  merge, both argument orders) goes to the command as JSON on stdin; the command
  returns a Run Record whose readouts the estimator uses. A record naming another
  program, pack or readout width is refused. G5 is reported as not measured in
  this mode rather than assumed zero, and the output labels the readouts as the
  runner's: gimbal ran no model.
- `gimbal interaction <pack> --url <gsp-server>` measures G4/G5 from the
  activations a GSP v0 server returns. Each probe program and each pairwise merge
  is posted to `/gsp/v0/apply`; an answer that names another program, has the
  wrong width or is not finite is refused by name. `--runner` and `--url` are
  alternatives, not a combination, and the output names the server and says
  gimbal ran no model. `gimbal serve` is the reference that exercises the route;
  no hosted steering server has run it.
- The Cockpit loads the report `gimbal matrix --json` prints, so one command
  produces what the panel reads. The axes must still name the pack's axes in the
  pack's order, and the core recomputes κ, leakage and dead knobs from `M`
  instead of trusting labels in the file; the matrix line says a report was
  supplied and that no model was run. Core gains `responseFromMatrix`, which
  `estimateResponse` now uses, so a pasted `M` gets the same summary rules and a
  ragged or non-finite matrix is refused.
- Response-matrix-backed targets in the Cockpit. Pasting observations.json for
  the demo pack (or loading the labelled synthetic example) switches the targets
  bar from coefficient gaps to readout targets: it shows the decoupler's controls,
  residual and reachability inside ±2σ, and `apply targets` applies those
  controls. Observations for another pack, or the same axes in another order, are
  refused instead of permuted, and the matrix line says no model was run.
- A model-free GSP v0 reference server and a conformance client that runs the
  same suite over the wire. `gimbal serve [--port 8787] [--break bug-id]` answers
  `GET /gsp/v0/health` and `POST /gsp/v0/apply` from the exact core, with the
  program, pack, activation and position carried as JSON; its health document
  says no model is run. `gimbal conformance --url <url>` checks a server against
  the nine laws, exits 3 on a failure, and names the check that failed.
  `scripts/check-conformance.mjs` now starts the server on an ephemeral port and
  requires the reference to pass over HTTP and a `--break stale-program-id`
  server to be caught by `program-id`, so the transport cannot silently pass
  everything. This is not evidence about a hosted backend, which has not run it.
- G4's interaction map and G5's order defect. `interactionDefect` computes
  `||B(p+q) - B(p) - B(q) + B(0)||` and `commutatorDefect` computes
  `||B(p⊕q) - B(q⊕p)||` for a supplied readout; `interactionMap` reports the
  matrix and checks that it is symmetric and zero on an empty program, and
  `orderTest` reports the pair commutators. `gimbal interaction <pack>` runs them
  over the exact core on a stated synthetic probe (one axis program carries a
  push past the band and a ±1σ clamp, which is where non-additivity enters), and
  the docs replay its exact output. The map is a fact about compiled programs;
  no model was run, and the command says so.
- Flip and rotation controls in the Cockpit. Each axis has a **flip** toggle
  that compiles one `flip` term (a reflection, which the budget ignores and a
  prompt can carry), and a **dial** sets two axes and a 0°–90° angle that
  compiles one `rot` term (0° adds nothing). Both reach the Applied line, the
  exported `.steer.yaml` and the program id; the coverage line names the
  rotation as not expressible, reset clears both, and the site check exercises
  the controls and compares their effect with the panel's own rules.

- A published release key and a Sigstore-shaped signature bundle. `keys/` ships
  the 0.x public key with its fingerprint in `keys/README.md`, and `gimbal key
  inspect` reads a key back so a reader can compare the two. `pack sign
  --sigstore` writes the same statement in Sigstore's bundle envelope (media
  type `application/vnd.dev.sigstore.bundle+json;version=0.3`, a `SHA2_256`
  digest, a standard-base64 Ed25519 signature, and a key hint rather than the
  key), and `pack verify --sigstore --public-key` checks the digest, the hint
  and the signature. No pack in the repository is signed with the release key,
  the private half is not here, and `cosign` has not been run against a bundle,
  so cross-tool compatibility is unverified; the docs say all three.
- `gimbal bench --execute --runner "cmd" --pack <pack> --out <dir>` runs every
  sigma cell through a runner command, with the cell, the compiled program and
  the pack on its stdin, and requires the Run Record it returns to name that
  program, pack, bench and cell before writing `<cellId>.json`. `benchProgram`
  compiles one `add` on the cell's axis at its coefficient and layer, on the
  pack its condition's orthogonalization produces; a raw-units cell or one that
  names no axis is refused rather than guessed at. The shipped reference runner
  is `examples/review-bot/bench-runner.mjs`: it applies the program to a
  synthetic activation and every record says no model was run.
  `scripts/check-bench.mjs` executes a sigma plan end-to-end, then checks the
  same directory with `--runs`, and requires the committed raw-units plan to
  refuse those cells without writing a record.
- The Cockpit has a targets bar and a sweep strip. The targets bar types a
  coefficient per axis and reports the exact signed tick gap to the compiled
  program, with the axes that differ and the summed residual; **apply targets**
  sets the sliders and the line reads `target met · residual 0 ticks`. With a
  supplied response matrix the same fields become readout targets and the bar
  reports the solved controls, residual and reachability instead; without one it
  keeps coefficient targets and says so. The sweep strip plots nine synthetic dose points and
  reports the front count, saturation strength and fluency cliff from the
  core's `sweepReport`, with a marker at the largest coefficient on screen; the
  site check compares those numbers with `gimbal sweep` on the committed
  `examples/cockpit/sweep.json` and requires the line to say no model was run.
  Reset clears the targets and puts the marker back at zero.
- `gimbal compare <a.steer.yaml> <b.steer.yaml> …` compiles each file by the same
  path `check` uses and prints one column per program of exact signed tick
  totals, with non-`add` terms named as operations rather than folded into a
  coefficient. One tick is a difference and two packs are refused (exit 4)
  rather than compared, because σ has no common meaning across packs; a
  difference is the answer, so the command exits 0. The formatter lives in the
  core beside `comparePrograms`.
- The Cockpit has a run drawer. A pasted Run Record is read by the CLI's
  `parseRunRecordJson` and checked against the program on screen and the panel's
  pack: a matching record lists its run id, backend, seed, params, output length
  and readouts with a verified verdict, while another program's record is a
  mismatch with the problem in words, malformed JSON is refused before a row is
  drawn, and moving a slider re-checks the open record instead of leaving a
  stale pass. Reset closes the drawer, because it changes the pack.
- `gimbal axes check --signature <bundle.json> [--public-key <key.pem>]` reports
  a pack signature beside the Gram report: `verified` when the envelope binds
  and the crypto checks out, `binding-only` (and, in text, `not verified`) when
  no key was supplied, and exit 3 when a supplied bundle does not bind or does
  not verify. With no `--signature` the command does not look, so its exit
  status is the geometry's alone. Both commands share one inspection path, so
  `axes check` and `pack verify` cannot disagree about a bundle.
- Packs can be signed and verified. `gimbal pack sign <pack> --key key.pem` writes
  a detached `<pack>.sig.json` in `gimbal-signature-1`: an Ed25519 signature over
  the canonical statement `{format, algorithm, packHash, packId}`, plus the pack
  address, a key id and the SHA-256 fingerprint of the key's SPKI DER. The core
  owns the payload and envelope (`signaturePayload`, `parsePackSignature`,
  `packSignatureBinding`, `signaturePolicyReport`); the CLI owns the crypto,
  because the core is pure and isomorphic. `gimbal pack verify --public-key
  key.pem` refuses a bundle for another pack, a different key, a truncated or bad
  signature, and an unsigned pack unless `--allow-unsigned`. The bundle carries
  no key on purpose: the fingerprint names one, and verification needs it
  supplied.
- The Cockpit has an A/B/n compare lane. **pin program** snapshots the compiled
  program; later edits are compared against it by exact tick totals per axis,
  with non-`add` terms listed as operations rather than folded into a zero
  coefficient. The lane says it compares programs, not model output, and pins are
  cleared when the pack changes, because σ coefficients across packs have no
  common unit.
- `gimbal bench <config.yaml>` builds the run plan from the pre-registered
  config: models × conditions × seeds × coefficients × layers, each cell
  content-addressed from the bench id, model revision, condition, seed,
  coefficient and layer. The plan is not a result and says so. `--runs <dir>`
  matches Run Records by the `bench` and `cell` params and exits 3 while any cell
  is missing or duplicated; unrelated records are reported, not counted, and a
  raw-units condition is labelled. `scripts/check-bench.mjs` checks the committed
  `research/bench/smoke.yaml` plan as part of `pnpm check`; no model is run.
- Axis Packs have a binary container as well as JSON. `gimbal-safetensors-1`
  stores one little-endian `F64` row per axis and keeps the `gimbal-1` format,
  id, model, layer, license, per-axis σ and content address in the header; both
  the container version and the pack version are checked on read, and a stored
  hash that disagrees with the vectors is refused exactly as in JSON. `F64` is
  required because a narrower dtype would change the values the address covers,
  so a tampered vector, a trailing byte and an unknown container all fail. The
  Python writer/reader produces the same address as the core:
  `examples/review-bot/pack.safetensors`, written from the JSON pack by
  `gimbal_lab`, hashes `dcbb729c6863…` and is read by both sides in their tests.
  `axes ortho --out pack.safetensors` writes the container, and every command
  that reads a pack — `axes check`, `axes ortho`, `steer`, `check`, `prompt`,
  `run` — accepts either form by inspecting the bytes.
- A GSP conformance suite over an in-process reference server: nine checks for
  the id, the empty-program identity, an add's σ movement, scope selection,
  clamp bounds and reporting, the budget, sequential merge (C2), ablation
  idempotence (C3) and determinism. `pnpm conformance` also runs nine
  deliberately broken servers and fails unless every one is caught; today all
  nine are, each by the check that names its law. It is not evidence about a
  hosted backend, which has not run it; the output says so.
- A verifier seam with a test-runner adapter. `gimbal run verify --verifier
  "cmd"` starts a command with the recorded output on stdin; exit 0 is `pass`,
  any other exit is `fail`, and a timeout or a command that cannot start is
  `unknown` rather than a verdict it did not reach. The Cockpit's verifier lane
  runs the program laws on the compiled program and shows `backend-output` as
  `unknown`, because no backend generated anything to check; the site check
  requires both rows, their verdicts and their evidence.
- `node scripts/check-site.mjs` loads every published page in headless Chrome at
  1280px, 1024px, 390px and 320px and fails CI on a missing or duplicate `h1`,
  horizontal overflow, a visible control under 24px, a console error, or an
  internal link that does not resolve; a run that collected no internal link
  fails, because resolving none proves nothing. At 1280px, 1024px and 390px it also
  doubles every font size and fails on horizontal overflow at that text size;
  at 320px it doubles the text with a desktop viewport, which keeps the layout
  320px wide, and fails the same way. Every page is also loaded at 400% text in
  a 320px layout, where the panel's axis names and button labels break rather
  than widen the page. The panel's program, prompt and result blocks must wrap
  rather than scroll sideways at 1280px and 320px. Every page's accessibility
  tree (Chrome's, not a live screen reader) must expose one main landmark, no
  unnamed navigation landmark, and no control without an accessible name.
  `forced-colors: active` is emulated on every page: essential content stays
  rendered, docs table cells keep their borders, and the panel's lock state
  stays readable as text; the same is repeated at 400% text in a 320px layout,
  because a rule that hides a control only under both would pass either check
  alone. A zoom failure names the element whose box is past
  the edge, or the word that spilled out of a box that fits. It tabs through
  every page and
  fails if the first stop is not the skip link, if any stop has no focus ring, or
  if focus does not move. At 400% text in a 320px layout it repeats that walk
  over the Cockpit: every stop must be on screen, the page must not start
  scrolling sideways, and two arrow presses on a slider must each move it and
  leave focus on it after the rail is rebuilt. `prefers-reduced-motion: reduce`
  is emulated on every page after a transition and an animation are planted on
  `#main`: both must run without the preference and stop with it, so the pass
  means the stylesheet's opt-out reached them, not that the page happened to be
  still. The panel's own animated element is named in the result, and a
  regression that lets only it keep moving says so by name. On the Cockpit
  it taps a lock and drags a slider with touch events, and `forced-colors:
  active` keeps the controls visible and the lock state readable as text. Every word in the inspector readouts must
  stay whole at 1600px, 1280px, 1024px, 390px and 320px, at normal and doubled
  text, and every code word in a docs table must stay whole at 320px, except
  after a hyphen. It screenshots a fitting and a scrolling code block on
  `/cli/` in both schemes and measures the pixels just inside their edges, so a
  block that fits must show no shade and a scrolling block must show one. It
  activates the skip link and requires
  focus to move into `#main`, and measures every visible text colour against
  its painted background in both light and dark mode against WCAG AA (4.5:1,
  3:1 for large text), then repeats that at 400% text in a 320px and a 390px
  layout with the authored size, not the enlarged one, deciding the large-text
  allowance, and once more with `:hover`, `:focus` and `:focus-visible` forced on
  every interactive element, so a colour painted only under the pointer is
  measured and a page with no such rule fails instead of passing for free. Text
  under a `filter` is measured with the filter applied (grayscale, opacity,
  brightness, contrast, saturate, sepia, hue-rotate and invert, each compared
  with a swatch the browser paints itself; an unknown function, or an angle in a
  unit the model cannot read, fails instead of being skipped). The parser and
  arithmetic live in `scripts/filter-model.mjs`, which has its own Node tests,
  and the browser check embeds that same source. A visited prose link's colour
  is read from the stylesheet, since the browser reports only the unvisited
  colour to script, and measured against every background that link is painted
  on, in both schemes, at 400% text in a 320px and a 390px layout, and again
  under `prefers-contrast: more`, at normal and 400% text. Product pages carry
  a link in a blockquote and one in a table head, so the soft background those
  share is measured too. A visited colour within 32/255 of the
  ordinary link colour fails, so a rule that restates it cannot look unvisited.
  The colour parsing, ratio and `var()` resolution behind that measurement have
  their own Node tests in `scripts/colour.mjs`, and `pnpm check` now runs the
  site check's unit tests locally. Both schemes are measured again under that preference at 400%
  text in both narrow widths, failing when the palette does not change. It
  downloads the Cockpit's exported `.steer.yaml` and runs
  `gimbal check` on it: once with `--pack` against the demo pack to compare the
  hash, then again after reset and Orthogonalize against the orthogonalized
  pack. The first export must carry the panel's full program id and report a
  measured budget under `--mean-norm 1`; **copy** must put that id on the
  clipboard and say `copy blocked` when the write is rejected; the second export
  must report its own budget; the Orthogonalize note's kappa and collateral must
  equal `gimbal axes ortho`'s in both `modified-gs` and `lowdin`; and the copy
  label must return to `copy` after its timeout. No page may leave literal Markdown backticks
  in prose outside code. Each check was run against a deliberately broken build
  to confirm it fails.
  The Cockpit smoke test also loads the panel at 390×844 and asserts it stacks
  to one column without overflowing.
- `scripts/check-workflow-docs.mjs` compares the workflow inventory in
  `docs/08` with the files in `.github/workflows/` and fails when a workflow has
  no row or a row names no file. It also reads the count in the sentence above
  the table ("These are the ten workflows") and fails when it disagrees with the
  directory, or when that sentence or its word disappears, so the number a
  reader takes away cannot go stale behind a table that stays row-complete. It
  has its own Node tests and runs in CI; the table had listed eight of the ten
  workflows without anything failing.
- A product page's command table is generated from `gimbal help`, and CI
  replays every console example on every product page — combined output and exit
  status — so documented behaviour cannot drift from the CLI. `gimbal help` now
  lists `init --force` and `check --json`, which it accepted but did not name.
  The docs check has its own tests (`node --test
  scripts/sync-cli-docs.test.mjs`).
- A `live site` workflow runs the same check against
  `https://joeyhammoth.github.io/gimbal/` once a day and on demand, so a deploy
  that broke a page shows up without waiting for a reader. It installs and
  builds first, because the export check runs the downloaded file through the
  local CLI. A failing scheduled run files one issue, or comments on the open
  one, because nobody is watching a cron run go red; the next run that passes
  closes it again, and a failing run leaves it open. A dispatch can set
  `force_fail: true` to fail before checking and watch the alert run, and that
  dispatch also reaches the alert step, so the path is not only tested by a
  real outage.
- The 400% text keyboard pass decides visibility with `scripts/focus-visibility.mjs`
  (`pnpm focus:test`), which has its own Node tests. A table is its own
  horizontal scroller, so a link near the right edge of a wide cell can extend
  past the viewport while the reader can still reach it; that stop is accepted
  only when the scroller itself is on screen, can scroll, and has been scrolled
  to the link's start. Everything else still fails — a link parked off screen
  with no scroller, one the scroller left past its own edge, or one inside a
  scroller that cannot scroll or is itself partly off screen. A link wider than
  the scroller's own box cannot show both ends at once, so it counts as visible
  while it still overlaps that box and fails once the scroll leaves it behind;
  a table at 400% text produces exactly that case. Each page also plants a link
  880px into a 200px scroller, a 480px link with that scroller's scroll moved
  120px past its start, and the same link without the scroller, so every answer
  is exercised on the page rather than left as dead code.
- Every docs table is measured at 400% text in a 320px layout: moved to the end
  of its own scroll, its last cell's right edge has to arrive inside the table's
  box (a cell can be wider than a phone), and every link in a cell has to be
  readable end to end — a link wider than the phone cannot arrive whole, so its
  start and its end are each brought into view and both must land
  (`insideScroller` and `linkReachable` in `scripts/focus-visibility.mjs`). A table that
  stretches instead of scrolling leaves its right-hand column unreadable; each
  page that runs the pass must have at least one link in a table, or the link
  half of the rule would measure nothing. The Cockpit's export row links to the
  CLI reference, so the rule is exercised on both pages.
- Three checks that could have passed without measuring now say so. A contrast
  pass that measured no text colour fails instead of reporting zero ratios, and
  it accounts for every text element the page shows: one that is neither
  measured nor genuinely invisible (the parked skip link, a hidden or zero-size
  node) fails, and text over a gradient or scroll shadow is measured against
  every colour that gradient declares, worst case, instead of being skipped.
  The overflow pass fails when its probe found no element to enlarge. All were
  falsified by making the probe report zero or skip a category silently.
- The Cockpit's budget bar is checked against the CLI, not just for a
  well-formed number: `gimbal check --mean-norm` prints `worst of cap (used%)`
  and the panel's text and fill width have to equal it at each export. κ and
  the closest-pair readout are compared with `gimbal axes check --json` the
  same way, for the demo pack and the orthogonalized one. The verdict is
  compared too: `gimbal check`'s `RESULT` line against the bar's colour and the
  note, including a fourth export with every coefficient at its maximum, where
  the CLI fails the budget and the panel must say so.
- The heat map's red outline no longer uses a private cosine of 0.85. It marks
  pairs closer than `DEFAULT_MIN_ANGLE_DEG`, the CLI's own threshold, counts
  them into `data-hot-pairs`, and the site check requires outlines exactly when
  `gimbal axes check` warns, and requires the note to carry that warning's text.
- The schedule evidence is recorded repository-wide: five workflows declare a
  cron, three were due on 2026-12-07, and no `schedule` event has ever appeared
  (`docs/08` §9.2). A re-read at 11:23 UTC, 5h40m after the daily `live site`
  fire, found the repository-wide run list still empty while the workflow API
  reported `state: active`; the watchdog's creation-date allowance keeps that
  workflow green until 22:48 UTC. The watchdog now covers every one of them:
  `check-schedule --all` discovers the crons, gives each that schedule's own
  longest gap plus twelve hours, and fails when any has no recent run (with
  tests for the cron arithmetic and the discovery).
- A deployed site carries `build.json` with the commit it was built from, and
  `check-site --url` stops before measuring anything when that commit is not
  the checkout: a deploy that has not finished reads as a stale build, not as
  a page that disagrees with the CLI.
- The Cockpit's coverage line is compared with `gimbal prompt`'s
  "not expressible as text" list for the exported program: a panel claiming
  every term is expressible cannot disagree with the CLI that renders it. The
  line is now built by `coverageLine` in `packages/cockpit/src/instrument.ts`,
  and the panel has a **clamp caution** control that adds a guardrail term a
  prompt cannot carry, so the export check reaches `1 not expressible:
  clamp(caution)` instead of only ever seeing "all terms expressible"; the
  panel's tests pin the same wording for a clamp and a rotation. The CLI page
  now shows `steer --prompt` printing that list too. A **clamp band** slider
  sets the guardrail's half-width (±0.5σ to ±2.5σ, default ±1.5σ); the export
  check sets it to ±2σ, requires the downloaded file's clamp to carry that band
  and `gimbal check --json`'s program id to equal the panel's, and
  fails when no exported file carries an inexpressible term at all — without
  that, the non-zero coverage form could stop being reached and every compared
  export would agree on the empty one.
- The Cockpit's guardrail is no longer fixed on `caution`: a **bound axis**
  select offers the pack's own axes and the switch is labelled **clamp ⟨axis⟩**,
  so a reader can bound `sycophancy` or `warm` instead. Picking another axis
  while the guardrail is on moves the term; the export check picks
  `sycophancy`, moves it to `warm`, and requires the coverage line, the Applied
  readout, the exported `axis:` and the program id to follow, and requires reset
  to put the select back on `caution`. `PanelState.clampCaution` is now
  `clampAxis`, and a panel test pins a non-default axis.
- `examples/review-bot/clamped.steer.yaml` is generated by `pnpm examples` in
  the shape the Cockpit's Export writes — one push and one `clamp` with its
  bounds in σ — and the CLI page now runs `check`, `prompt` and `cat` on it, so
  the guardrail's file form, its budget and the "not expressible as text" list
  are replayed against the committed file rather than quoted. The daily
  `live site` schedule was re-read at 12:12 UTC on 2026-12-07, 6h29m after its
  first slot, and no `schedule` run had been delivered for any workflow.
- `check-schedule` reports a workflow GitHub has switched off as `DISABLED`
  instead of judging it by its runs: a workflow disabled by hand or for
  inactivity will not fire again, so a recent run is history, not evidence, and
  waiting for it to age would turn a switch into a delayed `MISSING`.
- A docs table cell that hides its own overflow fails the table pass
  (`clippedWithoutScroller` in `scripts/focus-visibility.mjs`, tested): the
  table's scroller reveals columns, not text a cell has already cut off.
- A `schedule watchdog` workflow (`scripts/check-schedule.mjs`, tested by
  `pnpm schedule:test`) runs on every push to `main` and on demand, asks GitHub
  when the last scheduled `live site` run was, and fails when it is older than
  36 hours. A workflow with no scheduled run yet is judged by its own creation
  date instead, so a schedule added an hour ago is not called overdue. One
  issue is reused and closed when a scheduled run is recent again; dispatch it
  with `force_stale: true` to watch that alert run. It cannot wake itself, so a
  repository with no pushes and no schedule stays silent.
- `node scripts/serve-site.mjs --check` answers once for `/`, `/cli/`,
  `/cockpit/`, `/app/index.html` and `/core/index.js`, exiting non-zero if any
  is not 200, so the Cockpit page's local-run recipe is replayed by the docs
  check instead of skipped.
- The first product developer docs on the site: a CLI reference (commands,
  grammar, exit codes, real output from the synthetic example) and a Cockpit
  page (zones, controls, what the numbers mean, limits). The Cockpit demo is
  linked from the landing page and served at `/app/`.
- The frozen RQ1 contrast prompt set: 288 prompts across 12 axes, composed by
  `scripts/make-rq1-dataset.mjs` from an authored spec, with a manifest, a
  dataset-check extension and a CI reproducibility step. The pre-registration
  now pins its hash.
- `gimbal axes source <source.json>`: records a source's provenance into a pack,
  refusing an axis from another layer and writing an artifact `axes check`
  accepts.
- `python/gimbal_lab/fluency.py`: perplexity and the fractional fluency delta
  against an unsteered reference model, emitting the sweep document
  `gimbal sweep` reads. The math is tested; no reference model was loaded.
- The `AxisSource` seam in `@gimbal/core`: `AxisProvenance` (source, pinned
  revision, layer, extraction, license, corpus), validated provenance, and
  `axisPackFromSource`, which refuses an axis from another layer and puts the
  revision in the content address.
- A Neuronpedia adapter in `python/gimbal_lab`: vector upload, `steer-chat`, a
  240-request-per-hour meter and retry with backoff, tested against recorded
  fixtures. It has not been called against the hosted service.
- `gimbal sweep <points.json>`: a dose–response summary with saturation, fluency
  cliff, monotonicity and an exact Pareto front over measured points.
- The first RQ1 pre-registration (`research/prereg/RQ1-diffmean-vs-random.yaml`)
  and its ledger row at E0; the prompt set and pack hash are PIN-BEFORE-RUN.
- A headless-Chrome smoke test for the Cockpit (`scripts/smoke-cockpit.mjs`,
  `pnpm smoke:cockpit`), served under `/gimbal/` as Pages does. It checks the
  import map, the DOM ids `app.ts` looks up, a keyboard-only adjustment and a
  visible budget refusal. CI runs it in the `cockpit` job.
- A file picker for the Cockpit's response matrix. A saved observations file or
  `gimbal matrix --json` report is read in the browser through the same loader
  as the text box; nothing is uploaded, and a refusal names the file in the
  note.
- Server-backed docs examples. A product page can carry
  `<!-- replay: gsp-server 8787 -->`, and `node scripts/sync-cli-docs.mjs
  --check` starts `gimbal serve` on that port before replaying it. The
  `interaction --url` transcript and the full `gimbal matrix --json` report are
  now compared with real output instead of being pasted, and
  `gimbal conformance --url` replays against the same server (22 commands).
- The Cockpit's matrix box also takes a dropped `.json` file, through the same
  loader as a pick. The site check now drops observations on the box and loads a
  report for another pack, requiring the panel to refuse it; the refusal line
  says `matrix refused` for either input shape.
- A loaded matrix names its source file in the matrix line, not only in the note,
  and `clear matrix` drops the matrix while keeping the panel and the box.
- `bench --execute --url <gsp-server>` runs the planned cells' programs through
  the GSP transport and writes `gsp-readouts.json`. A cell the server refuses or
  answers for another program fails the command. The file is readouts, not Run
  Records: a GSP response has no generation, model revision or timings.
- Dependabot coverage for the Python lab (`pip` at `/python`), with the same
  seven-day cooldown and a separate security group as npm.

### Changed

- `research/notes/bend-spike.md` records a passing `--verdict` run on
  `laws/spike/phase0.bend` with Lean 4.34.0: Bend 2.0.40 printed
  `ALL PROOFS CHECK` in 79 seconds. The roadmap and README now say that arm
  passes for the two spike laws; the production law set and the stability gate
  remain open, and Lean is not added to CI.
- `gimbal interaction --runner` and `--url` read δ(p_i, p_i) from a program the
  probe never asked for, so the diagonal printed 0.000. Both modes now request
  B(p_i ⊕ p_i); the URL test compares the whole map with the synthetic one, and
  the runner test requires every diagonal entry to be positive. A program with
  no supplied readout is refused with `GIMBAL_E_RESPONSE` (exit 4) instead of
  being read as a zero defect.
- The GitHub Pages site now publishes developer documentation for the product
  only — the `gimbal` CLI and the Cockpit — from `docs/product/{cli,cockpit}/`,
  plus the Cockpit demo at `/app/`. The project documents under `docs/` are no
  longer published. The builder copies the built Cockpit and core, and the
  browser smoke test serves that built site instead of staging its own copy.

### Fixed

- `node scripts/check-site.mjs` now says that it needs a Chromium browser: it
  speaks the DevTools protocol, which Firefox and Safari do not expose, and the
  failure used to read as if any Chrome-named binary would do.
- The landing page's CLI card printed literal backticks around `gimbal`; the
  blurb now renders it as code, and the site check fails on backticks in prose.
- At 200% text on a phone the Cockpit's three inspector readouts stayed in three
  88px columns, so "CLOSEST PAIR" and the numbers were clipped. They stack below
  900px now.
- At 200% text on a desktop the readouts still sat in three ~90px columns and
  broke "CLOSEST PAIR" and "expressible" inside words. The grid now sizes its
  columns in `em`, so at 1280px it drops to one column at that text size and
  keeps all three at normal size; the site check measures both text sizes at
  1600px, 1280px, 390px and 320px.
- On a 320px screen a docs table broke a code file name between characters
  (`(.steer.ya` / `ml)`). Code inside a table cell now keeps its characters
  together and the column widens instead; the table still scrolls if it must.
- A code block with more to the right looked truncated with no sign that it
  scrolls. It now shows a soft shade at the edge it can scroll towards, which
  fades out once the end is reached; a block that fits shows no shade.
- At 400% text on a phone the masthead pushed its section link off-screen
  ("Gimbal C…") because it could not wrap; the brand and section now stack.
- At 400% text, a sidebar link could outgrow its column on systems with wider
  fonts (16px on the CI runner); the narrow-screen row now lets each item
  shrink and wrap.
- At 400% text on a 320px phone the panel overflowed. Axis names (`sycophancy`
  at 332px) and one-word buttons (`Orthogonalize` at 320px) were wider than the
  column; then the editor note, program block, zone headings ("INSPECTOR" at
  that size with its tracking) and footer prose each spilled past the edge in
  turn. All of them wrap now: `overflow-wrap: anywhere` lowers the min-content
  width, which `break-word` does not, and the note and program blocks may
  shrink below min-content.
- At 200% text on a 320px screen the landing `h1` split "Developer" as
  "Develope" / "r": at 1.8rem the word does not fit the column, and hyphenation
  does not engage for that capitalized word. The `h1` now starts at 1.6rem on
  narrow screens, so "Developer" stays whole and "documentation" hyphenates
  ("documen-tation"). The 320px/200% page check measures the overflow; the
  word split itself was reviewed in screenshots, not guarded.
- A bold word in a docs list ("Orthogonalization is a preview.") was 12px wider
  than the column at 320px with 200% text and widened the whole page. Prose now
  breaks a word that cannot fit instead of overflowing.
- At 320px with 200% text the Cockpit's editor footer kept the note and the
  export button on one line; with wider system fonts the button pushed 31px
  past the page. The footer wraps now, and CI measures the panel at 320px with
  doubled text.
- The Cockpit could export a `.steer.yaml` that `gimbal check` rejected. Two
  causes: an untouched panel wrote `terms: []`, and a lock the panel showed as
  on was dropped because its axis was missing from `order`. Export is now
  disabled until a coefficient moves, the panel orders every locked axis, and
  the downloaded file is the compiled program. A cockpit test covers the lock
  ordering and the site check downloads and checks the file.
- The Cockpit's Orthogonalize and reset messages never appeared: both set the
  note and then called `render()`, which recomputes it. They now set the note
  after rendering, so the κ/collateral result stays visible.
- The Cockpit's bar shows the full 64-character program id with a copy button,
  instead of 12 characters and an ellipsis. On a phone the bar no longer sticks,
  since the wrapped id made it tall enough to pin a fifth of the screen.
- The Cockpit now follows the OS colour scheme: a light palette is the default
  and `prefers-color-scheme: dark` selects the dark one, declared through
  `color-scheme: light dark` so the browser's own chrome — scrollbars, the prompt
  textarea, range parts and a default button's text — matches. Every colour is a
  token, and the bar's decorative gradient is a solid colour, so its text can be
  measured against the colour behind it in both palettes.
- At 200% text size the site no longer scrolls sideways: long inline code and
  URLs in prose break, the landing `h1` may break "documentation", and the
  Cockpit's readout values and labels wrap inside their boxes instead of widening
  the panel. The readout value type is 0.9rem so "expressible" fits at normal
  size. The Cockpit bar may wrap its items, its single-column panel uses
  `minmax(0, 1fr)` so a wide child cannot widen the column, and an axis header
  wraps its value under the name when there is no room.
- The Cockpit's unlocked lock toggles were drawn at 55% opacity, too faint to
  read as a control; they are now at 75%.
- `scripts/serve-site.mjs` answered 400 to a malformed request path (such as
  `//`) instead of crashing the development server.
- Controls that measured under 24px now meet that target: the Cockpit's lock
  buttons, its `docs` link, and its sliders (whose box is 24px tall with the
  track still painted 4px), plus the site's brand and masthead links.
- The Cockpit demo's visible title is now its `h1`, so the panel has one page
  heading instead of starting at `h2`; the bar looks the same, and the browser
  smoke test asserts the heading.
- The landing page's "Open the Cockpit" button showed an empty green pill:
  `.content a` outranked `.button`'s colour, painting the label in the same
  colour as the fill. The pair now names its own foreground.
- The Cockpit's axes rail restored focus across a re-render, so a second
  arrow-key adjustment no longer lands on the page body.
- The README status table no longer calls `python/gimbal_lab` unbuilt, and its
  test counts match the suites (114 core, 21 CLI, 5 Cockpit, 37 Python).

## [0.1.0] — 2026-12-05

First working core. No model has been run; every empirical claim is still open.

### Added

- `@gimbal/core`: dense linear algebra with a dependency-free symmetric
  eigendecomposition (cyclic Jacobi), SVD, Moore–Penrose pseudoinverse, numerical
  rank and condition number, principal angles, and a pure-TS SHA-256 for content
  addressing.
- Axis Packs: validation, content hashing that is independent of axis order,
  calibration of σ from a reference corpus, and a Gram report with κ and the
  closest pair.
- Orthogonalization with locks in three modes: classical and modified
  Gram–Schmidt, and Löwdin inside the complement of the locked span, with a
  per-axis collateral report.
- The Control IR: integer tick coefficients, canonical form, content address, the
  abelian group (add, negate, diff) and a Boolean-ring scope algebra.
- `.steer.yaml` parsing and canonical serialization that round-trips to the same
  program id, on a deliberately small YAML subset.
- The steering grammar (`+0.8σ terse ⟂ caution @decode L14..18`, `!axis`,
  `flip(…)`, `clamp(…)`, `rot(…)`, `~decay(…)`).
- A norm budget by the triangle inequality, and clamps as guardrails.
- The response matrix `M` with κ, leakage, dead knobs, unreachable targets, the
  decoupler and one closed-loop step.
- `gimbal`: `init`, `axes check`, `axes ortho`, `steer`, `matrix`, `solve`,
  `check`, `prompt`; exit codes `0` ok, `2` usage, `3` conformance, `4` coded
  error.
- The Cockpit: a static panel with an axes rail, a Gram heatmap, a budget bar and
  a text renderer, over a synthetic demo pack.
- A docs site built from `docs/` by `scripts/build-site.mjs`, deployed to GitHub
  Pages.
- A deterministic synthetic example in `examples/review-bot/`, with a real gimbal
  lock built in.

### Changed

- The documents are Gimbal's own: the prior-art reading is archived as input
  material, and attribution lives in `NOTICE` and `THIRD_PARTY_NOTICES.md`.

### Security

- The norm budget is enforced in the core and reported by the CLI; no
  refusal-direction packs ship.
