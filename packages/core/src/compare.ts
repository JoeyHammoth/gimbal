/**
 * Compare programs, exactly.
 *
 * The Cockpit's A/B/n view answers one narrow question: do these compiled
 * programs ask for the same thing? It answers it over the Control IR, not over
 * model output. Coefficients are compared in integer ticks, so two programs
 * that differ by one tick are reported as different and no float tolerance
 * invents agreement. Non-add terms are listed as operations per axis: a clamp
 * is not a coefficient and must not be compared as if it were zero.
 *
 * Guarantee: `values` are exact signed tick totals for `add` terms; `sigma` is
 * that total divided by `DELTA_DIVISOR`. Two programs compare equal only when
 * their ids are equal and every axis total and operation list is equal.
 */
import { fail } from "./errors.js";
import { DELTA_DIVISOR, programId, type Program, type Term } from "./program.js";

export interface AxisComparison {
  readonly axis: string;
  /** Net `add` coefficient per program, in ticks. Exact integers. */
  readonly ticks: readonly number[];
  /** `ticks / DELTA_DIVISOR`, for display in σ units. */
  readonly sigma: readonly number[];
  /** Non-`add` operations per program, in canonical term order. */
  readonly ops: readonly (readonly string[])[];
  readonly differing: boolean;
}

export interface ProgramComparison {
  readonly programIds: readonly string[];
  /** The pack all programs were compiled against. */
  readonly pack: string;
  readonly axes: readonly AxisComparison[];
  /** Axis ids whose coefficient total or operation list differs. */
  readonly differing: readonly string[];
  readonly same: boolean;
}

function axisOf(term: Term): string[] {
  switch (term.op) {
    case "rot":
      return [term.a, term.b];
    default:
      return [term.axis];
  }
}

function describeOp(term: Term): string {
  switch (term.op) {
    case "add":
      return `add ${term.c}t`;
    case "ablate":
      return "ablate";
    case "flip":
      return "flip";
    case "clamp":
      return `clamp(${term.lo}t..${term.hi}t)`;
    case "rot":
      return `rot(${term.angleDeg}°)`;
  }
}

/**
 * Compare two or more canonical programs compiled against the same pack.
 *
 * A different pack is refused rather than compared: coefficients in σ units
 * mean different things on different packs, so a table across them would be a
 * number with no common unit.
 */
export function comparePrograms(programs: readonly Program[]): ProgramComparison {
  if (programs.length < 2) {
    fail("GIMBAL_E_PARSE", "comparePrograms: need at least two programs");
  }
  const pack = programs[0]!.pack;
  for (const [index, program] of programs.entries()) {
    if (program.pack !== pack) {
      fail(
        "GIMBAL_E_PARSE",
        `comparePrograms: program ${index} is compiled against pack ${program.pack.slice(0, 12)}…, not ${pack.slice(0, 12)}…`,
        "compare programs compiled against the same pack",
      );
    }
  }

  const ids = new Set<string>();
  for (const program of programs) {
    for (const axis of [...program.order, ...program.terms.flatMap(axisOf)]) ids.add(axis);
  }
  const axes = [...ids].sort((a, b) => a.localeCompare(b));
  const idsOf = programs.map((program) => programId(program));

  const rows = axes.map((axis): AxisComparison => {
    const ticks = programs.map((program) =>
      program.terms.reduce(
        (sum, term) => (term.op === "add" && term.axis === axis ? sum + term.c : sum),
        0,
      ),
    );
    const ops = programs.map((program) =>
      program.terms
        .filter((term) => term.op !== "add" && axisOf(term).includes(axis))
        .map(describeOp)
        .sort(),
    );
    const ticksDiffer = ticks.some((value) => value !== ticks[0]);
    const opsDiffer = ops.some(
      (value) => JSON.stringify(value) !== JSON.stringify(ops[0]),
    );
    return {
      axis,
      ticks,
      sigma: ticks.map((value) => value / DELTA_DIVISOR),
      ops,
      differing: ticksDiffer || opsDiffer,
    };
  });

  const same =
    idsOf.every((id) => id === idsOf[0]) && rows.every((row) => !row.differing);
  return {
    programIds: idsOf,
    pack,
    axes: rows,
    differing: rows.filter((row) => row.differing).map((row) => row.axis),
    same,
  };
}

/** One column label per program: A, B, … in the order supplied. */
export function comparisonLabels(comparison: ProgramComparison): string[] {
  return comparison.programIds.map((_, index) => String.fromCharCode(65 + index));
}

/**
 * The comparison as a fixed text table, for the CLI.
 *
 * A cell is the exact signed tick total, followed by any non-`add` operations
 * on that axis. Nothing is rounded and no column is dropped: a clamp on one
 * program appears as `clamp(…)`, never as an equal coefficient.
 */
export function formatComparison(comparison: ProgramComparison): string {
  const labels = comparisonLabels(comparison);
  const lines = [
    `pack        sha256:${comparison.pack.slice(0, 12)}…`,
    `programs    ${labels
      .map((label, index) => `${label} ${comparison.programIds[index]!.slice(0, 12)}…`)
      .join("  ")}`,
    `axis        ${labels.map((label) => label.padEnd(14)).join("").trimEnd()}`,
  ];
  for (const row of comparison.axes) {
    const cells = row.ticks.map((ticks, index) => {
      const ops = row.ops[index] ?? [];
      const body = `${ticks >= 0 ? "+" : ""}${ticks}t${ops.length === 0 ? "" : ` ${ops.join(" ")}`}`;
      return body.padEnd(14);
    });
    lines.push(`${row.axis.padEnd(11)} ${cells.join("").trimEnd()}`);
  }
  lines.push(
    `RESULT      ${
      comparison.same
        ? `${labels.join(" and ")} are the same program`
        : `differ on ${comparison.differing.join(", ")}`
    }`,
  );
  return lines.join("\n");
}
