#!/usr/bin/env node
/**
 * Decides whether a focused element counts as visible at 400% text.
 *
 * A link in a wide table lives inside the table's own horizontal scroller
 * (`table { display: block; overflow-x: auto }`). Chrome scrolls that scroller
 * to the element when it takes focus, so a page can be correct while the
 * element's right edge still lies past the viewport: the rest is one container
 * scroll away, not missing. The exception stays narrow on purpose. It applies
 * only when the scroller itself is fully on screen, can scroll, and has
 * actually been scrolled to show the element's start. A link parked off screen
 * with no scroller to reach it still fails, and so does one the scroller left
 * past its own visible edge.
 *
 * One exception: an element wider than the scroller's own box can never show
 * its start and its end at once, so "the scroll shows the start" cannot be the
 * test. Chrome scrolls only far enough to reveal some of it, which can leave
 * the start clipped while the rest fills the box. Such an element counts as
 * visible while it still overlaps that box; one entirely left behind does not.
 *
 * The check runs this in Node against rects read from the page, so the rule is
 * unit-tested instead of only living inside a four-minute browser pass.
 */

/** One device pixel of rounding from `getBoundingClientRect`. */
export const ALLOWANCE = 1;

/**
 * @param {{left:number,right:number,viewport:number,scroller:null|{left:number,right:number,viewport:number,scrollable:boolean}}} stop
 */
export function focusVisibility(stop) {
  const { left, right, viewport, scroller } = stop;
  if (left >= -ALLOWANCE && right <= viewport + ALLOWANCE) {
    return { visible: true, reason: "viewport" };
  }
  if (scroller === null || scroller === undefined) {
    return { visible: false, reason: "off screen with no scroller to reveal it" };
  }
  if (scroller.left < -ALLOWANCE || scroller.right > scroller.viewport + ALLOWANCE) {
    return { visible: false, reason: "its scroller is itself partly off screen" };
  }
  if (scroller.scrollable !== true) {
    return { visible: false, reason: "its scroller cannot scroll" };
  }
  if (left < scroller.left - ALLOWANCE) {
    // Wider than the box: no scroll position shows both ends, so an overlap is
    // the strongest thing that can be asked of it. A narrower stop the scroll
    // left behind is genuinely off screen.
    if (right - left > scroller.right - scroller.left + ALLOWANCE && right > scroller.left + ALLOWANCE) {
      return { visible: true, reason: "wider than its scroller" };
    }
    return { visible: false, reason: "scrolled past its scroller's start" };
  }
  if (left > scroller.right + ALLOWANCE) {
    return { visible: false, reason: "right of its scroller's edge" };
  }
  return { visible: true, reason: "clipped by its scroller" };
}

/**
 * Whether a link inside a scroller can be read end to end: the scroller brings
 * its start to the left edge, and later its end to the right edge. A two-word
 * link at 400% text can be wider than the 276px a phone shows, so no single
 * scroll position shows it whole; demanding one would fail a page that is
 * correct. `start` and `end` are the link's box after `scrollIntoView` aligns
 * that edge, so a scroller that cannot move leaves both edges where they were
 * and this returns false.
 */
export function linkReachable({ start, end, scroller }) {
  if (scroller === null || scroller === undefined) return false;
  const inside = (value, low, high) => value >= low - ALLOWANCE && value <= high + ALLOWANCE;
  return (
    inside(start.left, scroller.left, scroller.right) &&
    inside(end.right, scroller.left, scroller.right)
  );
}

/**
 * Whether an element's box can sit wholly inside its scroller's visible box.
 * `focusVisibility` asks whether the part of a focused element on screen is
 * enough to use it; this asks the stronger question a reachability check needs:
 * after the scroller is moved as far as it goes, is the whole element inside?
 * A cell that never fully arrives is content a narrow reader cannot read, even
 * though the scroller exists. A link wider than the scroller's box can only
 * satisfy `linkReachable` below, which is why both exist.
 */
export function insideScroller({ left, right, scroller }) {
  if (scroller === null || scroller === undefined) return false;
  return left >= scroller.left - ALLOWANCE && right <= scroller.right + ALLOWANCE;
}

/**
 * Whether a table cell hides its own text. A cell that lets its content spill
 * (`overflow: visible`) widens the table, and the table's scroller can reveal
 * it; one that cuts it off (`hidden` or `clip`) has no scroller of its own, so
 * the rest of the text is unreachable however far the table scrolls.
 */
export function clippedWithoutScroller({ scrollWidth, clientWidth, overflowX }) {
  const overflows = scrollWidth - clientWidth > ALLOWANCE;
  return overflows && (overflowX === "hidden" || overflowX === "clip");
}

/**
 * Whether scrolling a container to its end brings an element's right edge
 * inside its visible box. The last cell of a wide table can be wider than the
 * 276px a phone shows, so the whole cell may never sit inside; what must happen
 * is that its right edge — the part the scroll hides — arrives, so no column is
 * stranded past the reachable end.
 */
export function endReachable({ right, scroller }) {
  if (scroller === null || scroller === undefined) return false;
  return right <= scroller.right + ALLOWANCE;
}
