import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { packHash, type Axis, type AxisPack } from "../src/axes.js";
import { parsePackJson } from "../src/pack-json.js";
import {
  SAFETENSORS_CONTAINER,
  isSafetensorsContainer,
  packToSafetensors,
  parsePackSafetensors,
} from "../src/pack-safetensors.js";
import { isGimbalError } from "../src/errors.js";

function axis(id: string, values: number[], sigma = 0.75): Axis {
  return { id, label: id, layer: 14, direction: Float64Array.from(values), sigma };
}

function pack(): AxisPack {
  return {
    format: "gimbal-1",
    id: "safetensors/test",
    model: "toy-2b (synthetic; no model was run)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [axis("terse", [0.6, 0.8, 0, 0]), axis("caution", [0, 0, 1, 0], 1.25)],
  };
}

test("a pack round-trips through safetensors with the same doubles and hash", () => {
  const source = pack();
  const bytes = packToSafetensors(source);
  assert.ok(isSafetensorsContainer(bytes));
  const loaded = parsePackSafetensors(bytes);
  assert.equal(packHash(loaded), packHash(source));
  assert.equal(loaded.id, source.id);
  assert.equal(loaded.model, source.model);
  assert.equal(loaded.layer, source.layer);
  assert.equal(loaded.license, source.license);
  for (const original of source.axes) {
    const found = loaded.axes.find((entry) => entry.id === original.id);
    assert.ok(found !== undefined);
    assert.deepEqual(Array.from(found.direction), Array.from(original.direction));
    assert.equal(found.sigma, original.sigma);
  }
});

test("the header names the container and pack versions", () => {
  const bytes = packToSafetensors(pack());
  const headerLength = Number(new DataView(bytes.buffer).getBigUint64(0, true));
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength)));
  assert.equal(header.__metadata__.container, SAFETENSORS_CONTAINER);
  assert.equal(header.__metadata__.format, "gimbal-1");
  assert.equal(header.__metadata__.hash, packHash(pack()));
  assert.equal(header["axis.0.direction"].dtype, "F64");
});

test("a tampered vector is refused, not silently re-hashed", () => {
  const bytes = packToSafetensors(pack());
  const headerLength = Number(new DataView(bytes.buffer).getBigUint64(0, true));
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength)));
  const [begin] = header["axis.0.direction"].data_offsets as [number, number];
  const view = new DataView(bytes.buffer);
  const at = 8 + headerLength + begin;
  // A change larger than the ninth decimal the address records, so this is a
  // real edit and not one the rounding is allowed to hide.
  view.setFloat64(at, view.getFloat64(at, true) + 0.5, true);
  try {
    parsePackSafetensors(bytes);
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PACK");
    assert.match(error.message, /hash does not match/);
  }
});

test("a narrower dtype is refused rather than rounded", () => {
  const bytes = packToSafetensors(pack());
  const headerLength = Number(new DataView(bytes.buffer).getBigUint64(0, true));
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength)));
  header["axis.0.direction"].dtype = "F32";
  const text = new TextEncoder().encode(JSON.stringify(header));
  const padded = text.length + ((8 - (text.length % 8)) % 8);
  const rebuilt = new Uint8Array(8 + padded + (bytes.length - 8 - headerLength));
  new DataView(rebuilt.buffer).setBigUint64(0, BigInt(padded), true);
  rebuilt.fill(0x20, 8, 8 + padded);
  rebuilt.set(text, 8);
  rebuilt.set(bytes.subarray(8 + headerLength), 8 + padded);
  assert.throws(() => parsePackSafetensors(rebuilt), /F64 only/);
});

test("the committed fixture has the JSON pack's address (cross-language)", async () => {
  // Written by `python/gimbal_lab/pack.py` from the JSON pack, so this is the
  // two implementations agreeing on one artifact, not Node checking itself.
  const safetensors = await readFile(
    new URL("../../../../examples/review-bot/pack.safetensors", import.meta.url),
  );
  const json = await readFile(
    new URL("../../../../examples/review-bot/pack.json", import.meta.url),
    "utf8",
  );
  const fromBinary = parsePackSafetensors(
    new Uint8Array(safetensors.buffer, safetensors.byteOffset, safetensors.byteLength),
  );
  const fromJson = parsePackJson(JSON.parse(json));
  assert.equal(packHash(fromBinary), packHash(fromJson));
  assert.equal(fromBinary.id, fromJson.id);
});
