import assert from "node:assert/strict";
import { test } from "node:test";
import { packHash, type Axis } from "../src/axes.js";
import { isGimbalError } from "../src/errors.js";
import {
  axisPackFromSource,
  parseAxisSourceJson,
  validateProvenance,
  type AxisProvenance,
  type AxisSource,
} from "../src/source.js";

const provenance: AxisProvenance = {
  kind: "local",
  model: "google/gemma-2-2b-it",
  revision: "299a8560bedf22ed1c72a8a11e7dce4a7f9f51f8",
  layer: 14,
  extraction: "diffmean",
  license: "gemma-terms",
  corpus: "research/datasets/rq1-diffmean sha256:abc",
};

function axis(id: string, values: readonly number[], layer = 14): Axis {
  const length = Math.hypot(...values);
  return {
    id,
    label: id,
    layer,
    direction: Float64Array.from(values, (value) => value / length),
    sigma: 1,
    method: "diffmean",
  };
}

function source(axes: readonly Axis[], overrides: Partial<AxisProvenance> = {}): AxisSource {
  return {
    provenance: { ...provenance, ...overrides },
    read: async () => axes,
  };
}

test("a source becomes a pack whose address includes the pinned revision", async () => {
  const pack = await axisPackFromSource(source([axis("terse", [1, 0, 0])]), {
    id: "review-bot/gemma-2-2b-it",
  });
  assert.equal(pack.format, "gimbal-1");
  assert.equal(pack.layer, 14);
  assert.equal(pack.license, "gemma-terms");
  assert.match(pack.model, /gemma-2-2b-it@299a8560/);

  const other = await axisPackFromSource(
    source([axis("terse", [1, 0, 0])], { revision: "a-different-checkpoint" }),
    { id: "review-bot/gemma-2-2b-it" },
  );
  assert.notEqual(packHash(other), packHash(pack));
});

test("the pack address does not depend on the order a source returned axes", async () => {
  const left = await axisPackFromSource(
    source([axis("terse", [1, 0, 0]), axis("formal", [0, 1, 0])]),
    { id: "review-bot/gemma-2-2b-it" },
  );
  const right = await axisPackFromSource(
    source([axis("formal", [0, 1, 0]), axis("terse", [1, 0, 0])]),
    { id: "review-bot/gemma-2-2b-it" },
  );
  assert.equal(packHash(right), packHash(left));
});

const sourceDocument = {
  provenance: {
    kind: "neuronpedia",
    model: "gemma-2-2b-it",
    revision: "299a8560bedf22ed1c72a8a11e7dce4a7f9f51f8",
    layer: 14,
    extraction: "diffmean",
    license: "gemma-terms",
  },
  axes: [{ id: "terse", label: "terse", layer: 14, sigma: 1, direction: [1, 0, 0] }],
};

test("a source document parses into a source and then a pack", async () => {
  const parsed = parseAxisSourceJson(sourceDocument);
  assert.equal(parsed.provenance.kind, "neuronpedia");
  assert.equal(parsed.provenance.layer, 14);

  const pack = await axisPackFromSource(parsed, { id: "review-bot" });
  assert.equal(pack.axes.length, 1);
  assert.equal(pack.model, `gemma-2-2b-it@${String(parsed.provenance.revision)}`);
  assert.equal(pack.license, "gemma-terms");
});

test("a source document without provenance is refused", () => {
  assert.throws(
    () => parseAxisSourceJson({ axes: [] }),
    (error: unknown) => {
      assert.ok(isGimbalError(error));
      assert.equal(error.code, "GIMBAL_E_PACK");
      assert.match(error.message, /provenance/);
      return true;
    },
  );
});

test("a source document with a non-integer layer is refused", () => {
  assert.throws(
    () => parseAxisSourceJson({ ...sourceDocument, provenance: { ...sourceDocument.provenance, layer: 14.5 } }),
    /layer must be an integer/,
  );
});

test("a zero direction in a source document is refused at pack build", async () => {
  const parsed = parseAxisSourceJson({
    ...sourceDocument,
    axes: [{ id: "terse", label: "terse", layer: 14, sigma: 1, direction: [0, 0, 0] }],
  });
  await assert.rejects(axisPackFromSource(parsed, { id: "review-bot" }), /zero vector/);
});

test("a source that rejects propagates the failure instead of yielding an empty pack", async () => {
  const broken: AxisSource = {
    provenance,
    read: async () => {
      throw new Error("connection reset");
    },
  };
  await assert.rejects(axisPackFromSource(broken, { id: "review-bot" }), /connection reset/);
});

test("an axis measured at another layer is refused, not relabelled", async () => {
  await assert.rejects(
    axisPackFromSource(source([axis("terse", [1, 0, 0], 20)]), { id: "review-bot" }),
    (error: unknown) => {
      assert.ok(isGimbalError(error));
      assert.equal(error.code, "GIMBAL_E_PACK");
      assert.match(error.message, /layer 20/);
      return true;
    },
  );
});

test("an empty source is refused", async () => {
  await assert.rejects(axisPackFromSource(source([]), { id: "review-bot" }), /pack has no axes/);
});

test("provenance missing its license is refused before any pack exists", () => {
  assert.throws(
    () => validateProvenance({ ...provenance, license: "  " }),
    (error: unknown) => {
      assert.ok(isGimbalError(error));
      assert.equal(error.code, "GIMBAL_E_PACK");
      assert.match(error.message, /license/);
      return true;
    },
  );
});

test("a non-integer or negative layer is refused", () => {
  assert.throws(() => validateProvenance({ ...provenance, layer: -1 }), /non-negative integer/);
  assert.throws(() => validateProvenance({ ...provenance, layer: 1.5 }), /non-negative integer/);
});

test("an unknown source kind or extraction is refused", () => {
  assert.throws(
    () => validateProvenance({ ...provenance, kind: "telepathy" as AxisProvenance["kind"] }),
    /not one of local, neuronpedia, imported/,
  );
  assert.throws(
    () => validateProvenance({ ...provenance, extraction: "vibes" as AxisProvenance["extraction"] }),
    /not one of diffmean/,
  );
});
