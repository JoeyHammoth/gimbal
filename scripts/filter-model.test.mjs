import assert from "node:assert/strict";
import test from "node:test";

import { FILTER_SOURCE, filtersOf, filtered } from "./filter-model.mjs";

const colour = (r, g, b, a = 1) => ({ r, g, b, a });

test("no filter is an empty chain", () => {
  assert.deepEqual(filtersOf(""), []);
  assert.deepEqual(filtersOf("none"), []);
});

test("numbers and percentages share one scale", () => {
  assert.deepEqual(filtersOf("opacity(0.5)"), [{ name: "opacity", amount: 0.5 }]);
  assert.deepEqual(filtersOf("opacity(50%)"), [{ name: "opacity", amount: 0.5 }]);
  assert.deepEqual(filtersOf("saturate(150%)"), [{ name: "saturate", amount: 1.5 }]);
  assert.deepEqual(filtersOf("grayscale(100%)"), [{ name: "grayscale", amount: 1 }]);
  assert.deepEqual(filtersOf("contrast(40%)"), [{ name: "contrast", amount: 0.4 }]);
});

test("hue-rotate converts every angle unit to degrees", () => {
  assert.equal(filtersOf("hue-rotate(90deg)")[0].amount, 90);
  assert.equal(filtersOf("hue-rotate(100grad)")[0].amount, 90);
  assert.equal(filtersOf("hue-rotate(0.5turn)")[0].amount, 180);
  assert.ok(Math.abs(filtersOf("hue-rotate(1.5707963267948966rad)")[0].amount - 90) < 1e-9);
  assert.equal(filtersOf("hue-rotate(-0.25turn)")[0].amount, -90);
});

test("a function or an angle unit the model does not know is null", () => {
  assert.equal(filtersOf("blur(2px)"), null);
  assert.equal(filtersOf("hue-rotate(2px)"), null);
  assert.equal(filtersOf("hue-rotate()"), null);
  assert.equal(filtersOf("grayscale(1) url(#goo)"), null);
});

test("a chain keeps the order it was written in", () => {
  assert.deepEqual(filtersOf("sepia(0.4) hue-rotate(120deg) invert(0.3)"), [
    { name: "sepia", amount: 0.4 },
    { name: "hue-rotate", amount: 120 },
    { name: "invert", amount: 0.3 },
  ]);
});

test("invert moves each channel toward its inverse", () => {
  assert.deepEqual(filtered(colour(10, 120, 200), filtersOf("invert(0)")), colour(10, 120, 200));
  assert.deepEqual(filtered(colour(10, 120, 200), filtersOf("invert(1)")), colour(245, 135, 55));
  assert.deepEqual(filtered(colour(10, 120, 200), filtersOf("invert(0.5)")), colour(127.5, 127.5, 127.5));
  assert.deepEqual(filtered(colour(10, 120, 200), filtersOf("invert(1)")), colour(245, 135, 55));
});

test("no rotation and no dimming leave a colour alone", () => {
  const original = colour(40, 120, 90);
  for (const value of ["hue-rotate(0deg)", "hue-rotate(1turn)", "grayscale(0)"]) {
    const out = filtered(original, filtersOf(value));
    for (const channel of ["r", "g", "b"]) {
      assert.ok(
        Math.abs(out[channel] - original[channel]) < 1e-9,
        `${value} moved ${channel} from ${original[channel]} to ${out[channel]}`,
      );
    }
  }
});

test("a chain applies in order and clamps each step", () => {
  assert.deepEqual(
    filtered(colour(10, 120, 200), filtersOf("invert(1) invert(1)")),
    colour(10, 120, 200),
  );
  assert.deepEqual(
    filtered(colour(200, 200, 200), filtersOf("brightness(2)")),
    colour(255, 255, 255),
  );
  const grey = filtered(colour(255, 0, 0), filtersOf("grayscale(1)"));
  assert.ok(Math.abs(grey.r - 54.213) < 1e-6);
  // Interpolating each channel toward the same grey reaches it from a
  // different side, so the last bits can differ; the channels are equal.
  assert.ok(Math.abs(grey.r - grey.g) < 1e-9);
  assert.ok(Math.abs(grey.g - grey.b) < 1e-9);
});

test("opacity multiplies alpha and leaves the channels", () => {
  assert.deepEqual(
    filtered(colour(10, 120, 200, 0.8), filtersOf("opacity(50%)")),
    colour(10, 120, 200, 0.4),
  );
});

test("the embedded source is the tested model", () => {
  const page = new Function(`${FILTER_SOURCE}; return { filtersOf, filtered };`)();
  for (const value of [
    "sepia(0.5) hue-rotate(0.5turn)",
    "invert(0.6)",
    "grayscale(1) opacity(75%)",
  ]) {
    assert.deepEqual(page.filtersOf(value), filtersOf(value));
  }
  const sample = colour(40, 120, 90);
  assert.deepEqual(
    page.filtered(sample, page.filtersOf("contrast(1.6) invert(0.3)")),
    filtered(sample, filtersOf("contrast(1.6) invert(0.3)")),
  );
});
