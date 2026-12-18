"""Pure GSP v0 decoding, exact activation math, budget and readouts.

This mirrors the exact parts of ``@gimbal-llm/core`` closely enough that the
existing conformance suite can run against the Python server over HTTP:
program ids are the SHA-256 of the same canonical JSON, pack hashes are the
same fixed-9-decimal digest, budget is the same triangle-inequality upper bound
and the operation order is fixed (ablate, add, clamp, flip, rot).
"""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from typing import Any, Mapping

import numpy as np

from gimbal_lab.extract import Axis, unit
from gimbal_lab.pack import Pack, _fixed9

GSP_PROTOCOL = "gsp/0"
DELTA_DIVISOR = 8
DEFAULT_MAX_BUDGET_FRAC = 1.5
OPS = {"add", "ablate", "clamp", "flip", "rot"}
METRICS = {"euclid", "whiten", "causal"}
OP_ORDER = {"ablate": 0, "add": 1, "clamp": 2, "flip": 3, "rot": 4}
PHASES = {"prefill", "decode"}
ROLES = {"system", "user", "assistant", "tool"}


class GspError(RuntimeError):
    """A protocol refusal with a stable code, HTTP status and optional details."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        *,
        hint: str | None = None,
        extra: Mapping[str, Any] | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.hint = hint
        self.extra = dict(extra or {})


@dataclass(frozen=True)
class GspRequest:
    program: dict[str, Any]
    pack: Pack
    activation: np.ndarray
    position: dict[str, Any]
    mean_norm: float
    max_budget_frac: float | None

    @property
    def spec_activation(self) -> np.ndarray:
        return self.activation


@dataclass(frozen=True)
class Budget:
    worst: float
    cap: float

    @property
    def over(self) -> bool:
        return self.worst > self.cap + 1e-12


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _require_number(value: Any, where: str) -> float:
    if not _is_number(value):
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must be a finite number")
    return float(value)


def _require_int(value: Any, where: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must be an integer")
    return value


def _require_text(value: Any, where: str) -> str:
    if not isinstance(value, str) or value == "":
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must be a non-empty string")
    return value


def _require_finite_list(value: Any, where: str) -> np.ndarray:
    if not isinstance(value, list) or not value:
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must be a non-empty array")
    if not all(_is_number(entry) for entry in value):
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must contain finite numbers")
    return np.asarray(value, dtype=np.float64)


def _validate_scope(scope: Any, where: str) -> None:
    if not isinstance(scope, dict):
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must be an object")
    kind = scope.get("k")
    if kind == "all":
        return
    if kind == "phase":
        if scope.get("p") not in PHASES:
            raise GspError(400, "GIMBAL_E_PARSE", f"{where}.p must be prefill or decode")
        return
    if kind == "role":
        if scope.get("r") not in ROLES:
            raise GspError(400, "GIMBAL_E_PARSE", f"{where}.r is not a role")
        return
    if kind == "tokens":
        _require_int(scope.get("from"), f"{where}.from")
        _require_int(scope.get("to"), f"{where}.to")
        return
    if kind in {"and", "or"}:
        _validate_scope(scope.get("a"), f"{where}.a")
        _validate_scope(scope.get("b"), f"{where}.b")
        return
    if kind == "not":
        _validate_scope(scope.get("a"), f"{where}.a")
        return
    raise GspError(400, "GIMBAL_E_PARSE", f"{where}.k is not a scope kind")


def _validate_term(term: Any, index: int) -> None:
    where = f"request program terms[{index}]"
    if not isinstance(term, dict):
        raise GspError(400, "GIMBAL_E_PARSE", f"{where} must be an object")
    op = term.get("op")
    if op not in OPS:
        raise GspError(400, "GIMBAL_E_PARSE", f"{where}.op is not a known operation")
    _validate_scope(term.get("scope"), f"{where}.scope")
    layers = term.get("layers")
    if not isinstance(layers, dict):
        raise GspError(400, "GIMBAL_E_PARSE", f"{where}.layers must be an object")
    _require_int(layers.get("from"), f"{where}.layers.from")
    _require_int(layers.get("to"), f"{where}.layers.to")
    sched = term.get("sched")
    if not isinstance(sched, dict) or sched.get("k") not in {"const", "ramp", "decay", "pulse"}:
        raise GspError(400, "GIMBAL_E_PARSE", f"{where}.sched is not a known schedule")
    if op in {"add", "ablate", "clamp", "flip"}:
        _require_text(term.get("axis"), f"{where}.axis")
    if op == "add":
        _require_int(term.get("c"), f"{where}.c")
    if op == "clamp":
        _require_int(term.get("lo"), f"{where}.lo")
        _require_int(term.get("hi"), f"{where}.hi")
    if op == "rot":
        _require_text(term.get("a"), f"{where}.a")
        _require_text(term.get("b"), f"{where}.b")
        _require_number(term.get("angleDeg"), f"{where}.angleDeg")


def _decode_pack(value: Any) -> Pack:
    if not isinstance(value, dict):
        raise GspError(400, "GIMBAL_E_PARSE", "request pack must be an object")
    if value.get("format") != "gimbal-1":
        raise GspError(400, "GIMBAL_E_PARSE", "request pack format must be gimbal-1")
    axes_value = value.get("axes")
    if not isinstance(axes_value, list) or not axes_value:
        raise GspError(400, "GIMBAL_E_PARSE", "request pack must carry at least one axis")
    axes: list[Axis] = []
    for index, entry in enumerate(axes_value):
        if not isinstance(entry, dict):
            raise GspError(400, "GIMBAL_E_PARSE", f"pack axes[{index}] must be an object")
        direction = _require_finite_list(entry.get("direction"), f"pack axes[{index}].direction")
        sigma = entry.get("sigma")
        if sigma is not None:
            sigma = _require_number(sigma, f"pack axes[{index}].sigma")
        axes.append(
            Axis(
                id=_require_text(entry.get("id"), f"pack axes[{index}].id"),
                label=_require_text(entry.get("label"), f"pack axes[{index}].label"),
                layer=_require_int(entry.get("layer"), f"pack axes[{index}].layer"),
                direction=direction,
                sigma=sigma,
            )
        )
    return Pack(
        id=_require_text(value.get("id"), "pack id"),
        model=_require_text(value.get("model"), "pack model"),
        layer=_require_int(value.get("layer"), "pack layer"),
        axes=tuple(axes),
        license=_require_text(value.get("license"), "pack license"),
    )


def pack_hash_raw(pack: Pack) -> str:
    """`packHash` over the request's stored directions, not re-normalized."""
    lines = []
    for axis in sorted(pack.axes, key=lambda item: item.id):
        values = ",".join(_fixed9(float(value)) for value in axis.direction)
        sigma = "-" if axis.sigma is None else _fixed9(float(axis.sigma))
        lines.append(f"{axis.id}|{int(axis.layer)}|{sigma}|{values}")
    payload = f"gimbal-1\n{pack.model}\n" + "\n".join(lines)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def decode_request(payload: Any) -> GspRequest:
    if not isinstance(payload, dict):
        raise GspError(400, "GIMBAL_E_PARSE", "request must be an object")
    program = payload.get("program")
    if not isinstance(program, dict):
        raise GspError(400, "GIMBAL_E_PARSE", "request program must be an object")
    if program.get("v") != 1:
        raise GspError(400, "GIMBAL_E_PARSE", "request program must be Control IR v1")
    terms = program.get("terms")
    if not isinstance(terms, list):
        raise GspError(400, "GIMBAL_E_PARSE", "request program must carry a terms array")
    for index, term in enumerate(terms):
        _validate_term(term, index)
    pack_id = _require_text(program.get("pack"), "request program pack")
    order = program.get("order")
    locks = program.get("locks")
    if not isinstance(order, list) or not all(isinstance(item, str) for item in order):
        raise GspError(400, "GIMBAL_E_PARSE", "request program order must be a string array")
    if not isinstance(locks, list) or not all(isinstance(item, str) for item in locks):
        raise GspError(400, "GIMBAL_E_PARSE", "request program locks must be a string array")
    if program.get("metric") not in METRICS:
        raise GspError(400, "GIMBAL_E_PARSE", "request program metric is not known")

    pack = _decode_pack(payload.get("pack"))
    expected_pack = pack_hash_raw(pack)
    if pack_id != expected_pack:
        raise GspError(
            400,
            "GIMBAL_E_PACK",
            "request program names a different pack hash than the pack it carries",
            hint="compile the program against this pack, or send the pack it names",
        )
    activation = _require_finite_list(payload.get("activation"), "request activation")
    width = int(pack.axes[0].direction.size)
    if int(activation.size) != width:
        raise GspError(400, "GIMBAL_E_DIM", f"activation width {activation.size} vs pack width {width}")
    for axis in pack.axes:
        if int(axis.direction.size) != width:
            raise GspError(400, "GIMBAL_E_DIM", f"pack axis {axis.id!r} has a different width")

    position = payload.get("position")
    if not isinstance(position, dict):
        raise GspError(400, "GIMBAL_E_PARSE", "request position must be an object")
    index = _require_int(position.get("index"), "position.index")
    if position.get("phase") not in PHASES:
        raise GspError(400, "GIMBAL_E_PARSE", "position.phase must be prefill or decode")
    if position.get("role") not in ROLES:
        raise GspError(400, "GIMBAL_E_PARSE", "position.role is not a known role")
    mean_norm = _require_number(payload.get("meanNorm"), "request meanNorm")
    max_budget = payload.get("maxBudgetFrac")
    if max_budget is not None:
        max_budget = _require_number(max_budget, "request maxBudgetFrac")
        if max_budget <= 0:
            raise GspError(400, "GIMBAL_E_PARSE", "request maxBudgetFrac must be positive")
    return GspRequest(
        program=program,
        pack=pack,
        activation=activation,
        position={"index": index, "phase": position["phase"], "role": position["role"]},
        mean_norm=mean_norm,
        max_budget_frac=max_budget,
    )


# ---------------------------------------------------------------------------
# Program normal form and content address (mirrors packages/core/src/program.ts)
# ---------------------------------------------------------------------------


def _js_number(value: Any) -> str:
    number = float(value)
    if number.is_integer():
        return str(int(number))
    return format(number, ".15g")


def schedule_key(schedule: Mapping[str, Any]) -> str:
    kind = schedule.get("k")
    if kind == "const":
        return "const"
    if kind == "ramp":
        return f"ramp({schedule['from']},{schedule['to']},{schedule['over']})"
    if kind == "decay":
        return f"decay({schedule['tau']})"
    if kind == "pulse":
        return f"pulse({schedule['at']},{schedule['width']})"
    raise GspError(400, "GIMBAL_E_PARSE", f"unknown schedule kind {kind!r}")


def layers_text(layers: Mapping[str, Any]) -> str:
    first = int(layers["from"])
    last = int(layers["to"])
    return f"L{first}" if first == last else f"L{first}..{last}"


def scope_key(scope: Mapping[str, Any]) -> str:
    kind = scope.get("k")
    if kind == "all":
        return "all"
    if kind == "phase":
        return str(scope["p"])
    if kind == "role":
        return f"role:{scope['r']}"
    if kind == "tokens":
        return f"tokens:{scope['from']}..{scope['to']}"
    if kind == "and":
        return f"({scope_key(scope['a'])}&{scope_key(scope['b'])})"
    if kind == "or":
        return f"({scope_key(scope['a'])}|{scope_key(scope['b'])})"
    if kind == "not":
        return f"~{scope_key(scope['a'])}"
    raise GspError(400, "GIMBAL_E_PARSE", f"unknown scope kind {kind!r}")


def scope_matches(scope: Mapping[str, Any], position: Mapping[str, Any]) -> bool:
    kind = scope.get("k")
    if kind == "all":
        return True
    if kind == "phase":
        return position["phase"] == scope["p"]
    if kind == "role":
        return position["role"] == scope["r"]
    if kind == "tokens":
        return int(scope["from"]) <= int(position["index"]) <= int(scope["to"])
    if kind == "and":
        return scope_matches(scope["a"], position) and scope_matches(scope["b"], position)
    if kind == "or":
        return scope_matches(scope["a"], position) or scope_matches(scope["b"], position)
    if kind == "not":
        return not scope_matches(scope["a"], position)
    raise GspError(400, "GIMBAL_E_PARSE", f"unknown scope kind {kind!r}")


def _term_axes_key(term: Mapping[str, Any]) -> str:
    op = term["op"]
    if op in {"add", "ablate", "flip"}:
        return str(term["axis"])
    if op == "clamp":
        return f"{term['axis']}:{term['lo']}..{term['hi']}"
    return f"{term['a']}/{term['b']}@{_js_number(term.get('angleDeg', 0))}"


def term_key(term: Mapping[str, Any]) -> str:
    return (
        f"{term['op']}|{_term_axes_key(term)}|{scope_key(term['scope'])}|"
        f"{layers_text(term['layers'])}|{schedule_key(term['sched'])}"
    )


def canonicalize(program: Mapping[str, Any]) -> dict[str, Any]:
    merged: dict[str, dict[str, Any]] = {}
    for current in program["terms"]:
        key = term_key(current)
        existing = merged.get(key)
        if existing is None:
            merged[key] = dict(current)
            continue
        if existing["op"] == "add" and current["op"] == "add":
            merged[key] = {**existing, "c": int(existing["c"]) + int(current["c"])}
    ablated = {
        f"{term.get('a') if term['op'] == 'rot' else term['axis']}|{scope_key(term['scope'])}|"
        f"{layers_text(term['layers'])}|{schedule_key(term['sched'])}"
        for term in merged.values()
        if term["op"] == "ablate"
    }
    terms = []
    for current in merged.values():
        if current["op"] == "add" and int(current["c"]) == 0:
            continue
        if current["op"] == "add":
            key = (
                f"{current['axis']}|{scope_key(current['scope'])}|"
                f"{layers_text(current['layers'])}|{schedule_key(current['sched'])}"
            )
            if key in ablated:
                continue
        terms.append(current)
    terms.sort(key=term_key)
    order: list[str] = []
    for item in program["order"]:
        if item not in order:
            order.append(item)
    locks: list[str] = []
    for item in program["locks"]:
        if item not in locks:
            locks.append(item)
    locks = [lock for lock in locks if lock in order]
    return {
        "v": 1,
        "pack": program["pack"],
        "order": order,
        "locks": locks,
        "terms": terms,
        "metric": program["metric"],
    }


def _canonical_term(term: Mapping[str, Any]) -> dict[str, Any]:
    base: dict[str, Any] = {
        "op": term["op"],
        "scope": term["scope"],
        "layers": [int(term["layers"]["from"]), int(term["layers"]["to"])],
        "sched": term["sched"],
    }
    op = term["op"]
    if op == "add":
        return {**base, "axis": term["axis"], "c": int(term["c"])}
    if op in {"ablate", "flip"}:
        return {**base, "axis": term["axis"]}
    if op == "clamp":
        return {**base, "axis": term["axis"], "lo": int(term["lo"]), "hi": int(term["hi"])}
    return {
        **base,
        "a": term["a"],
        "b": term["b"],
        "angleDeg": term.get("angleDeg", 0),
    }


def canonical_json(program: Mapping[str, Any]) -> str:
    canonical = canonicalize(program)
    document = {
        "v": canonical["v"],
        "pack": canonical["pack"],
        "metric": canonical["metric"],
        "order": canonical["order"],
        "locks": canonical["locks"],
        "terms": [_canonical_term(term) for term in canonical["terms"]],
    }
    return json.dumps(document, separators=(",", ":"), ensure_ascii=False)


def program_id(program: Mapping[str, Any]) -> str:
    return hashlib.sha256(canonical_json(program).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Budget, activation application and readouts
# ---------------------------------------------------------------------------


def _axis(pack: Pack, axis_id: str) -> Axis:
    for axis in pack.axes:
        if axis.id == axis_id:
            return axis
    known = ", ".join(axis.id for axis in pack.axes)
    raise GspError(
        400,
        "GIMBAL_E_PACK",
        f'unknown axis "{axis_id}"',
        hint=f"this pack has: {known}",
    )


def budget_of(request: GspRequest) -> Budget:
    frac = request.max_budget_frac if request.max_budget_frac is not None else DEFAULT_MAX_BUDGET_FRAC
    cap = request.mean_norm * frac
    per_layer: dict[int, float] = {}
    for term in request.program["terms"]:
        if term["op"] != "add":
            continue
        axis = _axis(request.pack, term["axis"])
        sigma = axis.sigma if axis.sigma is not None else 1.0
        amount = (abs(int(term["c"])) / DELTA_DIVISOR) * float(sigma)
        if amount == 0:
            continue
        first = int(term["layers"]["from"])
        last = min(int(term["layers"]["to"]), first + 512)
        for layer in range(first, last + 1):
            per_layer[layer] = per_layer.get(layer, 0.0) + amount
    worst = max(per_layer.values(), default=0.0)
    return Budget(worst=worst, cap=cap)


def _axis_of(term: Mapping[str, Any]) -> str:
    return f"{term['a']}/{term['b']}" if term["op"] == "rot" else str(term["axis"])


def apply_program(request: GspRequest) -> tuple[np.ndarray, list[str]]:
    terms = [
        term
        for term in canonicalize(request.program)["terms"]
        if scope_matches(term["scope"], request.position)
    ]
    terms.sort(key=lambda term: (OP_ORDER[term["op"]], _axis_of(term)))
    current = np.asarray(request.activation, dtype=np.float64).copy()
    clamped: list[str] = []
    for term in terms:
        op = term["op"]
        if op == "ablate":
            direction = unit(_axis(request.pack, term["axis"]).direction)
            current = current - float(np.dot(current, direction)) * direction
        elif op == "add":
            axis = _axis(request.pack, term["axis"])
            direction = unit(axis.direction)
            sigma = float(axis.sigma) if axis.sigma is not None else request.mean_norm
            amount = (int(term["c"]) / DELTA_DIVISOR) * sigma
            current = current + amount * direction
        elif op == "clamp":
            axis = _axis(request.pack, term["axis"])
            if axis.sigma is None:
                raise GspError(
                    400,
                    "GIMBAL_E_PACK",
                    f'clamp on "{axis.id}" needs a calibrated sigma',
                    hint="calibrate the pack, or drop the clamp",
                )
            direction = unit(axis.direction)
            projection = float(np.dot(current, direction))
            lower = (int(term["lo"]) / DELTA_DIVISOR) * float(axis.sigma)
            upper = (int(term["hi"]) / DELTA_DIVISOR) * float(axis.sigma)
            clipped = min(max(projection, lower), upper)
            delta = clipped - projection
            if abs(delta) > 1e-12:
                clamped.append(axis.id)
            current = current + delta * direction
        elif op == "flip":
            direction = unit(_axis(request.pack, term["axis"]).direction)
            current = current - 2.0 * float(np.dot(current, direction)) * direction
        elif op == "rot":
            a = unit(_axis(request.pack, term["a"]).direction)
            raw_b = _axis(request.pack, term["b"]).direction
            raw_b = np.asarray(raw_b, dtype=np.float64)
            perpendicular = raw_b - float(np.dot(raw_b, a)) * a
            if float(np.linalg.norm(perpendicular)) == 0.0:
                raise GspError(
                    400,
                    "GIMBAL_E_PACK",
                    f'rot: "{term["b"]}" is parallel to "{term["a"]}"',
                )
            b = unit(perpendicular)
            theta = math.radians(float(term.get("angleDeg", 0)))
            x = float(np.dot(current, a))
            y = float(np.dot(current, b))
            next_x = x * math.cos(theta) - y * math.sin(theta)
            next_y = x * math.sin(theta) + y * math.cos(theta)
            current = current + (next_x - x) * a + (next_y - y) * b
    return current, clamped


def compute_readouts(activation: np.ndarray, pack: Pack) -> tuple[dict[str, float], float]:
    """Projection on each axis in σ-units and the residual norm outside the span."""
    directions = []
    readouts: dict[str, float] = {}
    for axis in pack.axes:
        direction = unit(axis.direction)
        directions.append(direction)
        projection = float(np.dot(activation, direction))
        sigma = float(axis.sigma) if axis.sigma is not None and axis.sigma != 0 else 1.0
        readouts[axis.id] = projection / sigma
    if directions:
        basis = np.stack(directions, axis=1)
        coefficients, *_ = np.linalg.lstsq(basis, activation, rcond=None)
        residual = float(np.linalg.norm(activation - basis @ coefficients))
    else:
        residual = float(np.linalg.norm(activation))
    return readouts, residual


class GspService:
    """Protocol service over an activation backend; transport-independent."""

    def __init__(self, backend: Any):
        self.backend = backend

    def capabilities(self) -> dict[str, Any]:
        return {
            "protocol": GSP_PROTOCOL,
            "pack_formats": ["gimbal-1"],
            "ops": sorted(OPS),
            "scopes": ["prefill", "decode", "role", "tokens", "and", "or", "not"],
            "readouts": True,
            "budget_enforced": True,
            "max_budget_frac": DEFAULT_MAX_BUDGET_FRAC,
        }

    def health(self) -> dict[str, Any]:
        return {
            "ok": True,
            "server": self.backend.id,
            "protocol": GSP_PROTOCOL,
            "model": self.backend.model,
            "note": self.backend.note,
            "readouts": True,
            "capabilities": self.capabilities(),
        }

    def apply_payload(self, payload: Any) -> dict[str, Any]:
        request = decode_request(payload)
        budget = budget_of(request)
        if budget.over:
            raise GspError(
                400,
                "GIMBAL_E_BUDGET",
                f"intervention norm {budget.worst:.2f} exceeds cap {budget.cap:.2f}",
                hint="lower the coefficients, add a scope, or raise maxBudgetFrac deliberately",
                extra={"budgetUsed": budget.worst, "budgetCap": budget.cap},
            )
        result = self.backend.apply(request)
        activation = np.asarray(result.activation, dtype=np.float64)
        if activation.ndim != 1 or int(activation.size) != int(request.activation.size):
            raise GspError(500, "GIMBAL_E_DIM", "backend returned a different activation width")
        if not np.all(np.isfinite(activation)):
            raise GspError(500, "GIMBAL_E_RESPONSE", "backend returned a non-finite activation")
        readouts, residual = compute_readouts(activation, request.pack)
        return {
            "programId": program_id(request.program),
            "activation": [float(value) for value in activation.tolist()],
            "clamped": list(result.clamped),
            "budgetUsed": float(budget.worst),
            "budgetCap": float(budget.cap),
            "readouts": {key: float(value) for key, value in readouts.items()},
            "residual": float(residual),
        }
