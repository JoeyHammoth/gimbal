/**
 * The AxisSource seam: where axes come from, without teaching the core what a
 * network is.
 *
 * `packages/core` stays pure, so this file declares *what a source is* and
 * validates the provenance a source must carry. The I/O lives outside: a local
 * capture script, a Neuronpedia adapter or a file importer implements the
 * interface and hands back directions. Nothing here fetches, sleeps or retries.
 *
 * Provenance is not decoration. A direction with no model, revision, layer,
 * extraction rule or license cannot be reproduced or shared, so a source
 * missing any of them is refused rather than written into a pack.
 */
import { fail } from "./errors.js";
import { validatePack, type Axis, type AxisPack } from "./axes.js";

export type AxisSourceKind = "local" | "neuronpedia" | "imported";
export type AxisExtraction = "diffmean" | "pca" | "gev" | "sae" | "authored" | "imported";

const KINDS: readonly AxisSourceKind[] = ["local", "neuronpedia", "imported"];
const EXTRACTIONS: readonly AxisExtraction[] = [
  "diffmean",
  "pca",
  "gev",
  "sae",
  "authored",
  "imported",
];

export interface AxisProvenance {
  /** Where the directions came from. */
  readonly kind: AxisSourceKind;
  readonly model: string;
  /** Pinned checkpoint, so two revisions of a model cannot be confused. */
  readonly revision: string;
  /** The single layer a pack carries; a multi-layer source must be split. */
  readonly layer: number;
  readonly extraction: AxisExtraction;
  /** License inherited from the base model and the extraction corpus. */
  readonly license: string;
  /** Corpus the directions were measured on, with its hash when available. */
  readonly corpus?: string;
}

export interface AxisSource {
  readonly provenance: AxisProvenance;
  /**
   * Resolve the directions. Asynchronous because a source may be a service;
   * the core still performs no I/O itself. A rejection is propagated, never
   * converted into an empty axis set.
   */
  read(): Promise<readonly Axis[]>;
}

/** Refuse provenance that cannot support a reproducible pack. */
export function validateProvenance(provenance: AxisProvenance): AxisProvenance {
  if (!KINDS.includes(provenance.kind)) {
    fail("GIMBAL_E_PACK", `axis source: kind "${provenance.kind}" is not one of ${KINDS.join(", ")}`);
  }
  for (const key of ["model", "revision", "license"] as const) {
    const value = provenance[key];
    if (typeof value !== "string" || value.trim().length === 0) {
      fail("GIMBAL_E_PACK", `axis source: provenance.${key} must be a non-empty string`);
    }
  }
  if (!Number.isInteger(provenance.layer) || provenance.layer < 0) {
    fail("GIMBAL_E_PACK", "axis source: provenance.layer must be a non-negative integer");
  }
  if (!EXTRACTIONS.includes(provenance.extraction)) {
    fail(
      "GIMBAL_E_PACK",
      `axis source: extraction "${provenance.extraction}" is not one of ${EXTRACTIONS.join(", ")}`,
    );
  }
  return provenance;
}

/**
 * Read a source into a pack.
 *
 * Guarantee: the pack's content address includes the pinned revision, and the
 * source's layer must be the pack's layer — an axis measured at another layer
 * is refused rather than silently relabelled. The id is supplied by the caller
 * because only it knows whether the artifact is `review-bot/gemma-2-2b-it` or a
 * synthetic fixture.
 */
export async function axisPackFromSource(
  source: AxisSource,
  options: { readonly id: string },
): Promise<AxisPack> {
  const provenance = validateProvenance(source.provenance);
  if (options.id.trim().length === 0) {
    fail("GIMBAL_E_PACK", "axis source: pack id must be a non-empty string");
  }

  const axes = [...(await source.read())];
  for (const axis of axes) {
    if (axis.layer !== provenance.layer) {
      fail(
        "GIMBAL_E_PACK",
        `axis "${axis.id}" was measured at layer ${axis.layer}, provenance says ${provenance.layer}`,
        "a pack is one layer; split the source by layer",
      );
    }
  }

  const pack: AxisPack = {
    format: "gimbal-1",
    id: options.id,
    // The revision belongs in the address: the same directions read from two
    // checkpoints are not interchangeable evidence.
    model: `${provenance.model}@${provenance.revision}`,
    layer: provenance.layer,
    axes,
    license: provenance.license,
  };
  validatePack(pack);
  return pack;
}
