import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseCoefficientToken,
  parseGrammar,
  parseSchedule,
  parseScopeAtom,
  parseScopeTokens,
  tokenize,
} from "../src/grammar.js";
import { canonicalize } from "../src/program.js";
import { scopeText } from "../src/scope.js";
import { isGimbalError } from "../src/errors.js";

test("tokenize keeps parenthesized calls together", () => {
  assert.deepEqual(tokenize("+0.8σ terse ⟂ caution @decode L14..18"), [
    "+0.8σ",
    "terse",
    "⟂",
    "caution",
    "@decode",
    "L14..18",
  ]);
  assert.deepEqual(tokenize("rot(formal, casual, 35°) @decode"), [
    "rot(formal, casual, 35°)",
    "@decode",
  ]);
});

test("coefficients parse in σ and in ticks", () => {
  assert.equal(parseCoefficientToken("+0.8σ"), 6.4);
  assert.equal(parseCoefficientToken("-0.3σ"), -2.4);
  assert.equal(parseCoefficientToken("+6t"), 6);
  // A bare number is in σ units, so it becomes 8x that many ticks.
  assert.equal(parseCoefficientToken("4"), 32);
  assert.throws(() => parseCoefficientToken("0.5%"), /percentages/);
  assert.throws(() => parseCoefficientToken("strong"), /not a coefficient/);
});

test("a full program carries scope, layers and order", () => {
  const program = canonicalize(
    parseGrammar("+0.8σ terse ⟂ caution @decode L14..18", { pack: "sha256:abc" }),
  );
  const [only] = program.terms;
  assert.ok(only);
  assert.equal(only.op === "add" ? only.c : 0, 6);
  assert.equal(only.layers.from, 14);
  assert.equal(only.layers.to, 18);
  assert.equal(scopeText(only.scope), "decode");
  assert.deepEqual(program.order, ["caution", "terse"]);
});

test("a schedule modifier becomes a schedule", () => {
  const program = canonicalize(parseGrammar("-0.3σ formal ~decay(200)"));
  const [only] = program.terms;
  assert.ok(only);
  assert.equal(only.op === "add" ? only.c : 0, -2);
  assert.deepEqual(only.sched, { k: "decay", tau: 200 });
});

test("ablation, flip, clamp and rotation parse", () => {
  const ablated = canonicalize(parseGrammar("!sycophancy @decode"));
  assert.equal(ablated.terms[0]!.op, "ablate");
  assert.equal(scopeText(ablated.terms[0]!.scope), "decode");

  const flipped = canonicalize(parseGrammar("flip(caution)"));
  assert.equal(flipped.terms[0]!.op, "flip");

  const clamped = canonicalize(parseGrammar("clamp(terse, -1, 1)"));
  const clamp = clamped.terms[0]!;
  assert.equal(clamp.op, "clamp");
  assert.equal(clamp.op === "clamp" ? clamp.lo : 0, -8);

  const rotated = canonicalize(parseGrammar("rot(formal, casual, 35°) @decode & ~tools"));
  const rotation = rotated.terms[0]!;
  assert.equal(rotation.op, "rot");
  assert.equal(rotation.op === "rot" ? rotation.angleDeg : 0, 35);
  assert.match(scopeText(rotation.scope), /tool/);
});

test("scope atoms and combinations parse", () => {
  assert.deepEqual(parseScopeAtom("decode"), { k: "phase", p: "decode" });
  assert.deepEqual(parseScopeAtom("tokens:10..40"), { k: "tokens", from: 10, to: 40 });
  assert.deepEqual(parseScopeAtom("~tools"), { k: "not", a: { k: "role", r: "tool" } });

  const combined = parseScopeTokens(["@decode", "&", "~tools"], 0, "decode");
  assert.equal(combined.next, 3);
  assert.match(scopeText(combined.scope), /&/);
  assert.throws(() => parseScopeAtom("loud"), /unknown scope/);
});

test("schedules parse and reject nonsense", () => {
  assert.deepEqual(parseSchedule("~pulse(16, 4)"), { k: "pulse", at: 16, width: 4 });
  assert.deepEqual(parseSchedule("~ramp(0, 8, 2)"), { k: "ramp", from: 0, to: 8, over: 2 });
  assert.throws(() => parseSchedule("~wobble(3)"), /unknown schedule/);
});

test("a coefficient without an axis is a coded error", () => {
  try {
    parseGrammar("+0.8σ");
    assert.fail("expected a coded error");
  } catch (error) {
    assert.ok(isGimbalError(error));
    assert.equal(error.code, "GIMBAL_E_PARSE");
  }
});

test("unbalanced parentheses are rejected", () => {
  assert.throws(() => tokenize("rot(a, b, 30°"), /unbalanced/);
});
