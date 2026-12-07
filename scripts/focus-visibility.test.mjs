import assert from "node:assert/strict";
import test from "node:test";

import {
  clippedWithoutScroller,
  endReachable,
  focusVisibility,
  insideScroller,
  linkReachable,
} from "./focus-visibility.mjs";

const scroller = { left: 0, right: 320, viewport: 320, scrollable: true };
const table = { left: 22, right: 298, viewport: 320, scrollable: true };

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
    left: -120,
    right: -40,
    viewport: 320,
    scroller: { left: 60, right: 320, viewport: 320, scrollable: true },
  });
  assert.equal(verdict.visible, false);
  assert.match(verdict.reason, /scrolled past/);
});

test("a stop wider than its scroller stays visible when the scroll passed its start", () => {
  const verdict = focusVisibility({
    left: -59,
    right: 378,
    viewport: 320,
    scroller: { left: 22, right: 298, viewport: 320, scrollable: true },
  });
  assert.deepEqual(verdict, { visible: true, reason: "wider than its scroller" });
});

test("a wide stop entirely left of its scroller is not visible", () => {
  const verdict = focusVisibility({
    left: -500,
    right: -60,
    viewport: 320,
    scroller: { left: 22, right: 298, viewport: 320, scrollable: true },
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

test("insideScroller accepts a box wholly within the visible area", () => {
  assert.equal(insideScroller({ left: 10, right: 300, scroller }), true);
  assert.equal(insideScroller({ left: 0, right: 321, scroller }), true);
});

test("insideScroller rejects a box that is clipped or unreachable", () => {
  assert.equal(insideScroller({ left: 200, right: 420, scroller }), false);
  assert.equal(insideScroller({ left: -20, right: 60, scroller }), false);
  assert.equal(insideScroller({ left: 10, right: 300, scroller: null }), false);
});

test("endReachable accepts a right edge the scroll brings inside", () => {
  assert.equal(endReachable({ right: 297, scroller }), true);
  assert.equal(endReachable({ right: 320, scroller }), true);
});

test("endReachable rejects an edge stranded past the scroll's end", () => {
  assert.equal(endReachable({ right: 618, scroller }), false);
  assert.equal(endReachable({ right: 297, scroller: null }), false);
});

test("clippedWithoutScroller accepts cells that spill and fit", () => {
  assert.equal(
    clippedWithoutScroller({ scrollWidth: 400, clientWidth: 200, overflowX: "visible" }),
    false,
  );
  assert.equal(
    clippedWithoutScroller({ scrollWidth: 200, clientWidth: 200, overflowX: "hidden" }),
    false,
  );
});

test("clippedWithoutScroller rejects a cell that cuts its own text off", () => {
  assert.equal(
    clippedWithoutScroller({ scrollWidth: 400, clientWidth: 200, overflowX: "hidden" }),
    true,
  );
  assert.equal(
    clippedWithoutScroller({ scrollWidth: 400, clientWidth: 200, overflowX: "clip" }),
    true,
  );
});

test("linkReachable accepts a link that fits inside the box", () => {
  assert.equal(
    linkReachable({
      start: { left: 100, right: 200 },
      end: { left: 100, right: 200 },
      scroller: table,
    }),
    true,
  );
});

test("linkReachable accepts a link wider than the box whose two ends each arrive", () => {
  assert.equal(
    linkReachable({
      start: { left: 22, right: 328 },
      end: { left: -8, right: 298 },
      scroller: table,
    }),
    true,
  );
});

test("linkReachable rejects a start the scroller never brings inside", () => {
  assert.equal(
    linkReachable({
      start: { left: 400, right: 500 },
      end: { left: 400, right: 500 },
      scroller: table,
    }),
    false,
  );
});

test("linkReachable rejects an end stranded past the scroll", () => {
  assert.equal(
    linkReachable({
      start: { left: 22, right: 618 },
      end: { left: -8, right: 618 },
      scroller: table,
    }),
    false,
  );
});

test("linkReachable rejects a link with no scroller", () => {
  assert.equal(
    linkReachable({
      start: { left: 100, right: 200 },
      end: { left: 100, right: 200 },
      scroller: null,
    }),
    false,
  );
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
