#!/usr/bin/env node
/**
 * Generate the RQ1 contrast prompt set from its authored spec.
 *
 * The spec (`research/datasets/rq1-diffmean/spec.json`) is the input a person
 * reviews: sixteen code snippets and twelve axis instructions. Composing them is
 * mechanical, so it is a committed script rather than a hand-edited file of 288
 * prompts. CI regenerates this and fails on a diff, and
 * `scripts/check-datasets.mjs` verifies the manifest hash, so the frozen hash
 * in the pre-registration cannot drift silently.
 *
 * Determinism: keys are written in a fixed order and ids are derived from the
 * axis and snippet ids, so the same spec always produces the same bytes.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const directory = path.join(root, "research", "datasets", "rq1-diffmean");
const spec = JSON.parse(await readFile(path.join(directory, "spec.json"), "utf8"));

function compose(instruction, code) {
  return `${instruction}\n\n\`\`\`\n${code}\n\`\`\``;
}

const prompts = [];
for (const axis of spec.axes) {
  for (const snippet of spec.snippets.extraction) {
    for (const [side, instruction] of [
      ["positive", axis.positive],
      ["negative", axis.negative],
    ]) {
      prompts.push({
        id: `rq1-${axis.id}-extraction-${snippet.id}-${side}`,
        axis: axis.id,
        split: "extraction",
        class: side,
        prompt: compose(instruction, snippet.code),
        code: snippet.code,
        rubric: axis.rubric,
      });
    }
  }
  for (const snippet of spec.snippets.evaluation) {
    prompts.push({
      id: `rq1-${axis.id}-evaluation-${snippet.id}`,
      axis: axis.id,
      split: "evaluation",
      prompt: compose(axis.held_out, snippet.code),
      code: snippet.code,
      rubric: axis.rubric,
    });
  }
}

const document = {
  format: "gimbal-prompts-1",
  id: spec.id,
  license: spec.license,
  axes: spec.axes.map((axis) => axis.id),
  prompts,
};

await writeFile(
  path.join(directory, "prompts.json"),
  `${JSON.stringify(document, null, 2)}\n`,
  "utf8",
);

const extraction = prompts.filter((prompt) => prompt.split === "extraction").length;
process.stdout.write(
  `rq1: ${prompts.length} prompts (${extraction} extraction, ${prompts.length - extraction} evaluation) across ${spec.axes.length} axes\n`,
);
