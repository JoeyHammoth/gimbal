import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

from gimbal_lab.extract import Axis, gauge_fix
from gimbal_lab.pack import (
    Pack,
    pack_hash,
    read_pack,
    read_pack_safetensors,
    write_pack,
    write_pack_safetensors,
)


def axis(axis_id: str, values: list[float], layer: int = 14, sigma: float | None = 1.0) -> Axis:
    return Axis(id=axis_id, layer=layer, direction=gauge_fix(values), sigma=sigma)


class PackTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.path = Path(self.temporary.name) / "pack.json"
        self.pack = Pack(
            id="synthetic/test",
            model="toy-2b (synthetic; no model was run)",
            layer=14,
            axes=(
                axis("terse", [0.0, -1.0, 2.0]),
                axis("formal", [3.0, 1.0, 0.0]),
            ),
            license="Apache-2.0 (synthetic)",
        )

    def tearDown(self):
        self.temporary.cleanup()

    def test_writes_the_documented_shape(self):
        digest = write_pack(self.path, self.pack)
        document = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(document["format"], "gimbal-1")
        self.assertEqual(document["hash"], digest)
        self.assertEqual(len(document["hash"]), 64)
        self.assertEqual([entry["id"] for entry in document["axes"]], ["formal", "terse"])
        for entry in document["axes"]:
            self.assertAlmostEqual(float(np.linalg.norm(entry["direction"])), 1.0, places=9)

    def test_round_trip_preserves_the_hash(self):
        digest = write_pack(self.path, self.pack)
        loaded = read_pack(self.path)
        self.assertEqual(pack_hash(loaded), digest)

    def test_hash_depends_on_model_sigma_and_direction(self):
        base = pack_hash(self.pack)
        moved = Pack(self.pack.id, self.pack.model, self.pack.layer, self.pack.axes, self.pack.license)
        self.assertEqual(pack_hash(moved), base)

        other_model = Pack(self.pack.id, "other", self.pack.layer, self.pack.axes)
        self.assertNotEqual(pack_hash(other_model), base)

        recalibrated = Pack(
            self.pack.id,
            self.pack.model,
            self.pack.layer,
            tuple(
                Axis(a.id, a.layer, a.direction, a.method, 2.0 if a.sigma else None)
                for a in self.pack.axes
            ),
        )
        self.assertNotEqual(pack_hash(recalibrated), base)

        flipped = Pack(
            self.pack.id,
            self.pack.model,
            self.pack.layer,
            (axis("terse", [0.0, -1.0, 2.5]), self.pack.axes[1]),
        )
        self.assertNotEqual(pack_hash(flipped), base)

    def test_duplicate_ids_are_refused(self):
        duplicate = Pack(
            self.pack.id,
            self.pack.model,
            self.pack.layer,
            (self.pack.axes[0], axis("terse", [1.0, 0.0, 0.0])),
        )
        with self.assertRaises(ValueError):
            write_pack(self.path, duplicate)

    def test_a_tampered_direction_is_refused_on_read(self):
        write_pack(self.path, self.pack)
        document = json.loads(self.path.read_text(encoding="utf-8"))
        document["axes"][0]["direction"][0] += 0.01
        self.path.write_text(json.dumps(document), encoding="utf-8")
        with self.assertRaises(ValueError):
            read_pack(self.path)

    def test_a_stale_hash_is_refused_on_read(self):
        write_pack(self.path, self.pack)
        document = json.loads(self.path.read_text(encoding="utf-8"))
        document["hash"] = "0" * 64
        self.path.write_text(json.dumps(document), encoding="utf-8")
        with self.assertRaises(ValueError):
            read_pack(self.path)

    def test_unknown_format_is_refused(self):
        self.path.write_text(json.dumps({"format": "gimbal-0", "axes": []}), encoding="utf-8")
        with self.assertRaises(ValueError):
            read_pack(self.path)

    def test_safetensors_round_trip_keeps_the_hash(self):
        binary = Path(self.temporary.name) / "pack.safetensors"
        digest = write_pack_safetensors(binary, self.pack)
        loaded = read_pack_safetensors(binary)
        self.assertEqual(pack_hash(loaded), digest)
        self.assertEqual([axis.id for axis in loaded.axes], ["formal", "terse"])
        for original, found in zip(
            sorted(self.pack.axes, key=lambda axis: axis.id), loaded.axes
        ):
            np.testing.assert_array_equal(found.direction, original.direction)
            self.assertEqual(found.sigma, original.sigma)

    def test_safetensors_and_json_of_the_same_pack_hash_alike(self):
        json_path = Path(self.temporary.name) / "pack.json"
        binary_path = Path(self.temporary.name) / "pack.safetensors"
        json_hash = write_pack(json_path, self.pack)
        binary_hash = write_pack_safetensors(binary_path, self.pack)
        self.assertEqual(json_hash, binary_hash)
        self.assertEqual(pack_hash(read_pack_safetensors(binary_path)), pack_hash(read_pack(json_path)))

    def test_safetensors_tampering_is_refused(self):
        binary = Path(self.temporary.name) / "pack.safetensors"
        write_pack_safetensors(binary, self.pack)
        raw = bytearray(binary.read_bytes())
        raw[-1] ^= 0xFF
        binary.write_bytes(bytes(raw))
        with self.assertRaises(ValueError):
            read_pack_safetensors(binary)

    def test_safetensors_refuses_another_container(self):
        binary = Path(self.temporary.name) / "pack.safetensors"
        write_pack_safetensors(binary, self.pack)
        raw = bytearray(binary.read_bytes())
        (header_length,) = struct.unpack("<Q", raw[:8])
        header = json.loads(raw[8 : 8 + header_length].decode("utf-8"))
        header["__metadata__"]["container"] = "gimbal-safetensors-0"
        text = json.dumps(header, separators=(",", ":")).encode("utf-8")
        text += b" " * ((-len(text)) % 8)
        rebuilt = struct.pack("<Q", len(text)) + text + bytes(raw[8 + header_length :])
        binary.write_bytes(rebuilt)
        with self.assertRaises(ValueError):
            read_pack_safetensors(binary)

    def test_the_committed_fixture_matches_the_json_pack(self):
        root = Path(__file__).resolve().parents[2]
        from_binary = read_pack_safetensors(root / "examples/review-bot/pack.safetensors")
        from_json = read_pack(root / "examples/review-bot/pack.json")
        self.assertEqual(pack_hash(from_binary), pack_hash(from_json))


if __name__ == "__main__":
    unittest.main()
