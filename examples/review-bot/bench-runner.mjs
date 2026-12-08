// A reference bench runner: reads one cell job on stdin, writes one Run Record
// on stdout. It is a *reference* backend, not a model: the activation is
// synthetic and the output says so, so a record it produces can never be read
// as a measurement of a language model.
//
// The CLI passes the compiled program and the pack in the job. This runner
// applies the program with the same core function the conformance suite uses,
// and reports the projection of the result on every axis as its readouts.
import {
  applyProgram,
  budgetOf,
  dot,
  packToJson,
  parsePackJson,
  programId,
  programLawVerifier,
  runRecordToJson,
  runVerifiers,
  sha256Hex,
} from "../../packages/core/dist/src/index.js";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const pack = parsePackJson(job.pack);
const program = job.program;
const cell = job.cell;

// Deterministic synthetic activation: a small xorshift seeded by the cell.
let state = 0x9e3779b9 ^ Number.parseInt(cell.cellId.slice(0, 8), 16);
const random = () => {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return ((state >>> 0) % 2001) / 1000 - 1;
};
const width = pack.axes[0]?.direction.length ?? 8;
const activation = Float64Array.from({ length: width }, random);

const applied = applyProgram(
  activation,
  program,
  pack,
  { index: 0, phase: "decode", role: "user" },
  { meanNorm: 1 },
);
const budget = budgetOf(program, pack, { meanNorm: 1, maxBudgetFrac: 1.5 });
const verifier = (await runVerifiers([programLawVerifier()], { program, pack })).map(
  (report) => ({
    id: report.id,
    verdict: report.verdict,
    ...(report.evidence.length === 0 ? {} : { evidence: report.evidence }),
  }),
);

const record = {
  runId: `reference-${cell.cellId.slice(0, 12)}`,
  ts: new Date().toISOString(),
  programId: programId(program),
  packHash: program.pack,
  backend: {
    kind: "activation",
    model: `${cell.model} (reference runner; no model)`,
    revision: cell.revision,
  },
  seed: cell.seed,
  promptHash: sha256Hex(JSON.stringify(cell)),
  params: {
    bench: job.bench,
    cell: cell.cellId,
    condition: cell.condition,
    axis: cell.axis ?? "",
    coeff_sigma: cell.coeffSigma,
    layer: cell.layer,
    units: cell.units,
    synthetic: true,
  },
  output: `synthetic reference output for ${cell.condition} at ${cell.coeffSigma}σ; no model was run`,
  tokens: { prompt: 0, completion: 0 },
  timings: { ttftMs: 0, tps: 0 },
  readouts: pack.axes.map((axis) => dot(applied.h, axis.direction)),
  budget: { used: budget.worst, cap: budget.cap },
  verifier,
  clamps_fired: applied.clamped.map((entry) => entry.axis),
  client: { version: "0.1.0" },
};

process.stdout.write(JSON.stringify(runRecordToJson(record)));
