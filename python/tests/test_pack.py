import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from gimbal_lab.extract import Axis, gauge_fix
from gimbal_lab.pack import Pack, pack_hash, read_pack, write_pack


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


if __name__ == "__main__":
    unittest.main()
