"""Axis Pack v1 writer and reader.

The format is `gimbal-1`, the same JSON that `@gimbal/core` reads. The hash is
computed the way `packHash` does it in `packages/core/src/axes.ts`:

    gimbal-1\n{model}\n{id}|{layer}|{sigma or -}|{dir, nine decimals}\n...

so a pack written here passes `gimbal axes check` and gets the same content
address. Directions are serialized at 12 significant digits (the core's
`packToJson`), and the hash is taken over those serialized values, so reading
the file back reproduces the stored hash.

Not implemented here: safetensors. The roadmap's task 1.2 mentions safetensors;
the interchange contract today is JSON, and a binary format needs a format
version and a reader in the core first. That is a separate change, not something
to smuggle into a scaffold.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from decimal import ROUND_HALF_DOWN, ROUND_HALF_UP, Decimal, localcontext
from pathlib import Path

import numpy as np

from .extract import Axis, unit

FORMAT = "gimbal-1"


@dataclass(frozen=True)
class Pack:
    """A set of axes for one model and layer, plus its license."""

    id: str
    model: str
    layer: int
    axes: tuple[Axis, ...]
    license: str | None = None

    @property
    def hash(self) -> str:
        return pack_hash(self)


def _fixed9(value: float) -> str:
    """Format like JavaScript's `toFixed(9)`, including its tie-breaking.

    ECMAScript picks the larger integer on a tie, which is rounding toward
    +infinity; Python's default is half-even. Directions are usually far from a
    tie, but the hash must not depend on that luck.
    """
    # Ties go toward +infinity: half-up for positives, half-down (toward zero)
    # for negatives. That is the ECMAScript rule; `decimal` has no single mode
    # that means it on both sides of zero.
    mode = ROUND_HALF_UP if value >= 0 else ROUND_HALF_DOWN
    with localcontext() as context:
        context.prec = 40
        quantized = Decimal(repr(float(value))).quantize(
            Decimal("0.000000001"), rounding=mode
        )
    if quantized == 0:
        quantized = abs(quantized)
    return f"{quantized:.9f}"


def _significant12(value: float) -> float:
    return float(f"{float(value):.12g}")


def _serialized_axes(axes: tuple[Axis, ...]) -> list[dict[str, object]]:
    seen: set[str] = set()
    serialized: list[dict[str, object]] = []
    for axis in sorted(axes, key=lambda item: item.id):
        if axis.id in seen:
            raise ValueError(f"duplicate axis id {axis.id!r}")
        seen.add(axis.id)
        direction = unit(axis.direction)
        rounded = [_significant12(value) for value in direction]
        entry: dict[str, object] = {
            "id": axis.id,
            "label": axis.label or axis.id,
            "layer": int(axis.layer),
            "method": axis.method,
            "direction": rounded,
        }
        if axis.sigma is not None:
            entry["sigma"] = _significant12(axis.sigma)
        serialized.append(entry)
    if not serialized:
        raise ValueError("a pack needs at least one axis")
    return serialized


def _hash(model: str, serialized: list[dict[str, object]]) -> str:
    lines = []
    for entry in serialized:
        direction = entry["direction"]
        if not isinstance(direction, list):
            raise ValueError("internal: direction is not a list")
        sigma = "-" if "sigma" not in entry else _fixed9(float(entry["sigma"]))
        values = ",".join(_fixed9(float(value)) for value in direction)
        lines.append(f"{entry['id']}|{entry['layer']}|{sigma}|{values}")
    payload = f"{FORMAT}\n{model}\n" + "\n".join(lines)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def pack_hash(pack: Pack) -> str:
    """Content address over serialized values, matching the TypeScript core."""
    return _hash(pack.model, _serialized_axes(pack.axes))


def write_pack(path: str | Path, pack: Pack) -> str:
    """Write a `gimbal-1` JSON pack and return its hash."""
    serialized = _serialized_axes(pack.axes)
    document: dict[str, object] = {
        "format": FORMAT,
        "id": pack.id,
        "model": pack.model,
        "layer": int(pack.layer),
    }
    if pack.license is not None:
        document["license"] = pack.license
    document["hash"] = _hash(pack.model, serialized)
    document["axes"] = serialized

    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
    return str(document["hash"])


def read_pack(path: str | Path) -> Pack:
    """Read a `gimbal-1` pack; reject unknown formats or a mismatched hash."""
    document = json.loads(Path(path).read_text(encoding="utf-8"))
    if document.get("format") != FORMAT:
        raise ValueError(f"pack format must be {FORMAT!r}, got {document.get('format')!r}")
    axes = tuple(
        Axis(
            id=str(entry["id"]),
            label=str(entry.get("label", entry["id"])),
            layer=int(entry["layer"]),
            direction=np.asarray(entry["direction"], dtype=np.float64),
            method=str(entry.get("method", "imported")),
            sigma=float(entry["sigma"]) if "sigma" in entry else None,
        )
        for entry in document["axes"]
    )
    pack = Pack(
        id=str(document["id"]),
        model=str(document["model"]),
        layer=int(document["layer"]),
        axes=axes,
        license=document.get("license"),
    )
    stored = document.get("hash")
    if isinstance(stored, str) and stored != pack_hash(pack):
        raise ValueError(
            f"pack hash does not match its contents (stored {stored[:12]}…, "
            f"computed {pack_hash(pack)[:12]}…); regenerate the pack"
        )
    return pack
