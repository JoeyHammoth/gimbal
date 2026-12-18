"""Axis Pack v1 writer and reader.

The format is `gimbal-1`, the same JSON that `@gimbal-llm/core` reads. The hash is
computed the way `packHash` does it in `packages/core/src/axes.ts`:

    gimbal-1\n{model}\n{id}|{layer}|{sigma or -}|{dir, nine decimals}\n...

so a pack written here passes `gimbal axes check` and gets the same content
address. Directions are serialized at 12 significant digits (the core's
`packToJson`), and the hash is taken over those serialized values, so reading
the file back reproduces the stored hash.

Safetensors is the binary container (`gimbal-safetensors-1`): one little-endian
`F64` row per axis, with the pack metadata in the header. It is deliberately not
a second pack format -- `gimbal-1` is still the format, and the hash is taken
over the same values -- so a file written here reads in `@gimbal-llm/core` with the
same content address. `F64` is required: a narrower dtype would change the
numbers the address covers.
"""

from __future__ import annotations

import hashlib
import json
import struct
from dataclasses import dataclass, field
from decimal import ROUND_HALF_DOWN, ROUND_HALF_UP, Decimal, localcontext
from pathlib import Path

import numpy as np

from .extract import Axis, unit

FORMAT = "gimbal-1"
SAFETENSORS_CONTAINER = "gimbal-safetensors-1"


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


def _safetensors_document(pack: Pack) -> tuple[dict[str, object], bytes]:
    """Build the safetensors header and data section for a pack.

    Directions are written as the floats the pack holds, not re-normalized: the
    container is a lossless view of the values the content address already
    covers. Tensor names are positional (`axis.N.direction`) so an axis id can
    contain any character without colliding with the naming scheme.
    """
    axes = sorted(pack.axes, key=lambda item: item.id)
    if not axes:
        raise ValueError("a pack needs at least one axis")
    header: dict[str, object] = {}
    data = bytearray()
    metadata_axes: list[dict[str, object]] = []
    for index, axis in enumerate(axes):
        direction = np.asarray(axis.direction, dtype="<f8")
        if direction.ndim != 1 or direction.size == 0:
            raise ValueError(f"axis {axis.id!r} has an invalid direction")
        if not np.all(np.isfinite(direction)):
            raise ValueError(f"axis {axis.id!r} has a non-finite direction")
        header[f"axis.{index}.direction"] = {
            "dtype": "F64",
            "shape": [int(direction.size)],
            "data_offsets": [len(data), len(data) + int(direction.nbytes)],
        }
        data.extend(direction.tobytes())
        entry: dict[str, object] = {
            "id": axis.id,
            "label": axis.label or axis.id,
            "layer": int(axis.layer),
        }
        if axis.sigma is not None:
            entry["sigma"] = float(axis.sigma)
        if axis.method is not None:
            entry["method"] = str(axis.method)
        metadata_axes.append(entry)
    header["__metadata__"] = {
        "container": SAFETENSORS_CONTAINER,
        "format": FORMAT,
        "id": pack.id,
        "model": pack.model,
        "layer": str(int(pack.layer)),
        **({} if pack.license is None else {"license": pack.license}),
        "hash": pack_hash(pack),
        "axes": json.dumps(metadata_axes, separators=(",", ":")),
    }
    text = json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    text += b" " * ((-len(text)) % 8)
    return header, struct.pack("<Q", len(text)) + text + bytes(data)


def write_pack_safetensors(path: str | Path, pack: Pack) -> str:
    """Write a `gimbal-safetensors-1` container and return the pack hash."""
    _, raw = _safetensors_document(pack)
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(raw)
    return pack_hash(pack)


def read_pack_safetensors(path: str | Path) -> Pack:
    """Read a safetensors pack; refuse another container, dtype or hash."""
    raw = Path(path).read_bytes()
    if len(raw) < 8:
        raise ValueError("safetensors: file is shorter than its header length")
    (header_length,) = struct.unpack("<Q", raw[:8])
    if header_length <= 0 or 8 + header_length > len(raw):
        raise ValueError("safetensors: header length points past the file")
    try:
        header = json.loads(raw[8 : 8 + header_length].decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"safetensors: header is not JSON ({error})") from error
    metadata = header.get("__metadata__")
    if not isinstance(metadata, dict):
        raise ValueError("safetensors: missing __metadata__")
    if metadata.get("container") != SAFETENSORS_CONTAINER:
        raise ValueError(
            f"safetensors: container is {metadata.get('container')!r}, "
            f"not {SAFETENSORS_CONTAINER!r}"
        )
    if metadata.get("format") != FORMAT:
        raise ValueError(f"safetensors: pack format is {metadata.get('format')!r}, not {FORMAT!r}")
    try:
        layer = int(metadata["layer"])
        metadata_axes = json.loads(metadata["axes"])
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError(f"safetensors: metadata is incomplete ({error})") from error
    if not isinstance(metadata_axes, list) or not metadata_axes:
        raise ValueError("safetensors: axes metadata must be a non-empty list")

    data = raw[8 + header_length :]
    axes: list[Axis] = []
    high_water = 0
    for index, entry in enumerate(metadata_axes):
        if not isinstance(entry, dict):
            raise ValueError(f"safetensors: axes[{index}] must be an object")
        tensor = header.get(f"axis.{index}.direction")
        if not isinstance(tensor, dict):
            raise ValueError(f"safetensors: missing tensor axis.{index}.direction")
        if tensor.get("dtype") != "F64":
            raise ValueError(
                f"safetensors: axis.{index}.direction has dtype {tensor.get('dtype')!r}; "
                "this reader accepts F64 only"
            )
        shape = tensor.get("shape")
        offsets = tensor.get("data_offsets")
        if (
            not isinstance(shape, list)
            or len(shape) != 1
            or not isinstance(shape[0], int)
            or shape[0] <= 0
        ):
            raise ValueError(f"safetensors: axis.{index}.direction needs one positive dimension")
        if (
            not isinstance(offsets, list)
            or len(offsets) != 2
            or not all(isinstance(value, int) for value in offsets)
        ):
            raise ValueError(f"safetensors: axis.{index}.direction needs two data offsets")
        begin, end = offsets
        if begin < 0 or end < begin or end > len(data) or end - begin != shape[0] * 8:
            raise ValueError(f"safetensors: axis.{index}.direction points outside the data section")
        if begin < high_water:
            raise ValueError(f"safetensors: axis.{index}.direction overlaps the previous tensor")
        high_water = end
        direction = np.frombuffer(data[begin:end], dtype="<f8").copy()
        axes.append(
            Axis(
                id=str(entry["id"]),
                label=str(entry.get("label", entry["id"])),
                layer=int(entry.get("layer", layer)),
                direction=direction,
                method=str(entry.get("method", "imported")),
                sigma=float(entry["sigma"]) if "sigma" in entry else None,
            )
        )
    if high_water != len(data):
        raise ValueError(f"safetensors: {len(data) - high_water} trailing byte(s) after the last tensor")

    pack = Pack(
        id=str(metadata.get("id", "")),
        model=str(metadata.get("model", "")),
        layer=layer,
        axes=tuple(axes),
        license=metadata.get("license"),
    )
    if not pack.id or not pack.model:
        raise ValueError("safetensors: missing id or model")
    stored = metadata.get("hash")
    if isinstance(stored, str) and stored != pack_hash(pack):
        raise ValueError(
            f"pack hash does not match its contents (stored {stored[:12]}…, "
            f"computed {pack_hash(pack)[:12]}…); regenerate the pack"
        )
    return pack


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
