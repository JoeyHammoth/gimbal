/**
 * A deliberately small YAML reader and writer for `.steer` files.
 *
 * Gimbal reads exactly one document shape. Supporting all of YAML would mean
 * shipping a YAML parser with anchors, tags and merge keys — surface area with
 * no benefit and a supply-chain cost. This subset (block maps, block sequences,
 * flow maps/sequences, scalars, comments) covers the whole steering grammar and
 * fails loudly on anything else instead of guessing.
 */
import { fail } from "./errors.js";

export type YamlValue = string | number | boolean | null | YamlValue[] | YamlMap;
export interface YamlMap {
  [key: string]: YamlValue;
}

interface Line {
  readonly indent: number;
  readonly text: string;
}

export function parseYaml(source: string): YamlValue {
  const lines = toLines(source);
  if (lines.length === 0) return {};
  const parsed = parseBlock(lines, 0, lines[0]!.indent);
  if (parsed.next !== lines.length) {
    fail(
      "GIMBAL_E_PARSE",
      `yaml: unexpected indentation at line "${lines[parsed.next]!.text}"`,
      "align keys with their parent block",
    );
  }
  return parsed.value;
}

function toLines(source: string): Line[] {
  const out: Line[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const withoutComment = stripComment(raw);
    if (withoutComment.trim().length === 0) continue;
    if (withoutComment.includes("\t")) {
      fail("GIMBAL_E_PARSE", "yaml: tabs are not allowed for indentation");
    }
    const indent = withoutComment.length - withoutComment.trimStart().length;
    out.push({ indent, text: withoutComment.trim() });
  }
  return out;
}

function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (quote !== null) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    if (char === "#" && (i === 0 || /\s/.test(line[i - 1]!))) return line.slice(0, i);
  }
  return line;
}

function parseBlock(
  lines: readonly Line[],
  start: number,
  indent: number,
): { value: YamlValue; next: number } {
  const first = lines[start]!;
  if (first.text.startsWith("-")) return parseSequence(lines, start, indent);
  return parseMapping(lines, start, indent);
}

function parseSequence(
  lines: readonly Line[],
  start: number,
  indent: number,
): { value: YamlValue[]; next: number } {
  const out: YamlValue[] = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.indent !== indent || !line.text.startsWith("-")) break;
    const rest = line.text.slice(1).trim();
    if (rest.length === 0) {
      const child = parseBlock(lines, index + 1, lines[index + 1]!.indent);
      out.push(child.value);
      index = child.next;
      continue;
    }
    if (rest.startsWith("{") || rest.startsWith("[")) {
      const flow = parseFlow(rest, 0);
      out.push(flow.value);
      index += 1;
      continue;
    }
    const pair = splitKey(rest);
    if (pair !== null) {
      const map: YamlMap = {};
      applyPair(map, pair, lines, index + 1, indent);
      let next = index + 1;
      // Additional keys of the same inline item sit deeper than the dash.
      while (next < lines.length) {
        const following = lines[next]!;
        if (following.indent <= indent || following.text.startsWith("-")) break;
        const inner = splitKey(following.text);
        if (inner === null) break;
        applyPair(map, inner, lines, next + 1, following.indent);
        next = skipChildren(lines, next + 1, following.indent);
      }
      out.push(map);
      index = next;
      continue;
    }
    out.push(parseScalar(rest));
    index += 1;
  }
  return { value: out, next: index };
}

function parseMapping(
  lines: readonly Line[],
  start: number,
  indent: number,
): { value: YamlMap; next: number } {
  const out: YamlMap = {};
  let index = start;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.indent !== indent || line.text.startsWith("-")) break;
    const pair = splitKey(line.text);
    if (pair === null) {
      fail("GIMBAL_E_PARSE", `yaml: expected "key: value", found "${line.text}"`);
    }
    index = applyPair(out, pair, lines, index + 1, indent);
  }
  return { value: out, next: index };
}

function applyPair(
  target: YamlMap,
  pair: { key: string; value: string },
  lines: readonly Line[],
  next: number,
  indent: number,
): number {
  if (pair.value.length > 0) {
    target[pair.key] =
      pair.value.startsWith("{") || pair.value.startsWith("[")
        ? parseFlow(pair.value, 0).value
        : parseScalar(pair.value);
    return next;
  }
  if (next < lines.length && lines[next]!.indent > indent) {
    const child = parseBlock(lines, next, lines[next]!.indent);
    target[pair.key] = child.value;
    return child.next;
  }
  target[pair.key] = null;
  return next;
}

function skipChildren(lines: readonly Line[], start: number, indent: number): number {
  let index = start;
  while (index < lines.length && lines[index]!.indent > indent) index += 1;
  return index;
}

function splitKey(text: string): { key: string; value: string } | null {
  if (text.startsWith("{") || text.startsWith("[") || text.startsWith('"') || text.startsWith("'")) {
    return null;
  }
  const match = /^([^:]+):(?:[ \t]+(.*))?$/.exec(text);
  if (match === null) return null;
  return { key: match[1]!.trim(), value: (match[2] ?? "").trim() };
}

/** Flow collections: `{ a: 1, b: [x, y] }` and `[a, b]`. */
export function parseFlow(text: string, start: number): { value: YamlValue; next: number } {
  let index = skipSpace(text, start);
  const char = text[index];
  if (char === undefined) fail("GIMBAL_E_PARSE", "yaml: unexpected end of flow value");
  if (char === "{") {
    const map: YamlMap = {};
    index += 1;
    while (true) {
      index = skipSpace(text, index);
      if (text[index] === "}") return { value: map, next: index + 1 };
      const keyStart = index;
      while (index < text.length && text[index] !== ":") index += 1;
      const key = text.slice(keyStart, index).trim();
      if (key.length === 0) fail("GIMBAL_E_PARSE", "yaml: empty key in flow map");
      index += 1;
      const parsed = parseFlow(text, index);
      map[key] = parsed.value;
      index = skipSpace(text, parsed.next);
      if (text[index] === ",") index += 1;
      else if (text[index] === "}") return { value: map, next: index + 1 };
      else fail("GIMBAL_E_PARSE", `yaml: expected "," or "}" in flow map`);
    }
  }
  if (char === "[") {
    const list: YamlValue[] = [];
    index += 1;
    while (true) {
      index = skipSpace(text, index);
      if (text[index] === "]") return { value: list, next: index + 1 };
      const parsed = parseFlow(text, index);
      list.push(parsed.value);
      index = skipSpace(text, parsed.next);
      if (text[index] === ",") index += 1;
      else if (text[index] === "]") return { value: list, next: index + 1 };
      else fail("GIMBAL_E_PARSE", `yaml: expected "," or "]" in flow sequence`);
    }
  }
  if (char === '"' || char === "'") {
    let index2 = index + 1;
    let out = "";
    while (index2 < text.length) {
      const current = text[index2]!;
      if (current === "\\" && char === '"') {
        out += text[index2 + 1] ?? "";
        index2 += 2;
        continue;
      }
      if (current === char) return { value: out, next: index2 + 1 };
      out += current;
      index2 += 1;
    }
    fail("GIMBAL_E_PARSE", "yaml: unterminated quoted string");
  }
  const startValue = index;
  while (index < text.length && !/[,\]}]/.test(text[index]!)) index += 1;
  return { value: parseScalar(text.slice(startValue, index).trim()), next: index };
}

function skipSpace(text: string, start: number): number {
  let index = start;
  while (index < text.length && /\s/.test(text[index]!)) index += 1;
  return index;
}

export function parseScalar(raw: string): YamlValue {
  const text = raw.trim();
  if (text.length === 0) return null;
  if (text === "null" || text === "~") return null;
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text)) return Number(text);
  return text;
}

/** Scalar quoting for output; keeps `sha256:9f3c` and `+6t` readable. */
export function scalarText(value: YamlValue): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (value.length === 0) return '""';
    if (/^[A-Za-z0-9_+%./-][A-Za-z0-9_:+%./@-]*$/.test(value)) return value;
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => scalarText(entry)).join(", ")}]`;
  return `{ ${Object.entries(value)
    .map(([key, entry]) => `${key}: ${scalarText(entry)}`)
    .join(", ")} }`;
}
