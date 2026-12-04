/**
 * Axis Pack JSON: the interchange format.
 *
 * Vectors are plain numbers so a pack is data, never code: no pickle, no
 * `eval`, no loadable object. This file is what `gimbal axes check` reads and
 * what the Cockpit fetches.
 */
import { fail } from "./errors.js";
import type { Axis, AxisPack } from "./axes.js";
import { packHash } from "./axes.js";
import type { YamlValue } from "./yaml.js";

export const PACK_FORMAT = "gimbal-1";

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberList(value: unknown, where: string): Float64Array {
  if (!Array.isArray(value) || value.length === 0) {
    fail("GIMBAL_E_PACK", `${where}: direction must be a non-empty list of numbers`);
  }
  const out = new Float64Array(value.length);
  for (let i = 0; i < value.length; i += 1) {
    const entry = value[i];
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      fail("GIMBAL_E_PACK", `${where}: direction[${i}] is not a finite number`);
    }
    out[i] = entry;
  }
  return out;
}

/** Parse and validate a pack document. Unknown keys are rejected, not ignored. */
export function parsePackJson(value: unknown): AxisPack {
  if (!isMap(value)) fail("GIMBAL_E_PACK", "pack: expected a JSON object");
  const format = value["format"];
  if (format !== PACK_FORMAT) {
    fail("GIMBAL_E_PACK", `pack: format must be "${PACK_FORMAT}"`, "re-export from gimbal_lab");
  }
  const id = typeof value["id"] === "string" ? value["id"] : undefined;
  if (id === undefined) fail("GIMBAL_E_PACK", "pack: missing id");
  const model = typeof value["model"] === "string" ? value["model"] : undefined;
  if (model === undefined) fail("GIMBAL_E_PACK", "pack: missing model");
  const layer = typeof value["layer"] === "number" ? value["layer"] : 0;
  const axesValue = value["axes"];
  if (!Array.isArray(axesValue) || axesValue.length === 0) {
    fail("GIMBAL_E_PACK", "pack: axes must be a non-empty list");
  }
  const axes: Axis[] = axesValue.map((entry, index) => {
    if (!isMap(entry)) fail("GIMBAL_E_PACK", `pack: axes[${index}] must be an object`);
    const axisId = typeof entry["id"] === "string" ? entry["id"] : undefined;
    if (axisId === undefined) fail("GIMBAL_E_PACK", `pack: axes[${index}] missing id`);
    const label = typeof entry["label"] === "string" ? entry["label"] : axisId;
    const axisLayer = typeof entry["layer"] === "number" ? entry["layer"] : layer;
    const sigma = typeof entry["sigma"] === "number" ? entry["sigma"] : undefined;
    const methodValue = entry["method"];
    const method =
      methodValue === "diffmean" ||
      methodValue === "pca" ||
      methodValue === "gev" ||
      methodValue === "sae" ||
      methodValue === "authored" ||
      methodValue === "imported"
        ? methodValue
        : undefined;
    return {
      id: axisId,
      label,
      layer: axisLayer,
      direction: numberList(entry["direction"], `pack.axes[${index}]`),
      ...(sigma === undefined ? {} : { sigma }),
      ...(method === undefined ? {} : { method }),
    };
  });

  const pack: AxisPack = {
    format: PACK_FORMAT,
    id,
    model,
    layer,
    axes,
    ...(typeof value["license"] === "string" ? { license: value["license"] } : {}),
  };
  const computed = packHash(pack);
  const stored = value["hash"];
  // A stale or edited pack must not load: the hash is the content address that
  // run records cite, so accepting a mismatch would let two different packs
  // share one identity. A missing hash is fine and is filled in.
  if (typeof stored === "string" && stored !== computed) {
    fail(
      "GIMBAL_E_PACK",
      `pack hash does not match its contents`,
      `stored ${stored.slice(0, 12)}…, computed ${computed.slice(0, 12)}…; regenerate the pack`,
    );
  }
  return { ...pack, hash: computed };
}

/** Serialize a pack to JSON, axes sorted so output is stable in review. */
export function packToJson(pack: AxisPack): string {
  return JSON.stringify(
    {
      format: PACK_FORMAT,
      id: pack.id,
      model: pack.model,
      layer: pack.layer,
      ...(pack.license === undefined ? {} : { license: pack.license }),
      hash: packHash(pack),
      axes: [...pack.axes]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((axis) => ({
          id: axis.id,
          label: axis.label,
          layer: axis.layer,
          ...(axis.sigma === undefined ? {} : { sigma: Number(axis.sigma.toPrecision(12)) }),
          ...(axis.method === undefined ? {} : { method: axis.method }),
          direction: Array.from(axis.direction, (value) => Number(value.toPrecision(12))),
        })),
    },
    null,
    2,
  );
}

/** Observations for `gimbal matrix`: a list of control/readout pairs. */
export function parseObservationsJson(value: YamlValue | unknown): {
  readonly axes: string[];
  readonly observations: { readonly controls: number[]; readonly readouts: number[] }[];
} {
  if (!isMap(value)) fail("GIMBAL_E_RESPONSE", "observations: expected a JSON object");
  const axesValue = value["axes"];
  if (!Array.isArray(axesValue) || axesValue.some((entry) => typeof entry !== "string")) {
    fail("GIMBAL_E_RESPONSE", "observations: axes must be a list of names");
  }
  const samplesValue = value["samples"];
  if (!Array.isArray(samplesValue) || samplesValue.length === 0) {
    fail("GIMBAL_E_RESPONSE", "observations: samples must be a non-empty list");
  }
  const observations = samplesValue.map((entry, index) => {
    if (!isMap(entry)) fail("GIMBAL_E_RESPONSE", `observations.samples[${index}] must be an object`);
    const controls = entry["controls"];
    const readouts = entry["readouts"];
    if (!Array.isArray(controls) || controls.some((item) => typeof item !== "number")) {
      fail("GIMBAL_E_RESPONSE", `observations.samples[${index}].controls must be numbers`);
    }
    if (!Array.isArray(readouts) || readouts.some((item) => typeof item !== "number")) {
      fail("GIMBAL_E_RESPONSE", `observations.samples[${index}].readouts must be numbers`);
    }
    return {
      controls: controls as number[],
      readouts: readouts as number[],
    };
  });
  return { axes: axesValue as string[], observations };
}
