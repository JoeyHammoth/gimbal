import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SIGNATURE_FORMAT,
  packHash,
  packSignatureBinding,
  parsePackSignature,
  signaturePayload,
  signaturePolicyReport,
  type AxisPack,
  type PackSignature,
} from "../src/index.js";

function testPack(overrides: Partial<AxisPack> = {}): AxisPack {
  return {
    format: "gimbal-1",
    id: "test/synthetic",
    model: "toy-1b (synthetic)",
    layer: 3,
    axes: [
      {
        id: "terse",
        label: "terse",
        layer: 3,
        direction: Float64Array.from([1, 0]),
        sigma: 1,
      },
      {
        id: "formal",
        label: "formal",
        layer: 3,
        direction: Float64Array.from([0, 1]),
        sigma: 1,
      },
    ],
    ...overrides,
  };
}

function bundle(overrides: Partial<PackSignature> = {}): PackSignature {
  return {
    format: SIGNATURE_FORMAT,
    algorithm: "ed25519",
    packHash: packHash(testPack()),
    packId: "test/synthetic",
    keyId: "test-key",
    keyFingerprint: `sha256:${"a".repeat(64)}`,
    signature: "A".repeat(86),
    ...overrides,
  };
}

test("the signed payload depends on the address and id, not axis order", () => {
  const pack = testPack();
  const reordered = testPack({ axes: [...pack.axes].reverse() });
  assert.equal(signaturePayload(pack), signaturePayload(reordered));
  assert.notEqual(signaturePayload(pack), signaturePayload(testPack({ id: "test/other" })));
  assert.ok(signaturePayload(pack).includes(packHash(pack)));
});

test("a signature bundle is parsed strictly", () => {
  const parsed = parsePackSignature(bundle());
  assert.equal(parsed.keyId, "test-key");

  // A malformed envelope is refused before any crypto runs.
  assert.throws(() => parsePackSignature({ ...bundle(), format: "gimbal-signature-2" }), /format/);
  assert.throws(() => parsePackSignature({ ...bundle(), algorithm: "rsa" }), /algorithm/);
  assert.throws(
    () => parsePackSignature({ ...bundle(), keyFingerprint: "a".repeat(64) }),
    /keyFingerprint/,
  );
  // A truncated signature must not be treated as a signature that may verify.
  assert.throws(() => parsePackSignature({ ...bundle(), signature: "A".repeat(40) }), /base64url/);
  assert.throws(() => parsePackSignature({ ...bundle(), extra: true }), /unknown key/);
});

test("binding refuses a bundle for another pack or another pack id", () => {
  const pack = testPack();
  const ok = packSignatureBinding(bundle(), pack);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.problems, []);

  const moved = packSignatureBinding(bundle({ packHash: "0".repeat(64) }), pack);
  assert.equal(moved.ok, false);
  assert.match(moved.problems.join(" "), /bundle signs pack/);

  const poorId = packSignatureBinding(bundle({ packId: "test/other" }), pack);
  assert.equal(poorId.ok, false);
  assert.match(poorId.problems.join(" "), /pack id/);
});

test("unsigned is refused unless the caller allows it", () => {
  const pack = testPack();
  const refused = signaturePolicyReport(null, pack);
  assert.equal(refused.state, "unsigned");
  assert.equal(refused.ok, false);
  assert.match(refused.problems.join(" "), /no signature/);

  const allowed = signaturePolicyReport(null, pack, { allowUnsigned: true });
  assert.equal(allowed.ok, true);

  const mismatch = signaturePolicyReport(bundle({ packHash: "0".repeat(64) }), pack, {
    allowUnsigned: true,
  });
  // Allowing unsigned packs must not also allow a bundle for a different pack.
  assert.equal(mismatch.state, "mismatch");
  assert.equal(mismatch.ok, false);
});
