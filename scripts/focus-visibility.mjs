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
    return { visible: false, reason: "scrolled past its scroller's start" };
  }
  if (left > scroller.right + ALLOWANCE) {
    return { visible: false, reason: "right of its scroller's edge" };
  }
  return { visible: true, reason: "clipped by its scroller" };
}
