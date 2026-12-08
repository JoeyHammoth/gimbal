/**
 * A Sigstore-shaped bundle for a pack signature.
 *
 * `gimbal-signature-1` is this project's own detached envelope. A Sigstore
 * bundle is the envelope other ecosystems read, so a signer can publish one
 * without inventing a second statement: the signed bytes are still
 * `signaturePayload(pack)`.
 *
 * This file does not do cryptography, and it does not claim that `cosign`
 * accepts the result. It fixes the JSON shape — Sigstore's bundle media type, a
 * key hint, a SHA2_256 digest of the statement and a standard-base64 Ed25519
 * signature — so the CLI's signer and verifier cannot disagree about it. The
 * repository ships no release key and has never run `cosign`; the product docs
 * say so.
 *
 * Guarantee: `sigstoreBundle` writes the digest and signature over exactly the
 * bytes `signaturePayload` produces, and `verifySigstoreStatement` refuses a
 * bundle whose media type, digest length or statement digest does not match
 * that payload. A bundle for another pack therefore fails before any key is
 * used.
 */
import { packHash, type AxisPack } from "./axes.js";
import { fail } from "./errors.js";
import { sha256Hex } from "./sha256.js";
import { signaturePayload } from "./signature.js";

/** Sigstore's bundle media type; the statement inside is Gimbal's. */
export const SIGSTORE_BUNDLE_MEDIA_TYPE =
  "application/vnd.dev.sigstore.bundle+json;version=0.3";
/** The `PublicKeyDetails` value for a PKIX-encoded Ed25519 key. */
export const SIGSTORE_KEY_DETAILS = "PKIX_ED25519";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export interface SigstoreBundle {
  readonly mediaType: string;
  readonly verificationMaterial: {
    /**
     * A label for the key, not the key. A bundle that carried the key would
     * verify itself; the caller supplies the key, and the hint is compared
     * with its fingerprint.
     */
    readonly publicKey: { readonly hint: string };
  };
  readonly messageSignature: {
    readonly messageDigest: { readonly algorithm: "SHA2_256"; readonly digest: string };
    /** Standard base64 (Sigstore's encoding), not the envelope's base64url. */
    readonly signature: string;
  };
}

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 of bytes without depending on `Buffer` or `btoa`. */
export function base64Encode(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!;
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    out += ALPHABET[a >> 2]!;
    out += ALPHABET[((a & 0x03) << 4) | ((b ?? 0) >> 4)]!;
    out += b === undefined ? "=" : ALPHABET[((b & 0x0f) << 2) | ((c ?? 0) >> 6)]!;
    out += c === undefined ? "=" : ALPHABET[c & 0x3f]!;
  }
  return out;
}

/** Strict standard base64; malformed input is refused, never half-decoded. */
export function base64Decode(text: string, where: string): Uint8Array {
  if (text.length === 0 || text.length % 4 !== 0 || !BASE64.test(text)) {
    fail("GIMBAL_E_SIGNATURE", `${where} is not standard base64`);
  }
  const bytes: number[] = [];
  for (let index = 0; index < text.length; index += 4) {
    const values = [0, 1, 2, 3].map((offset) => {
      const character = text[index + offset]!;
      if (character === "=") return -1;
      const value = ALPHABET.indexOf(character);
      if (value === -1) fail("GIMBAL_E_SIGNATURE", `${where} is not standard base64`);
      return value;
    });
    bytes.push((values[0]! << 2) | (values[1]! >> 4));
    if (values[2]! >= 0) bytes.push(((values[1]! & 0x0f) << 4) | (values[2]! >> 2));
    if (values[3]! >= 0) bytes.push(((values[2]! & 0x03) << 6) | values[3]!);
  }
  return Uint8Array.from(bytes);
}

function hexBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      fail("GIMBAL_E_SIGNATURE", `sigstore bundle: unknown key "${key}" in ${where}`);
    }
  }
}

function mapping(value: unknown, where: string): Record<string, unknown> {
  if (!isMap(value)) fail("GIMBAL_E_SIGNATURE", `sigstore bundle: ${where} must be an object`);
  return value;
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("GIMBAL_E_SIGNATURE", `sigstore bundle: ${where} must be a non-empty string`);
  }
  return value;
}

/** Build the bundle for a signature over `signaturePayload(pack)`. */
export function sigstoreBundle(
  pack: AxisPack,
  signature: Uint8Array,
  keyHint: string,
): SigstoreBundle {
  if (signature.length !== 64) {
    fail(
      "GIMBAL_E_SIGNATURE",
      `sigstore bundle: an Ed25519 signature is 64 bytes, got ${signature.length}`,
    );
  }
  if (keyHint.length === 0) {
    fail("GIMBAL_E_SIGNATURE", "sigstore bundle: keyHint must not be empty");
  }
  const payload = signaturePayload(pack);
  return {
    mediaType: SIGSTORE_BUNDLE_MEDIA_TYPE,
    verificationMaterial: { publicKey: { hint: keyHint } },
    messageSignature: {
      messageDigest: {
        algorithm: "SHA2_256",
        digest: base64Encode(hexBytes(sha256Hex(payload))),
      },
      signature: base64Encode(signature),
    },
  };
}

/** Parse a bundle, rejecting any key this format does not define. */
export function parseSigstoreBundle(value: unknown): SigstoreBundle {
  const root = mapping(value, "root");
  onlyKeys(root, ["mediaType", "verificationMaterial", "messageSignature"], "root");
  if (root["mediaType"] !== SIGSTORE_BUNDLE_MEDIA_TYPE) {
    fail(
      "GIMBAL_E_SIGNATURE",
      `sigstore bundle: mediaType must be "${SIGSTORE_BUNDLE_MEDIA_TYPE}"`,
    );
  }
  const material = mapping(root["verificationMaterial"], "verificationMaterial");
  onlyKeys(material, ["publicKey"], "verificationMaterial");
  const publicKey = mapping(material["publicKey"], "verificationMaterial.publicKey");
  onlyKeys(publicKey, ["hint"], "verificationMaterial.publicKey");
  const signaturePart = mapping(root["messageSignature"], "messageSignature");
  onlyKeys(signaturePart, ["messageDigest", "signature"], "messageSignature");
  const digestPart = mapping(signaturePart["messageDigest"], "messageSignature.messageDigest");
  onlyKeys(digestPart, ["algorithm", "digest"], "messageSignature.messageDigest");
  if (digestPart["algorithm"] !== "SHA2_256") {
    fail("GIMBAL_E_SIGNATURE", "sigstore bundle: messageDigest.algorithm must be SHA2_256");
  }
  const digest = text(digestPart["digest"], "messageSignature.messageDigest.digest");
  if (base64Decode(digest, "messageSignature.messageDigest.digest").length !== 32) {
    fail("GIMBAL_E_SIGNATURE", "sigstore bundle: messageDigest.digest must be 32 bytes");
  }
  const signature = text(signaturePart["signature"], "messageSignature.signature");
  if (base64Decode(signature, "messageSignature.signature").length !== 64) {
    fail("GIMBAL_E_SIGNATURE", "sigstore bundle: signature must be 64 bytes");
  }
  return {
    mediaType: SIGSTORE_BUNDLE_MEDIA_TYPE,
    verificationMaterial: {
      publicKey: { hint: text(publicKey["hint"], "verificationMaterial.publicKey.hint") },
    },
    messageSignature: {
      messageDigest: { algorithm: "SHA2_256", digest },
      signature,
    },
  };
}

export interface SigstoreStatement {
  readonly payload: string;
  readonly signature: Uint8Array;
  readonly problems: readonly string[];
  readonly ok: boolean;
}

/**
 * Bind a bundle to this pack without a key.
 *
 * The statement is rebuilt from the pack, so a bundle for another pack fails the
 * digest check. `ok` means the bundle describes this pack; the caller still has
 * to verify the signature with the key the hint names.
 */
export function verifySigstoreStatement(
  bundle: SigstoreBundle,
  pack: AxisPack,
): SigstoreStatement {
  const payload = signaturePayload(pack);
  const expected = base64Encode(hexBytes(sha256Hex(payload)));
  const problems: string[] = [];
  if (bundle.messageSignature.messageDigest.digest !== expected) {
    problems.push(
      `the bundle's statement digest does not match this pack's statement (sha256:${packHash(pack).slice(0, 12)}…)`,
    );
  }
  let signature: Uint8Array;
  try {
    signature = base64Decode(bundle.messageSignature.signature, "messageSignature.signature");
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
    signature = new Uint8Array(0);
  }
  return { payload, signature, problems, ok: problems.length === 0 };
}
