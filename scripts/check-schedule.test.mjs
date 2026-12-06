import assert from "node:assert/strict";
import { test } from "node:test";

import { scheduleReport } from "./check-schedule.mjs";

const now = Date.parse("2026-12-08T06:00:00Z");
const hoursBefore = (hours) => new Date(now - hours * 3_600_000).toISOString();
const run = (hours, url = "https://example.test/run/1") => ({
  createdAt: hoursBefore(hours),
  conclusion: "success",
  url,
});

test("a run inside the allowance is alive", () => {
  const report = scheduleReport([run(2)], { now, maxAgeHours: 36 });
  assert.equal(report.ok, true);
  assert.ok(Math.abs(report.ageHours - 2) < 0.01);
  assert.match(report.note, /2\.0h ago/);
});

test("a run exactly at the allowance is still alive", () => {
  assert.equal(scheduleReport([run(36)], { now, maxAgeHours: 36 }).ok, true);
});

test("a run older than the allowance fails and names the age and the run", () => {
  const report = scheduleReport([run(40)], { now, maxAgeHours: 36 });
  assert.equal(report.ok, false);
  assert.match(report.note, /40\.0h ago/);
  assert.match(report.note, /36h allowance/);
  assert.match(report.note, /https:\/\/example\.test\/run\/1/);
});

test("the newest run wins, whatever order GitHub returns", () => {
  const report = scheduleReport([run(40), run(1, "https://example.test/new")], {
    now,
    maxAgeHours: 36,
  });
  assert.equal(report.ok, true);
  assert.match(report.note, /1\.0h ago/);
});

test("a run in the future from clock skew is not reported as negative", () => {
  const report = scheduleReport([run(-1)], { now, maxAgeHours: 36 });
  assert.equal(report.ok, true);
  assert.equal(report.ageHours, 0);
});

test("an unparseable creation date is ignored rather than treated as now", () => {
  const report = scheduleReport([{ createdAt: "not a date" }, run(3)], { now, maxAgeHours: 36 });
  assert.equal(report.ok, true);
  assert.match(report.note, /3\.0h ago/);
});

test("no scheduled run yet, in a young workflow, is not overdue", () => {
  const report = scheduleReport([], {
    now,
    maxAgeHours: 36,
    workflowCreatedAt: hoursBefore(5),
  });
  assert.equal(report.ok, true);
  assert.equal(report.ageHours, null);
  assert.match(report.note, /no scheduled run yet/);
  assert.match(report.note, /5\.0h old/);
});

test("no scheduled run in a workflow older than the allowance fails", () => {
  const report = scheduleReport([], {
    now,
    maxAgeHours: 36,
    workflowCreatedAt: hoursBefore(40),
  });
  assert.equal(report.ok, false);
  assert.match(report.note, /never fired/);
  assert.match(report.note, /40\.0h old/);
});

test("no scheduled run and no creation date fails", () => {
  const report = scheduleReport([], { now, maxAgeHours: 36 });
  assert.equal(report.ok, false);
  assert.match(report.note, /no workflow creation date/);
});
