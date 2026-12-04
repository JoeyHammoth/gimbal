# Prior art — a radial-knob steering prototype

> **Archived input material**, kept for provenance, citation and contrast. It describes a different, MIT-licensed project; Gimbal reuses no code from it. The MIT notice and copyright line live in `NOTICE` at the repository root, and this reading is summarised in [01](01-research-synthesis.md). Read it as a source, not as a specification for Gimbal.

A working map of this codebase, centred on how a gesture becomes a steering signal, how that signal is decomposed into independently adjustable dimensions, and how the text comes back re-composed. Each feature is given as _what it is → the code that does it → the mechanism → the math underneath_, so the system can be extended rather than merely admired.

---

## 0. Read this first: what "eigenvector" means here

The README states the design hypothesis:

> **Future Vector Steering**: can we decompose the task into eigenvectors, independently tune each, and re-compose them to influence the incoming text?

**There is no eigen-decomposition in the code.** No covariance matrix, no power iteration, no SVD, no embeddings, no tensor library. `package.json` has two runtime dependencies (`@chenglou/pretext` for line layout, a JetBrains Mono webfont), TypeScript, Vite and Playwright. A search for `eigen` in the tree returns exactly one hit: that README sentence.

### What an eigenbasis would actually give you

For a centred set of observations `h ∈ R^d`, the covariance is symmetric positive semi-definite:

```
C = (1/n) Σ (h_k − μ)(h_k − μ)ᵀ ,    C v_i = λ_i v_i ,    λ_1 ≥ λ_2 ≥ … ≥ 0
```

Three properties are what make this the right target for a UI like this one, and each is exactly a property the current implementation has to fake:

1. **Orthogonality.** Eigenvectors of a symmetric `C` are mutually orthogonal, `v_i · v_j = δ_ij`. Tuning axis `i` provably does not move axis `j`. The app substitutes _authored_ separation plus name-exclusion — see the table below.
2. **Ranked variance.** `λ_i` is the variance of the data along `v_i`. Sorting by `λ` tells you which few axes explain most of the behaviour, and how many knobs are worth showing. The app hard-codes that number (5 in `MENU_SIZE`, 6 or 9 in the catalogs).
3. **Additivity.** Because the basis is orthonormal, a state is recoverable and composable as `Σ c_i v_i`: two saved states add, subtract, and interpolate. The app's "vector" cannot be added to another — `Control[]` has no shared space to add in (`§12.4` discusses what it would take).

None of that is present. What the app implements is the _shape_ of the idea, hand-built:

| Linear-algebra concept       | What the app actually does                                                                                                                                | Where                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Basis of the space           | A finite catalog of named **dimensions** (`tension`, `pace`, `focus`, `mode`, …), each a two-pole scale or a choice among options                         | `src/text/simulated-dimension.ts`, `src/text/live-dimension.ts`    |
| Coordinate on an axis        | The knob's **position** `p ∈ [0,1]`, from its swing angle across a 120° fan                                                                               | `positionOf` in `src/text/future-knobs.ts`                         |
| Coefficient / eigenvalue     | The knob's **strength** `s ∈ [0,1]`, from its distance from the main knob                                                                                 | `strengthOf` in `src/text/future-knobs.ts`                         |
| Independence / orthogonality | Enforced _by construction and exclusion_: catalog axes are authored to vary separately, and a dimension already in use is removed from the menu (`taken`) | `takenOf`, `keyOf` in `src/text/future-knobs.ts`                   |
| Re-composition               | A natural-language prompt: one `name: value (strength)` line per control, prepended to the story so far                                                   | `steeredUserMessage` in `src/text/live-completion.ts`              |
| Projection onto an axis      | Decision-model scores: how surely a sentence _delivers_ a control, how relevant a keyword is to the tip, how strongly a sentence connects to a focus      | `realization-tracker.ts`, `keyword-relevance.ts`, `connections.ts` |

The honest summary: **the factorization is authored, not discovered; the recomposition is conditioned, not summed; the verification is a probability, not a dot product.** The design bet is that if axes are chosen to be near-independent and described in words, an LLM behaves _as if_ the text state were a weighted sum of those axes. That bet is what makes the interaction legible, and it is exactly the part a real eigenbasis backend would replace — see [§12.2](#122-replace-the-authored-basis-with-real-eigenvectors-activation-steering).

### What is in the code, what is not, and what is proposal

Every mechanism described below was read from source; nothing here is inferred from the UI or from the README's claims. To keep that distinction usable, claims fall into exactly three kinds:

| Kind         | Examples                                                                                                                   | How to tell                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Present**  | polar knob encoding, sector/grade quantization, dwell invalidation, decision-model confidence, FIFO caches, contrast curve | backed by a named function and file in the text           |
| **Absent**   | eigen-decomposition, covariance, embeddings, any shared numeric state, per-lead weights, runtime source swapping           | stated as absent, with the search or shape that proves it |
| **Proposal** | §12.2 activation steering, §12.4 vector composition, §6.7 diagnostic matrix, per-lead strength in §4.2                     | marked as proposed, in §12 or with "would"                |

No section mixes the three without saying so. Numbers quoted (thresholds, caps, timings) are the constants in the files named beside them.

This is a source-reading, not a runtime trace: the app was not executed while writing it, so anything about _feel_ (how a drag reads, how a pin sounds) is described from code and from the design notes in `README.md` and `extra/illustrations.html`, not from instrumented observation.

### Three different things are called a "vector"

They share a word, not an implementation. Keep them apart when extending:

1. **The steering vector (input).** The hand's 2D vector onto the page ahead of the main knob. Pressing there drags the knob along the reading order at a word rate proportional to the remaining gap (`src/text/pointer.ts`). Pure kinematics, with a real differential equation (§6.4).
2. **Future-knob vectors (control).** Each future knob is placed in polar coordinates around the main knob; angle encodes a value, radius encodes a strength (`src/text/future-knobs.ts`, `src/text/future-hud.ts`). Pure UI geometry that _produces_ a semantic control.
3. **The "future vector" (semantic).** The README's eigenvector metaphor: a decomposed, tunable description of what the next passage should do. It has no numeric representation beyond `Control[]`.

---

## 1. Running and checking

```
npm install
npm run dev        # vite, opens index.html -> src/text/main.ts
npm run build      # tsc --noEmit && vite build
npm run format     # prettier --write .
```

Deployment is GitHub Pages from `master` with a project sub-path base in `vite.config.ts`. There is no test script and no test files: verification is `tsc` plus the running UI. Gimbal deliberately does not inherit that verification story — it ships property tests, a real CLI with exit codes, and CI (see [07](07-roadmap-and-implementation-plan.md)).

Two modes, chosen at page load from `?live=true`:

- **sim** — every model call is replaced by a simulated `AsyncIterable` with plausible latency. Deterministic wiring, random content.
- **flight** — real Cerebras (`gpt-oss-120b`, chat completions) and Gemini (`gemini-decision-1`, `/v1beta/decisions`). Keys live in `localStorage`, requested by the `<dialog id="live-keys">` each time live mode is entered (`src/text/live-mode.ts`). Switching reloads the page, because the source objects are chosen at module init.

`build` runs `tsc` over `src` though the app is bundled by Vite; `tsconfig.json` sets `noEmit`, `verbatimModuleSyntax`, `noUnusedLocals`, `erasableSyntaxOnly`, so type-only imports must be marked `import type`.

---

## 2. Notation

Used throughout; all scalars unless noted.

| Symbol       | Meaning                                                 | Source of truth             |
| ------------ | ------------------------------------------------------- | --------------------------- |
| `e_i`        | basis dimension `i` (`name` + poles / options)          | `dimension.ts`              |
| `p`          | position on a dimension, `[0,1]`                        | `positionOf`                |
| `s`          | strength / gain, `[0,1]`                                | `strengthOf`                |
| `c`          | coefficient of a direction, `[0,1]` (only in §12.2)     | proposed                    |
| `θ`          | knob swing, `[−π/3, π/3]` from the fan axis             | `knob.place.swing`          |
| `α`          | fan axis, radians from straight down                    | `axisFor`                   |
| `r`          | knob distance from the main knob's centre               | `Math.hypot`                |
| `R_m`, `r_k` | main knob radius, future knob radius                    | `circleOf`, `offsetWidth/2` |
| `g`          | gap, in words, between the main knob and the hand's aim | `aimAt().gap`               |
| `σ(x)`       | the rail's contrast curve                               | `sCurve` in `left-rail.ts`  |
| `⟦x⟧`        | clamp to `[0,1]`                                        | `clamp01`                   |

---

## 3. The state vector

Everything the generator is told is one plain object. This is the whole semantic interface:

```ts
type Dimension = { name: string; kind: "scale"; low: string; high: string } | { name: string; kind: "choice"; options: string[] }

type Control = { dimension: Dimension; position: number; strength: number } // both 0..1
type Lead = { before: string; keyword: string; after: string } // copied out of the text
type Steering = { leads: Lead[]; controls: Control[] }
```

`Steering` is the vector, in the loose sense: a sparse set of coordinates, each with a value and a gain, plus the key phrases that supply content. It is derived fresh on every request:

```ts
function steering(): Steering {
  return { leads: attention.leads(), controls: futureKnobs.controls() }
}
```

`futureKnobs.controls()` returns one `Control` per knob that has a dimension and is **not pinned** — pinning removes a knob from the vector while leaving it on the page as history.

Two consumers read `Steering`, and nothing else does:

- `src/text/completion.ts` — simulated. Each control becomes a word picker; each lead becomes a constant word picker.
- `src/text/live-completion.ts` — real. Each control becomes one line of the user message.

This narrowness is the main extension seam: any new "steering modality" only has to produce `Control[]` / `Lead[]` and it works in both modes.

Deliberately **not** in the state vector: pinned knobs, the buffer, generated-but-unshown text, the menu, relevance scores, confidence. All of those are derived or ephemeral, which is why the app can abort and rebuild at any moment without reconciliation.

---

## 4. Feature inventory

The four README features plus the supporting machinery, each with its code path, mechanism, and math.

| Feature                | Primary code                                                                   | Semantic output                              | Math core                                                             |
| ---------------------- | ------------------------------------------------------------------------------ | -------------------------------------------- | --------------------------------------------------------------------- |
| Focus monitor          | `attention-knobs.ts`, `keyword-relevance.ts`, `connections.ts`, `left-rail.ts` | display only; it scores, it does not command | coverage counting, additive alpha, contrast curve, weighted line mean |
| Attention lock         | `attention-knobs.ts` → `leads()` → `live-completion.ts`                        | `Lead[]`                                     | soft emphasis via prompt, bracketed keyword                           |
| Future vector steering | `future-knobs.ts`, `future-hud.ts`, `dimension.ts`                             | `Control[]`                                  | polar encoding, sector/grade quantization, gated commit               |
| Realtime re-generation | `text-stream.ts`, `main.ts`, `completion.ts`                                   | streamed text                                | lookahead buffer, exponential approach, backoff, single-flight        |
| Status tray            | `status-line.ts`, `main.ts`                                                    | reading only                                 | rate = throughput after latency, 6-segment ceiling                    |
| Sound                  | `sound/*`                                                                      | feedback only                                | pentatonic frequency map, pan map, scheduled queue                    |
| Custom pointer         | `pointer.ts`                                                                   | input                                        | smoothstep nearness, tether alpha, vector ticks                       |
| Mode switch            | `live-mode.ts`, `llm/*`                                                        | source selection                             | reload as the mode boundary                                           |

### 4.1 Focus monitor

**What you see.** Attention boxes: shaded runs of words with one underlined keyword and a dashed link to the main knob. The left rail shows, per line, a bracket for each box spanning it, the keyword's rank and relevance, and a 10-segment meter of how strongly the line connects to the focus. The main knob's label reads `<n> words`; a hovered box's label reads its relevance.

**What you do.** Double-click the main knob to expand boxes; drag a box to move its keyword; double-click a box to delete it; select text to make a box; hover a box to re-focus the rail.

**Data path.** `AttentionSource` streams `AttentionBox { keyword, before, after }` where `keyword` is a **word index** and `before` / `after` are word counts. `createAttentionKnobs` turns each into spans via `wordSpans(text)` (an `Intl.Segmenter`, so offsets are real character offsets, not whitespace splits), and the box is materialised as CSS Custom Highlights:

```
attention-shade-1 … attention-shade-5     background per coverage level
attention-word                            underline on the keyword
attention-word-active                     underline on the hovered/dragged keyword
pinned-sentence                           dashed underline on a pinned knob's sentence
```

Live source: one Cerebras call, at most 3 phrases, each 2–8 consecutive words copied exactly, one word bracketed, mapped back by `lastIndexOfSequence` (falls back to a single-keyword box). Simulated: 3–5 random word indices with 3 words of context each, one every 50 ms.

**Mechanism.** A box covers the word span `[max(0, k−b), min(W−1, k+a)]`. Coverage is recomputed per paint by counting, per word, how many boxes include it (`coverageOf`), then `runsAtLeast` extracts contiguous runs at each of 5 levels. Selection creates a box by centring the keyword: `k = ⌊(first+last)/2⌋`, `b = k−first`, `a = last−k`. Dragging moves `k` to the nearest word (`wordNear`: nearest line first, then nearest word, so gaps between lines still map).

**Math.**

- **Superposition by compositing.** Each coverage level gets its own highlight with `background: rgb(255 255 255 / 0.14)`. A word covered by `c` boxes receives `min(c,5)` stacked layers, so its composited alpha is `A(c) = 1 − 0.86^min(c,5)` — 0.14, 0.26, 0.36, 0.45, 0.53. Overlap reads darker without any explicit blending code; the "sum" is done by the compositor.
- **Rank** is an argsort: `ranked.indexOf(best)+1` over boxes sorted by descending relevance.
- **Meter quantization.** `lit = undefined ? 0 : 1 + round(9·S)`, i.e. ten half-open segments with step `1/9`, and a measured line always lights at least one — an unscored line is distinguishable from a zero score.
- **Line aggregation** is a weighted mean, `S_line = Σ_j σ_j·overlap_j / Σ_j overlap_j` where `overlap_j` is the character overlap of sentence `j` with the line. That is a normalised inner product of the score vector with the line's indicator function; a line no scored sentence touches yields `undefined`, not 0.
- **Contrast** stretches and sharpens the scores before aggregation (§6.5).
- **Relevance** is a 4-level decision score normalised to `r = score/(L−1)`, so `r ∈ {0, ⅓, ⅔, 1}`. The rail's stale-while-revalidate display means a numeral counts from the previous tip's value to the new one (`countTo`, cubic ease-out over 300 ms).

### 4.2 Attention lock

**What you see.** A highlighted box whose keyword is bracketed in the prompt; the continuation leans on it.

**Mechanism.** `attention.leads()` converts each box's spans back into text, copied out of the document:

```ts
leads(): Lead[] {
  const [first, last] = spanOf(box, words.length)
  return { before: text.slice(words[first].start, keyword.start),
           keyword: text.slice(keyword.start, keyword.end),
           after: text.slice(keyword.end, words[last].end) }
}
```

The live prompt becomes:

```
KEY PHRASES
locked the [kitchen] an hour ago

STORY SO FAR
Mara had locked the kitchen an hour ago. Now …
```

and the system prompt fixes the semantics: _"Key phrases lead what happens next: build the continuation on them, most of all on the [bracketed] words."_ With controls present, _"key phrases are the content and controls are the manner."_ An empty `Lead[]` omits the block entirely; with neither leads nor controls, `completeStory` sends the plain `STORY_REQUEST` instead of a steered message.

**Math, honestly.** There is no attention mask and no logit bias. "Lock" here is a _semantic emphasis prior_: selecting and repeating a phrase, and marking one word in brackets, shifts the conditional distribution of the next tokens without touching the mechanism. The only quantities involved are (a) the number of tokens the phrase adds to the context, and (b) the salience marked by the bracket, which is a symbol the model is instructed to read as emphasis — not an operator. The lead also feeds the menu request (`context.leads`) and the relevance scorer, so its effect is at least consistent across the three calls.

The one measurable relationship: `Lead` carries no strength. Emphasis is binary — in the box or not — unlike controls, which carry a gain. Giving leads a per-lead weight would make the two halves of `Steering` commensurable, and would need a new prompt convention to say what a weighted phrase means.

### 4.3 Future vector steering

The core feature; detailed mechanically in §5–§8. The lifecycle, with the function that owns each transition:

| Stage  | Trigger                                           | Function                               | Resulting state                                  |
| ------ | ------------------------------------------------- | -------------------------------------- | ------------------------------------------------ |
| spawn  | double-press-and-hold the main knob               | `spawn`                                | knob at the hand, `isDragging`, menu requested   |
| choose | drag `≥ 96 px` past touching                      | `updateCandidate` → `choose`           | `dimension` set, knob becomes _tuning_           |
| tune   | drag                                              | `drag` → `settle`                      | `place {swing, distance}` → `Control`            |
| drop   | release beyond touching the main knob             | `drop` → `startTracking`               | `tracking {control, origin}`                     |
| track  | text changes                                      | `follow` → `tracker.realizedUnderKnob` | `confidence ∈ [0,1]`                             |
| pin    | `confidence ≥ 0.8` in the sentence under the knob | `pin`                                  | excluded from `controls()`, parked in the margin |
| retire | knob moves back before the pinned sentence        | `follow` → `remove`                    | gone                                             |

Two asymmetries are deliberate: **choosing is categorical** (a sector, committed at a gate) while **tuning is continuous** (two clamped scalars); and **dropping docks the knob in page space** — it keeps its `point` and its `place`, so it holds its setting when the main knob moves away, rather than travelling with the knob like a satellite.

The value of a control is spoken, not numeric — `valueOf` returns one of five grades for a scale, or the selected option for a choice — so the model receives language and the reader receives language, and only the machine's copy is a number.

### 4.4 Realtime re-generation

**What you see.** Dragging the main knob scrubs through text instantly, forward (revealing generated words) and back (discarding them). Text keeps arriving past the knob so a scrub forward never stalls.

**Mechanism.** The shown text is _always_ the first `n` words of the generated text: `layoutLines(prepared, caret, width)` walks lines only up to the caret. Everything beyond is "the future". That single invariant makes scrubbing free — no re-render of unseen text, no separate model.

- `BUFFER_WORDS = 300` keeps a lookahead. `topUp()` regenerates when `countWords(text) − shownCount < 300`.
- A drag back past `restCount` calls `stream.truncate(count)` **immediately** and sets `isRegenerationHeld`; top-ups are blocked until the knob rests (`DWELL_MS = 100`), so dragging backwards does not fight the generator.
- Any steering change sets `isFutureStale`; the next dwell calls `regenerateFuture()`, which truncates to the knob and generates with the new `Steering`.
- `stream.generate` is single-flight: a second call returns `"busy"` rather than queueing.
- Live mode expands an empty or partial prefix to a full story opening (`expandToStoryStart`), and `openingWords` makes `truncate` a no-op inside that opening — otherwise scrubbing back would delete the story the opening was expanded to.
- Echo suppression: the model sometimes restarts the last words; `withoutEcho` compares up to `MAX_ECHO_WORDS = 6` bare (lower-cased, punctuation-stripped) words and trims a matching suffix.

**Math.**

- **Latency vs throughput.** `activity()` separates `firstChunkMs = firstChunkAt − startedAt` from `wordsPerSecond = words·1000/(lastChunkAt − firstChunkAt)`, counting only words after the first chunk. The UI therefore reports time-to-first-token and streaming speed as independent readings, which is the only way the two are actionable.
- **Invalidation predicate.** `count < restCount` → discard. `restCount` is a _monotone low-water mark_ updated on dwell, which gives hysteresis: tiny back-and-forth jitter does not destroy the buffer, a deliberate drag does.
- **Phase accumulator.** Revealing words is `carry += rate·dt; words = floor(carry); carry −= words` — a Bresenham-style accumulator, so fractional word-per-frame rates do not lose or duplicate words.
- **Backoff series.** A top-up that adds no words waits `retryMs` and doubles: 1, 2, 4, 8, 16, 16 … seconds (`MAX_RETRY_MS`), reset to 1 s on any successful addition. Total wait is bounded, and a failing source is retried forever without hammering.
- **One writer.** `active`/`id` in `text-stream` enforce mutual exclusion and let a superseded generation be identified; `abort` is the only way text is cut, so there is never a stale append.

### 4.5 Status tray and instrumentation

Six readings in three zones: `rate` (w/s), `latency` (ms), `words` with `+buffer`, `boxes`, `steer`, `pin`. Every field has a fixed `ch` width so the centered tray never shifts as digits come and go.

Math: `buffer = countWords(stream.text) − shownCount` (clamped at 0); the main knob's ring shows `b = min(1, buffer/300)` **ceiling-quantized to sixths**, `lit = ⌈6b⌉/6`, so a segment lights only when that sixth is complete — optimistic rounding, because the reader cares that words are coming, not how many. While generating, the ring's arc turns orange and the inner sweep spins. On a future knob, `--fill` carries strength while tuning and confidence while tracking — the main knob's own `--fill` is the hold sweep.

### 4.6 Sound

Native Web Audio, built per event and disconnected when done; `MAX_VOICES = 48` caps polyphony, and the bed schedules 100 ms ahead every 25 ms so main-thread stalls do not stutter it.

Two mappings carry real information:

- **Pitch → value.** A pentatonic basis: `note(d) = 329.63 · 2^⌊d/5⌋ · [1, 9/8, 5/4, 3/2, 5/3][d mod 5]`, so `d=0` is E4, `d=5` E5, `d=10` E6, `d=15` E7. Across the fan, a graduation at fraction `f` sounds `330·2^(2f)` Hz — two octaves over 120°. A realization score sounds `note(5 + round(10·confidence))`, so confidence is audible as one of eleven degrees. The strength ruler's clicks scale in gain by `step/steps`.
- **Pan → position.** `panAt(x) = 2(x − scrollX)/innerWidth − 1`, clamped and scaled by `PAN_WIDTH = 0.85` so nothing sits fully to one side. Every sound is spatialised where it happened on the page.

The word tick is a rate-limited queue rather than one sound per word: with a lag budget of 160 ms and a minimum spacing of 25 ms, at most `⌊160/25⌋+1 = 7` ticks play per move, spaced `clamp(room/count, 25, 30)` ms; a new move that finds the queue full discards what has not been heard. Gain falls with drag speed (`0.1·(1 − 0.3·speed)`), so fast scrubbing is quieter, not louder.

### 4.7 Custom pointer

The OS cursor is hidden (`html[data-cursor="custom"]`) once a mouse or pen moves; a touch switches it back. The layer is `pointer-events: none` and never intercepts anything.

- **Crosshair** is drawn straight from each pointer event (never snapped), so it always says where the hand is.
- **Field.** Every target within `RANGE_PX = 120` frames itself: `near = smoothstep(⟦1 − d/120⟧)`, where `smoothstep(x) = x²(3−2x)`; the nearest is fully opaque, the rest at 60 %, and only the nearest is labelled above `LABEL_NEAR = 0.6`. Nearness also wakes the element via a `--near` custom property, which drives its own opacity/scale in CSS.
- **Tether** past the knob: dashed line to the nearest target's _nearest edge_, `opacity = 0.3 + 0.7·smoothstep(⟦1 − d/260⟧)`, inset 9 px from the hand.
- **Steering vector** while pulling: the line from knob to hand, inset 9 px at both ends, with `⌊g/5⌋` perpendicular ticks spaced uniformly at `along = 9 + (len−18)(i+1)/(count+1)` — a ruler whose density is the remaining word gap. The readout shows `+g words · r w/s`. When the aim is _behind_ the knob the line turns dashed and grey; this is the only state in which the gesture is a hint rather than an action.
- **Outline.** For a multi-line block, corner brackets sit at the four defining corners and a contour hairline follows the ragged shape, each line's top/bottom placed halfway between adjacent lines (`(prev.bottom + next.top)/2`) so blocks tile without gaps.

The distance used everywhere is Euclidean `hypot`, and `near` is a smoothstep rather than a linear ramp for one reason: it is flat at both ends, so targets do not flicker at the edge of range and do not pop at contact.

### 4.8 Mode switch and keys

Sim→flight opens a `<dialog>` asking for both keys, prefilled from `localStorage`; submitting stores them and reloads with `?live=true`. Flight→sim reloads without the parameter. The reload is the mode boundary precisely because the sources are chosen at module init — there is no runtime swap path, and adding one would mean threading six source pairs through `main.ts` instead of two ternaries.

---

## 5. How a gesture becomes a coordinate

All UI geometry is 2D and lives in page coordinates (`Point = {x, y}`, `src/point.ts`), with the document scroll folded in.

### 5.1 The fan

A future knob is created by pressing and holding the main knob (`onPressAndHold`: 100 ms sweep delay + 400 ms; only the second press of a double press, within 400 ms and 8 px, can hold). It is then dragged; while it has no dimension it is _choosing_, afterwards it is _tuning_.

The fan spans `2·SWING_RADIANS = 2π/3` (120°) either side of an axis `α`. `axisFor` (`src/text/fan-axis.ts`) picks the direction nearest straight down whose sampled rim fits the viewport:

```
α* = argmin_{α ∈ {0, ±π/12, ±2π/12, …, ±π}}  Σ_{j=0..12} overflow(α − π/3 + j·π/18)

overflow(φ) = max(0, L − x_φ) + max(0, x_φ − R) + max(0, T − y_φ) + max(0, y_φ − B)
x_φ = c_x + sin(φ)·(rim + 48),   y_φ = c_y + cos(φ)·(rim + 48)
```

with margins `L/R = 96 px`, `T/B = 16 px` from the visible viewport. The objective is **L1** (sum of overflows), not squared error: a single overhanging label is penalised linearly, so the fit tolerates one bad label rather than rotating the whole fan to fix it. Ties break toward straight down, because candidate 0 is first in the list and `indexOf(min)` returns the earliest.

`rim = R_m + r_k + 200`, the radius at which strength reaches 100 %.

### 5.2 Choosing (tier 1) → tuning (tier 2)

Menu fetch is _preloaded on dwell_, not on spawn, so by the time the hold completes the menu is usually in hand. While choosing:

- `beyond = r − (R_m + r_k)`;
- below `MENU_DEAD_ZONE_PX = 24` there is no candidate;
- above it, `candidate = optionIndexAt(menu.length, p)` — the sector the knob points into;
- at `MENU_GATE_PX = 96` the knob is carried through the gate and the candidate is committed (`choose`).

The gate is a threshold, not a spring, and crossing it is _irreversible while the knob lives_: it changes the kind of signal from categorical (which axis) to continuous (how much). The dead zone exists so that spawning a knob and wiggling it cannot commit a dimension by accident.

### 5.3 Tuning

Once committed, the same `place` yields both coordinates, and the HUD (`src/text/future-hud.ts`) becomes a two-axis readout:

- **across** the fan: value. A scale gets 41 gradations (40 intervals) numbered every 10, printed `.00 .25 .50 .75 1.00`; a choice gets `n` equal sectors with a highlighted arc.
- **outward** from the rim: strength. Faint arcs at 25 / 50 / 75 %, and the link to the knob is a ruler of 10 steps, each mark drawn where the knob's _edge_ would be at that strength (`reach − knob.radius`).

Both are read _only_ from the drag position, clamped — never from velocity, so a flick and a slow drag to the same point produce the same control. Velocity affects sound alone (`DRAG_SPEED_FULL = 1.2 px/ms`).

`settle()` is the debounce for the vector: it fires `onChange` only when the rendered setting (`"value|strengthLevel"`) changes. Because values quantize to 5 grades × 3 levels, most pixel movement costs nothing downstream.

### 5.4 The input-side steering vector

Pressing the page _ahead_ of the main knob pulls the knob toward the hand (`src/text/pointer.ts`):

```
g = words ahead of the knob at the hand's aim
rate = clamp(2.5·g, 3, 40)          words/second
carry += rate·dt ;  words = floor(carry) ;  carry −= words
```

so the knob closes a fixed _share_ of the remaining gap per second, bounded to 3–40 w/s. That is exponential approach: further away moves faster, near arrives gently, and it never overshoots. One tick per 5 words is drawn on the vector, mirroring the strength ruler's tick language.

---

## 6. Mathematical underpinnings

Six mechanisms recur across features. Each is stated exactly, with the file that owns it.

### 6.1 Normalization taxonomy

"Normalization" in this codebase means six different things. Conflating them makes the code look inconsistent when it is not.

| Kind             | Map                                                                                                                      | Where                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| **Domain**       | `x ↦ ⟦(x − lo)/(hi − lo)⟧`: angle `[−π/3, π/3] → [0,1]`; radius `[R_m+r_k, R_m+r_k+200] → [0,1]`                         | `positionOf`, `strengthOf`                             |
| **Angle**        | `θ ↦ atan2(sin θ, cos θ)`: principal value, so swing wraps across ±π rather than jumping                                 | `wrapped`                                              |
| **Response**     | `score/(L−1)` for an `L`-level decision question → `[0,1]`                                                               | `live-relevance.ts`, `live-influence.ts`               |
| **Distribution** | min–max stretch, then the contrast curve `σ`                                                                             | `withContrast`, `sCurve`                               |
| **Text**         | whitespace collapse, punctuation stripping (`bareWord`), sentence trimming; word and sentence spans via `Intl.Segmenter` | `story-layout.ts`, `segments.ts`, `live-completion.ts` |
| **Signal**       | pan `→ [−0.85, 0.85]`; gain `→ [0,1]`; buffer `→ [0,1]`                                                                  | `engine.ts`, `main.ts`                                 |

The important one is **distribution**. Raw decision-model scores cluster near the middle, so two sentences at 0.42 and 0.46 would look identical on a 10-segment meter. `withContrast` fixes this in two steps:

```
stretch:  x' = range > 0.1 ? (x − min)/range : x          // only when there is signal to stretch
sharpen:  σ(x') = x'^2.5 / (x'^2.5 + (1 − x')^2.5)        // smooth step, σ(0)=0, σ(½)=½, σ(1)=1
```

`σ` is a logistic-like S-curve bounded to `[0,1]` with no free parameters beyond the exponent; it is applied _per request_, so scores stay comparable within a rail refresh but not across refreshes. That is a deliberate trade: the rail answers "which line matters most now", not "how does this line compare to one from a minute ago".

Note the `range > 0.1` guard: with no real spread, stretching would amplify noise to the full scale, so the raw values pass through and the meter stays dim.

### 6.2 Quantization maps

Everything the model sees is quantized, which is what keeps the interesting state space small.

| Quantity                          | Levels   | Rule                                                                                      |
| --------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| scale position → words            | 5        | `<0.2` very low, `<0.4` somewhat low, `≤0.6` midway, `≤0.8` somewhat high, else very high |
| strength → word                   | 3        | `<⅓` slight, `<⅔` moderate, else strong                                                   |
| fan → sector                      | `n`      | `min(n−1, ⌊p·n⌋)`                                                                         |
| strength → ruler / ticks          | 10       | `⌊s·10⌋`, capped at 10                                                                    |
| scale position → graduation index | 41 marks | `round(p·40)`, numerals every 10                                                          |
| buffer → ring                     | 6        | `⌈6b⌉/6`                                                                                  |
| influence → meter                 | 10       | `1 + round(9·S)`                                                                          |
| relevance → numeral               | 4        | `score/3`, printed `.00`–`1.0`                                                            |

The composite value space of a control is therefore `5 × 3 = 15` states for a scale and `n × 3` for a choice — the reason a drag can move continuously while triggering a bounded number of regenerations.

Two boundary quirks are intentional and worth preserving: `gradeIndexOf` is closed at 0.6 and 0.8 (`≤`) but open at 0.2 and 0.4 (`<`), so exact midpoints lean high; and `optionIndexAt` clamps, so `p = 1` lands in the last sector rather than out of range.

### 6.3 Geometry

**Polar encoding.** A knob's place is a complex number in disguise:

```
z = dx + i·dy ,   r = |z| = hypot(dx, dy) ,   θ = arg z = atan2(dx, dy) − α
```

`atan2(dy, dx)` would put 0 on the +x axis; the app uses `atan2(dx, dy)` so 0 is straight _down_, matching the screen's reading direction. `α` rotates that into the fit direction from §5.1. Position is then a linear map of `θ` onto `[0,1]` and strength a linear map of `r`. Encoding is injective except for the clamps at the fan edges and beyond 200 px, and it is _stateless_: the control is a pure function of the last drag point.

**Segment clipping.** Links between knobs are drawn between circumferences, not centres (`linkBetween`): if `d ≤ R₁ + R₂` there is no line; otherwise the endpoints are `P₁ + (P₂−P₁)·R₁/d` and `P₁ + (P₂−P₁)·(d−R₂)/d`. This is why links never touch the knobs they connect, and why a knob dragged onto another disappears into it.

**Gutter packing.** Pinned and parked knobs are laid out in the right margin by a greedy scan: sort by anchor `y`, then

```
y_i = max(anchor_i, bottom + GAP + h_i/2) ,   bottom ← y_i + h_i/2
```

which is the classic interval-layout relaxation — each item is placed at its preferred position or pushed down just enough to clear the previous one. Labels are wrapped to `room − knob − 4·GAP` so a long sentence name cannot push the knob off-screen.

**Line fitting.** `layoutLines` walks lines up to the caret, cutting the final line at `caret.x`, and drops a line whose measured width exceeds the target plus `1/64 px` (the layout engine's own fit tolerance). That single tolerance is what allows a line that exactly fills the column to be considered present rather than overflowed.

### 6.4 Dynamics

**Exponential approach (the pull).** With gain `k = 2.5 s⁻¹`, gap `g` obeys

```
dg/dt = −clamp(k·g, 3, 40)   ⇒   g(t) = g₀·e^(−t/τ),  τ = 1/k = 0.4 s
```

for the linear band, with a 3 w/s floor (a 1-word gap still takes ~⅓ s, so the last word is not teleported) and a 40 w/s ceiling (fast enough to cross a page in a second, while the 300-word buffer keeps it fed). The discrete implementation is the phase accumulator of §4.4, which reproduces this to within one word.

**Dwell as a debounce.** `restartDwell` is a trailing-edge debounce of 100 ms on _every_ state change, and it carries a generation counter (`dwellCount`) so callbacks deferred by an older dwell are dropped. This is what turns continuous hand motion into discrete model calls, and it is the difference between a usable app and a rate-limit ban.

**Hysteresis by low-water mark.** `restCount` only moves on dwell. Back-and-forth jitter smaller than the last rest point therefore cannot truncate anything, while a deliberate drag back can. This is a one-sided Schmitt trigger implemented with a scalar rather than thresholds.

**Monotone latch.** Pinning is one-way: once `confidence ≥ 0.8`, the knob is out of the vector. There is no un-pin except deleting the knob or moving the main knob back before the sentence. That asymmetry is what makes the margin a _record_ of what happened rather than another editable surface.

### 6.5 Projection and aggregation

Three scorers produce `[0,1]` values; all are decision-model questions, normalised, then cached by exact key.

```
realization:  P(sentence delivers control)          type "noul" → confidence
relevance:    score(keyword vs tip) / 3             type "score", 4 levels
influence:    score(sentence vs focus) / 3          type "score", 4 levels
```

Below that, aggregation is arithmetic:

- **Line strength** is the overlap-weighted mean of sentence scores (§4.1) — a normalised inner product against the line's indicator.
- **Realization under the knob** is not aggregated at all: it is the score of _the one sentence_ the knob currently sits in, which is why it can change discontinuously as the knob crosses a boundary. `sentenceUnderKnob` uses `endOf(combined, sentence) ≥ knobAt`, i.e. the first sentence whose last non-whitespace character is at or past the knob.
- **Confidence is cached by `(control, sentence)`**, so the same sentence is never scored twice for the same control. The cache is **FIFO, not LRU** — eviction takes `map.keys().next().value`, the oldest insertion — because re-scoring an old sentence is not worth a reordering cost. Caps: 1000 realization, 500 relevance, 50 connection.

### 6.6 Composition: from sparse vector to prompt

The forward map is discrete and lossy at three points: `settle` (5 × 3), `valueOf` (5 words), and the model's own reading of those words. What survives is a _conditioned distribution_, not a coefficient. Practically:

```
prompt = CONTROLS(controls) ⊕ KEY PHRASES(leads) ⊕ STORY SO FAR(prefix)
```

with each control rendered as `name: value (strength)` plus, for a choice, its option list. The strength word is the gain, and the system prompt defines its semantics operationally: strong dominates every sentence, moderate is a clear influence throughout, slight appears in one or two touches and "must never set the overall character of the passage". That last clause is doing real work: it prevents a slight control from being read as a weak-but-global style instruction, which is what a naive reading of "strength" would produce.

In the simulator the composition _is_ arithmetic, and it is the clearest statement of intent in the repo:

```ts
randomWord = () => (Math.random() < 0.25 && pick(steeredWords)?.()) || pick(DICTIONARY)
// per control: if (Math.random() >= strength) return undefined
//             scale:   Math.random() < position ? high : low
//             choice:  options[optionIndexAt(n, position)]
```

Each control is a mixture component with weight `strength` and a within-component bias `position`; leads are components with weight 1. The simulated text is therefore a genuine sample from a mixture whose parameters are the control values — the live path is the same intention expressed in language.

### 6.7 What independence would require

The app's substitute for decorrelation is _name inequality_: `takenOf()` removes dimensions whose `name` is already in use, and the menu prompt is asked for "independent axes … most consequential first". That prevents duplicates, not collinearity. Two axes can be near-parallel in effect while being differently named (`tension` and `pace` can move together), and nothing detects it.

A real diagnostic is cheap to run offline and needs no change to the app:

1. Fix a prefix. Apply control `i` alone at `s = 1`, `p = 1`. Generate `n` samples.
2. Score each sample against every control's realization question, giving `M_ij = E[delivery of j | control i applied]`.
3. Report the condition number `κ(M) = σ_max/σ_min`. `κ ≈ 1` means the authored basis behaves orthogonally; `κ ≫ 1` means some axes are redundant and the menu is offering the reader two knobs for one effect.

That matrix is also the empirical stand-in for the covariance: `MᵀM` is the Gram matrix of the effects, and its eigenvectors (equivalently the right singular vectors of `M`) _are_ the directions this UI should be offering. §12.2 takes that idea to its conclusion.

---

## 7. The forward pipeline, end to end

```
hold main knob
   └─ futureKnobs.spawn ──► DimensionSource(menu)          [context: text + leads + taken]
        └─ drag past gate ──► choose(dimension)
             └─ drag ──────► place {swing, distance}
                  └─ settle ──► onChange = invalidateFuture
                       └─ restartDwell (100 ms quiet)
                            └─ isFutureStale ──► regenerateFuture()
                                 ├─ stream.regenerate(shownCount, "steering changed", steering())
                                 │     ├─ abort in-flight generation
                                 │     ├─ cut text to the knob
                                 │     └─ TextSource.complete(prefix, steering, signal)
                                 │           └─ live: steeredUserMessage → Cerebras stream
                                 └─ afterStreaming: attention.prefetch, futureKnobs.preload
```

Three decisions make this feel realtime:

1. **Dwell, not input events.** Nothing is regenerated while the hand moves. Dragging a knob across ten graduations costs one regeneration.
2. **Always regenerate from the knob.** `regenerate(count)` truncates to the shown word count, so the steered passage begins exactly where the reader is looking. Steering never rewrites text the reader can already see.
3. **The continuation is asked first.** `afterStreaming` gates menu prefetch and keyword highlighting behind `stream.streaming()`, because all live calls share one API key's rate limit and the continuation is what the reader waits for.

### 7.1 What the model receives

```ts
function steeredUserMessage(prefix, { leads, controls }) {
  const blocks = [
    ["KEY PHRASES", leads.map(({ before, keyword, after }) => `${before}[${keyword}]${after}`)],
    ["CONTROLS", controls.map(controlLine)], // "tension: very strained (strong)"
    ["STORY SO FAR", [prefix]],
  ]
  return blocks.filter(([, lines]) => lines.length).map(...).join("\n\n")
}
```

Empty blocks are omitted, and when nothing is steered at all `completeStory` sends the plain `STORY_REQUEST` with the raw prefix instead of this message — so the two paths cannot drift into a half-steered prompt. The system prompt (`STEERED_SYSTEM_PROMPT`) is where the semantics of the basis live: key phrases set **content**, controls set **manner**, strength is explicitly separated from value, and the model is told to infer what an axis means from its name and poles. The prompt also carries a worked example, which is the closest thing in the repo to a calibration set.

### 7.2 The buffer and invalidation state machine

`src/text/main.ts` keeps `BUFFER_WORDS = 300` generated words past the knob and tops up whenever fewer remain. Three flags keep it coherent:

- `restCount` — words shown where the knob last rested (the low-water mark of §6.4).
- `isRegenerationHeld` — set when a drag back discarded text; blocks top-ups until the knob rests.
- `isFutureStale` — set by any steering change; the next dwell regenerates instead of topping up.

`stream.truncate` / `regenerate` abort the in-flight `AbortController`; the `complete` iterable must stop on abort (it does, via `delay(ms, signal)` or `fetch(…, {signal})`). Only one generation runs at a time — `generate` returns `"busy"` rather than queueing. Top-up failures back off 1 s → 16 s: a source that adds no words is retried, not hammered.

---

## 8. The reverse pipeline: does the text actually obey?

This is what makes the system a _control loop_ rather than a prompt form. Dropping a tuned knob starts **tracking**:

```ts
knob.tracking = { control: `${name}: ${value}`, origin: story.text.length, controller }
```

Note what is tracked: **the value, not the strength** (`labelOf` omits it). Strength shapes the prompt; delivery is judged on the value alone.

`createRealizationTracker` then:

1. debounces 300 ms and takes the complete sentences from `origin`, up to `MAX_SENTENCES = 20`;
2. sends the 3 sentences before `origin` as context, plus each unscored sentence, and asks one question per sentence;
3. caches by `[control, sentence]`, so streaming and scrubbing only ask about genuinely new text;
4. is abortable per knob, and re-scored on every render via `follow(story)` (the 300 ms debounce keeps caret moves cheap).

Live scoring is a Gemini **decision** question (`type: "noul"`, "Does sentence [n] deliver what the CONTROL asks for?") returning a calibrated confidence in `[0,1]` — a probability, not a completion. That is the closest thing in the repo to a projection: a scalar measuring how much of the intended axis is present in an observed sentence.

`follow` then pins:

```
confidence ≥ REALIZED_CONFIDENCE (0.8)  →  pin(knob, sentence)
```

Pinned means: excluded from `controls()`, unlinked, labelled, placed in the right gutter level with its sentence's first character, and no longer draggable. A pinned knob is deleted when the knob moves back before its sentence (`story.text.length < knob.pinned.start`). Realized history is therefore _not_ re-fed to the model — it is evidence, not a constraint.

This closes the loop visually: the knob's `--fill` shows strength while tuning and confidence while tracking (`isRealizing`), so the same dial reads "how much I asked for" then "how much I got". The transition itself is audible (`sounds.handOff`, `sounds.realized`, `sounds.pin`).

### 8.1 The other two projections

Both use the same decision-model primitive and are shown on the left rail, not fed back into the prompt:

- **Keyword relevance**: each attention box's keyword scored against the sentence under the knob (`tip`), 4-level `score` question → `/3`. Debounced 300 ms, cached by `[tip, lead]`, and the previous tip's score is shown while the new one is measured — stale-while-revalidate applied to a semantic score.
- **Sentence influence**: sentences scored against either the tip (400 ms debounce) or a hovered box's phrase (150 ms), 4 levels → `/3`, 20 sentences, cache 50. Per-line strength is the score weighted by character overlap with each line, then contrast-stretched.

The two debounces differ by focus: a hovered phrase is a deliberate act and gets answered fast (150 ms), while the tip changes with every knob movement and must settle first (400 ms).

---

## 9. Text geometry: turning prose into coordinates

The app never renders a textarea. `#text` is a single element with `white-space: pre`, laid out by `@chenglou/pretext` into lines; the main knob's caret is `{line, x}`.

```
layoutLines(prepared, caret, width)   // lines 0..caret.line, the last cut at caret.x
caretAt(point, metrics)               // line = floor((y − top) / lineHeight), x = pageX − left
pointAt(caret, metrics)               // y = top + (line + .5) · lineHeight
```

Mechanical consequences worth knowing before touching layout:

- Moving the knob is `moveTo(point)` → update caret → `render()`. `render` rebuilds the DOM text only when it differs, so caret moves are cheap.
- `caretAfterWords(n)` walks lines counting words until it can compute the x that shows exactly `n` words — used by `pullToward` and by `tipRect` (the brackets around the last word shown).
- Character offsets are the universal currency for everything semantic. `text-offsets.ts` maps offset ↔ DOM point across child text nodes; `segments.ts` uses `Intl.Segmenter` for word and sentence spans. Sentence spans **tile the whole text including trailing whitespace**, which is what makes `sentenceUnderKnob` a simple `findIndex`.
- `storyLayoutOf(lines, fullText)` is the join between display and generation: `text` (shown, newlines as spaces), `content` (shown, newlines kept), `combined` (shown + generated past the knob, whitespace collapsed). Every scorer works on `combined`; every DOM range works on `text`.
- The three representations are kept consistent by construction, not by reconciliation: `combined` is rebuilt from the same word count that produced `text`, so a scorer can never see text the reader cannot.

---

## 10. Module map and seams

`src/text/main.ts` is a composition only: it queries the DOM, constructs modules, and wires callbacks. All state machines live in modules that close over their state and return small objects (no classes, per AGENTS.md).

| Module                                                       | Owns                                                                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `main.ts`                                                    | composition, caret, buffer, dwell, invalidation flags, zone routing, rail refresh                                      |
| `text-stream.ts`                                             | single-flight generation, abort, truncate/regenerate, timing, `streaming()` waiters                                    |
| `completion.ts` / `live-completion.ts`                       | `TextSource`, simulated and live; prompt assembly; echo suppression                                                    |
| `dimension.ts`                                               | the `Dimension` / `Control` model and its quantization (`optionIndexAt`, `gradeIndexOf`, `valueOf`, `strengthLevelOf`) |
| `simulated-dimension.ts` / `live-dimension.ts`               | `DimensionSource`: the catalog and its selection                                                                       |
| `future-knobs.ts`                                            | knob lifecycle, placement, gate, settle, tracking, pinning, gutter                                                     |
| `future-hud.ts` / `fan-axis.ts` / `links.ts`                 | fan rendering, axis fit, circle-to-circle link geometry                                                                |
| `realization-tracker.ts`                                     | scoring queue, cache, confidence under the knob                                                                        |
| `attention-knobs.ts` / `attention.ts`                        | shaded boxes, their geometry, prefetched generation                                                                    |
| `keyword-relevance.ts` / `connections.ts`                    | the two projection scores and their caches                                                                             |
| `left-rail.ts`                                               | score → 10-segment meters, contrast stretch, orange diffs                                                              |
| `story-layout.ts` / `segments.ts` / `caret.ts` / `layout.ts` | spans, sentences, caret math, line fitting                                                                             |
| `pointer.ts`                                                 | custom cursor, target nearness, the input steering vector                                                              |
| `sound/*`                                                    | Web Audio voices, 48-voice cap, panned by page x                                                                       |

### The six seams

Each is a function type with a simulated and a live implementation passed into `main.ts`. Abstract only where implementations really vary — these do.

| Seam                | Signature (abridged)                                                              | Simulated                  | Live                  |
| ------------------- | --------------------------------------------------------------------------------- | -------------------------- | --------------------- |
| `TextSource`        | `complete(prefix, steering, signal): AsyncIterable<string>` (+ optional `expand`) | `completion.ts`            | `live-completion.ts`  |
| `AttentionSource`   | `(text, signal) => AsyncIterable<AttentionBox>`                                   | `simulated-attention.ts`   | `live-attention.ts`   |
| `DimensionSource`   | `(ctx, signal) => AsyncIterable<Dimension>`                                       | `simulated-dimension.ts`   | `live-dimension.ts`   |
| `RealizationSource` | `(request, signal) => AsyncIterable<Realization>`                                 | `simulated-realization.ts` | `live-realization.ts` |
| `RelevanceSource`   | `(request, signal) => AsyncIterable<Relevance>`                                   | `simulated-relevance.ts`   | `live-relevance.ts`   |
| `InfluenceSource`   | `(sentences, focus, signal) => AsyncIterable<Influence>`                          | `simulated-influence.ts`   | `live-influence.ts`   |

All async work is an `AsyncIterable` taking an `AbortSignal`; all of them are cancellable, and the callers abort aggressively (new menu context, new focus, knob deleted, generation superseded).

---

## 11. Invariants and hazards

Load-bearing; a change that breaks one produces subtle wrongness rather than a crash.

1. **`text` equals the element's text with newlines collapsed to spaces.** Attention box indexing, keyword underlines, and the pinned-sentence highlight all depend on it.
2. **Sentence spans tile `combined`, trailing whitespace included.** `isComplete` adds the last-sentence punctuation test, because the final span has no successor to prove it ended.
3. **Never rewrite text before the knob.** `truncate` guards with `openingWords`, so cutting inside an expanded opening is a no-op unless `count === 0` — otherwise live mode would delete the story its opening was expanded to.
4. **A generation must reject or return when its signal aborts.** `text-stream` converts throws-after-abort into `"aborted"`; a source that ignores the signal leaks a second writer into the same string.
5. **`controls()` excludes pinned knobs.** Pinning is the only way a control leaves the vector without the knob disappearing.
6. **Coordinates are clamped at the source.** `positionOf` / `strengthOf` clamp to `[0,1]`; the HUD clamps swing only for drawing, and sound reads the _unclamped_ drag so a knob held past the fan still ticks.
7. **`settle` compares the rendered setting, not the raw numbers.** Emitting on every pointermove would regenerate on every pixel.
8. **Live menu selection is validated against the catalog.** `dimensionOf` rejects unknown names, wrong label counts, and labels over 3 words, then backfills from the catalog so a garbled model reply still yields a usable menu.
9. **Echo is suppressed by suffix matching.** `withoutEcho` compares up to 6 bare words; the model's first word must continue, never repeat, the prefix.
10. **API calls are serialized behind the continuation.** Anything else competes for the same rate limit and pushes time-to-first-chunk up, which the tray reports in milliseconds.
11. **Contrast is per request, not global.** Scores are not comparable across rail refreshes; do not persist them as if they were.
12. **Caches evict FIFO.** Re-setting an existing key does not refresh its position, so a hot key can still be evicted; the caps are sized for the session's text, not for a corpus.

---

## 12. Extension recipes

### 12.1 Add a semantic axis (cheapest, highest leverage)

Add an entry to `CATALOG` in `src/text/live-dimension.ts` (and to `DIMENSIONS` in `simulated-dimension.ts` to keep sim/live in parity). Two rules:

- The axis must be describable in ≤ 3 words per pole; `dimensionOf` enforces this.
- The axis should vary independently of the others. This is where the eigenvector intent actually lives: independence is an authoring discipline, since nothing measures it. A `focus` axis with per-story options shows the pattern for axes whose poles are data, not constants.

No other file changes. Menu, HUD, prompt, tracking, pinning, rail and sound all derive from the `Dimension` shape.

### 12.2 Replace the authored basis with real eigenvectors (activation steering)

This is the substantive upgrade the README's conjecture points at, and the code is already shaped for it.

**Discovery.** For a corpus of prompts on one task, capture hidden states `h ∈ R^d` at a chosen layer, centre them, and form `C = (1/n) Σ (h − μ)(h − μ)ᵀ`. The top `k` eigenvectors of `C` (power iteration, Lanczos, or `eigsh`) are the dominant directions of variation — the _learned_ version of the current catalog. Normalise each: `v̂_i = v_i / ‖v_i‖`. Choose `k` by cumulative explained variance `Σ_{i≤k} λ_i / Σ λ_i` (0.8–0.9 is a reasonable target), which also tells you how many knobs the UI should show; today that number is a constant.

**Naming.** A dimension needs a human label and two pole labels, because the UI is language. Get them once per `v̂_i` by projecting a handful of contrasting samples and asking a model to name the contrast. Cache the name with the vector; this is a build-time artifact, not a runtime call.

**Coordinates.** The knob's `p ∈ [0,1]` maps to a signed coefficient:

```
c_i = (2p − 1) · s · scale_i ,    scale_i = std of the projection onto v̂_i in the corpus
```

Keep `s` as the gain and `p` as the direction — the UI needs no change. The `scale_i` factor is what makes strengths comparable across axes, which is impossible today: "75 % tension" and "75 % pace" are not in the same units, and nothing in the current design could make them so.

**Recomposition.** Inject at generation time:

```
h ← h + Σ_i c_i v̂_i
```

for the chosen layer on every forward pass, or once at the prompt's final token. This replaces `F` (the prompt strings) with arithmetic, and makes `Steering` a genuine vector: `Σ c_i v̂_i` is now meaningful, comparable, and additive across sessions.

**What has to change in this repo.**

1. `Dimension` grows an optional direction (`{ kind: "direction"; poles; vectorId }`) — `src/text/dimension.ts`.
2. A new `DimensionSource` backed by the artifact instead of `CATALOG`.
3. `Control` gains a numeric `coefficient` derived from `(position, strength)` — or `TextSource` receives the raw `Control[]` and applies the injection itself.
4. A new `TextSource` that can steer at the hidden-state level. Cerebras chat completions cannot; this needs a local or hosted inference path exposing activations. **This is the real blocker, and it is infrastructure, not UI.**
5. `RealizationSource` stays exactly as is — the confidence loop already measures whether the text obeyed, and it works for directions as well as words.

The key architectural point: **items 1–4 are additive.** Nothing in the knob, HUD, tracking, rail or cache layer assumes dimensions are strings. `positionOf` / `strengthOf` are already the encoder; `controls()` is already the sparse vector; `realization` is already the verifier. The authored basis was a stand-in for an unavailable one, and the surrounding machinery was built to outlive it.

The diagnostic of §6.7 is the bridge: run it first, on the current text-only system. If `κ(M)` is already near 1, the authored basis is doing its job and the upgrade buys units and additivity rather than better control. If `κ` is large, the menu is duplicating axes, and no amount of prompt engineering will fix it.

### 12.3 Swap the verifier

`RealizationSource` is one function. Replace Gemini's `noul` question with a local classifier, a regex for a specific axis ("does the sentence contain dialogue?"), or a human rating in a study. Keep the contract (`AsyncIterable<Realization>`, honour the signal) and the pinning loop keeps working. The `REALIZED_CONFIDENCE = 0.8` threshold is the single knob for how eagerly controls are retired.

### 12.4 Save, share, and compose vectors

`Control[]` is JSON-serialisable today. Serialise `{ dimension, position, strength }` keyed by dimension name plus a version, and restore by looking names up in the catalog. Two saved vectors then compose per dimension name — a strength-weighted mean of positions, strengths combined by `max` (or summed and clamped) — which is a defensible rule but _not_ addition: with word-based dimensions there is no shared space for a sum to live in.

With the directions of §12.2 the same operation becomes literal vector addition, `Σ c_i v̂_i + Σ c′_j v̂_j`, because both sides are expressed in one orthonormal basis. That is the concrete user-facing payoff of the upgrade: presets, A/B comparison of two futures, and subtraction ("less of that") all become well-defined, and none of them need model work beyond the injection itself.

### 12.5 Apply the pattern to another medium

The repo's own community section shows this happening (`Orbital Strike`, a DJ system). The transferable part is the four-stage contract, not the text code:

```
gesture → (position, strength) on a named axis → composed instruction → projection score → pin/retire
```

Any medium with (a) tunable named qualities, (b) a generator that accepts natural language, and (c) a way to score delivery can reuse `dimension.ts`, `future-knobs.ts`, `realization-tracker.ts` and `left-rail.ts` nearly unchanged.

---

## 13. Constants worth knowing

| Constant                            | Value        | Meaning                                                  |
| ----------------------------------- | ------------ | -------------------------------------------------------- |
| `SWING_RADIANS`                     | `π/3`        | half-width of the fan; 120° total value range            |
| `STRENGTH_RANGE_PX`                 | 200          | pixels from rim to 100 % strength                        |
| `MENU_DEAD_ZONE_PX`                 | 24           | no candidate nearer than this                            |
| `MENU_GATE_PX`                      | 96           | carry the knob this far past touching to commit          |
| `GRADUATIONS` / `NUMBERED_EVERY`    | 40 / 10      | scale rim marks                                          |
| `RULER_STEPS`                       | 10           | strength ticks along the link                            |
| `REALIZED_CONFIDENCE`               | 0.8          | pinning threshold                                        |
| `STEERED_SHARE`                     | 0.25         | simulator's share of steered words                       |
| `BUFFER_WORDS`                      | 300          | speculative words kept past the knob                     |
| `DWELL_MS`                          | 100          | quiet time before regenerating/top-up                    |
| `PULL_RATE` / `MIN_WPS` / `MAX_WPS` | 2.5 / 3 / 40 | input steering vector's approach rate and bounds         |
| `RANGE_PX` / `TETHER_RANGE_PX`      | 120 / 260    | pointer nearness and tether reach                        |
| `WORDS_PER_TICK`                    | 5            | vector ruler density                                     |
| `REQUEST_DELAY_MS`                  | 300          | realization debounce                                     |
| `MAX_SENTENCES`                     | 20           | sentences scored per realization request                 |
| `CONTRAST`                          | 2.5          | rail's s-curve exponent                                  |
| `MAX_ECHO_WORDS`                    | 6            | suffix overlap suppressed before a continuation is shown |
| `RETRY_MS` → `MAX_RETRY_MS`         | 1000 → 16000 | empty top-up backoff                                     |
| `PAN_WIDTH` / `MAX_VOICES`          | 0.85 / 48    | sound spatialisation and polyphony caps                  |

---

## 14. Summary

The app is a realtime control loop over a text generator, built to feel like steering a ship:

- **Input** — a 2D gesture becomes a pair of scalars on a named axis; the fan's angle and radius _are_ the encoder, and the pull toward the hand is exponential approach with a 0.4 s time constant.
- **Decomposition** — a small, authored, mutually exclusive catalog of dimensions stands in for an eigenbasis. Independence is a design property, not a measured one; name-exclusion is the only decorrelation mechanism.
- **Recomposition** — the sparse vector is rendered into natural language and conditions generation. Quantized to 5 × 3 levels, so most drag motion is free, and _conditioned_ rather than summed, so "strength" is a semantic instruction rather than a coefficient.
- **Verification** — a decision model scores whether each generated sentence delivered the value, and the control is retired (pinned) at 0.8 confidence, leaving a visible record in the margin. This is the app's only true projection, and the only place where a machine checks that the reader's intent survived the round trip.
- **Continuity** — a one-directional text stream, speculatively buffered 300 words ahead, invalidated by dwell with a low-water mark for hysteresis, single-flight so the reader's continuation always has priority.

The linear algebra is the design's north star and the code's absent layer. Everything between `positionOf` and `realization` is written so that swapping a word-based basis for a numeric one changes the sources, not the interaction.
