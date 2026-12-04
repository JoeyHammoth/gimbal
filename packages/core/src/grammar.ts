/**
 * The steering grammar: text, dial and YAML are the same object.
 *
 * ```
 * +0.8σ terse ⟂ caution @decode L14..18
 * -0.3σ formal ~decay(200)
 * !sycophancy @decode
 * rot(formal, casual, 35°) @decode & ~tools
 * ```
 *
 * Parsing is exact: a string either produces a canonical program or a coded
 * error naming the token it could not read. Never a best guess.
 */
import { fail } from "./errors.js";
import {
  DELTA_DIVISOR,
  parseLayers,
  term,
  type LayerSet,
  type Metric,
  type Program,
  type Schedule,
  type Term,
  type TermInput,
} from "./program.js";
import { canonicalScope, type Scope } from "./scope.js";

export interface GrammarOptions {
  readonly pack?: string;
  readonly metric?: Metric;
}

/** Split at top-level whitespace, keeping `rot(a, b, 30°)` in one piece. */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (/\s/.test(char) && depth === 0) {
      if (current.length > 0) tokens.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.length > 0) tokens.push(current);
  if (depth !== 0) fail("GIMBAL_E_PARSE", "grammar: unbalanced parentheses");
  return tokens;
}

export function parseGrammar(text: string, options: GrammarOptions = {}): Program {
  const tokens = tokenize(text);
  if (tokens.length === 0) fail("GIMBAL_E_PARSE", "grammar: empty program");

  const terms: Term[] = [];
  const order: string[] = [];
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index]!;
    const modifiers: Modifier = {
      scope: { k: "all" },
      layers: undefined,
      sched: undefined,
      ablate: false,
      orthogonalizeAgainst: [],
    };

    let parsed: Term;
    if (token.startsWith("flip(")) {
      parsed = term({ op: "flip", axis: callArg(token, "flip", 0) });
      index += 1;
    } else if (token.startsWith("rot(")) {
      const args = callArgs(token, "rot", 3);
      parsed = term({
        op: "rot",
        a: args[0],
        b: args[1],
        angleDeg: parseAngle(args[2]!),
      });
      index += 1;
    } else if (token.startsWith("clamp(")) {
      const args = callArgs(token, "clamp", 3);
      parsed = term({
        op: "clamp",
        axis: args[0],
        lo: parseNumber(args[1]!),
        hi: parseNumber(args[2]!),
      });
      index += 1;
    } else if (token.startsWith("ablate(")) {
      parsed = term({ op: "ablate", axis: callArg(token, "ablate", 0) });
      index += 1;
    } else if (token.startsWith("!") && token.length > 1) {
      parsed = term({ op: "ablate", axis: token.slice(1) });
      index += 1;
    } else {
      const coefficient = parseCoefficientToken(token);
      const axis = tokens[index + 1];
      if (axis === undefined) {
        fail("GIMBAL_E_PARSE", `grammar: "${token}" has no axis`, "write e.g. +0.8σ terse");
      }
      if (isModifier(axis)) {
        fail("GIMBAL_E_PARSE", `grammar: "${token}" has no axis`, "write e.g. +0.8σ terse");
      }
      parsed = term({ op: "add", axis, c: coefficient / DELTA_DIVISOR });
      index += 2;
    }

    // Modifiers run until a token that starts a new term.
    let current = parsed;
    while (index < tokens.length && isModifier(tokens[index]!)) {
      const modifierToken = tokens[index]!;
      if (modifierToken === "⟂" || modifierToken === "orth") {
        index += 1;
        const ids = consumeAxisList(tokens, index);
        modifiers.orthogonalizeAgainst.push(...ids.ids);
        index = ids.next;
        continue;
      }
      if (modifierToken.startsWith("@")) {
        const parsedScope = parseScopeTokens(tokens, index, modifierToken.slice(1));
        modifiers.scope = parsedScope.scope;
        index = parsedScope.next;
        continue;
      }
      if (/^L\d/.test(modifierToken)) {
        modifiers.layers = parseLayers(modifierToken);
        index += 1;
        continue;
      }
      if (modifierToken.startsWith("~") && /\(/.test(modifierToken)) {
        modifiers.sched = parseSchedule(modifierToken);
        index += 1;
        continue;
      }
      if (modifierToken.startsWith("~")) {
        const parsedScope = parseScopeTokens(tokens, index, modifierToken);
        modifiers.scope = parsedScope.scope;
        index = parsedScope.next;
        continue;
      }
      if (modifierToken === "!") {
        modifiers.ablate = true;
        index += 1;
        continue;
      }
      break;
    }

    const layers: LayerSet = modifiers.layers ?? { from: 0, to: 1_000_000 };
    const scope: Scope = canonicalScope(modifiers.scope);
    const sched: Schedule = modifiers.sched ?? { k: "const" };
    const base: Omit<TermInput, "op"> = { layers, scope, sched };
    current = modifiers.ablate
      ? term({ op: "ablate", axis: axisOf(current), ...base })
      : term({ ...termInput(current), ...base });
    terms.push(current);

    for (const lock of modifiers.orthogonalizeAgainst) {
      if (!order.includes(lock)) order.push(lock);
    }
    const axisId = axisOf(current);
    if (axisId.length > 0 && !order.includes(axisId)) order.push(axisId);
  }

  const uniqueOrder: string[] = [];
  for (const id of order) if (!uniqueOrder.includes(id)) uniqueOrder.push(id);

  return {
    v: 1,
    pack: options.pack ?? "",
    order: uniqueOrder,
    locks: [],
    terms,
    metric: options.metric ?? "euclid",
  };
}

interface Modifier {
  scope: Scope;
  layers: LayerSet | undefined;
  sched: Schedule | undefined;
  ablate: boolean;
  orthogonalizeAgainst: string[];
}

function axisOf(termValue: Term): string {
  return termValue.op === "rot" ? termValue.a : termValue.axis;
}

function termInput(termValue: Term): TermInput {
  switch (termValue.op) {
    case "add":
      return { op: "add", axis: termValue.axis, c: termValue.c / DELTA_DIVISOR };
    case "ablate":
      return { op: "ablate", axis: termValue.axis };
    case "flip":
      return { op: "flip", axis: termValue.axis };
    case "clamp":
      return {
        op: "clamp",
        axis: termValue.axis,
        lo: termValue.lo / DELTA_DIVISOR,
        hi: termValue.hi / DELTA_DIVISOR,
      };
    case "rot":
      return { op: "rot", a: termValue.a, b: termValue.b, angleDeg: termValue.angleDeg };
  }
}

function isModifier(token: string): boolean {
  return (
    token === "⟂" ||
    token === "orth" ||
    token === "!" ||
    token.startsWith("@") ||
    token.startsWith("~") ||
    /^L\d/.test(token) ||
    token === "&" ||
    token === "|"
  );
}

function consumeAxisList(
  tokens: readonly string[],
  start: number,
): { ids: string[]; next: number } {
  const ids: string[] = [];
  let index = start;
  while (index < tokens.length) {
    const token = tokens[index]!;
    const trailingComma = token.endsWith(",");
    const id = trailingComma ? token.slice(0, -1) : token;
    if (id.length === 0 || isModifier(id)) break;
    ids.push(id);
    index += 1;
    if (!trailingComma) break;
  }
  return { ids, next: index };
}

function callArgs(token: string, name: string, count: number): string[] {
  const open = token.indexOf("(");
  const close = token.lastIndexOf(")");
  if (open === -1 || close === -1) {
    fail("GIMBAL_E_PARSE", `grammar: ${name}(...) is malformed`);
  }
  const parts = token
    .slice(open + 1, close)
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length !== count) {
    fail("GIMBAL_E_PARSE", `grammar: ${name} takes ${count} arguments, got ${parts.length}`);
  }
  return parts;
}

function callArg(token: string, name: string, position: number): string {
  return callArgs(token, name, position + 1)[position]!;
}

function parseAngle(text: string): number {
  const cleaned = text.replace(/°|deg|degrees/i, "").trim();
  const value = Number(cleaned);
  if (!Number.isFinite(value)) fail("GIMBAL_E_PARSE", `grammar: "${text}" is not an angle`);
  return value;
}

function parseNumber(text: string): number {
  const value = Number(text.replace(/σ|t/g, "").trim());
  if (!Number.isFinite(value)) fail("GIMBAL_E_PARSE", `grammar: "${text}" is not a number`);
  return value;
}

/** Coefficient token to activation units: `+0.8σ`, `+6t`, `-0.3σ`. */
export function parseCoefficientToken(token: string): number {
  const match = /^([+-]?)(\d+(?:\.\d+)?)(σ|sigma|t|%)?$/.exec(token);
  if (match === null) {
    fail(
      "GIMBAL_E_PARSE",
      `grammar: "${token}" is not a coefficient`,
      "write e.g. +0.8σ, +6t or -0.3σ",
    );
  }
  const sign = match[1] === "-" ? -1 : 1;
  const magnitude = Number(match[2]);
  const unit = match[3] ?? "σ";
  if (unit === "%") {
    fail(
      "GIMBAL_E_PARSE",
      "grammar: percentages need a budget context",
      "express the coefficient in σ or t",
    );
  }
  return sign * magnitude * (unit === "t" ? 1 : DELTA_DIVISOR);
}

/** Parse scope tokens starting at `start`, following `&`/`|` continuations. */
export function parseScopeTokens(
  tokens: readonly string[],
  start: number,
  head: string,
): { scope: Scope; next: number } {
  let scope = parseScopeAtom(head);
  let index = start + 1;
  while (index < tokens.length) {
    const operator = tokens[index]!;
    if (operator !== "&" && operator !== "|") break;
    const atom = tokens[index + 1];
    if (atom === undefined) fail("GIMBAL_E_PARSE", `grammar: "${operator}" has no right operand`);
    const nested = parseScopeAtom(atom);
    scope = canonicalScope(operator === "&" ? { k: "and", a: scope, b: nested } : { k: "or", a: scope, b: nested });
    index += 2;
  }
  return { scope, next: index };
}

/** Parse a single scope atom or text like `decode`, `~tools`, `tokens:1..5`. */
export function parseScopeAtom(text: string): Scope {
  const trimmed = text.replace(/^@/, "").trim();
  if (trimmed.startsWith("~")) return canonicalScope({ k: "not", a: parseScopeAtom(trimmed.slice(1)) });
  switch (trimmed) {
    case "all":
      return { k: "all" };
    case "prefill":
      return { k: "phase", p: "prefill" };
    case "decode":
      return { k: "phase", p: "decode" };
    case "system":
      return { k: "role", r: "system" };
    case "user":
      return { k: "role", r: "user" };
    case "assistant":
      return { k: "role", r: "assistant" };
    case "tool":
    case "tools":
      return { k: "role", r: "tool" };
    default: {
      const match = /^tokens:(\d+)\.\.(\d+)$/.exec(trimmed);
      if (match !== null) {
        return { k: "tokens", from: Number(match[1]), to: Number(match[2]) };
      }
      fail("GIMBAL_E_SCOPE", `grammar: unknown scope "${text}"`);
    }
  }
}

/** Parse `~decay(200)`, `~ramp(0, 8)`, `~pulse(16, 4)`. */
export function parseSchedule(text: string): Schedule {
  const match = /^~(ramp|decay|pulse)\(([^)]*)\)$/.exec(text);
  if (match === null) fail("GIMBAL_E_PARSE", `grammar: unknown schedule "${text}"`);
  const numbers = match[2]!
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value));
  switch (match[1]) {
    case "decay":
      return { k: "decay", tau: numbers[0] ?? 1 };
    case "pulse":
      return { k: "pulse", at: numbers[0] ?? 0, width: numbers[1] ?? 1 };
    default:
      return { k: "ramp", from: numbers[0] ?? 0, to: numbers[1] ?? 0, over: numbers[2] ?? 1 };
  }
}
