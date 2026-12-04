/**
 * Scopes: *where* a term acts. A Boolean ring, so unions, intersections and
 * complements are closed and obey the laws that make them testable
 * (`docs/02` M2).
 */

export type Phase = "prefill" | "decode";
export type Role = "system" | "user" | "assistant" | "tool";

export type Scope =
  | { k: "all" }
  | { k: "phase"; p: Phase }
  | { k: "role"; r: Role }
  | { k: "tokens"; from: number; to: number }
  | { k: "and"; a: Scope; b: Scope }
  | { k: "or"; a: Scope; b: Scope }
  | { k: "not"; a: Scope };

export interface Position {
  /** Token index in the complete sequence. */
  readonly index: number;
  readonly phase: Phase;
  readonly role: Role;
}

export const ALL: Scope = { k: "all" };

export function phase(p: Phase): Scope {
  return { k: "phase", p };
}

export function role(r: Role): Scope {
  return { k: "role", r };
}

export function andScope(a: Scope, b: Scope): Scope {
  return canonicalScope({ k: "and", a, b });
}

export function orScope(a: Scope, b: Scope): Scope {
  return canonicalScope({ k: "or", a, b });
}

export function notScope(a: Scope): Scope {
  return canonicalScope({ k: "not", a });
}

/** Exhaustive membership. Guarantee: a pure predicate of position. */
export function scopeMatches(scope: Scope, position: Position): boolean {
  switch (scope.k) {
    case "all":
      return true;
    case "phase":
      return position.phase === scope.p;
    case "role":
      return position.role === scope.r;
    case "tokens":
      return position.index >= scope.from && position.index <= scope.to;
    case "and":
      return scopeMatches(scope.a, position) && scopeMatches(scope.b, position);
    case "or":
      return scopeMatches(scope.a, position) || scopeMatches(scope.b, position);
    case "not":
      return !scopeMatches(scope.a, position);
  }
}

/**
 * Normalize a scope into a canonical form.
 *
 * Laws (checked in `test/scope.test.ts`): `and(all, x) = x`,
 * `or(all, x) = all`, `not(not x) = x`, operands of `and`/`or` sorted by their
 * canonical text, identical operands collapsed. Canonical form is what makes a
 * program hash stable across editors, formatters and merges.
 */
export function canonicalScope(scope: Scope): Scope {
  switch (scope.k) {
    case "and":
    case "or": {
      const left = canonicalScope(scope.a);
      const right = canonicalScope(scope.b);
      const operands = flatten(scope.k, [left, right]);
      if (operands.some((operand) => operand.k === "all")) {
        return scope.k === "and"
          ? onlyOther(operands)
          : { k: "all" };
      }
      const unique = dedupe(operands);
      if (unique.length === 1) return unique[0]!;
      const sorted = unique.sort((a, b) => scopeKey(a).localeCompare(scopeKey(b)));
      return sorted.slice(1).reduce<Scope>(
        (accumulated, operand) => ({ k: scope.k, a: accumulated, b: operand }),
        sorted[0]!,
      );
    }
    case "not": {
      const inner = canonicalScope(scope.a);
      if (inner.k === "not") return inner.a;
      return { k: "not", a: inner };
    }
    default:
      return scope;
  }
}

function flatten(kind: "and" | "or", scopes: readonly Scope[]): Scope[] {
  const out: Scope[] = [];
  for (const scope of scopes) {
    if (scope.k === kind) out.push(...flatten(kind, [scope.a, scope.b]));
    else out.push(scope);
  }
  return out;
}

function onlyOther(operands: readonly Scope[]): Scope {
  const remaining = operands.filter((operand) => operand.k !== "all");
  if (remaining.length === 0) return { k: "all" };
  if (remaining.length === 1) return remaining[0]!;
  return remaining.slice(1).reduce<Scope>(
    (accumulated, operand) => ({ k: "and", a: accumulated, b: operand }),
    remaining[0]!,
  );
}

function dedupe(operands: readonly Scope[]): Scope[] {
  const seen = new Set<string>();
  const out: Scope[] = [];
  for (const operand of operands) {
    const key = scopeKey(operand);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(operand);
  }
  return out;
}

/** Canonical text of a scope; also the key used for sorting and hashing. */
export function scopeKey(scope: Scope): string {
  switch (scope.k) {
    case "all":
      return "all";
    case "phase":
      return scope.p;
    case "role":
      return `role:${scope.r}`;
    case "tokens":
      return `tokens:${scope.from}..${scope.to}`;
    case "and":
      return `(${scopeKey(scope.a)}&${scopeKey(scope.b)})`;
    case "or":
      return `(${scopeKey(scope.a)}|${scopeKey(scope.b)})`;
    case "not":
      return `~${scopeKey(scope.a)}`;
  }
}

/** The grammar's surface syntax, for round-tripping `.steer` files. */
export function scopeText(scope: Scope): string {
  switch (scope.k) {
    case "all":
      return "all";
    case "phase":
      return scope.p;
    case "role":
      return scope.r;
    case "tokens":
      return `tokens:${scope.from}..${scope.to}`;
    case "and":
      return `${scopeText(scope.a)} & ${scopeText(scope.b)}`;
    case "or":
      return `${scopeText(scope.a)} | ${scopeText(scope.b)}`;
    case "not":
      return `~${scopeText(scope.a)}`;
  }
}
