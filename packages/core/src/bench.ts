/**
 * `gimbal bench` v0: turn a preregistered config into a run plan.
 *
 * This module does not run a model and does not produce a result. It builds the
 * exact cartesian product the config asks for, gives every cell a content
 * address, and later checks which cells have a Run Record. A missing cell stays
 * missing: it is never filled with a zero, an empty list or the nearest
 * measured point.
 *
 * Guarantee: `planBench` emits one cell per model × condition × seed ×
 * coefficient × layer, in that order, with unique ids; a grid that would repeat
 * a cell is refused rather than deduplicated. `benchCoverage` matches a record
 * only by the plan id and cell id in its `params`, and reports unrelated records
 * separately instead of counting them as evidence.
 */
import { packHash, type AxisPack } from "./axes.js";
import { fail } from "./errors.js";
import { orthogonalize } from "./orthogonalize.js";
import { canonicalize, term, type Program } from "./program.js";
import type { RunRecord } from "./run.js";
import { sha256Hex } from "./sha256.js";
import type { YamlValue } from "./yaml.js";

export type BenchUnits = "raw" | "sigma";
export type BenchOrtho = "none" | "gs" | "lowdin";

export interface BenchModel {
  readonly id: string;
  readonly revision: string;
}

export interface BenchCondition {
  readonly name: string;
  readonly units: BenchUnits;
  readonly ortho: BenchOrtho;
  /** Gram–Schmidt priority order, required only when `ortho` is not `none`. */
  readonly order?: readonly string[];
  /**
   * The axis a cell pushes. Optional in the plan, because planning does not
   * interpret a coefficient; required before a cell can become a program.
   */
  readonly axis?: string;
}

export interface BenchGrid {
  readonly coeffSigma: readonly number[];
  readonly layers: readonly number[];
}

export interface BenchConfig {
  readonly id: string;
  readonly seedSet: readonly number[];
  readonly models: readonly BenchModel[];
  readonly backend: string;
  /** Bare 64-character pack address; `sha256:` is accepted on input. */
  readonly axesPack: string;
  readonly conditions: readonly BenchCondition[];
  readonly grid: BenchGrid;
  readonly metrics: readonly string[];
  readonly judges?: readonly string[];
  readonly out?: string;
}

export interface BenchCell {
  readonly cellId: string;
  readonly model: string;
  readonly revision: string;
  readonly condition: string;
  readonly seed: number;
  readonly coeffSigma: number;
  readonly layer: number;
  readonly units: BenchUnits;
  readonly ortho: BenchOrtho;
  readonly axis?: string;
  readonly order?: readonly string[];
}

export interface BenchCounts {
  readonly models: number;
  readonly conditions: number;
  readonly seeds: number;
  readonly coefficients: number;
  readonly layers: number;
  readonly cells: number;
}

export interface BenchPlan {
  readonly id: string;
  readonly axesPack: string;
  readonly backend: string;
  readonly metrics: readonly string[];
  readonly cells: readonly BenchCell[];
  readonly counts: BenchCounts;
  /** Statements about the plan, not about results. */
  readonly warnings: readonly string[];
}

export interface BenchCellCoverage {
  readonly cell: BenchCell;
  readonly runIds: readonly string[];
}

export interface BenchCoverage {
  readonly cells: readonly BenchCellCoverage[];
  readonly covered: number;
  readonly missing: readonly string[];
  readonly duplicates: readonly string[];
  /** Records in the directory whose params name another bench or cell shape. */
  readonly unrelated: number;
  readonly complete: boolean;
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredMap(value: unknown, where: string): Record<string, unknown> {
  if (!isMap(value)) fail("GIMBAL_E_BENCH", `bench: ${where} must be a mapping`);
  return value;
}

function requiredText(value: unknown, where: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail("GIMBAL_E_BENCH", `bench: ${where} must be a non-empty string`);
  }
  return value;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) {
    fail("GIMBAL_E_BENCH", `bench: ${where} must be a non-empty list`);
  }
  return value;
}

function finiteList(value: unknown, where: string): number[] {
  return list(value, where).map((entry, index) => {
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      fail("GIMBAL_E_BENCH", `bench: ${where}[${index}] must be a finite number`);
    }
    return entry;
  });
}

function integerList(value: unknown, where: string): number[] {
  return finiteList(value, where).map((entry, index) => {
    if (!Number.isInteger(entry)) {
      fail("GIMBAL_E_BENCH", `bench: ${where}[${index}] must be an integer`);
    }
    return entry;
  });
}

function textList(value: unknown, where: string): string[] {
  return list(value, where).map((entry, index) =>
    requiredText(entry, `${where}[${index}]`),
  );
}

function conditionOf(value: unknown, index: number): BenchCondition {
  const map = requiredMap(value, `conditions[${index}]`);
  const name = requiredText(map["name"], `conditions[${index}].name`);
  const units = map["units"];
  if (units !== "raw" && units !== "sigma") {
    fail("GIMBAL_E_BENCH", `bench: conditions[${index}].units must be raw or sigma`);
  }
  const ortho = map["ortho"];
  if (ortho !== "none" && ortho !== "gs" && ortho !== "lowdin") {
    fail("GIMBAL_E_BENCH", `bench: conditions[${index}].ortho must be none, gs or lowdin`);
  }
  const order =
    map["order"] === undefined ? undefined : textList(map["order"], `conditions[${index}].order`);
  if (order !== undefined && ortho === "none") {
    fail(
      "GIMBAL_E_BENCH",
      `bench: conditions[${index}] names an order but ortho is none`,
      "an order only applies to an orthogonalized condition",
    );
  }
  const axis =
    map["axis"] === undefined ? undefined : requiredText(map["axis"], `conditions[${index}].axis`);
  return {
    name,
    units,
    ortho,
    ...(order === undefined ? {} : { order }),
    ...(axis === undefined ? {} : { axis }),
  };
}

/** Parse the prereg config shape documented in `docs/06` §7. */
export function parseBenchConfig(value: YamlValue | unknown): BenchConfig {
  const map = requiredMap(value, "config");
  const known = [
    "id",
    "seed_set",
    "models",
    "backend",
    "axes_pack",
    "conditions",
    "grid",
    "metrics",
    "judges",
    "out",
  ];
  for (const key of Object.keys(map)) {
    if (!known.includes(key)) fail("GIMBAL_E_BENCH", `bench: unknown key "${key}"`);
  }

  const seeds = integerList(map["seed_set"], "seed_set");
  if (seeds.some((seed) => seed < 0)) {
    fail("GIMBAL_E_BENCH", "bench: seed_set cannot contain negative seeds");
  }

  const models = list(map["models"], "models").map((entry, index): BenchModel => {
    const model = requiredMap(entry, `models[${index}]`);
    return {
      id: requiredText(model["id"], `models[${index}].id`),
      revision: requiredText(model["revision"], `models[${index}].revision`),
    };
  });
  if (new Set(models.map((model) => `${model.id}@${model.revision}`)).size !== models.length) {
    fail("GIMBAL_E_BENCH", "bench: models repeat one id and revision");
  }

  const rawPack = requiredText(map["axes_pack"], "axes_pack");
  const axesPack = rawPack.startsWith("sha256:") ? rawPack.slice(7) : rawPack;
  if (!/^[0-9a-f]{64}$/.test(axesPack)) {
    fail(
      "GIMBAL_E_BENCH",
      "bench: axes_pack must be a 64-character sha256 (optionally prefixed sha256:)",
      "a placeholder or a truncated hash would let a run cite a pack it did not use",
    );
  }

  const conditions = list(map["conditions"], "conditions").map(conditionOf);
  const names = new Set<string>();
  for (const condition of conditions) {
    if (names.has(condition.name)) {
      fail("GIMBAL_E_BENCH", `bench: duplicate condition name "${condition.name}"`);
    }
    names.add(condition.name);
  }

  const grid = requiredMap(map["grid"], "grid");
  const coeffSigma = finiteList(grid["coeff_sigma"], "grid.coeff_sigma");
  const layers = integerList(grid["layers"], "grid.layers");
  if (layers.some((layer) => layer < 0)) {
    fail("GIMBAL_E_BENCH", "bench: grid.layers cannot contain negative layers");
  }

  const judges =
    map["judges"] === undefined ? undefined : textList(map["judges"], "judges");
  const out = map["out"] === undefined ? undefined : requiredText(map["out"], "out");

  return {
    id: requiredText(map["id"], "id"),
    seedSet: seeds,
    models,
    backend: requiredText(map["backend"], "backend"),
    axesPack,
    conditions,
    grid: { coeffSigma, layers },
    metrics: textList(map["metrics"], "metrics"),
    ...(judges === undefined ? {} : { judges }),
    ...(out === undefined ? {} : { out }),
  };
}

/** The identity a cell's address covers; field order is fixed. */
function cellIdentity(
  bench: string,
  model: BenchModel,
  condition: string,
  seed: number,
  coeffSigma: number,
  layer: number,
  axis: string | undefined,
  order: readonly string[] | undefined,
): string {
  // Absent fields are omitted, so a config without an axis keeps the address it
  // had before conditions could name one.
  return JSON.stringify({
    bench,
    model: model.id,
    revision: model.revision,
    condition,
    seed,
    coeffSigma,
    layer,
    ...(axis === undefined ? {} : { axis }),
    ...(order === undefined ? {} : { order }),
  });
}

/** Build the exact run plan. No model is called and no result is implied. */
export function planBench(config: BenchConfig): BenchPlan {
  const cells: BenchCell[] = [];
  const seen = new Set<string>();
  for (const model of config.models) {
    for (const condition of config.conditions) {
      for (const seed of config.seedSet) {
        for (const coeffSigma of config.grid.coeffSigma) {
          for (const layer of config.grid.layers) {
            const cellId = sha256Hex(
              cellIdentity(
                config.id,
                model,
                condition.name,
                seed,
                coeffSigma,
                layer,
                condition.axis,
                condition.order,
              ),
            );
            if (seen.has(cellId)) {
              fail(
                "GIMBAL_E_BENCH",
                `bench: grid repeats the cell ${model.id}/${condition.name}/seed ${seed}/${coeffSigma}σ/L${layer}`,
                "remove the duplicate coefficient or layer",
              );
            }
            seen.add(cellId);
            cells.push({
              cellId,
              model: model.id,
              revision: model.revision,
              condition: condition.name,
              seed,
              coeffSigma,
              layer,
              units: condition.units,
              ortho: condition.ortho,
              ...(condition.axis === undefined ? {} : { axis: condition.axis }),
              ...(condition.order === undefined ? {} : { order: condition.order }),
            });
          }
        }
      }
    }
  }

  const warnings: string[] = [];
  for (const condition of config.conditions) {
    if (condition.units === "raw") {
      warnings.push(
        `condition "${condition.name}" uses raw units; its coefficients are not sigma-calibrated`,
      );
    }
  }

  return {
    id: config.id,
    axesPack: config.axesPack,
    backend: config.backend,
    metrics: config.metrics,
    cells,
    counts: {
      models: config.models.length,
      conditions: config.conditions.length,
      seeds: config.seedSet.length,
      coefficients: config.grid.coeffSigma.length,
      layers: config.grid.layers.length,
      cells: cells.length,
    },
    warnings,
  };
}

/**
 * Match Run Records to the plan by the `bench` and `cell` params a writer must
 * record. A directory with no matching records is incomplete, not an empty
 * success.
 */
export function benchCoverage(
  plan: BenchPlan,
  records: readonly RunRecord[],
): BenchCoverage {
  const byCell = new Map<string, string[]>();
  let unrelated = 0;
  for (const record of records) {
    const bench = record.params["bench"];
    const cell = record.params["cell"];
    if (bench !== plan.id || typeof cell !== "string") {
      unrelated += 1;
      continue;
    }
    const list = byCell.get(cell);
    if (list === undefined) byCell.set(cell, [record.runId]);
    else list.push(record.runId);
  }

  const cells = plan.cells.map((cell): BenchCellCoverage => {
    const runIds = byCell.get(cell.cellId) ?? [];
    if (runIds.length === 0) return { cell, runIds: [] };
    return { cell, runIds: [...runIds] };
  });
  const missing = cells.filter((entry) => entry.runIds.length === 0).map((entry) => entry.cell.cellId);
  const duplicates = cells
    .filter((entry) => entry.runIds.length > 1)
    .map((entry) => entry.cell.cellId);
  return {
    cells,
    covered: cells.filter((entry) => entry.runIds.length === 1).length,
    missing,
    duplicates,
    unrelated,
    complete: missing.length === 0 && duplicates.length === 0,
  };
}

/**
 * The program one cell asks for: one `add` on the cell's axis, at the cell's
 * coefficient and layer, on the pack the condition's orthogonalization
 * produces.
 *
 * A raw-units cell is refused rather than guessed at: `coeff_sigma` is a σ
 * coefficient, and a program's terms are in σ ticks, so a raw number has no
 * meaning the core can apply. A cell that names no axis is refused too — the
 * plan may leave the axis out, but executing it would have to invent one.
 */
export function benchProgram(pack: AxisPack, cell: BenchCell): Program {
  if (cell.units !== "sigma") {
    fail(
      "GIMBAL_E_BENCH",
      `bench: cell ${cell.cellId.slice(0, 12)}… is in raw units`,
      "a raw coefficient is not a sigma coefficient; execute a sigma condition",
    );
  }
  if (cell.axis === undefined) {
    fail(
      "GIMBAL_E_BENCH",
      `bench: cell ${cell.cellId.slice(0, 12)}… names no axis`,
      "add `axis: <name>` to the condition so a cell can become a program",
    );
  }
  let basis = pack;
  if (cell.ortho !== "none") {
    basis = orthogonalize(pack, {
      order: cell.order ?? [],
      locks: [],
      mode: cell.ortho,
    }).pack;
  }
  return canonicalize({
    v: 1,
    pack: packHash(basis),
    order: [cell.axis],
    locks: [],
    terms: [
      term({
        op: "add",
        axis: cell.axis,
        c: cell.coeffSigma,
        layers: { from: cell.layer, to: cell.layer },
      }),
    ],
    metric: "euclid",
  });
}

/** Human-readable plan for `gimbal bench`. */
export function formatBenchPlan(plan: BenchPlan): string {
  const lines = [
    `bench       ${plan.id}`,
    `backend     ${plan.backend}`,
    `pack        sha256:${plan.axesPack.slice(0, 12)}…`,
    `cells       ${plan.counts.cells} (${plan.counts.models} models × ${plan.counts.conditions} conditions × ${plan.counts.seeds} seeds × ${plan.counts.coefficients} coefficients × ${plan.counts.layers} layers)`,
    `metrics     ${plan.metrics.join(", ")}`,
    `note        plan only; no model was run`,
  ];
  for (const warning of plan.warnings) lines.push(`warning     ${warning}`);
  return lines.join("\n");
}

/** Human-readable coverage for `gimbal bench --runs`. */
export function formatBenchCoverage(coverage: BenchCoverage, plan: BenchPlan): string {
  const lines = [
    `covered     ${coverage.covered} of ${plan.counts.cells} cells have one Run Record`,
  ];
  if (coverage.missing.length > 0) {
    const shown = coverage.missing.slice(0, 8).map((id) => id.slice(0, 12));
    lines.push(
      `missing     ${coverage.missing.length}: ${shown.join(", ")}${coverage.missing.length > shown.length ? ", …" : ""}`,
    );
  }
  if (coverage.duplicates.length > 0) {
    lines.push(
      `duplicate   ${coverage.duplicates.length}: ${coverage.duplicates
        .slice(0, 8)
        .map((id) => id.slice(0, 12))
        .join(", ")}`,
    );
  }
  if (coverage.unrelated > 0) {
    lines.push(`unrelated   ${coverage.unrelated} record(s) do not name this bench; not counted`);
  }
  lines.push(`RESULT      ${coverage.complete ? "complete" : "incomplete"}`);
  return lines.join("\n");
}
