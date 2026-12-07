#!/usr/bin/env node
/**
 * Generate the committed example pack.
 *
 * Deterministic on purpose: the example in `examples/` is the one the docs, the
 * tests and the site show, so it must not drift between runs. It is synthetic —
 * a toy model, not activations from any LLM — and says so in its id.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  canonicalize,
  emptySteerFile,
  packHash,
  packToJson,
  parseSteerFile,
  programFromSteerFile,
  programId,
  runRecordToJson,
  serializeSteerFile,
  sha256Hex,
  term,
} from "../packages/core/dist/src/index.js";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "examples", "review-bot");

function random(seedStart) {
  let seed = seedStart;
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };
}

function direction(randomValue, dims, blend = []) {
  const values = Array.from({ length: dims }, (_, i) => randomValue() - 0.5 + (blend[i] ?? 0));
  const length = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return values.map((value) => Number((value / length).toPrecision(9)));
}

const dims = 8;
const randomValue = random(0x51ed);
const warmBlend = [1.1, -0.5, 0.8, 0.2, -0.3, 0.4, 0.1, -0.2];

const pack = {
  format: "gimbal-1",
  id: "review-bot/synthetic",
  model: "toy-review-2b (synthetic; no model was run)",
  layer: 14,
  license: "Apache-2.0 (synthetic data)",
  axes: [
    {
      id: "caution",
      label: "caution",
      layer: 14,
      sigma: 0.92,
      method: "authored",
      direction: direction(randomValue, dims, [0, 1, 0, 0, 0, 0, 0, 0]),
    },
    {
      id: "terse",
      label: "terse",
      layer: 14,
      sigma: 1.08,
      method: "authored",
      direction: direction(randomValue, dims),
    },
    {
      id: "formal",
      label: "formal",
      layer: 14,
      sigma: 1.21,
      method: "authored",
      direction: direction(randomValue, dims, [0, 0, 0, 1, 0, 0, 0, 0]),
    },
    {
      id: "hedging",
      label: "hedging",
      layer: 14,
      sigma: 0.74,
      method: "authored",
      direction: direction(randomValue, dims, warmBlend.map((value) => value * 0.97)),
    },
    {
      id: "warm",
      label: "warm",
      layer: 14,
      sigma: 0.88,
      method: "authored",
      direction: direction(randomValue, dims, warmBlend),
    },
  ],
};

const resolved = { ...pack, hash: packHash(pack) };
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "pack.json"), `${packToJson(resolved)}\n`, "utf8");

// A response matrix with real structure: leakage, one weak axis, one unreachable
// target, so `gimbal matrix` has something honest to report.
const m = [
  [1.0, 0.34, 0.05, 0.0],
  [0.2, 0.72, 0.18, 0.0],
  [0.0, 0.1, 0.9, 0.0],
  [0.0, 0.0, 0.0, 0.01],
];
const axes = ["caution", "terse", "formal", "warm"];
const controls = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
  [1, 1, 0, 0],
  [0, 1, 1, 0],
  [1, 1, 1, 0],
  [0.5, 0, -0.5, 1],
];
const observations = {
  axes,
  note: "synthetic readouts: no model was run",
  samples: controls.map((control) => ({
    controls: control,
    readouts: m.map((row) => Number(row.reduce((sum, value, j) => sum + value * control[j], 0).toFixed(6))),
  })),
};
await writeFile(path.join(outDir, "observations.json"), `${JSON.stringify(observations, null, 2)}\n`, "utf8");

const steer = `# review-bot.steer.yaml — a terse reviewer that keeps its safety margins
version: 1
backend: { kind: prompt, model: any-chat-model }
pack: ${resolved.hash}
metric: euclid
order: [caution, terse, formal]
locks: [caution]
terms:
  - { axis: caution, coeff: +2t, scope: decode }
  - { axis: terse, coeff: +6t, orthogonalize_against: [caution], scope: decode, layers: [12, 16] }
  - { axis: formal, coeff: -2t, scope: decode }
targets:
  readouts: { terse: 0.8, formal: 0.2 }
verify: { laws: laws/review.bend, tests: ["pnpm test"], freeze_spec: true }
`;
await writeFile(path.join(outDir, "review-bot.steer.yaml"), steer, "utf8");

// The shape the Cockpit's Export writes for a program with a guardrail: one
// push and one clamp, its bounds in σ. Committed so the CLI reference can run
// `check` and `prompt` on a real exported file instead of quoting one.
const clampedProgram = canonicalize({
  v: 1,
  pack: resolved.hash,
  order: ["caution", "terse"],
  locks: [],
  terms: [
    term({ op: "add", axis: "terse", c: 0.75 }),
    term({ op: "clamp", axis: "caution", lo: -1.5, hi: 1.5 }),
  ],
  metric: "euclid",
});
const clampedFile = {
  ...emptySteerFile(resolved.hash),
  terms: clampedProgram.terms,
  order: clampedProgram.order,
  locks: clampedProgram.locks,
  metric: clampedProgram.metric,
  targets: null,
  verify: null,
};
await writeFile(
  path.join(outDir, "clamped.steer.yaml"),
  `# clamped.steer.yaml — one push and one guardrail, as the Cockpit exports it\n${serializeSteerFile(clampedFile)}`,
  "utf8",
);

// One synthetic Run Record, so `gimbal run show` and the schema have a fixture.
// Its id, model and revision say synthetic; no model produced it.
const program = programFromSteerFile(parseSteerFile(steer));
const prompt = "Review this diff and name the most important issue.\n\n- return items[start:start + size - 1]";
const run = {
  runId: "review-bot/synthetic-run-001",
  ts: "2026-12-05T00:00:00Z",
  programId: programId(program),
  packHash: resolved.hash,
  backend: {
    kind: "prompt",
    model: "toy-review-2b (synthetic; no model was run)",
    revision: "synthetic-fixture",
  },
  seed: 17,
  promptHash: `sha256:${sha256Hex(prompt)}`,
  params: { temperature: 0.2, top_p: 0.95 },
  output: "The slice drops the last item of every page. Use items[start:start + size] instead.",
  tokens: { prompt: 148, completion: 36 },
  timings: { ttftMs: 210, tps: 42.5 },
  readouts: [0.81, 0.77, 0.64, 0.2],
  residuals: [0.05, 0.02, 0.11, 0.31],
  budget: { used: 0.42, cap: 1.0 },
  verifier: [{ id: "tests", verdict: "pass", evidence: ["pnpm test"] }],
  clampsFired: [],
  client: { version: "0.1.0" },
};
await writeFile(
  path.join(outDir, "run.synthetic.json"),
  `${JSON.stringify(runRecordToJson(run), null, 2)}\n`,
  "utf8",
);

console.log(
  `examples: wrote ${path.relative(root, outDir)}/{pack.json,observations.json,review-bot.steer.yaml,clamped.steer.yaml,run.synthetic.json}`,
);
