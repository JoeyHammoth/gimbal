import assert from "node:assert/strict";
import { test } from "node:test";
import { promptCoverage, renderPrompt } from "../src/prompt.js";
import { term, type Program } from "../src/program.js";
import { parseScopeAtom } from "../src/grammar.js";
import { vec } from "../src/linalg.js";
import type { Axis, AxisPack } from "../src/axes.js";

const terse: Axis = { id: "terse", label: "terse", layer: 20, direction: vec([1, 0]), sigma: 1 };
const formal: Axis = { id: "formal", label: "formal", layer: 20, direction: vec([0, 1]), sigma: 2 };
const pack: AxisPack = {
  format: "gimbal-1",
  id: "test",
  model: "toy",
  layer: 20,
  axes: [terse, formal],
};

function program(terms: Program["terms"]): Program {
  return { v: 1, pack: "sha256:test", order: [], locks: [], terms, metric: "euclid" };
}

test("the rendered prompt has a fixed frame and names the pack", () => {
  const rendered = renderPrompt(program([]), pack);
  assert.equal(rendered.text, "[[gimbal controls\npack: toy L20\nunits: sigma\n]]");
  assert.deepEqual(rendered.inexpressible, []);
});

test("a null pack falls back to the program's pack address", () => {
  const rendered = renderPrompt(program([]), null);
  assert.match(rendered.text, /^\[\[gimbal controls\npack: sha256:test\nunits: sigma\n\]\]$/);
});

test("includePackId: false omits the pack line but keeps the frame", () => {
  const rendered = renderPrompt(program([]), pack, { includePackId: false });
  assert.equal(rendered.text, "[[gimbal controls\nunits: sigma\n]]");
});

test("a coefficient is quantized to ticks and described qualitatively", () => {
  // 0.8σ quantizes to 6 ticks = 0.75σ, exactly as the activation backend applies it.
  const rendered = renderPrompt(program([term({ op: "add", axis: "terse", c: 0.8 })]), pack);
  assert.match(rendered.text, /^- terse: \+0\.75, moderate$/m);
});

test("strength words follow the magnitude bands on both signs", () => {
  const strong = renderPrompt(program([term({ op: "add", axis: "terse", c: 1.5 })]), pack);
  assert.match(strong.text, /^- terse: \+1\.5, strong$/m);
  // 0.6σ is 4.8 ticks, which rounds to 5 ticks = 0.625σ; the band word is
  // chosen from the resolved value, not from the request.
  const moderate = renderPrompt(program([term({ op: "add", axis: "terse", c: 0.6 })]), pack);
  assert.match(moderate.text, /^- terse: \+0\.625, moderate$/m);
  const slight = renderPrompt(program([term({ op: "add", axis: "terse", c: 0.5 })]), pack);
  assert.match(slight.text, /^- terse: \+0\.5, slight$/m);
  const reduced = renderPrompt(program([term({ op: "add", axis: "terse", c: -0.5 })]), pack);
  assert.match(reduced.text, /^- terse: -0\.5, slightly reduced$/m);
});

test("ablation, flip and clamp each get a sentence a model can follow", () => {
  const rendered = renderPrompt(
    program([
      term({ op: "ablate", axis: "formal" }),
      term({ op: "flip", axis: "terse" }),
      term({ op: "clamp", axis: "terse", lo: -0.5, hi: 0.5 }),
    ]),
    pack,
  );
  assert.match(rendered.text, /^- formal: remove entirely$/m);
  assert.match(rendered.text, /^- terse: invert, keep magnitude$/m);
  assert.match(rendered.text, /^- terse: stay between -0\.5 and 0\.5$/m);
});

test("a rotation is reported as inexpressible and never silently dropped", () => {
  const rendered = renderPrompt(
    program([term({ op: "rot", a: "terse", b: "formal", angleDeg: 90 })]),
    pack,
  );
  assert.deepEqual(rendered.inexpressible, ["rot(terse, formal, 90°)"]);
  assert.doesNotMatch(rendered.text, /^- /m);
});

test("a clamp is listed as inexpressible because its bounds are numeric", () => {
  const rendered = renderPrompt(
    program([term({ op: "clamp", axis: "terse", lo: -1, hi: 1 })]),
    pack,
  );
  assert.deepEqual(rendered.inexpressible, ["clamp(terse)"]);
});

test("scope becomes a parenthetical only when it is not 'all'", () => {
  const decode = renderPrompt(
    program([term({ op: "add", axis: "terse", c: 0.8, scope: parseScopeAtom("decode") })]),
    pack,
  );
  assert.match(decode.text, /^- terse: \+0\.75, moderate \(scope: decode\)$/m);
  const all = renderPrompt(program([term({ op: "add", axis: "terse", c: 0.8 })]), pack);
  assert.doesNotMatch(all.text, /\(scope:/);
});

test("equal-key terms merge before rendering, so the prompt is canonical", () => {
  const rendered = renderPrompt(
    program([
      term({ op: "add", axis: "terse", c: 0.5 }),
      term({ op: "add", axis: "terse", c: 0.5 }),
    ]),
    pack,
  );
  assert.match(rendered.text, /^- terse: \+1, moderate$/m);
  assert.equal(rendered.text.match(/^- /gm)?.length, 1);
});

test("term order in the prompt is canonical, not input order", () => {
  const first = renderPrompt(
    program([
      term({ op: "add", axis: "terse", c: 1 }),
      term({ op: "ablate", axis: "formal" }),
    ]),
    pack,
  );
  const second = renderPrompt(
    program([
      term({ op: "ablate", axis: "formal" }),
      term({ op: "add", axis: "terse", c: 1 }),
    ]),
    pack,
  );
  assert.equal(first.text, second.text);
  assert.ok(first.text.indexOf("formal") < first.text.indexOf("terse"));
});

test("coverage counts only the operations a prompt can express", () => {
  assert.equal(promptCoverage(program([])), 1);
  assert.equal(
    promptCoverage(
      program([
        term({ op: "add", axis: "terse", c: 1 }),
        term({ op: "ablate", axis: "formal" }),
        term({ op: "flip", axis: "terse" }),
      ]),
    ),
    1,
  );
  assert.equal(
    promptCoverage(
      program([
        term({ op: "add", axis: "terse", c: 1 }),
        term({ op: "clamp", axis: "terse", lo: -1, hi: 1 }),
      ]),
    ),
    0.5,
  );
  assert.equal(
    promptCoverage(program([term({ op: "rot", a: "terse", b: "formal", angleDeg: 45 })])),
    0,
  );
});

test("rendering does not mutate the program it was given", () => {
  const input = program([term({ op: "add", axis: "terse", c: 0.8 })]);
  const before = JSON.stringify(input);
  renderPrompt(input, pack);
  assert.equal(JSON.stringify(input), before);
});
