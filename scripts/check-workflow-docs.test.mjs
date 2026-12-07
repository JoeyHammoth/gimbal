import assert from "node:assert/strict";
import test from "node:test";

import {
  compare,
  docRows,
  statedCount,
  workflowFiles,
  workflowName,
} from "./check-workflow-docs.mjs";

const DOC = [
  "## 9. CI",
  "",
  "### 9.2 Workflow inventory",
  "",
  "These are the three workflows that exist in `.github/workflows/`.",
  "",
  "| Workflow | Trigger |",
  "|---|---|",
  "| `ci.yml` | PR, push |",
  "| `live-check.yml` | daily |",
  "| `schedule-watchdog.yml` | push |",
  "",
  "### 9.3 Example",
  "",
  "| Workflow | Note |",
  "|---|---|",
  "| `not-a-workflow.yml` | not in the inventory |",
].join("\n");

test("workflowFiles keeps only YAML files and sorts them", () => {
  assert.deepEqual(workflowFiles(["ci.yml", "README.md", "z.yaml", "a.yml"]), [
    "a.yml",
    "ci.yml",
    "z.yaml",
  ]);
});

test("workflowName reads a declared name, else the file name", () => {
  assert.equal(workflowName("name: ci\non: push\n", "ci.yml"), "ci");
  assert.equal(workflowName('name: "live site"\n', "live-check.yml"), "live site");
  assert.equal(workflowName("on: push\n", "stale.yml"), "stale.yml");
});

test("docRows reads only the inventory table", () => {
  assert.deepEqual(docRows(DOC), ["ci.yml", "live-check.yml", "schedule-watchdog.yml"]);
});

test("docRows is empty when the heading is gone", () => {
  assert.deepEqual(docRows("## 9. CI\n"), []);
});

test("statedCount reads the count the inventory sentence gives", () => {
  assert.equal(statedCount(DOC), 3);
  assert.equal(statedCount(DOC.replace("three", "ten")), 10);
});

test("statedCount ignores a number outside the inventory section", () => {
  assert.equal(statedCount("## 9. CI\n\nThese are the ten workflows.\n"), null);
  assert.equal(statedCount(`${DOC}\n\nThese are the eleven workflows.\n`), 3);
});

test("statedCount returns null when the sentence or the word is unreadable", () => {
  assert.equal(statedCount(DOC.replace("These are the three workflows", "Workflows")), null);
  assert.equal(statedCount(DOC.replace("three", "dozen")), null);
});

test("compare names missing files and stale rows", () => {
  assert.deepEqual(compare(["ci.yml", "new.yml"], ["ci.yml", "old.yml"]), {
    missing: ["new.yml"],
    stale: ["old.yml"],
  });
  assert.deepEqual(compare(["ci.yml"], ["ci.yml"]), { missing: [], stale: [] });
});
