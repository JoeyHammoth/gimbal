import assert from "node:assert/strict";
import { test } from "node:test";
import { packHash, type Axis, type AxisPack } from "../src/axes.js";
import {
  createReferenceServer,
  type ConformanceRequest,
} from "../src/conformance.js";
import {
  GSP_PROTOCOL,
  decodeGspRequest,
  decodeGspResponse,
  encodeGspRequest,
  encodeGspResponse,
  encodePack,
  gspHealth,
  decodePack,
} from "../src/gsp.js";
import { canonicalize, emptyProgram, term } from "../src/program.js";

function samplePack(): AxisPack {
  const axis = (id: string): Axis => ({
    id,
    label: id,
    layer: 14,
    direction: Float64Array.from([1, 0, 0, 0]),
    sigma: 1,
  });
  return {
    format: "gimbal-1",
    id: "gsp/test",
    model: "toy (synthetic; no model was run)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [axis("terse"), axis("caution")],
  };
}

function sampleRequest(): ConformanceRequest {
  const pack = samplePack();
  return {
    program: canonicalize({
      v: 1,
      pack: packHash(pack),
      order: ["terse"],
      locks: [],
      terms: [term({ op: "add", axis: "terse", c: 1 })],
      metric: "euclid",
    }),
    pack,
    activation: Float64Array.from([0.1, -0.2, 0.3, 0.4]),
    position: { index: 0, phase: "decode", role: "user" },
    meanNorm: 1,
    maxBudgetFrac: 1.5,
  };
}

test("a request survives the wire form, pack hash included", () => {
  const request = sampleRequest();
  const decoded = decodeGspRequest(JSON.parse(JSON.stringify(encodeGspRequest(request))));
  assert.equal(packHash(decoded.pack), packHash(request.pack));
  assert.equal(decoded.program.terms.length, 1);
  assert.equal(decoded.program.terms[0]?.op, "add");
  assert.deepEqual(Array.from(decoded.activation), Array.from(request.activation));
  assert.deepEqual(decoded.position, request.position);
  assert.equal(decoded.meanNorm, 1);
  assert.equal(decoded.maxBudgetFrac, 1.5);
});

test("the reference server's response survives the wire form", async () => {
  const request = sampleRequest();
  const response = await createReferenceServer().apply(request);
  const decoded = decodeGspResponse(JSON.parse(JSON.stringify(encodeGspResponse(response))));
  assert.equal(decoded.programId, response.programId);
  assert.deepEqual(Array.from(decoded.activation), Array.from(response.activation));
  assert.deepEqual(decoded.clamped, response.clamped);
  assert.equal(decoded.budgetUsed, response.budgetUsed);
  assert.equal(decoded.budgetCap, response.budgetCap);
});

test("optional readouts and residual survive the response wire form", async () => {
  const request = sampleRequest();
  const response = await createReferenceServer().apply(request);
  const encoded = encodeGspResponse({ ...response, readouts: { terse: 1.25 }, residual: 0.5 });
  const decoded = decodeGspResponse(JSON.parse(JSON.stringify(encoded)));
  assert.deepEqual(decoded.readouts, { terse: 1.25 });
  assert.equal(decoded.residual, 0.5);
  assert.throws(
    () => decodeGspResponse({ ...(encoded as Record<string, unknown>), readouts: { terse: "nope" } }),
    /finite number/,
  );
});

test("a malformed document is refused, not coerced", () => {
  const encoded = encodeGspRequest(sampleRequest()) as Record<string, unknown>;
  assert.throws(
    () => decodeGspRequest({ ...encoded, activation: "nope" }),
    /must be an array/,
  );
  assert.throws(
    () => decodeGspRequest({ ...encoded, program: { v: 2, terms: [] } }),
    /Control IR v1/,
  );
  assert.throws(
    () => decodeGspResponse({ programId: "x", activation: [], clamped: [], budgetUsed: 0 }),
    /budgetCap/,
  );
  assert.throws(() => decodePack({ id: "x" }), /at least one axis/);
});

test("the health document names the protocol and refuses to imply a model", () => {
  const health = gspHealth("reference", "none (deterministic core)", "no model is run");
  assert.equal(health.protocol, GSP_PROTOCOL);
  assert.match(health.model, /none/);
  assert.match(health.note, /no model/);
});

test("an empty program survives the wire form", () => {
  const request = sampleRequest();
  const decoded = decodeGspRequest(
    encodeGspRequest({ ...request, program: emptyProgram(packHash(request.pack)) }),
  );
  assert.deepEqual(decoded.program.terms, []);
});

test("a pack round-trips through the wire form with its hash intact", () => {
  const pack = samplePack();
  const decoded = decodePack(JSON.parse(JSON.stringify(encodePack(pack))));
  assert.equal(packHash(decoded), packHash(pack));
  assert.deepEqual(
    decoded.axes.map((axis) => Array.from(axis.direction)),
    pack.axes.map((axis) => Array.from(axis.direction)),
  );
});
