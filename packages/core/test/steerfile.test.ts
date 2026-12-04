import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseSteerFile,
  programFromSteerFile,
  serializeSteerFile,
  steerFileWithProgram,
} from "../src/steerfile.js";
import { canonicalJson, programId } from "../src/program.js";
import { scopeText } from "../src/scope.js";
import { isGimbalError } from "../src/errors.js";
import { parseYaml } from "../src/yaml.js";

const DOCUMENT = `# review-bot.steer.yaml
version: 1
backend: { kind: neuronpedia, model: gemma-2-2b-it }
pack: sha256:9f3c          # content address
order: [caution, terse, formal]
locks: [caution]
terms:
  - { axis: caution, coeff: +4t }
  - { axis: terse, coeff: +6t, orthogonalize_against: [caution], scope: decode, layers: [14, 18] }
targets:
  readouts: { terse: 0.8, formal: 0.2 }
verify: { laws: laws/review.bend, tests: ["npm test"], freeze_spec: true }
`;

test("yaml reads nested maps, sequences, flow values and comments", () => {
  const value = parseYaml("a:\n  b: 1\n  c: [x, y]\nd: { e: true }\n");
  assert.deepEqual(value, { a: { b: 1, c: ["x", "y"] }, d: { e: true } });
});

test("a .steer file parses into a checked program", () => {
  const file = parseSteerFile(DOCUMENT);
  assert.equal(file.pack, "sha256:9f3c");
  assert.equal(file.backend.kind, "neuronpedia");
  assert.equal(file.backend.model, "gemma-2-2b-it");
  assert.deepEqual(file.order, ["caution", "terse", "formal"]);
  assert.deepEqual(file.locks, ["caution"]);
  assert.equal(file.terms.length, 2);

  const terse = file.terms.find((entry) => entry.op === "add" && entry.axis === "terse");
  assert.ok(terse);
  assert.equal(terse.op === "add" ? terse.c : 0, 6);
  assert.equal(terse.layers.from, 14);
  assert.equal(terse.layers.to, 18);
  assert.equal(scopeText(terse.scope), "decode");
  assert.equal(file.targets?.readouts["terse"], 0.8);
  assert.deepEqual(file.verify?.tests, ["npm test"]);
  assert.equal(file.verify?.freezeSpec, true);

  const program = programFromSteerFile(file);
  assert.equal(program.pack, "sha256:9f3c");
  assert.equal(programId(program), programId(programFromSteerFile(file)));
});

test("serialize then parse round-trips to the same program id", () => {
  const file = parseSteerFile(DOCUMENT);
  const program = programFromSteerFile(file);
  const text = serializeSteerFile(steerFileWithProgram(file, program));
  const reparsed = programFromSteerFile(parseSteerFile(text));
  assert.equal(canonicalJson(reparsed), canonicalJson(program));
  assert.equal(programId(reparsed), programId(program));
});

test("serialization is canonical: order of terms does not matter", () => {
  const file = parseSteerFile(DOCUMENT);
  const reversed = { ...file, terms: [...file.terms].reverse() };
  assert.equal(serializeSteerFile(file), serializeSteerFile(reversed));
});

test("a missing version or empty terms is a coded error", () => {
  assert.throws(() => parseSteerFile("terms:\n  - { axis: a, coeff: +1t }\n"), /version/);
  try {
    parseSteerFile("version: 1\npack: x\nterms: []\n");
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PARSE");
  }
});

test("orthogonalize_against shapes the Gram-Schmidt order", () => {
  const file = parseSteerFile(DOCUMENT);
  assert.equal(file.order[0], "caution");
  assert.ok(file.order.indexOf("caution") < file.order.indexOf("terse"));
});

test("a clamp needs numeric bounds", () => {
  assert.throws(
    () => parseSteerFile("version: 1\npack: x\nterms:\n  - { op: clamp, axis: a }\n"),
    /clamp needs numeric lo and hi/,
  );
});
