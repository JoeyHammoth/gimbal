import assert from "node:assert/strict";
import { test } from "node:test";
import {
  base64Decode,
  base64Encode,
  packHash,
  parseSigstoreBundle,
  signaturePayload,
  sigstoreBundle,
  verifySigstoreStatement,
  type AxisPack,
} from "../src/index.js";

function pack(id: string, values: number[]): AxisPack {
  return {
    format: "gimbal-1",
    id,
    model: "toy (synthetic)",
    layer: 14,
    license: "Apache-2.0 (synthetic)",
    axes: [
      {
        id: "terse",
        label: "terse",
        layer: 14,
        direction: Float64Array.from(values),
        sigma: 1,
      },
    ],
  };
}

test("base64 round-trips every byte value and refuses malformed text", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
  assert.deepEqual(base64Decode(base64Encode(bytes), "test"), bytes);
  for (const length of [1, 2, 3, 64]) {
    const slice = bytes.slice(0, length);
    assert.deepEqual(base64Decode(base64Encode(slice), "test"), slice);
  }
  // Empty text is never a valid digest or signature, so it is refused.
  assert.throws(() => base64Decode("", "test"), /not standard base64/);
  assert.throws(() => base64Decode("abc", "test"), /not standard base64/);
  assert.throws(() => base64Decode("ab!c", "test"), /not standard base64/);
});

test("a bundle digests the statement and names the key by hint", () => {
  const first = pack("test/first", [1, 0]);
  const second = pack("test/second", [0, 1]);
  const signature = Uint8Array.from({ length: 64 }, (_, index) => index);
  const bundle = sigstoreBundle(first, signature, "sha256:abc");

  assert.equal(parseSigstoreBundle(bundle).mediaType, bundle.mediaType);
  assert.equal(base64Decode(bundle.messageSignature.messageDigest.digest, "digest").length, 32);

  const bound = verifySigstoreStatement(bundle, first);
  assert.equal(bound.ok, true, bound.problems.join("; "));
  assert.equal(bound.payload, signaturePayload(first));
  assert.deepEqual(bound.signature, signature);

  // The same signature moved to another pack's statement fails the digest.
  const moved = verifySigstoreStatement(bundle, second);
  assert.equal(moved.ok, false);
  assert.match(moved.problems.join(" "), /statement digest/);
  assert.notEqual(packHash(first), packHash(second));
});

test("a bundle with an unknown key, algorithm or digest length is refused", () => {
  const current = pack("test/parse", [1, 0]);
  const bundle = sigstoreBundle(
    current,
    Uint8Array.from({ length: 64 }, (_, index) => index),
    "sha256:abc",
  );

  assert.throws(
    () => parseSigstoreBundle({ ...bundle, extra: true }),
    /unknown key "extra"/,
  );
  assert.throws(
    () => parseSigstoreBundle({ ...bundle, mediaType: "application/json" }),
    /mediaType/,
  );
  assert.throws(
    () =>
      parseSigstoreBundle({
        ...bundle,
        messageSignature: {
          ...bundle.messageSignature,
          messageDigest: { ...bundle.messageSignature.messageDigest, algorithm: "SHA2_512" },
        },
      }),
    /SHA2_256/,
  );
  assert.throws(
    () =>
      parseSigstoreBundle({
        ...bundle,
        messageSignature: {
          ...bundle.messageSignature,
          messageDigest: { ...bundle.messageSignature.messageDigest, digest: "AAAA" },
        },
      }),
    /32 bytes/,
  );
  assert.throws(
    () =>
      parseSigstoreBundle({
        ...bundle,
        messageSignature: { ...bundle.messageSignature, signature: "AAAA" },
      }),
    /64 bytes/,
  );
  assert.throws(
    () => parseSigstoreBundle({ ...bundle, verificationMaterial: { publicKey: { hint: "" } } }),
    /hint/,
  );
});
