/**
 * Colour parsing, WCAG contrast and custom-property resolution, used by the
 * site check's visited-link pass. Kept in a module so Node can test them
 * without a browser.
 */

/** `#rgb`, `#rrggbb` or `rgb()`/`rgba()`, as a colour the ratio can use. */
export function parseTone(value) {
  const text = String(value).trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex !== null) {
    const digits =
      hex[1].length === 3 ? hex[1].split("").map((digit) => digit + digit).join("") : hex[1];
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(text);
  if (match === null) return null;
  const parts = match[1].split(/[, /]+/).filter((part) => part !== "").map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return null;
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
}

/** WCAG AA contrast ratio between two opaque-ish colours. */
export function readableRatio(one, other) {
  const channel = (value) => {
    const ratio = value / 255;
    return ratio <= 0.04045 ? ratio / 12.92 : Math.pow((ratio + 0.055) / 1.055, 2.4);
  };
  const luminance = (colour) =>
    0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
  const a = luminance(one);
  const b = luminance(other);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** A visited colour must differ from the ordinary link colour by at least this
    many 8-bit steps in one channel, so the state is a visible change rather
    than a rounding difference. */
export const VISITED_MIN_DELTA = 32;

/** The largest difference in one 8-bit channel between two parsed colours. */
export function channelDelta(one, other) {
  return Math.max(
    Math.abs(one.r - other.r),
    Math.abs(one.g - other.g),
    Math.abs(one.b - other.b),
  );
}

/** Follow a `var(--token)` chain to the value the palette gives it. */
export function resolveVar(value, tokens) {
  let text = String(value).trim();
  for (let depth = 0; depth < 5; depth += 1) {
    const match = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(text);
    if (match === null) break;
    const replacement = tokens[match[1]];
    if (replacement === undefined || replacement === "") {
      if (match[2] === undefined) return null;
      text = match[2].trim();
    } else {
      text = replacement;
    }
  }
  return text;
}
