import assert from "node:assert/strict";
import test from "node:test";

import {
  VISITED_MIN_DELTA,
  channelDelta,
  parseTone,
  readableRatio,
  resolveVar,
} from "./colour.mjs";

test("hex colours of both lengths parse", () => {
  assert.deepEqual(parseTone("#fff"), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseTone("#63399b"), { r: 99, g: 57, b: 155, a: 1 });
  assert.deepEqual(parseTone("#4A2378"), { r: 74, g: 35, b: 120, a: 1 });
});

test("rgb() and rgba() parse, with the browser's spaces", () => {
  assert.deepEqual(parseTone("rgb(251, 251, 249)"), { r: 251, g: 251, b: 249, a: 1 });
  assert.deepEqual(parseTone("rgba(15, 20, 19, 0.5)"), { r: 15, g: 20, b: 19, a: 0.5 });
  assert.deepEqual(parseTone("rgb(1 2 3)"), { r: 1, g: 2, b: 3, a: 1 });
});

test("named, malformed and short colours are null", () => {
  assert.equal(parseTone("red"), null);
  assert.equal(parseTone("rgb(1, 2)"), null);
  assert.equal(parseTone("rgb(1, x, 3)"), null);
  assert.equal(parseTone("#12345"), null);
  assert.equal(parseTone(""), null);
});

test("the ratio is symmetric and spans 1 to 21", () => {
  const black = parseTone("#000");
  const white = parseTone("#fff");
  assert.equal(readableRatio(black, white), 21);
  assert.equal(readableRatio(white, black), 21);
  assert.equal(readableRatio(white, white), 1);
});

test("the ratio matches the value the site check reports", () => {
  // The live check prints 7.83:1 for this palette pair; a change in the
  // luminance formula would move it even though black-on-white still passed.
  assert.ok(Math.abs(readableRatio(parseTone("#63399b"), parseTone("#fbfbf9")) - 7.83) < 0.01);
  assert.ok(Math.abs(readableRatio(parseTone("#c3a6f7"), parseTone("#0f1413")) - 8.96) < 0.01);
});

test("channelDelta reports the largest single-channel difference", () => {
  assert.equal(channelDelta(parseTone("#000"), parseTone("#fff")), 255);
  assert.equal(channelDelta(parseTone("#63399b"), parseTone("#63399b")), 0);
  assert.equal(channelDelta(parseTone("#63399b"), parseTone("#64399b")), 1);
  assert.equal(channelDelta(parseTone("#0f6b52"), parseTone("#63399b")), 84);
});

test("the visited floor is the documented 32/255", () => {
  assert.equal(VISITED_MIN_DELTA, 32);
  assert.equal(VISITED_MIN_DELTA < channelDelta(parseTone("#0f6b52"), parseTone("#63399b")), true);
});

test("a var() resolves through the palette", () => {
  assert.equal(resolveVar("var(--visited)", { "--visited": "#63399b" }), "#63399b");
  assert.equal(resolveVar(" var( --visited ) ", { "--visited": "#c3a6f7" }), "#c3a6f7");
  assert.equal(resolveVar("rgb(1, 2, 3)", {}), "rgb(1, 2, 3)");
});

test("a var() chain follows each link", () => {
  assert.equal(
    resolveVar("var(--visited)", { "--visited": "var(--accent)", "--accent": "#0f6b52" }),
    "#0f6b52",
  );
});

test("a missing token falls back, or is null without one", () => {
  assert.equal(resolveVar("var(--missing, rgb(1, 2, 3))", {}), "rgb(1, 2, 3)");
  assert.equal(resolveVar("var(--missing, #fff)", { "--missing": "" }), "#fff");
  assert.equal(resolveVar("var(--missing)", {}), null);
});

test("a token that resolves to nothing is a missing token", () => {
  assert.equal(resolveVar("var(--visited)", { "--visited": "" }), null);
});
