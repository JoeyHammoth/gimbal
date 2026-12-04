import assert from "node:assert/strict";
import { test } from "node:test";
import { packHash, type AxisPack } from "../src/axes.js";
import { parsePackJson } from "../src/pack-json.js";
import { isGimbalError } from "../src/errors.js";
import { vec } from "../src/linalg.js";

const pack: AxisPack = {
  format: "gimbal-1",
  id: "test/synthetic",
  model: "toy (synthetic)",
  layer: 3,
  axes: [
    { id: "terse", label: "terse", layer: 3, direction: vec([0.6, 0.8]), sigma: 1.5 },
    { id: "formal", label: "formal", layer: 3, direction: vec([0.8, -0.6]) },
  ],
};

function document(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: "gimbal-1",
    id: pack.id,
    model: pack.model,
    layer: pack.layer,
    hash: packHash(pack),
    axes: pack.axes.map((axis) => ({
      id: axis.id,
      label: axis.label,
      layer: axis.layer,
      ...(axis.sigma === undefined ? {} : { sigma: axis.sigma }),
      direction: Array.from(axis.direction),
    })),
    ...overrides,
  };
}

test("a matching hash parses and is recomputed", () => {
  const parsed = parsePackJson(document());
  assert.equal(parsed.hash, packHash(parsed));
  assert.equal(parsed.axes.length, 2);
});

test("a missing hash is accepted and filled in", () => {
  const withoutHash = document();
  delete withoutHash["hash"];
  const parsed = parsePackJson(withoutHash);
  assert.equal(parsed.hash, packHash(parsed));
});

test("a tampered direction is refused, not silently re-addressed", () => {
  const tampered = document();
  const axes = tampered["axes"] as Record<string, unknown>[];
  const direction = axes[0]!["direction"] as number[];
  direction[0] = 0.61;
  try {
    parsePackJson(tampered);
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PACK");
    assert.match(error.message, /hash does not match/);
  }
});

test("a stale hash on otherwise valid contents is refused", () => {
  try {
    parsePackJson(document({ hash: "0".repeat(64) }));
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PACK");
  }
});

test("a non-string hash is ignored rather than trusted", () => {
  const parsed = parsePackJson(document({ hash: 42 }));
  assert.equal(parsed.hash, packHash(parsed));
});
