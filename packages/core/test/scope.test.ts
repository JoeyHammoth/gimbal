import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALL,
  andScope,
  canonicalScope,
  notScope,
  orScope,
  phase,
  role,
  scopeKey,
  scopeMatches,
  scopeText,
} from "../src/scope.js";

const decode = phase("decode");
const assistant = role("assistant");

test("scope membership is exhaustive and exact", () => {
  const position = { index: 5, phase: "decode" as const, role: "assistant" as const };
  assert.equal(scopeMatches(ALL, position), true);
  assert.equal(scopeMatches(decode, position), true);
  assert.equal(scopeMatches(assistant, position), true);
  assert.equal(scopeMatches(role("tool"), position), false);
  assert.equal(scopeMatches({ k: "tokens", from: 0, to: 4 }, position), false);
  assert.equal(scopeMatches({ k: "tokens", from: 0, to: 5 }, position), true);
});

test("and/or/not obey the Boolean ring laws", () => {
  assert.equal(scopeKey(andScope(ALL, decode)), scopeKey(decode));
  assert.equal(scopeKey(orScope(ALL, decode)), "all");
  assert.equal(scopeKey(notScope(notScope(decode))), scopeKey(decode));

  const both = andScope(decode, assistant);
  assert.equal(scopeMatches(both, { index: 0, phase: "decode", role: "assistant" }), true);
  assert.equal(scopeMatches(both, { index: 0, phase: "decode", role: "user" }), false);

  const either = orScope(decode, role("tool"));
  assert.equal(scopeMatches(either, { index: 0, phase: "decode", role: "user" }), true);
  assert.equal(scopeMatches(either, { index: 0, phase: "prefill", role: "tool" }), true);
  assert.equal(scopeMatches(either, { index: 0, phase: "prefill", role: "user" }), false);
});

test("canonicalization makes operand order irrelevant and collapses duplicates", () => {
  const one = canonicalScope(andScope(decode, assistant));
  const two = canonicalScope(andScope(assistant, decode));
  assert.equal(scopeKey(one), scopeKey(two));
  const duplicated = canonicalScope(andScope(decode, andScope(decode, assistant)));
  assert.equal(scopeKey(duplicated), scopeKey(one));
});

test("scope text round-trips the surface grammar", () => {
  assert.equal(scopeText(ALL), "all");
  assert.equal(scopeText(decode), "decode");
  assert.equal(scopeText(notScope(role("tool"))), "~tool");
  assert.equal(scopeText({ k: "tokens", from: 3, to: 9 }), "tokens:3..9");
  assert.match(scopeText(andScope(decode, assistant)), /&/);
});
