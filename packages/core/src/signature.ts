/**
 * The signature bundle for an Axis Pack.
 *
 * This file does not do cryptography: the core is pure and isomorphic, and
 * Ed25519 needs a platform primitive. What it does is fix the *statement* that
 * is signed, so a signer and a verifier in any language cannot sign different
 * bytes for the same pack:
 *
 *   JSON.stringify({ format, algorithm, packHash, packId })   (UTF-8)
 *
 * The bundle carries the pack's content address, its id, the key fingerprint
 * and the raw signature. `packSignatureBinding` checks the envelope against a
 * pack — hash and id — and the caller checks the key and the signature. A
 * bundle for another pack, or one edited after signing, therefore fails before
 * any crypto is trusted.
 *
 * Guarantee: `signaturePayload` depends only on the pack's content address and
 * id, never on axis order or JSON key order, so two writers sign the same bytes
 * for the same pack. A bundle with an unknown format, algorithm or fingerprint
 * shape is refused rather than passed along.
 */
import type { AxisPack } from "./axes.js";
import { packHash } from "./axes.js";
import { fail } from "./errors.js";

/** Signature bundle version; independent of the pack container. */
export const SIGNATURE_FORMAT = "gimbal-signature-1";
export const SIGNATURE_ALGORITHM = "ed25519";

const HASH = /^[0-9a-f]{64}$/;
const FINGERPRINT = /^sha256:[0-9a-f]{64}$/;
// 64 bytes encoded without padding; a truncated signature is a broken bundle,
// not a signature that happens to verify.
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/;

export interface PackSignature {
  readonly format: "gimbal-signature-1";
  readonly algorithm: "ed25519";
  /** Content address of the pack this bundle signs. */
  readonly packHash: string;
  /** The pack id, so a bundle cannot be moved to a different pack with equal bytes. */
  readonly packId: string;
  /** Human label for the signing key. */
  readonly keyId: string;
  /** SHA-256 of the key's SPKI DER, `sha256:<hex>`. */
  readonly keyFingerprint: string;
  /** Ed25519 signature over `signaturePayload`, base64url without padding. */
  readonly signature: string;
}

/** The exact UTF-8 string a signer signs and a verifier checks. */
export function signaturePayload(pack: AxisPack): string {
  return JSON.stringify({
    format: SIGNATURE_FORMAT,
    algorithm: SIGNATURE_ALGORITHM,
    packHash: packHash(pack),
    packId: pack.id,
  });
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("GIMBAL_E_SIGNATURE", `signature: ${where} must be a non-empty string`);
  }
  return value;
}

/** Parse a signature bundle. Unknown keys are rejected, not ignored. */
export function parsePackSignature(value: unknown): PackSignature {
  if (!isMap(value)) fail("GIMBAL_E_SIGNATURE", "signature: expected a JSON object");
  for (const key of Object.keys(value)) {
    if (
      !["format", "algorithm", "packHash", "packId", "keyId", "keyFingerprint", "signature"].includes(
        key,
      )
    ) {
      fail("GIMBAL_E_SIGNATURE", `signature: unknown key "${key}"`);
    }
  }
  if (value["format"] !== SIGNATURE_FORMAT) {
    fail(
      "GIMBAL_E_SIGNATURE",
      `signature: format must be "${SIGNATURE_FORMAT}"`,
      "re-sign the pack with this version of the CLI",
    );
  }
  if (value["algorithm"] !== SIGNATURE_ALGORITHM) {
    fail(
      "GIMBAL_E_SIGNATURE",
      `signature: algorithm must be "${SIGNATURE_ALGORITHM}", not "${String(value["algorithm"])}"`,
    );
  }
  const packHashValue = text(value["packHash"], "packHash");
  if (!HASH.test(packHashValue)) {
    fail("GIMBAL_E_SIGNATURE", "signature: packHash must be 64 lowercase hex characters");
  }
  const keyFingerprint = text(value["keyFingerprint"], "keyFingerprint");
  if (!FINGERPRINT.test(keyFingerprint)) {
    fail("GIMBAL_E_SIGNATURE", "signature: keyFingerprint must be sha256:<64 lowercase hex>");
  }
  const signature = text(value["signature"], "signature");
  if (!SIGNATURE.test(signature)) {
    fail("GIMBAL_E_SIGNATURE", "signature: signature is not a base64url Ed25519 signature");
  }
  return {
    format: SIGNATURE_FORMAT,
    algorithm: SIGNATURE_ALGORITHM,
    packHash: packHashValue,
    packId: text(value["packId"], "packId"),
    keyId: text(value["keyId"], "keyId"),
    keyFingerprint,
    signature,
  };
}

export interface SignatureBinding {
  readonly ok: boolean;
  /** Address of the pack supplied to the check, not the one the bundle claims. */
  readonly packHash: string;
  readonly problems: readonly string[];
}

/**
 * Check that a bundle describes this pack. This is the half of verification the
 * core can do without a crypto primitive; `false` means the signature must be
 * refused even if it is a valid signature of the payload.
 */
export function packSignatureBinding(
  signature: PackSignature,
  pack: AxisPack,
): SignatureBinding {
  const computed = packHash(pack);
  const problems: string[] = [];
  if (signature.packHash !== computed) {
    problems.push(
      `bundle signs pack ${signature.packHash.slice(0, 12)}…, this pack is ${computed.slice(0, 12)}…`,
    );
  }
  if (signature.packId !== pack.id) {
    problems.push(
      `bundle signs pack id "${signature.packId}", this pack is "${pack.id}"`,
    );
  }
  return { ok: problems.length === 0, packHash: computed, problems };
}

export interface SignaturePolicyReport {
  /** `unsigned` is not a verdict about authenticity; it is the absence of one. */
  readonly state: "signed" | "unsigned" | "mismatch";
  readonly ok: boolean;
  /** Empty only when `ok` is true. */
  readonly problems: readonly string[];
}

/**
 * Apply the unsigned-pack policy to an envelope check.
 *
 * Guarantee: an unsigned pack passes only when the caller explicitly allows it,
 * and a bundle that does not bind to this pack never passes. `signed` here means
 * "the envelope binds"; the caller still has to verify the key fingerprint and
 * the signature before calling it authentic.
 */
export function signaturePolicyReport(
  signature: PackSignature | null,
  pack: AxisPack,
  options: { readonly allowUnsigned?: boolean } = {},
): SignaturePolicyReport {
  if (signature === null) {
    const allowed = options.allowUnsigned === true;
    return {
      state: "unsigned",
      ok: allowed,
      problems: allowed ? [] : ["pack has no signature bundle"],
    };
  }
  const binding = packSignatureBinding(signature, pack);
  if (!binding.ok) return { state: "mismatch", ok: false, problems: binding.problems };
  return { state: "signed", ok: true, problems: [] };
}
