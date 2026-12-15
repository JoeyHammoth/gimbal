/**
 * GSP v0 on the wire.
 *
 * The conformance suite describes a server as a function from a request to a
 * response. Those two values have a JSON form, so the same laws can be checked
 * against a process over HTTP as against an in-process function. This module is
 * the codec only: no socket, no fetch, no clock, so it stays in the pure core.
 *
 * A malformed document is refused with `GIMBAL_E_PARSE` rather than coerced.
 * A server that cannot read its input must not look like a server that passed.
 */
import { fail } from "./errors.js";
import type { Axis, AxisPack } from "./axes.js";
import type { ConformanceRequest, ConformanceResponse } from "./conformance.js";
import type { Program } from "./program.js";
import type { Position } from "./scope.js";

export const GSP_PROTOCOL = "gsp/0";

export interface GspHealth {
  readonly ok: true;
  readonly server: string;
  readonly protocol: string;
  /** What answered. A model-free server says so. */
  readonly model: string;
  readonly note: string;
}

export function gspHealth(server: string, model: string, note: string): GspHealth {
  return { ok: true, server, protocol: GSP_PROTOCOL, model, note };
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail("GIMBAL_E_PARSE", `${what} must be an object`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("GIMBAL_E_PARSE", `${what} must be a non-empty string`);
  }
  return value;
}

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail("GIMBAL_E_PARSE", `${what} must be a finite number`);
  }
  return value;
}

function numbers(value: unknown, what: string): number[] {
  if (!Array.isArray(value)) fail("GIMBAL_E_PARSE", `${what} must be an array`);
  return value.map((entry, index) => number(entry, `${what}[${index}]`));
}

function encodeAxis(axis: Axis): unknown {
  return {
    id: axis.id,
    label: axis.label,
    layer: axis.layer,
    direction: Array.from(axis.direction),
    ...(axis.sigma === undefined ? {} : { sigma: axis.sigma }),
  };
}

function decodeAxis(value: unknown): Axis {
  const entry = record(value, "pack axis");
  const axis: Axis = {
    id: text(entry.id, "pack axis id"),
    label: text(entry.label, "pack axis label"),
    layer: number(entry.layer, "pack axis layer"),
    direction: Float64Array.from(numbers(entry.direction, "pack axis direction")),
    ...(entry.sigma === undefined ? {} : { sigma: number(entry.sigma, "pack axis sigma") }),
  };
  return axis;
}

export function encodePack(pack: AxisPack): unknown {
  return {
    format: pack.format,
    id: pack.id,
    model: pack.model,
    layer: pack.layer,
    license: pack.license,
    axes: pack.axes.map(encodeAxis),
  };
}

export function decodePack(value: unknown): AxisPack {
  const entry = record(value, "pack");
  const axes = entry.axes;
  if (!Array.isArray(axes) || axes.length === 0) {
    fail("GIMBAL_E_PARSE", "pack must carry at least one axis");
  }
  return {
    format: text(entry.format, "pack format") as AxisPack["format"],
    id: text(entry.id, "pack id"),
    model: text(entry.model, "pack model"),
    layer: number(entry.layer, "pack layer"),
    license: text(entry.license, "pack license"),
    axes: axes.map(decodeAxis),
  };
}

export function encodeGspRequest(request: ConformanceRequest): unknown {
  return {
    program: request.program,
    pack: encodePack(request.pack),
    activation: Array.from(request.activation),
    position: request.position,
    meanNorm: request.meanNorm,
    ...(request.maxBudgetFrac === undefined ? {} : { maxBudgetFrac: request.maxBudgetFrac }),
  };
}

export function decodeGspRequest(value: unknown): ConformanceRequest {
  const entry = record(value, "request");
  const position = record(entry.position, "request position");
  const program = record(entry.program, "request program");
  if (!Array.isArray(program.terms)) {
    fail("GIMBAL_E_PARSE", "request program must carry a terms array");
  }
  if (program.v !== 1) fail("GIMBAL_E_PARSE", "request program must be Control IR v1");
  const decodedPosition: Position = {
    index: number(position.index, "position index"),
    phase: text(position.phase, "position phase") as Position["phase"],
    role: text(position.role, "position role") as Position["role"],
  };
  return {
    program: program as unknown as Program,
    pack: decodePack(entry.pack),
    activation: Float64Array.from(numbers(entry.activation, "request activation")),
    position: decodedPosition,
    meanNorm: number(entry.meanNorm, "request meanNorm"),
    ...(entry.maxBudgetFrac === undefined
      ? {}
      : { maxBudgetFrac: number(entry.maxBudgetFrac, "request maxBudgetFrac") }),
  };
}

export function encodeGspResponse(response: ConformanceResponse): unknown {
  return {
    programId: response.programId,
    activation: Array.from(response.activation),
    clamped: [...response.clamped],
    budgetUsed: response.budgetUsed,
    budgetCap: response.budgetCap,
    ...(response.readouts === undefined ? {} : { readouts: response.readouts }),
    ...(response.residual === undefined ? {} : { residual: response.residual }),
  };
}

export function decodeGspResponse(value: unknown): ConformanceResponse {
  const entry = record(value, "response");
  const clamped = entry.clamped;
  if (!Array.isArray(clamped)) fail("GIMBAL_E_PARSE", "response clamped must be an array");
  let readouts: Record<string, number> | undefined;
  if (entry.readouts !== undefined) {
    readouts = {};
    for (const [axis, projection] of Object.entries(record(entry.readouts, "response readouts"))) {
      readouts[axis] = number(projection, `response readouts.${axis}`);
    }
  }
  return {
    programId: text(entry.programId, "response programId"),
    activation: Float64Array.from(numbers(entry.activation, "response activation")),
    clamped: clamped.map((axis, index) => text(axis, `response clamped[${index}]`)),
    budgetUsed: number(entry.budgetUsed, "response budgetUsed"),
    budgetCap: number(entry.budgetCap, "response budgetCap"),
    ...(readouts === undefined ? {} : { readouts }),
    ...(entry.residual === undefined
      ? {}
      : { residual: number(entry.residual, "response residual") }),
  };
}
