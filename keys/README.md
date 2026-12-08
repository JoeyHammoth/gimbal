# Release keys

`gimbal-release.pub.pem` is the project's published Ed25519 release key for the
0.x line. `gimbal pack sign --sigstore` writes a bundle whose key hint is this
key's fingerprint, and `gimbal pack verify` refuses a bundle that names another
key.

```
sha256:c7253bdcc66f11ad08fafa0a1e8177966a23494a1b93dc38cfc6807f5072eece
```

Read it back with the CLI rather than trusting this file:

```console
$ gimbal key inspect keys/gimbal-release.pub.pem
type        ed25519
fingerprint sha256:c7253bdcc66f11ad08fafa0a1e8177966a23494a1b93dc38cfc6807f5072eece
```

## What this key is, and what it is not

- It is the **public half**. The private half is not in this repository and is
  never written by CI. A maintainer signs with it offline; nothing in the
  repository can produce a signature that names it.
- **No pack in this repository is signed with it.** The example pack is
  synthetic and unsigned, and `gimbal pack verify` says so. Publishing a key
  does not make an unsigned artifact trustworthy.
- Signing a bundle proves that whoever holds the key signed *that* statement —
  the pack's content address and id. It does not prove the pack measures
  anything, and it is not a model result.

## Signing a release artifact

Run offline, with the private half of the key above:

```console
$ gimbal pack sign pack.json --key release-private.pem --key-id gimbal-0.x \
    --out pack.json.sig.json --sigstore pack.sigstore.json
$ gimbal pack verify pack.json --public-key keys/gimbal-release.pub.pem \
    --signature pack.json.sig.json
$ gimbal pack verify pack.json --public-key keys/gimbal-release.pub.pem \
    --sigstore pack.sigstore.json
```

Both bundles name the fingerprint above; `pack verify` reports `MISMATCH` and
exits 3 if the supplied key is a different one, if the digest is for another
pack, or if the signature does not verify. `axes check --signature` reports the
same envelope beside the Gram report.

## The Sigstore-shaped bundle

`pack.sigstore.json` uses Sigstore's bundle media type
(`application/vnd.dev.sigstore.bundle+json;version=0.3`), a `publicKey.hint`, a
`SHA2_256` digest of the statement, and a standard-base64 Ed25519 signature over
the same statement `gimbal-signature-1` signs. It carries a hint, not the key,
so a verifier still has to be given the key.

**`cosign` has not been run against it.** cosign is not part of this
toolchain, and a shape that matches the documented envelope is not evidence
that another tool accepts it. The repository verifies the bundle with
`gimbal pack verify --sigstore`; treat cross-tool compatibility as unverified
until someone runs it and records the output.

## Rotation

Rotating the key is one commit: replace `gimbal-release.pub.pem`, replace the
fingerprint above, and say in `CHANGELOG.md` when the old key stops signing.
Bundles signed by the old key stay verifiable with the old key; a bundle's hint
names the key it needs, and nothing in the repository guesses which key to use.
