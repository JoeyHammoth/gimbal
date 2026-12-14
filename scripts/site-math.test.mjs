import assert from "node:assert/strict";
import test from "node:test";

import { landing } from "./build-site.mjs";
import { rootSystem } from "./root-system.mjs";
import { footGlyph, heroStage, mathSection, nonCommutingSquare } from "./site-math.mjs";

const occurrences = (text, needle) => text.split(needle).length - 1;

// The figures are generated markup, so a refactor can drop one without any
// other check noticing: the site check measures layout, contrast and motion,
// and a missing figure leaves all three passing. These tests read the generated
// markup and name what has to survive.
test("the hero stage keeps the eight chambers and eight roots of B2", () => {
  const stage = heroStage();
  assert.equal(occurrences(stage, 'class="stage-chamber"'), 8);
  assert.equal(occurrences(stage, 'class="stage-wall"'), 4);
  assert.equal(occurrences(stage, 'class="stage-spoke"'), 8);
  assert.equal(occurrences(stage, 'class="stage-root"'), 8);
  // Two root lengths at sqrt(2), which is what makes this B2 rather than A2.
  assert.match(stage, /r="118"/);
  assert.match(stage, /r="167"/);
  // The example pack's 37.3° closest pair, on its own radius.
  assert.match(stage, /A 205 205 0 0 1/);
  assert.match(stage, /aria-hidden="true"/);
});

test("the shared geometry keeps two root lengths and eight chambers", () => {
  const { walls, chambers, spokes, roots, far } = rootSystem({ cx: 0, cy: 0, near: 100 });
  assert.equal(walls.length, 4);
  assert.equal(walls.filter((wall) => wall.axis).length, 2);
  assert.equal(chambers.length, 8);
  assert.equal(spokes.length, 8);
  assert.equal(roots.length, 8);
  assert.deepEqual(
    [...new Set(roots.map((root) => root.size))].sort((one, other) => one - other),
    [2.6, 3.4],
  );
  // The long roots sit at sqrt(2) times the short ones, rounded for the rings.
  assert.ok(Math.abs(far - 100 * Math.SQRT2) <= 0.5);
});

test("the math section keeps its four figures", () => {
  const section = mathSection();
  assert.equal(occurrences(section, 'class="math-card"'), 4);
  for (const kicker of [
    "Category theory",
    "Representation theory",
    "Module theory",
    "The example pack",
  ]) {
    assert.ok(section.includes(`>${kicker}</p>`), `the ${kicker} figure is gone`);
  }
  assert.ok(section.includes("g ∘ f = k ∘ h"), "the commuting square lost its law");
  assert.ok(section.includes("S₃ character table"), "the character table is gone");
  assert.ok(section.includes("V/U"), "the quotient in the short exact sequence is gone");
  assert.ok(section.includes("V = U ⊕ U⊥"), "the splitting law is gone");
});

test("the collateral figure keeps the documented numbers", () => {
  const section = mathSection();
  assert.equal(occurrences(section, 'class="bar-track"'), 5);
  for (const value of ["1.000", "0.999", "0.917", "0.957", "0.407"]) {
    assert.ok(
      section.includes(`class="bar-value">${value}</span>`),
      `the documented collateral value ${value} is gone`,
    );
  }
  // Warm loses 59.3%; the figure has to keep saying so rather than rounding it
  // into "low".
  assert.ok(section.includes("59.3%"));
  assert.ok(section.includes("--order caution,terse,formal --lock caution"));
});

test("the two marks stay drawn", () => {
  assert.equal(occurrences(footGlyph(), "<circle"), 3);
  assert.ok(nonCommutingSquare().includes("misfit-edge--broken"));
});

test("the landing page still places the stage, the figures and the footer mark", () => {
  const page = landing("");
  assert.ok(page.includes('class="hero-stage"'), "the hero lost its stage");
  assert.ok(page.includes('id="math"'), "the landing lost the math section");
  assert.equal(occurrences(page, 'class="math-card"'), 4);
  assert.equal(occurrences(page, 'class="stage-chamber"'), 8);
  assert.equal(occurrences(page, 'class="bar-track"'), 5);
  assert.ok(page.includes('class="foot-glyph"'), "the footer lost its mark");
});
