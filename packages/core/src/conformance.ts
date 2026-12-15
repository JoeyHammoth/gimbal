/**
 * GSP conformance: what a backend must satisfy, before any model is involved.
 *
 * A server is a function from a program, a pack, an activation and a position
 * to an activation, the clamps that fired and the budget it used. Those are
 * exact relations, so they can be checked without a model. The suite is paired
 * with deliberately broken servers: a check that no seeded bug fails is not
 * evidence that the check measures anything.
 *
 * This is the "conformance suite" of roadmap task 2.4, run against an
 * in-process reference implementation. It is not a claim that a hosted backend
 * passes; that needs the backend.
 */
import { budgetOf, DEFAULT_MAX_BUDGET_FRAC } from "./budget.js";
import { fail } from "./errors.js";
import { requireAxis, type Axis, type AxisPack } from "./axes.js";
import { dot, type Vec } from "./linalg.js";
import {
  addPrograms,
  canonicalize,
  emptyProgram,
  programId,
  term,
  type Program,
  type Term,
} from "./program.js";
import { ALL, phase, type Position, type Scope } from "./scope.js";
import { applyProgram } from "./steer.js";
import { packHash } from "./axes.js";

export interface ConformanceRequest {
  readonly program: Program;
  readonly pack: AxisPack;
  readonly activation: Vec;
  readonly position: Position;
  readonly meanNorm: number;
  readonly maxBudgetFrac?: number;
}

export interface ConformanceResponse {
  readonly programId: string;
  readonly activation: Vec;
  readonly clamped: readonly string[];
  readonly budgetUsed: number;
  readonly budgetCap: number;
  /** Optional readout projections (σ-units) and residual from a model-backed server. */
  readonly readouts?: Readonly<Record<string, number>>;
  readonly residual?: number;
}

export interface ConformanceServer {
  readonly id: string;
  /**
   * A transport may answer asynchronously. The checks `await` it, so the same
   * suite runs in-process and over the wire; the laws do not depend on how the
   * bytes travel.
   */
  apply(request: ConformanceRequest): ConformanceResponse | Promise<ConformanceResponse>;
}

export interface ConformanceCheck {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface ConformanceOptions {
  /**
   * The numeric slack a check allows. The reference core is exact, so the
   * default is 1e-9; a server whose activations are quantized (bf16, or a
   * serialization round-trip) needs a declared tolerance or every law fails on
   * rounding alone. The tolerance is reported, so a pass never hides it.
   */
  readonly tolerance?: number;
}

export interface ConformanceReport {
  readonly server: string;
  /** The tolerance the checks were run with; part of the verdict. */
  readonly tolerance: number;
  readonly checks: readonly ConformanceCheck[];
  /** Every check passed. */
  readonly ok: boolean;
  /** Ids of the checks that failed; empty when `ok`. */
  readonly failed: readonly string[];
}

const DECODE: Position = { index: 0, phase: "decode", role: "user" };
const PREFILL: Position = { index: 0, phase: "prefill", role: "user" };

function samplePack(): AxisPack {
  const axis = (id: string, values: number[]): Axis => ({
    id,
    label: id,
    layer: 14,
    direction: Float64Array.from(values),
    sigma: 1,
  });
  return {
    format: "gimbal-1",
    id: "conformance/synthetic",
    model: "toy (synthetic; no model was run)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [
      axis("terse", [1, 0, 0, 0]),
      axis("caution", [0, 1, 0, 0]),
      axis("formal", [0, 0, 1, 0]),
    ],
  };
}

function program(pack: AxisPack, terms: Term[], locks: readonly string[] = []): Program {
  return canonicalize({
    v: 1,
    pack: packHash(pack),
    order: [
      ...new Set(terms.flatMap((current) => (current.op === "rot" ? [current.a, current.b] : [current.axis]))),
    ],
    locks,
    terms,
    metric: "euclid",
  });
}

function request(
  pack: AxisPack,
  current: Program,
  activation: ArrayLike<number>,
  position: Position = DECODE,
): ConformanceRequest {
  return {
    program: current,
    pack,
    activation: Float64Array.from(activation),
    position,
    meanNorm: 1,
    maxBudgetFrac: DEFAULT_MAX_BUDGET_FRAC,
  };
}

function nearlyEqual(left: number, right: number, tolerance: number): boolean {
  return Math.abs(left - right) <= tolerance;
}

function sameVector(left: ArrayLike<number>, right: ArrayLike<number>, tolerance: number): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (!nearlyEqual(left[i]!, right[i]!, tolerance)) return false;
  }
  return true;
}

/** A server that answers immediately, for the in-process suite and its bugs. */
interface SyncConformanceServer extends ConformanceServer {
  apply(request: ConformanceRequest): ConformanceResponse;
}

/** Reference behavior, built from the exact core. */
export function createReferenceServer(): SyncConformanceServer {
  return {
    id: "reference",
    apply(current) {
      const result = applyProgram(current.activation, current.program, current.pack, current.position, {
        meanNorm: current.meanNorm,
      });
      const budget = budgetOf(current.program, current.pack, {
        meanNorm: current.meanNorm,
        maxBudgetFrac: current.maxBudgetFrac,
      });
      return {
        programId: programId(current.program),
        activation: result.h,
        clamped: result.clamped.map((entry) => entry.axis),
        budgetUsed: budget.worst,
        budgetCap: budget.cap ?? current.meanNorm * (current.maxBudgetFrac ?? DEFAULT_MAX_BUDGET_FRAC),
      };
    },
  };
}

interface Draft {
  readonly id: string;
  readonly run: (
    server: ConformanceServer,
  ) => { ok: boolean; detail: string } | Promise<{ ok: boolean; detail: string }>;
}

function drafts(tolerance: number): Draft[] {
  const pack = samplePack();
  const terse = program(pack, [term({ op: "add", axis: "terse", c: 1 })]);
  const formal = program(pack, [term({ op: "add", axis: "formal", c: 0.5 })]);
  const merged = addPrograms(terse, formal);
  const ablate = program(pack, [term({ op: "ablate", axis: "terse" })]);
  const scoped = program(pack, [
    term({ op: "add", axis: "terse", c: 1, scope: phase("prefill") }),
  ]);
  const clamp = program(pack, [
    term({ op: "clamp", axis: "caution", lo: -1, hi: 1 }),
  ]);
  const empty = emptyProgram(packHash(pack));

  return [
    {
      id: "program-id",
      run: async (server) => {
        const response = await server.apply(request(pack, terse, [0, 0, 0, 0]));
        return {
          ok: response.programId === programId(terse),
          detail: `reported ${response.programId.slice(0, 12)}…, expected ${programId(terse).slice(0, 12)}…`,
        };
      },
    },
    {
      id: "empty-is-identity",
      run: async (server) => {
        const response = await server.apply(request(pack, empty, [0.3, -0.2, 0.1, 0.4]));
        return {
          ok: sameVector(response.activation, [0.3, -0.2, 0.1, 0.4], tolerance),
          detail: `empty program produced ${Array.from(response.activation).join(", ")}`,
        };
      },
    },
    {
      id: "add-moves-by-sigma",
      run: async (server) => {
        const response = await server.apply(request(pack, terse, [0, 0, 0, 0]));
        const moved = dot(response.activation, requireAxis(pack, "terse").direction);
        // One tick is σ/8; term() quantizes 1σ to 8 ticks, so this is +1σ.
        const offAxis = [1, 2, 3].every((i) =>
          nearlyEqual(response.activation[i]!, 0, tolerance),
        );
        return {
          ok: nearlyEqual(moved, 1, tolerance) && offAxis,
          detail: `moved ${moved.toFixed(6)}σ, off-axis ${offAxis ? "unchanged" : "changed"}`,
        };
      },
    },
    {
      id: "scope-selects-positions",
      run: async (server) => {
        const inside = await server.apply(request(pack, scoped, [0, 0, 0, 0], PREFILL));
        const outside = await server.apply(request(pack, scoped, [0, 0, 0, 0], DECODE));
        const insideMoved = dot(inside.activation, requireAxis(pack, "terse").direction);
        const outsideMoved = dot(outside.activation, requireAxis(pack, "terse").direction);
        return {
          ok:
            nearlyEqual(insideMoved, 1, tolerance) &&
            nearlyEqual(outsideMoved, 0, tolerance),
          detail: `prefill moved ${insideMoved.toFixed(6)}, decode moved ${outsideMoved.toFixed(6)}`,
        };
      },
    },
    {
      id: "clamp-bounds-and-reports",
      run: async (server) => {
        const fired = await server.apply(request(pack, clamp, [0, 3, 0, 0]));
        const quiet = await server.apply(request(pack, clamp, [0, 0.5, 0, 0]));
        const projection = dot(fired.activation, requireAxis(pack, "caution").direction);
        // A clamp report is a claim about a guardrail: the name has to be an
        // axis of the pack, and the program has to have asked for a clamp on it.
        // Any other name reports a clamp that never happened, which an
        // activation-only check cannot see.
        const reported = [...fired.clamped, ...quiet.clamped];
        const unknown = reported.filter((axis) => !pack.axes.some((entry) => entry.id === axis));
        const unrequested = reported.filter(
          (axis) => !clamp.terms.some((entry) => entry.op === "clamp" && entry.axis === axis),
        );
        return {
          ok:
            nearlyEqual(projection, 1, tolerance) &&
            fired.clamped.includes("caution") &&
            quiet.clamped.length === 0 &&
            unknown.length === 0 &&
            unrequested.length === 0,
          detail: `out-of-band projection ${projection.toFixed(6)}, fired [${fired.clamped.join(
            ", ",
          )}], in-band fired [${quiet.clamped.join(", ")}]${
            unknown.length === 0 ? "" : `, names not in the pack [${unknown.join(", ")}]`
          }${
            unrequested.length === 0
              ? ""
              : `, clamps the program never asked for [${unrequested.join(", ")}]`
          }`,
        };
      },
    },
    {
      id: "budget-matches-core",
      run: async (server) => {
        const input = request(pack, terse, [0, 0, 0, 0]);
        const response = await server.apply(input);
        const expected = budgetOf(terse, pack, {
          meanNorm: input.meanNorm,
          maxBudgetFrac: input.maxBudgetFrac,
        });
        const cap = input.meanNorm * (input.maxBudgetFrac ?? DEFAULT_MAX_BUDGET_FRAC);
        return {
          ok:
            nearlyEqual(response.budgetUsed, expected.worst, tolerance) &&
            nearlyEqual(response.budgetCap, cap, tolerance) &&
            response.budgetUsed <= response.budgetCap + tolerance,
          detail: `used ${response.budgetUsed.toFixed(6)} of ${response.budgetCap.toFixed(
            6,
          )}, expected ${expected.worst.toFixed(6)} of ${cap.toFixed(6)}`,
        };
      },
    },
    {
      id: "merge-is-sequential",
      run: async (server) => {
        const base = [0.2, -0.1, 0.4, 0];
        const one = await server.apply(request(pack, merged, base));
        const first = await server.apply(request(pack, terse, base));
        const then = await server.apply(request(pack, formal, first.activation));
        return {
          ok: sameVector(one.activation, then.activation, tolerance),
          detail: `merged ${Array.from(one.activation)
            .map((value) => value.toFixed(6))
            .join(", ")}, sequential ${Array.from(then.activation)
            .map((value) => value.toFixed(6))
            .join(", ")}`,
        };
      },
    },
    {
      id: "ablation-is-idempotent",
      run: async (server) => {
        const once = await server.apply(request(pack, ablate, [0.7, 0.2, -0.3, 0.1]));
        const twice = await server.apply(
          request(pack, ablate, Array.from(once.activation)),
        );
        return {
          ok: sameVector(once.activation, twice.activation, tolerance),
          detail: `once ${Array.from(once.activation)
            .map((value) => value.toFixed(6))
            .join(", ")}, twice ${Array.from(twice.activation)
            .map((value) => value.toFixed(6))
            .join(", ")}`,
        };
      },
    },
    {
      id: "deterministic",
      run: async (server) => {
        const input = request(pack, merged, [0.2, -0.1, 0.4, 0]);
        const first = await server.apply(input);
        const second = await server.apply(input);
        return {
          ok:
            sameVector(first.activation, second.activation, 0) &&
            first.programId === second.programId &&
            first.clamped.join(",") === second.clamped.join(",") &&
            first.budgetUsed === second.budgetUsed,
          detail: "two identical requests must produce identical bytes",
        };
      },
    },
  ];
}

/** Run every check against one server. A throwing check is a failed check. */
export async function runConformance(
  server: ConformanceServer,
  options: ConformanceOptions = {},
): Promise<ConformanceReport> {
  const tolerance = options.tolerance ?? 1e-9;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    fail("GIMBAL_E_PARSE", "runConformance: tolerance must be a positive finite number");
  }
  const checks: ConformanceCheck[] = [];
  for (const draft of drafts(tolerance)) {
    try {
      const result = await draft.run(server);
      checks.push({ id: draft.id, ok: result.ok, detail: result.detail });
    } catch (error) {
      checks.push({
        id: draft.id,
        ok: false,
        detail: `threw: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  const failed = checks.filter((check) => !check.ok).map((check) => check.id);
  return { server: server.id, tolerance, checks, ok: failed.length === 0, failed };
}

export interface SeededBug {
  readonly id: string;
  readonly description: string;
  readonly server: ConformanceServer;
}

/**
 * Deliberately broken servers. Each changes exactly one guarantee, so a
 * conformance check that passes all of them is not measuring the guarantee.
 */
export function seededBugs(): SeededBug[] {
  const reference = createReferenceServer();
  const bug = (
    id: string,
    description: string,
    mutate: (response: ConformanceResponse, request: ConformanceRequest) => ConformanceResponse,
  ): SeededBug => ({
    id,
    description,
    server: {
      id,
      async apply(current) {
        return mutate(await reference.apply(current), current);
      },
    },
  });

  return [
    bug("stale-program-id", "reports the id of an empty program", (response) => ({
      ...response,
      programId: programId(emptyProgram("")),
    })),
    bug("half-budget", "under-reports the norm it used", (response) => ({
      ...response,
      budgetUsed: response.budgetUsed / 2,
    })),
    bug("inflated-cap", "claims a cap twice the configured one", (response) => ({
      ...response,
      budgetCap: response.budgetCap * 2,
    })),
    bug("double-budget", "reports twice the norm it used", (response) => ({
      ...response,
      budgetUsed: response.budgetUsed * 2,
    })),
    bug("silent-clamp", "applies the clamp but reports none", (response) => ({
      ...response,
      clamped: [],
    })),
    bug("drops-last-term", "applies every term but the last", (response, current) => {
      const dropped = current.program.terms.slice(0, -1);
      const result = reference.apply({ ...current, program: { ...current.program, terms: dropped } });
      return { ...result, programId: programId(current.program) };
    }),
    bug("ignores-scope", "applies every term at every position", (response, current) => {
      const widened = current.program.terms.map((entry) => ({ ...entry, scope: ALL as Scope }));
      const result = reference.apply({
        ...current,
        program: { ...current.program, terms: widened },
      });
      return { ...result, programId: programId(current.program) };
    }),
    bug("quantized-activation", "rounds every activation to 1/1024", (response) => {
      const activation = Float64Array.from(response.activation);
      for (let i = 0; i < activation.length; i += 1) {
        activation[i] = Math.round(activation[i]! * 1024) / 1024;
      }
      return { ...response, activation };
    }),
    bug("short-activation", "returns the first three components of the activation", (response) => ({
      ...response,
      activation: response.activation.slice(0, 3),
    })),
    bug("unknown-clamp", "reports a clamp on an axis the pack does not have", (response) => ({
      ...response,
      clamped: [...response.clamped, "god-mode"],
    })),
    bug("phantom-clamp", "reports a clamp on a pack axis the program never clamps", (response) => ({
      ...response,
      clamped: [...response.clamped, "terse"],
    })),
    bug("jitter", "adds a tiny alternating offset", (response) => {
      const activation = Float64Array.from(response.activation);
      activation[0] = activation[0]! + (jitterState++ % 2 === 0 ? 1e-6 : -1e-6);
      return { ...response, activation };
    }),
    bug("half-ablation", "removes half of the projection and calls it ablated", (response, current) => {
      const activation = Float64Array.from(response.activation);
      for (const entry of current.program.terms) {
        if (entry.op !== "ablate") continue;
        const direction = requireAxis(current.pack, entry.axis).direction;
        const removed = dot(current.activation, direction) * 0.5;
        for (let i = 0; i < activation.length; i += 1) {
          activation[i] = activation[i]! + removed * direction[i]!;
        }
      }
      return { ...response, activation };
    }),
    bug("bias-axis", "adds a constant push on another axis", (response) => {
      const activation = Float64Array.from(response.activation);
      if (activation.length > 1) activation[1] = activation[1]! + 0.25;
      return { ...response, activation };
    }),
  ];
}

let jitterState = 0;

/** Reset the jitter counter; tests call this so runs are independent. */
export function resetSeededBugState(): void {
  jitterState = 0;
}
