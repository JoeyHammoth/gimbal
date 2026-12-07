import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cronIntervalHours,
  cronsFromYaml,
  scheduleReport,
  schedulesFromWorkflows,
} from "./check-schedule.mjs";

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

test("cronIntervalHours is a day unless a day field narrows it", () => {
  assert.equal(cronIntervalHours("43 5 * * *"), 24);
  assert.equal(cronIntervalHours("*/5 * * * *"), 24);
  assert.equal(cronIntervalHours("23 4 * * 1"), 168);
  // Monday and Thursday: the longer gap wraps from Thursday to Monday.
  assert.equal(cronIntervalHours("11 7 * * 1,4"), 96);
  assert.equal(cronIntervalHours("0 6 1 * *"), 744);
  assert.equal(cronIntervalHours("not a cron"), null);
  assert.equal(cronIntervalHours("0 0 * * 8"), null);
});

test("cronsFromYaml reads quoted and bare cron lines and skips comments", () => {
  assert.deepEqual(cronsFromYaml(`on:\n  schedule:\n    - cron: "23 4 * * 1"\n`), [
    "23 4 * * 1",
  ]);
  assert.deepEqual(cronsFromYaml(`schedule:\n  - cron: 43 5 * * *\n`), ["43 5 * * *"]);
  assert.deepEqual(cronsFromYaml(`# - cron: "0 0 * * *"\non:\n  push:\n`), []);
});

test("schedulesFromWorkflows keeps only crons, at their tightest interval", () => {
  const entries = schedulesFromWorkflows([
    { name: "b.yml", text: `schedule:\n  - cron: "0 1 * * 1"\n  - cron: "5 1 * * *"\n` },
    { name: "a.yml", text: `on:\n  push:\n` },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].file, "b.yml");
  assert.equal(entries[0].intervalHours, 24);
});

test("a weekly allowance does not call a 30h-old run missing", () => {
  const report = scheduleReport([run(30)], { now, maxAgeHours: 168 + 12 });
  assert.equal(report.ok, true);
});

// The run is recent, so the age rule alone would pass. A switched-off workflow
// is not alive: it will never fire again, and its history is not evidence.
test("a manually disabled workflow fails even when its last run is recent", () => {
  const report = scheduleReport([run(1)], {
    now,
    maxAgeHours: 36,
    workflowState: "disabled_manually",
  });
  assert.equal(report.ok, false);
  assert.equal(report.disabled, true);
  assert.match(report.note, /disabled_manually/);
  assert.match(report.note, /will not fire again/);
  assert.match(report.note, /gh workflow enable/);
});

test("a workflow disabled for inactivity fails with that state named", () => {
  const report = scheduleReport([], {
    now,
    maxAgeHours: 36,
    workflowCreatedAt: hoursBefore(1),
    workflowState: "disabled_inactivity",
  });
  assert.equal(report.ok, false);
  assert.match(report.note, /disabled_inactivity/);
  assert.doesNotMatch(report.note, /will never fire|never fired/);
});

test("an active workflow is still judged by its runs", () => {
  assert.equal(
    scheduleReport([run(2)], { now, maxAgeHours: 36, workflowState: "active" }).ok,
    true,
  );
  assert.equal(
    scheduleReport([run(40)], { now, maxAgeHours: 36, workflowState: "active" }).ok,
    false,
  );
});
