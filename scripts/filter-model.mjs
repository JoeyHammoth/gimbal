/**
 * The CSS filter model the site check measures dimmed text with.
 *
 * It lives in its own module so Node can test the parser and the arithmetic
 * without a browser. `FILTER_SOURCE` emits the same declarations, and the
 * browser-side check embeds that string, so what the tests exercise is what
 * measures the page.
 */

const clamp = (value) => Math.min(255, Math.max(0, value));

// A filter dims a control without touching its computed colour (the Cockpit's
// unlocked lock is grayscale(1) opacity(0.75)), so measured without it the text
// would look fully opaque. Only these functions are accepted; any other is
// named for the caller instead of guessed at.
export const ANGLE = (raw) => {
  const match = /^(-?(?:[0-9]+|[0-9]*\.[0-9]+))(deg|grad|rad|turn)?$/.exec(raw);
  if (match === null) return null;
  const value = Number(match[1]);
  if (match[2] === "grad") return value * 0.9;
  if (match[2] === "rad") return (value * 180) / Math.PI;
  if (match[2] === "turn") return value * 360;
  return value;
};

export const filtersOf = (value) => {
  if (value === "" || value === "none") return [];
  const chain = [];
  for (const match of value.matchAll(/([a-z-]+)\(([^)]*)\)/g)) {
    if (
      [
        "grayscale", "opacity", "brightness", "contrast", "saturate", "sepia",
        "hue-rotate", "invert",
      ].indexOf(match[1]) === -1
    ) {
      return null;
    }
    const raw = match[2].trim();
    // hue-rotate takes an angle; the others take a number or a percentage. An
    // angle in a unit this cannot read fails as unmodelled, not as zero.
    if (match[1] === "hue-rotate") {
      const angle = ANGLE(raw);
      if (angle === null) return null;
      chain.push({ name: match[1], amount: angle });
      continue;
    }
    const amount = parseFloat(raw) / (raw.indexOf("%") === -1 ? 1 : 100);
    chain.push({ name: match[1], amount: Number.isFinite(amount) ? amount : 1 });
  }
  return chain;
};

// These matrix functions are defined on the sRGB values a computed colour
// already is, so no linear-light conversion is needed. A matrix is clamped
// after each function, as the browser clamps each step of a filter chain.
const matrix = (colour, m) => ({
  r: clamp(m[0] * colour.r + m[1] * colour.g + m[2] * colour.b),
  g: clamp(m[3] * colour.r + m[4] * colour.g + m[5] * colour.b),
  b: clamp(m[6] * colour.r + m[7] * colour.g + m[8] * colour.b),
  a: colour.a,
});

// sepia(amount) interpolates between doing nothing and the full matrix.
const lerp = (amount, m) =>
  m.map((value, index) =>
    (index === 0 || index === 4 || index === 8 ? 1 : 0) * (1 - amount) + value * amount,
  );

const SEPIA = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

// saturate is its own interpolation: 0 is grayscale, 1 is the identity.
const saturateMatrix = (amount) => [
  0.213 + 0.787 * amount, 0.715 - 0.715 * amount, 0.072 - 0.072 * amount,
  0.213 - 0.213 * amount, 0.715 + 0.285 * amount, 0.072 - 0.072 * amount,
  0.213 - 0.213 * amount, 0.715 - 0.715 * amount, 0.072 + 0.928 * amount,
];

// hue-rotate rotates the colour cube around its grey axis; the angle is in
// degrees, converted from whatever unit the filter was written in.
const hueMatrix = (degrees) => {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [
    0.213 + cos * 0.787 - sin * 0.213,
    0.715 - cos * 0.715 - sin * 0.715,
    0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143,
    0.715 + cos * 0.285 + sin * 0.140,
    0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787,
    0.715 - cos * 0.715 + sin * 0.715,
    0.072 + cos * 0.928 + sin * 0.072,
  ];
};

export const filtered = (colour, chain) => {
  let result = { r: colour.r, g: colour.g, b: colour.b, a: colour.a };
  for (const filter of chain) {
    if (filter.name === "grayscale") {
      const grey = 0.2126 * result.r + 0.7152 * result.g + 0.0722 * result.b;
      result = {
        r: result.r + (grey - result.r) * filter.amount,
        g: result.g + (grey - result.g) * filter.amount,
        b: result.b + (grey - result.b) * filter.amount,
        a: result.a,
      };
    } else if (filter.name === "saturate") {
      result = matrix(result, saturateMatrix(filter.amount));
    } else if (filter.name === "sepia") {
      result = matrix(result, lerp(filter.amount, SEPIA));
    } else if (filter.name === "hue-rotate") {
      result = matrix(result, hueMatrix(filter.amount));
    } else if (filter.name === "invert") {
      // Each channel moves toward its inverse: 0 leaves it, 1 inverts it.
      result = {
        r: clamp(result.r + (255 - result.r * 2) * filter.amount),
        g: clamp(result.g + (255 - result.g * 2) * filter.amount),
        b: clamp(result.b + (255 - result.b * 2) * filter.amount),
        a: result.a,
      };
    } else if (filter.name === "contrast") {
      // (channel - 0.5) * amount + 0.5, on a 0..1 channel.
      result = {
        r: clamp(((result.r / 255 - 0.5) * filter.amount + 0.5) * 255),
        g: clamp(((result.g / 255 - 0.5) * filter.amount + 0.5) * 255),
        b: clamp(((result.b / 255 - 0.5) * filter.amount + 0.5) * 255),
        a: result.a,
      };
    } else if (filter.name === "opacity") {
      result = { r: result.r, g: result.g, b: result.b, a: result.a * filter.amount };
    } else {
      result = {
        r: clamp(result.r * filter.amount),
        g: clamp(result.g * filter.amount),
        b: clamp(result.b * filter.amount),
        a: result.a,
      };
    }
  }
  return result;
};

/**
 * The declarations above, as source a page can run. `filtersOf` and `filtered`
 * are arrow functions whose `toString()` is a complete expression, so no
 * hand-written copy can drift from the tested module.
 */
export const FILTER_SOURCE = [
  `const clamp = ${clamp.toString()};`,
  `const ANGLE = ${ANGLE.toString()};`,
  `const filtersOf = ${filtersOf.toString()};`,
  `const matrix = ${matrix.toString()};`,
  `const lerp = ${lerp.toString()};`,
  `const SEPIA = [${SEPIA.join(", ")}];`,
  `const saturateMatrix = ${saturateMatrix.toString()};`,
  `const hueMatrix = ${hueMatrix.toString()};`,
  `const filtered = ${filtered.toString()};`,
].join("\n");
