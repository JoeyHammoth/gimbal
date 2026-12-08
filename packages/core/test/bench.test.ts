import assert from "node:assert/strict";
import { test } from "node:test";
import {
  benchCoverage,
  benchProgram,
  packHash,
  parseBenchConfig,
  planBench,
  type AxisPack,
  type BenchConfig,
  type RunRecord,
} from "../src/index.js";

const PACK = "dcbb729c68637cb20dfcea93c26787ad6da436fc16be48e1329f5949c5e0b84b";

function config(overrides: Partial<BenchConfig> = {}): BenchConfig {
  return {
    id: "RQ3-test",
    seedSet: [1, 2],
    models: [{ id: "gemma-2-2b-it", revision: "abc123" }],
    backend: "reference-server",
    axesPack: PACK,
    conditions: [
      { name: "raw", units: "raw", ortho: "none" },
      { name: "sigma_gs", units: "sigma", ortho: "gs", order: ["caution", "terse"] },
    ],
    grid: { coeffSigma: [-1, 1], layers: [14, 18] },
    metrics: ["fluency"],
    ...overrides,
  };
}

function yamlShape(source: BenchConfig): Record<string, unknown> {
  return {
    id: source.id,
    seed_set: [...source.seedSet],
    models: source.models.map((model) => ({ id: model.id, revision: model.revision })),
    backend: source.backend,
    axes_pack: `sha256:${source.axesPack}`,
    conditions: source.conditions.map((condition) => ({
      name: condition.name,
      units: condition.units,
      ortho: condition.ortho,
      ...(condition.order === undefined ? {} : { order: [...condition.order] }),
    })),
    grid: { coeff_sigma: [...source.grid.coeffSigma], layers: [...source.grid.layers] },
    metrics: [...source.metrics],
  };
}

function samplePack(): AxisPack {
  const axis = (id: string, values: number[]): AxisPack["axes"][number] => ({
    id,
    label: id,
    layer: 14,
    direction: Float64Array.from(values),
    sigma: 1,
  });
  return {
    format: "gimbal-1",
    id: "bench/synthetic",
    model: "toy (synthetic)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [axis("caution", [0.9, 0.1, 0]), axis("terse", [1, 0, 0])],
  };
}

function record(runId: string, params: Record<string, string | number | boolean>): RunRecord {
  return {
    runId,
    ts: "2026-12-08T00:00:00.000Z",
    programId: "0".repeat(64),
    packHash: PACK,
    backend: { kind: "prompt", model: "toy", revision: "abc123" },
    seed: 1,
    promptHash: "prompt",
    params,
    output: "x",
    tokens: { prompt: 1, completion: 1 },
    timings: { ttftMs: 1, tps: 1 },
    readouts: [0],
    client: { version: "0.1.0" },
  };
}

test("a cell becomes one add on the axis it names, or is refused", () => {
  const pack = samplePack();
  const plan = planBench(
    config({
      conditions: [
        { name: "sigma", units: "sigma", ortho: "none", axis: "terse" },
        { name: "gs", units: "sigma", ortho: "gs", order: ["caution"], axis: "terse" },
      ],
      grid: { coeffSigma: [1], layers: [14] },
      seedSet: [1],
    }),
  );
  assert.equal(plan.cells[0]!.axis, "terse");
  const plain = benchProgram(pack, plan.cells[0]!);
  assert.equal(plain.pack, packHash(pack));
  assert.equal(plain.terms.length, 1);
  assert.equal(plain.terms[0]!.op, "add");
  assert.equal(plain.terms[0]!.axis, "terse");
  assert.equal(plain.terms[0]!.c, 8);
  assert.deepEqual(plain.terms[0]!.layers, { from: 14, to: 14 });

  // Orthogonalizing changes the pack the program is compiled against, so the
  // record cites the pack that was actually applied.
  const orthogonal = benchProgram(pack, plan.cells[1]!);
  assert.notEqual(orthogonal.pack, plain.pack);

  assert.throws(
    () => benchProgram(pack, { ...plan.cells[0]!, axis: undefined }),
    /names no axis/,
  );
  assert.throws(
    () => benchProgram(pack, { ...plan.cells[0]!, units: "raw" }),
    /raw units/,
  );
});

test("a plan is the exact cartesian product, addressed and deterministic", () => {
  const source = config();
  const plan = planBench(source);
  assert.deepEqual(plan.counts, {
    models: 1,
    conditions: 2,
    seeds: 2,
    coefficients: 2,
    layers: 2,
    cells: 16,
  });
  assert.equal(plan.cells.length, 16);
  assert.equal(new Set(plan.cells.map((cell) => cell.cellId)).size, 16);
  assert.deepEqual(planBench(source).cells.map((cell) => cell.cellId), plan.cells.map((cell) => cell.cellId));
  // Raw units are labelled in the plan rather than treated as calibrated.
  assert.ok(plan.warnings.some((warning) => warning.includes("raw units")));
});

test("a repeated grid cell is refused instead of deduplicated", () => {
  assert.throws(
    () => planBench(config({ grid: { coeffSigma: [1, 1], layers: [14] } })),
    /repeats the cell/,
  );
});

test("the config parser accepts the documented shape and refuses placeholders", () => {
  const parsed = parseBenchConfig(yamlShape(config()) as never);
  assert.equal(parsed.axesPack, PACK);
  assert.deepEqual(parsed.grid.layers, [14, 18]);
  assert.deepEqual(parsed.conditions[1]?.order, ["caution", "terse"]);

  assert.throws(
    () => parseBenchConfig({ ...yamlShape(config()), axes_pack: "sha256:…" } as never),
    /64-character sha256/,
  );
  const orderWithoutOrtho = yamlShape(config());
  (orderWithoutOrtho["conditions"] as Record<string, unknown>[])[0]!["order"] = ["terse"];
  assert.throws(() => parseBenchConfig(orderWithoutOrtho as never), /order/);
  assert.throws(
    () => parseBenchConfig({ ...yamlShape(config()), extra: 1 } as never),
    /unknown key/,
  );
});

test("coverage counts only records that name this bench and cell, and never fills gaps", () => {
  const plan = planBench(config({ seedSet: [1], conditions: [config().conditions[0]!], grid: { coeffSigma: [1], layers: [14] } }));
  assert.equal(plan.cells.length, 1);
  const cell = plan.cells[0]!;

  const empty = benchCoverage(plan, []);
  assert.equal(empty.complete, false);
  assert.deepEqual(empty.missing, [cell.cellId]);
  assert.equal(empty.covered, 0);

  const covered = benchCoverage(plan, [record("run-1", { bench: plan.id, cell: cell.cellId })]);
  assert.equal(covered.complete, true);
  assert.equal(covered.covered, 1);
  assert.deepEqual(covered.cells[0]?.runIds, ["run-1"]);

  const duplicate = benchCoverage(plan, [
    record("run-1", { bench: plan.id, cell: cell.cellId }),
    record("run-2", { bench: plan.id, cell: cell.cellId }),
  ]);
  assert.equal(duplicate.complete, false);
  assert.deepEqual(duplicate.duplicates, [cell.cellId]);

  // A record for another bench is reported as unrelated, not as coverage.
  const unrelated = benchCoverage(plan, [
    record("run-3", { bench: "other", cell: cell.cellId }),
  ]);
  assert.equal(unrelated.unrelated, 1);
  assert.equal(unrelated.covered, 0);
  assert.deepEqual(unrelated.missing, [cell.cellId]);
});
