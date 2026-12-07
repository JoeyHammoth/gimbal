import assert from "node:assert/strict";
import test from "node:test";

import { focusVisibility } from "./focus-visibility.mjs";

const scroller = { left: 0, right: 320, viewport: 320, scrollable: true };

test("a stop inside the viewport is visible", () => {
  assert.deepEqual(focusVisibility({ left: 8, right: 300, viewport: 320, scroller: null }), {
    visible: true,
    reason: "viewport",
  });
});

test("rounding of one pixel does not fail a stop on the edge", () => {
  assert.equal(focusVisibility({ left: -1, right: 321, viewport: 320, scroller: null }).visible, true);
});

test("an off-screen stop with no scroller is not visible", () => {
  const verdict = focusVisibility({ left: 640, right: 800, viewport: 320, scroller: null });
  assert.equal(verdict.visible, false);
  assert.match(verdict.reason, /no scroller/);
});

test("an off-screen stop inside a scroller showing its start is visible", () => {
  assert.deepEqual(focusVisibility({ left: 180, right: 420, viewport: 320, scroller }), {
    visible: true,
    reason: "clipped by its scroller",
  });
});

test("an off-screen stop right of its scroller's edge is not visible", () => {
  const verdict = focusVisibility({ left: 400, right: 520, viewport: 320, scroller });
  assert.equal(verdict.visible, false);
  assert.match(verdict.reason, /right of its scroller's edge/);
});

test("an off-screen stop the scroller scrolled past is not visible", () => {
  const verdict = focusVisibility({
    left: 40,
    right: 500,
    viewport: 320,
    scroller: { left: 60, right: 320, viewport: 320, scrollable: true },
  });
  assert.equal(verdict.visible, false);
  assert.match(verdict.reason, /scrolled past/);
});

test("a scroller that is itself off screen cannot excuse the stop", () => {
  const verdict = focusVisibility({
    left: 700,
    right: 900,
    viewport: 320,
    scroller: { left: 500, right: 900, viewport: 320, scrollable: true },
  });
  assert.equal(verdict.visible, false);
  assert.match(verdict.reason, /scroller is itself/);
});

test("a scroller that cannot scroll cannot excuse the stop", () => {
  const verdict = focusVisibility({
    left: 400,
    right: 520,
    viewport: 320,
    scroller: { left: 0, right: 320, viewport: 320, scrollable: false },
  });
  assert.equal(verdict.visible, false);
  assert.match(verdict.reason, /cannot scroll/);
});
