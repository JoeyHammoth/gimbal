/**
 * `.steer.yaml`: the source of truth.
 *
 * The file is the program. The Cockpit renders it, the CLI compiles it, CI diffs
 * it, and a reviewer reads it. So the file must round-trip: parse → serialize →
 * parse yields the same program id.
 */
import { fail } from "./errors.js";
import { parseScopeAtom, parseSchedule, parseCoefficientToken } from "./grammar.js";
import {
  DELTA_DIVISOR,
  canonicalize,
  layersText,
  normalizeLayers,
  scheduleKey,
  term,
  termKey,
  type LayerSet,
  type Metric,
  type Program,
  type Schedule,
  type Term,
} from "./program.js";
import { scopeText, type Scope } from "./scope.js";
import { parseYaml, scalarText, type YamlMap, type YamlValue } from "./yaml.js";

export interface SteerBackend {
  readonly kind: string;
  readonly model?: string;
  readonly url?: string;
}

export interface SteerFile {
  readonly version: 1;
  readonly backend: SteerBackend;
  readonly pack: string;
  readonly metric: Metric;
  readonly order: readonly string[];
  readonly locks: readonly string[];
  readonly terms: readonly Term[];
  readonly targets: { readonly readouts: Readonly<Record<string, number>> } | null;
  readonly verify:
    | {
        readonly laws?: string;
        readonly tests: readonly string[];
        readonly freezeSpec: boolean;
      }
    | null;
}

export function emptySteerFile(pack = ""): SteerFile {
  return {
    version: 1,
    backend: { kind: "prompt" },
    pack,
    metric: "euclid",
    order: [],
    locks: [],
    terms: [],
    targets: null,
    verify: null,
  };
}

export function parseSteerFile(source: string): SteerFile {
  return steerFileFromValue(parseYaml(source));
}

/** Validate a parsed YAML tree into a `SteerFile`. */
export function steerFileFromValue(value: YamlValue): SteerFile {
  const root = asMap(value, "root");
  const version = root["version"];
  if (version !== 1) {
    fail("GIMBAL_E_PARSE", `steer file: unsupported version ${String(version)}`, "write version: 1");
  }

  const backendValue = root["backend"];
  const backendMap =
    backendValue === undefined || backendValue === null ? null : asMap(backendValue, "backend");
  const backend: SteerBackend = {
    kind: typeof backendMap?.["kind"] === "string" ? backendMap["kind"] : "prompt",
    ...(typeof backendMap?.["model"] === "string" ? { model: backendMap["model"] } : {}),
    ...(typeof backendMap?.["url"] === "string" ? { url: backendMap["url"] } : {}),
  };

  const pack = asString(root["pack"], "pack");
  const metric = asMetric(root["metric"]);
  const order = asStringList(root["order"] ?? [], "order");
  const locks = asStringList(root["locks"] ?? [], "locks");

  const termsValue = root["terms"];
  if (!Array.isArray(termsValue) || termsValue.length === 0) {
    fail("GIMBAL_E_PARSE", "steer file: `terms` must be a non-empty list");
  }
  const terms = termsValue.map((entry, index) => parseTerm(entry, index));

  const targets = parseTargets(root["targets"]);
  const verify = parseVerify(root["verify"]);

  const orderWithDependencies = applyOrthoDependencies(terms, order);

  return {
    version: 1,
    backend,
    pack,
    metric,
    order: orderWithDependencies,
    locks,
    terms,
    targets,
    verify,
  };
}

function applyOrthoDependencies(
  terms: readonly Term[],
  order: readonly string[],
): string[] {
  const out: string[] = [...order];
  const ensureFirst = (id: string): void => {
    if (!out.includes(id)) out.unshift(id);
  };
  for (const current of terms) {
    const dependencies = (current as Term & { orthogonalizeAgainst?: readonly string[] })
      .orthogonalizeAgainst;
    for (const dependency of dependencies ?? []) ensureFirst(dependency);
  }
  return out;
}

function parseTerm(value: YamlValue, index: number): Term {
  const map = asMap(value, `terms[${index}]`);
  const id = String(index);
  const orthogonalizeAgainst = map["orthogonalize_against"];
  const dependencies =
    orthogonalizeAgainst === undefined
      ? undefined
      : asStringList(orthogonalizeAgainst, `terms[${index}].orthogonalize_against`);

  const scope = map["scope"] === undefined ? undefined : asScope(map["scope"], id);
  const layers = map["layers"] === undefined ? undefined : asLayers(map["layers"], id);
  const sched = map["sched"] === undefined ? undefined : asSchedule(map["sched"], id);
  const base = {
    ...(scope === undefined ? {} : { scope }),
    ...(layers === undefined ? {} : { layers }),
    ...(sched === undefined ? {} : { sched }),
  };

  const op = typeof map["op"] === "string" ? map["op"] : "add";
  switch (op) {
    case "add": {
      const axis = asString(map["axis"], `terms[${index}].axis`);
      const sigma = parseCoefficientYaml(map["coeff"], id);
      const built = term({ op: "add", axis, c: sigma, ...base });
      return dependencies === undefined
        ? built
        : Object.assign(built, { orthogonalizeAgainst: dependencies });
    }
    case "ablate":
    case "flip": {
      const axis = asString(map["axis"], `terms[${index}].axis`);
      return term({ op, axis, ...base });
    }
    case "clamp": {
      const axis = asString(map["axis"], `terms[${index}].axis`);
      const lo = Number(map["lo"]);
      const hi = Number(map["hi"]);
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        fail("GIMBAL_E_PARSE", `terms[${index}]: clamp needs numeric lo and hi`);
      }
      return term({ op: "clamp", axis, lo, hi, ...base });
    }
    case "rot": {
      const a = asString(map["a"], `terms[${index}].a`);
      const b = asString(map["b"], `terms[${index}].b`);
      const angleDeg = Number(map["angle"]);
      if (!Number.isFinite(angleDeg)) {
        fail("GIMBAL_E_PARSE", `terms[${index}]: rot needs a numeric angle`);
      }
      return term({ op: "rot", a, b, angleDeg, ...base });
    }
    default:
      fail("GIMBAL_E_PARSE", `terms[${index}]: unknown op "${op}"`);
  }
}

/** `+6t` (ticks), `+0.8σ` (sigma units); returns activation units. */
function parseCoefficientYaml(value: YamlValue | undefined, id: string): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") {
    fail("GIMBAL_E_PARSE", `terms[${id}]: missing coefficient`);
  }
  const ticks = parseCoefficientToken(value.replace(/\s+/g, ""));
  return ticks / DELTA_DIVISOR;
}

function asScope(value: YamlValue, id: string): Scope {
  if (typeof value !== "string") fail("GIMBAL_E_PARSE", `terms[${id}]: scope must be text`);
  return parseScopeAtom(value);
}

function asLayers(value: YamlValue, id: string): LayerSet {
  if (typeof value === "number") return normalizeLayers({ from: value, to: value });
  if (Array.isArray(value)) {
    if (value.length !== 2 || typeof value[0] !== "number" || typeof value[1] !== "number") {
      fail("GIMBAL_E_PARSE", `terms[${id}]: layers must be [from, to]`);
    }
    return normalizeLayers({ from: value[0], to: value[1] });
  }
  if (typeof value === "string") {
    const match = /^(?:L)?(\d+)(?:\.\.(\d+))?$/.exec(value);
    if (match === null) fail("GIMBAL_E_PARSE", `terms[${id}]: cannot read layers "${value}"`);
    return normalizeLayers({ from: Number(match[1]), to: Number(match[2] ?? match[1]) });
  }
  fail("GIMBAL_E_PARSE", `terms[${id}]: layers must be a number, range or [from, to]`);
}

function asSchedule(value: YamlValue, id: string): Schedule {
  if (typeof value !== "string") fail("GIMBAL_E_PARSE", `terms[${id}]: sched must be text`);
  const text = value.startsWith("~") ? value : `~${value}`;
  return parseSchedule(text);
}

function parseTargets(value: YamlValue | undefined): SteerFile["targets"] {
  if (value === undefined || value === null) return null;
  const map = asMap(value, "targets");
  const readoutsValue = map["readouts"];
  const readouts: Record<string, number> = {};
  if (readoutsValue !== undefined) {
    const readoutMap = asMap(readoutsValue, "targets.readouts");
    for (const [key, entry] of Object.entries(readoutMap)) {
      if (typeof entry !== "number") {
        fail("GIMBAL_E_PARSE", `targets.readouts.${key} must be a number`);
      }
      readouts[key] = entry;
    }
  }
  return { readouts };
}

function parseVerify(value: YamlValue | undefined): SteerFile["verify"] {
  if (value === undefined || value === null) return null;
  const map = asMap(value, "verify");
  const laws = typeof map["laws"] === "string" ? map["laws"] : undefined;
  const tests = asStringList(map["tests"] ?? [], "verify.tests");
  const freezeSpec = map["freeze_spec"] === true;
  return { ...(laws === undefined ? {} : { laws }), tests, freezeSpec };
}

function asMap(value: YamlValue, where: string): YamlMap {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail("GIMBAL_E_PARSE", `steer file: ${where} must be a mapping`);
  }
  return value;
}

function asString(value: YamlValue | undefined, where: string): string {
  if (typeof value !== "string") {
    fail("GIMBAL_E_PARSE", `steer file: ${where} must be text`);
  }
  return value;
}

function asStringList(value: YamlValue, where: string): string[] {
  if (!Array.isArray(value)) fail("GIMBAL_E_PARSE", `steer file: ${where} must be a list`);
  return value.map((entry) => {
    if (typeof entry !== "string") {
      fail("GIMBAL_E_PARSE", `steer file: ${where} entries must be text`);
    }
    return entry;
  });
}

function asMetric(value: YamlValue | undefined): Metric {
  if (value === undefined) return "euclid";
  if (value === "euclid" || value === "whiten" || value === "causal") return value;
  fail("GIMBAL_E_PARSE", `steer file: unknown metric ${String(value)}`);
}

/** The compile step: a file becomes a checked program. */
export function programFromSteerFile(file: SteerFile): Program {
  return canonicalize({
    v: 1,
    pack: file.pack,
    order: file.order,
    locks: file.locks,
    terms: file.terms,
    metric: file.metric,
  });
}

export function steerFileWithProgram(file: SteerFile, program: Program): SteerFile {
  const canonical = canonicalize(program);
  return {
    ...file,
    pack: canonical.pack,
    metric: canonical.metric,
    order: canonical.order,
    locks: canonical.locks,
    terms: canonical.terms,
  };
}

/**
 * Serialize to canonical YAML: terms sorted by their canonical key, fixed field
 * order. Round-trips: `parseSteerFile(serializeSteerFile(file))` compiles to the
 * same program id.
 */
export function serializeSteerFile(file: SteerFile): string {
  const terms = [...file.terms].sort((a, b) => termKey(a).localeCompare(termKey(b)));
  const lines: string[] = [];
  lines.push("version: 1");
  const backend: YamlMap = { kind: file.backend.kind };
  if (file.backend.model !== undefined) backend["model"] = file.backend.model;
  if (file.backend.url !== undefined) backend["url"] = file.backend.url;
  lines.push(`backend: ${scalarText(backend)}`);
  lines.push(`pack: ${scalarText(file.pack)}`);
  lines.push(`metric: ${file.metric}`);
  lines.push(`order: ${scalarText([...file.order])}`);
  lines.push(`locks: ${scalarText([...file.locks])}`);
  lines.push("terms:");
  for (const current of terms) lines.push(`  - ${termText(current)}`);
  if (file.targets !== null && Object.keys(file.targets.readouts).length > 0) {
    lines.push("targets:");
    const readouts: YamlMap = {};
    for (const [key, entry] of Object.entries(file.targets.readouts)) readouts[key] = entry;
    lines.push(`  readouts: ${scalarText(readouts)}`);
  }
  if (file.verify !== null) {
    const verify: YamlMap = {};
    if (file.verify.laws !== undefined) verify["laws"] = file.verify.laws;
    verify["tests"] = [...file.verify.tests];
    verify["freeze_spec"] = file.verify.freezeSpec;
    lines.push(`verify: ${scalarText(verify)}`);
  }
  return `${lines.join("\n")}\n`;
}

function termText(current: Term): string {
  const fields: YamlMap = { op: current.op };
  switch (current.op) {
    case "add":
      fields["axis"] = current.axis;
      fields["coeff"] = formatCoefficient(current.c);
      break;
    case "ablate":
    case "flip":
      fields["axis"] = current.axis;
      break;
    case "clamp":
      fields["axis"] = current.axis;
      fields["lo"] = current.lo / DELTA_DIVISOR;
      fields["hi"] = current.hi / DELTA_DIVISOR;
      break;
    case "rot":
      fields["a"] = current.a;
      fields["b"] = current.b;
      fields["angle"] = current.angleDeg;
      break;
  }
  if (scopeText(current.scope) !== "all") fields["scope"] = scopeText(current.scope);
  if (current.layers.from !== 0 || current.layers.to !== 1_000_000) {
    fields["layers"] = [current.layers.from, current.layers.to];
  }
  if (scheduleKey(current.sched) !== "const") {
    fields["sched"] = scheduleKey(current.sched);
  }
  return scalarText(fields);
}

function formatCoefficient(ticks: number): string {
  return `${ticks > 0 ? "+" : ""}${ticks}t`;
}
