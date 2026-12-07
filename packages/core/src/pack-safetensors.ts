/**
 * Axis Packs in a safetensors container.
 *
 * The JSON pack (`pack-json.ts`) is the interchange contract and stays so. This
 * file adds the binary container the roadmap asked for, without a runtime
 * dependency and without adding a second interpretation of the numbers: each
 * direction is stored as one little-endian `F64` row, so reading a value back
 * gives the same double that was written, and the content address is therefore
 * the address of the same pack.
 *
 * The container is versioned separately from the pack: `gimbal-safetensors-1`
 * names this header layout, and `format` inside the metadata is still
 * `gimbal-1`. A reader refuses either version it does not understand.
 *
 * Guarantee: two files written from the same pack hash the same, and a hash
 * stored in the header that disagrees with the vectors is refused, exactly as
 * in `parsePackJson`. `F32`/`bf16` are refused rather than silently rounded:
 * the content address covers float64 values, so a narrower dtype would change
 * what the file claims to be.
 */
import { fail } from "./errors.js";
import { packHash, sortedAxes, type Axis, type AxisPack } from "./axes.js";
import { PACK_FORMAT } from "./pack-json.js";

/** Container version, independent of the pack format. */
export const SAFETENSORS_CONTAINER = "gimbal-safetensors-1";

const LENGTH_BYTES = 8;
const F64_BYTES = 8;
const PADDING = 0x20;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface TensorInfo {
  readonly dtype: unknown;
  readonly shape: unknown;
  readonly data_offsets: unknown;
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function metadataOf(header: Record<string, unknown>): Record<string, string> {
  const metadata = header["__metadata__"];
  if (!isMap(metadata)) {
    fail("GIMBAL_E_PACK", "safetensors: missing __metadata__; this is not a Gimbal pack");
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value !== "string") {
      fail("GIMBAL_E_PACK", `safetensors: metadata.${key} must be a string`);
    }
    out[key] = value;
  }
  return out;
}

function headerLengthOf(value: string, where: string): number {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) {
    fail("GIMBAL_E_PACK", `safetensors: ${where} must be a non-negative integer`);
  }
  return Number(value);
}

/** The metadata record for one axis; directions live in the tensor section. */
function axisMetadata(axis: Axis): Record<string, unknown> {
  return {
    id: axis.id,
    label: axis.label,
    layer: axis.layer,
    ...(axis.sigma === undefined ? {} : { sigma: axis.sigma }),
    ...(axis.method === undefined ? {} : { method: axis.method }),
    ...(axis.source === undefined ? {} : { source: axis.source }),
  };
}

/** Serialize a pack into a safetensors byte array. */
export function packToSafetensors(pack: AxisPack): Uint8Array {
  const axes = sortedAxes(pack);
  if (axes.length === 0) fail("GIMBAL_E_PACK", "pack has no axes");

  const header: Record<string, unknown> = {};
  let offset = 0;
  axes.forEach((axis, index) => {
    const width = axis.direction.length;
    if (width === 0) fail("GIMBAL_E_PACK", `axis "${axis.id}" has an empty direction`);
    header[`axis.${index}.direction`] = {
      dtype: "F64",
      shape: [width],
      data_offsets: [offset, offset + width * F64_BYTES],
    };
    offset += width * F64_BYTES;
  });
  header["__metadata__"] = {
    container: SAFETENSORS_CONTAINER,
    format: PACK_FORMAT,
    id: pack.id,
    model: pack.model,
    layer: String(pack.layer),
    ...(pack.license === undefined ? {} : { license: pack.license }),
    hash: packHash(pack),
    axes: JSON.stringify(axes.map(axisMetadata)),
  };

  const json = encoder.encode(JSON.stringify(header));
  // The format pads the header to a multiple of eight bytes with spaces; the
  // padding is inside the declared header, after the closing brace.
  const paddedLength = json.length + ((8 - (json.length % 8)) % 8);
  const bytes = new Uint8Array(LENGTH_BYTES + paddedLength + offset);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(paddedLength), true);
  bytes.fill(PADDING, LENGTH_BYTES, LENGTH_BYTES + paddedLength);
  bytes.set(json, LENGTH_BYTES);

  const view = new DataView(bytes.buffer);
  let cursor = LENGTH_BYTES + paddedLength;
  for (const axis of axes) {
    for (let i = 0; i < axis.direction.length; i += 1) {
      view.setFloat64(cursor, axis.direction[i]!, true);
      cursor += F64_BYTES;
    }
  }
  return bytes;
}

/**
 * Read a pack from a safetensors byte array.
 *
 * Unknown keys are ignored, unknown containers and dtypes are refused, and the
 * stored hash is checked against the vectors. A missing hash is filled in, as
 * with JSON.
 */
export function parsePackSafetensors(bytes: Uint8Array): AxisPack {
  if (bytes.byteLength < LENGTH_BYTES) {
    fail("GIMBAL_E_PACK", "safetensors: file is shorter than its header length");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = Number(view.getBigUint64(0, true));
  if (!Number.isSafeInteger(headerLength) || headerLength <= 0) {
    fail("GIMBAL_E_PACK", "safetensors: header length is not a positive integer");
  }
  const dataStart = LENGTH_BYTES + headerLength;
  if (dataStart > bytes.byteLength) {
    fail("GIMBAL_E_PACK", "safetensors: header length points past the file");
  }

  const headerText = decoder.decode(bytes.subarray(LENGTH_BYTES, dataStart));
  let header: unknown;
  try {
    header = JSON.parse(headerText);
  } catch {
    fail("GIMBAL_E_PACK", "safetensors: header is not JSON");
  }
  if (!isMap(header)) fail("GIMBAL_E_PACK", "safetensors: header must be an object");
  const metadata = metadataOf(header);

  if (metadata["container"] !== SAFETENSORS_CONTAINER) {
    fail(
      "GIMBAL_E_PACK",
      `safetensors: container is "${metadata["container"] ?? "(missing)"}", not "${SAFETENSORS_CONTAINER}"`,
      "re-export the pack with this version of the core",
    );
  }
  if (metadata["format"] !== PACK_FORMAT) {
    fail(
      "GIMBAL_E_PACK",
      `safetensors: pack format is "${metadata["format"] ?? "(missing)"}", not "${PACK_FORMAT}"`,
      "re-export from gimbal_lab",
    );
  }
  const id = metadata["id"];
  const model = metadata["model"];
  if (id === undefined || id.length === 0) fail("GIMBAL_E_PACK", "safetensors: missing id");
  if (model === undefined || model.length === 0) {
    fail("GIMBAL_E_PACK", "safetensors: missing model");
  }
  const layer = headerLengthOf(metadata["layer"] ?? "", "metadata.layer");

  const axesText = metadata["axes"];
  if (axesText === undefined) fail("GIMBAL_E_PACK", "safetensors: missing axes metadata");
  let axisEntries: unknown;
  try {
    axisEntries = JSON.parse(axesText);
  } catch {
    fail("GIMBAL_E_PACK", "safetensors: metadata.axes is not JSON");
  }
  if (!Array.isArray(axisEntries) || axisEntries.length === 0) {
    fail("GIMBAL_E_PACK", "safetensors: axes metadata must be a non-empty list");
  }

  const dataLength = bytes.byteLength - dataStart;
  const used = new Set<string>();
  let highWater = 0;
  const axes: Axis[] = axisEntries.map((entry, index) => {
    if (!isMap(entry)) fail("GIMBAL_E_PACK", `safetensors: axes[${index}] must be an object`);
    const axisId = typeof entry["id"] === "string" ? entry["id"] : undefined;
    if (axisId === undefined || axisId.length === 0) {
      fail("GIMBAL_E_PACK", `safetensors: axes[${index}] missing id`);
    }
    const label = typeof entry["label"] === "string" ? entry["label"] : axisId;
    const axisLayer = typeof entry["layer"] === "number" ? entry["layer"] : layer;
    const sigma = typeof entry["sigma"] === "number" ? entry["sigma"] : undefined;
    const method =
      typeof entry["method"] === "string" ? (entry["method"] as Axis["method"]) : undefined;
    const source = typeof entry["source"] === "string" ? entry["source"] : undefined;

    const tensorKey = `axis.${index}.direction`;
    if (used.has(tensorKey)) {
      fail("GIMBAL_E_PACK", `safetensors: tensor ${tensorKey} is referenced twice`);
    }
    used.add(tensorKey);
    const tensor = header[tensorKey];
    if (!isMap(tensor)) {
      fail("GIMBAL_E_PACK", `safetensors: missing tensor ${tensorKey}`);
    }
    const info = tensor as unknown as TensorInfo;
    if (info.dtype !== "F64") {
      fail(
        "GIMBAL_E_PACK",
        `safetensors: ${tensorKey} has dtype ${String(info.dtype)}; this reader accepts F64 only`,
        "a narrower dtype would change the content address",
      );
    }
    if (
      !Array.isArray(info.shape) ||
      info.shape.length !== 1 ||
      typeof info.shape[0] !== "number"
    ) {
      fail("GIMBAL_E_PACK", `safetensors: ${tensorKey} must have one dimension`);
    }
    const width = info.shape[0];
    if (!Number.isInteger(width) || width <= 0) {
      fail("GIMBAL_E_PACK", `safetensors: ${tensorKey} has an invalid width`);
    }
    if (
      !Array.isArray(info.data_offsets) ||
      info.data_offsets.length !== 2 ||
      typeof info.data_offsets[0] !== "number" ||
      typeof info.data_offsets[1] !== "number"
    ) {
      fail("GIMBAL_E_PACK", `safetensors: ${tensorKey} needs two data offsets`);
    }
    const [begin, end] = info.data_offsets as [number, number];
    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end < begin) {
      fail("GIMBAL_E_PACK", `safetensors: ${tensorKey} has invalid data offsets`);
    }
    if (end > dataLength || end - begin !== width * F64_BYTES) {
      fail("GIMBAL_E_PACK", `safetensors: ${tensorKey} points outside the data section`);
    }
    if (begin < highWater) {
      fail("GIMBAL_E_PACK", `safetensors: ${tensorKey} overlaps the previous tensor`);
    }
    highWater = end;

    const direction = new Float64Array(width);
    for (let i = 0; i < width; i += 1) {
      const value = view.getFloat64(dataStart + begin + i * F64_BYTES, true);
      if (!Number.isFinite(value)) {
        fail("GIMBAL_E_PACK", `safetensors: ${tensorKey}[${i}] is not a finite number`);
      }
      direction[i] = value;
    }
    return {
      id: axisId,
      label,
      layer: axisLayer,
      direction,
      ...(sigma === undefined ? {} : { sigma }),
      ...(method === undefined ? {} : { method }),
      ...(source === undefined ? {} : { source }),
    };
  });

  if (highWater !== dataLength) {
    fail(
      "GIMBAL_E_PACK",
      `safetensors: ${dataLength - highWater} trailing byte(s) after the last tensor`,
    );
  }

  const pack: AxisPack = {
    format: PACK_FORMAT,
    id,
    model,
    layer,
    axes,
    ...(metadata["license"] === undefined ? {} : { license: metadata["license"] }),
  };
  const computed = packHash(pack);
  const stored = metadata["hash"];
  if (stored !== undefined && stored !== computed) {
    fail(
      "GIMBAL_E_PACK",
      "safetensors: pack hash does not match its contents",
      `stored ${stored.slice(0, 12)}…, computed ${computed.slice(0, 12)}…; regenerate the pack`,
    );
  }
  return { ...pack, hash: computed };
}

/** True when the bytes start with a safe header length and metadata block. */
export function isSafetensorsContainer(bytes: Uint8Array): boolean {
  if (bytes.byteLength < LENGTH_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = Number(view.getBigUint64(0, true));
  if (!Number.isSafeInteger(headerLength) || headerLength <= 0) return false;
  if (LENGTH_BYTES + headerLength > bytes.byteLength) return false;
  return bytes[LENGTH_BYTES] === 0x7b; // `{`
}
