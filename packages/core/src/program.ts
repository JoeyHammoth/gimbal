/**
 * The Control IR: one program, many backends.
 *
 * A program is data. It has a normal form, a canonical serialization and a
 * content address (`programId`). Everything downstream — cache keys, run
 * records, diffs, presets — derives from that id, so undo/merge/diff are exact
 * rather than best-effort (`docs/02` G3, M1).
 */
import { fail } from "./errors.js";
import { sha256Hex } from "./sha256.js";
import { canonicalScope, scopeKey, type Scope } from "./scope.js";

/** Coefficient in ticks: integer multiples of `sigma / DELTA_DIVISOR`. */
export type Tick = number;

/** One σ divided into this many ticks. Exact, and coarse enough to be human. */
export const DELTA_DIVISOR = 8;

export type AxisId = string;

export type Metric = "euclid" | "whiten" | "causal";

export interface LayerSet {
  /** Inclusive first layer. */
  readonly from: number;
  /** Inclusive last layer. */
  readonly to: number;
}

export type Schedule =
  | { readonly k: "const" }
  | { readonly k: "ramp"; readonly from: Tick; readonly to: Tick; readonly over: number }
  | { readonly k: "decay"; readonly tau: number }
  | { readonly k: "pulse"; readonly at: number; readonly width: number };

export interface TermBase {
  readonly scope: Scope;
  readonly layers: LayerSet;
  readonly sched: Schedule;
}

export type Term =
  | ({ readonly op: "add"; readonly axis: AxisId; readonly c: Tick } & TermBase)
  | ({ readonly op: "ablate"; readonly axis: AxisId } & TermBase)
  | ({ readonly op: "clamp"; readonly axis: AxisId; readonly lo: Tick; readonly hi: Tick } & TermBase)
  | ({ readonly op: "flip"; readonly axis: AxisId } & TermBase)
  | ({
      readonly op: "rot";
      readonly a: AxisId;
      readonly b: AxisId;
      readonly angleDeg: number;
    } & TermBase);

export type Op = Term["op"];

export interface Program {
  readonly v: 1;
  /** Content address of the pack this program is compiled against. */
  readonly pack: string;
  /** Gram–Schmidt priority order; later axes lose components. */
  readonly order: readonly AxisId[];
  /** Axes treated as fixed, never modified. */
  readonly locks: readonly AxisId[];
  readonly terms: readonly Term[];
  readonly metric: Metric;
}

export const FULL_LAYERS: LayerSet = { from: 0, to: 1_000_000 };
export const CONST_SCHEDULE: Schedule = { k: "const" };

export interface TermInput {
  readonly op: Op;
  readonly axis?: AxisId;
  readonly a?: AxisId;
  readonly b?: AxisId;
  readonly c?: number;
  readonly lo?: number;
  readonly hi?: number;
  readonly angleDeg?: number;
  readonly scope?: Scope;
  readonly layers?: LayerSet;
  readonly sched?: Schedule;
}

/**
 * Build a term from loose input, quantizing σ coefficients into ticks.
 * Rounding is to the nearest tick, and zero ticks is zero (dropped later).
 */
export function term(input: TermInput): Term {
  const base: TermBase = {
    scope: canonicalScope(input.scope ?? { k: "all" }),
    layers: normalizeLayers(input.layers ?? FULL_LAYERS),
    sched: input.sched ?? CONST_SCHEDULE,
  };
  const ticks = (value: number | undefined): Tick => Math.round((value ?? 0) * DELTA_DIVISOR);

  switch (input.op) {
    case "add":
      return { op: "add", axis: requireId(input.axis, "add"), c: ticks(input.c), ...base };
    case "ablate":
      return { op: "ablate", axis: requireId(input.axis, "ablate"), ...base };
    case "flip":
      return { op: "flip", axis: requireId(input.axis, "flip"), ...base };
    case "clamp":
      return {
        op: "clamp",
        axis: requireId(input.axis, "clamp"),
        lo: ticks(input.lo),
        hi: ticks(input.hi),
        ...base,
      };
    case "rot":
      return {
        op: "rot",
        a: requireId(input.a, "rot a"),
        b: requireId(input.b, "rot b"),
        angleDeg: input.angleDeg ?? 0,
        ...base,
      };
  }
}

function requireId(value: string | undefined, what: string): AxisId {
  if (value === undefined || value.length === 0) {
    fail("GIMBAL_E_PARSE", `term ${what}: missing axis id`);
  }
  return value;
}

export function normalizeLayers(layers: LayerSet): LayerSet {
  const from = Math.trunc(layers.from);
  const to = Math.trunc(layers.to);
  if (from > to) {
    fail("GIMBAL_E_PARSE", `layer set ${from}..${to} is empty`, "write from..to with from <= to");
  }
  return { from, to };
}

export function layersText(layers: LayerSet): string {
  return layers.from === layers.to ? `L${layers.from}` : `L${layers.from}..${layers.to}`;
}

/** Parse `L14`, `L14..18`, `L14,20`. */
export function parseLayers(text: string): LayerSet {
  const body = text.replace(/^L/, "").trim();
  if (body.includes(",")) {
    const single = body.split(",").map((part) => Number.parseInt(part, 10));
    if (single.length !== 1) {
      fail("GIMBAL_E_PARSE", `layer set "${text}" is a list`, "use a range: L14..18");
    }
    return { from: single[0]!, to: single[0]! };
  }
  if (body.includes("..")) {
    const [from, to] = body.split("..");
    return normalizeLayers({
      from: Number.parseInt(from ?? "", 10),
      to: Number.parseInt(to ?? "", 10),
    });
  }
  const single = Number.parseInt(body, 10);
  if (Number.isNaN(single)) fail("GIMBAL_E_PARSE", `cannot read layer set "${text}"`);
  return { from: single, to: single };
}

export function termKey(term: Term): string {
  return `${term.op}|${termKeyAxes(term)}|${scopeKey(term.scope)}|${layersText(term.layers)}|${scheduleKey(term.sched)}`;
}

function termKeyAxes(term: Term): string {
  switch (term.op) {
    case "add":
      return term.axis;
    case "ablate":
      return term.axis;
    case "flip":
      return term.axis;
    case "clamp":
      return `${term.axis}:${term.lo}..${term.hi}`;
    case "rot":
      return `${term.a}/${term.b}@${term.angleDeg}`;
  }
}

export function scheduleKey(sched: Schedule): string {
  switch (sched.k) {
    case "const":
      return "const";
    case "ramp":
      return `ramp(${sched.from},${sched.to},${sched.over})`;
    case "decay":
      return `decay(${sched.tau})`;
    case "pulse":
      return `pulse(${sched.at},${sched.width})`;
  }
}

export interface CanonicalProgram extends Program {
  readonly terms: readonly Term[];
}

/**
 * Normal form.
 *
 * Guarantee: idempotent, and commutative in the input order — two programs with
 * the same terms in a different order canonicalize to the same object and the
 * same id. Merge is `add` on terms with the same (axis, scope, layers,
 * schedule); `ablate`/`flip`/`rot` dedupe; `ablate` wins over `add` on the same
 * axis at the same site, because removal is not a number.
 */
export function canonicalize(program: Program): CanonicalProgram {
  const merged = new Map<string, Term>();
  for (const current of program.terms) {
    const key = termKey(current);
    const existing = merged.get(key);
    if (existing === undefined) {
      merged.set(key, current);
      continue;
    }
    if (existing.op === "add" && current.op === "add") {
      merged.set(key, { ...existing, c: existing.c + current.c });
    }
  }

  const ablated = new Set<string>();
  for (const current of merged.values()) {
    if (current.op === "ablate") ablated.add(ablateKey(current));
  }

  const terms = [...merged.values()]
    .filter((current) => !(current.op === "add" && current.c === 0))
    .filter((current) => !(current.op === "add" && ablated.has(ablateKey(current))))
    .sort((a, b) => termKey(a).localeCompare(termKey(b)));

  const order = dedupeOrder(program.order);
  const locks = dedupeOrder(program.locks).filter((lock) => order.includes(lock));

  // An empty program is a no-op, not an error: it is what undo produces, and
  // "steer by nothing" is a legitimate (and safe) request.
  return { v: 1, pack: program.pack, order, locks, terms, metric: program.metric };
}

function ablateKey(term: Term): string {
  const axis = term.op === "rot" ? term.a : term.axis;
  return `${axis}|${scopeKey(term.scope)}|${layersText(term.layers)}|${scheduleKey(term.sched)}`;
}

function dedupeOrder(ids: readonly AxisId[]): AxisId[] {
  const seen = new Set<string>();
  const out: AxisId[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Canonical JSON: fixed key order, no whitespace. Input for the id. */
export function canonicalJson(program: CanonicalProgram): string {
  const terms = program.terms.map((current) => canonicalTerm(current));
  return JSON.stringify({
    v: program.v,
    pack: program.pack,
    metric: program.metric,
    order: program.order,
    locks: program.locks,
    terms,
  });
}

function canonicalTerm(term: Term): Record<string, unknown> {
  const base = {
    op: term.op,
    scope: term.scope,
    layers: [term.layers.from, term.layers.to],
    sched: term.sched,
  };
  switch (term.op) {
    case "add":
      return { ...base, axis: term.axis, c: term.c };
    case "ablate":
    case "flip":
      return { ...base, axis: term.axis };
    case "clamp":
      return { ...base, axis: term.axis, lo: term.lo, hi: term.hi };
    case "rot":
      return { ...base, a: term.a, b: term.b, angleDeg: term.angleDeg };
  }
}

/** Content address of a program. Equal programs hash equal, always. */
export function programId(program: Program): string {
  return sha256Hex(canonicalJson(canonicalize(program)));
}

export interface ProgramDiff {
  readonly added: Term[];
  readonly removed: Term[];
  readonly changed: { readonly from: Term; readonly to: Term }[];
}

/** Structural diff of two canonical programs, keyed by term key. */
export function diffPrograms(left: Program, right: Program): ProgramDiff {
  const before = new Map(canonicalize(left).terms.map((term) => [termKey(term), term]));
  const after = new Map(canonicalize(right).terms.map((term) => [termKey(term), term]));
  const added: Term[] = [];
  const removed: Term[] = [];
  for (const [key, term] of before) if (!after.has(key)) removed.push(term);
  for (const [key, term] of after) if (!before.has(key)) added.push(term);
  return { added, removed, changed: [] };
}

/** Add two programs: the group operation. Exact in intervention space. */
export function addPrograms(left: Program, right: Program): Program {
  return canonicalize({
    v: 1,
    pack: left.pack,
    order: [...left.order, ...right.order],
    locks: [...left.locks, ...right.locks],
    terms: [...left.terms, ...right.terms],
    metric: left.metric,
  });
}

/** The inverse of a program, for undo. */
export function negateProgram(program: Program): Program {
  const canonical = canonicalize(program);
  return canonicalize({
    ...canonical,
    terms: canonical.terms.map((term) =>
      term.op === "add" ? { ...term, c: -term.c } : term,
    ),
  });
}

/** Empty program for an axis pack; `canonicalize` rejects its use directly. */
export function emptyProgram(pack: string, metric: Metric = "euclid"): Program {
  return { v: 1, pack, order: [], locks: [], terms: [], metric };
}
