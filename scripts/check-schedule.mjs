#!/usr/bin/env node
/**
 * Checks the schedule itself.
 *
 * `live-check.yml` is meant to run the site check against the deployed pages once
 * a day. A schedule that stops firing is the one failure it cannot report on its
 * own: nothing runs, so nothing goes red. This asks GitHub when the last
 * scheduled run was and fails when it is not recent, so a merge or a manual run
 * says so.
 *
 * It cannot wake itself, so it hangs off `push` and `workflow_dispatch`. A
 * repository that receives neither stays silent for as long as the schedule
 * does; this narrows that silence, it does not remove it.
 *
 * A workflow that has never been scheduled yet is not overdue: when there is no
 * scheduled run on record, the workflow's own creation date is the yardstick, so
 * a schedule added an hour ago passes and one that has missed a day does not.
 *
 *   node scripts/check-schedule.mjs
 *   node scripts/check-schedule.mjs --workflow live-check.yml --max-age-hours 36
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_WORKFLOW = "live-check.yml";
export const DEFAULT_MAX_AGE_HOURS = 36;

const HOUR = 3_600_000;

/**
 * Decide whether the schedule is alive from what GitHub reports.
 *
 * `runs` is what `gh run list --event schedule` returns (`createdAt` as GitHub
 * writes it). `workflowCreatedAt` is the workflow's `created_at`, used only when
 * no scheduled run exists. Returns `{ ok, ageHours, note }`: `ageHours` is null
 * when there is no scheduled run to age.
 */
export function scheduleReport(
  runs,
  { now = Date.now(), maxAgeHours = DEFAULT_MAX_AGE_HOURS, workflowCreatedAt } = {},
) {
  const dated = runs
    .map((run) => ({ at: Date.parse(run.createdAt ?? ""), run }))
    .filter((entry) => Number.isFinite(entry.at))
    .sort((one, other) => other.at - one.at);
  const newest = dated[0];

  if (newest === undefined) {
    const created = Date.parse(workflowCreatedAt ?? "");
    if (!Number.isFinite(created)) {
      return {
        ok: false,
        ageHours: null,
        note: "no scheduled run on record and no workflow creation date to compare it with",
      };
    }
    const ageHours = (now - created) / HOUR;
    if (ageHours > maxAgeHours) {
      return {
        ok: false,
        ageHours: null,
        note:
          `the schedule has never fired, and the workflow is ${ageHours.toFixed(1)}h old ` +
          `(allowance ${maxAgeHours}h)`,
      };
    }
    return {
      ok: true,
      ageHours: null,
      note:
        `no scheduled run yet; the workflow is ${ageHours.toFixed(1)}h old, ` +
        `inside the ${maxAgeHours}h allowance`,
    };
  }

  // A run created while this executes, or a clock that disagrees with GitHub's,
  // gives a negative age. That is not a stale schedule.
  const ageHours = Math.max(0, (now - newest.at) / HOUR);
  if (ageHours <= maxAgeHours) {
    return { ok: true, ageHours, note: `the last scheduled run was ${ageHours.toFixed(1)}h ago` };
  }
  return {
    ok: false,
    ageHours,
    note:
      `the last scheduled run was ${ageHours.toFixed(1)}h ago, over the ${maxAgeHours}h allowance` +
      (newest.run.url ? ` (${newest.run.url})` : ""),
  };
}

function gh(args) {
  const run = spawnSync("gh", args, { encoding: "utf8" });
  if (run.error !== undefined) throw new Error(`could not run gh: ${run.error.message}`);
  if (run.status !== 0) {
    throw new Error(`gh ${args.join(" ")} exited ${run.status}: ${(run.stderr ?? "").trim()}`);
  }
  return run.stdout.trim();
}

function main(argv) {
  const option = (name, fallback) => {
    const index = argv.indexOf(`--${name}`);
    return index === -1 || argv[index + 1] === undefined ? fallback : argv[index + 1];
  };
  const workflow = option("workflow", DEFAULT_WORKFLOW);
  const maxAgeHours = Number(option("max-age-hours", String(DEFAULT_MAX_AGE_HOURS)));
  if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
    console.error("check-schedule: --max-age-hours must be a positive number");
    return 2;
  }

  let runs;
  let workflowCreatedAt;
  try {
    runs = JSON.parse(
      gh([
        "run",
        "list",
        "--workflow",
        workflow,
        "--event",
        "schedule",
        "--limit",
        "20",
        "--json",
        "createdAt,conclusion,url",
      ]),
    );
    workflowCreatedAt = gh([
      "api",
      `repos/{owner}/{repo}/actions/workflows/${workflow}`,
      "--jq",
      ".created_at",
    ]);
  } catch (error) {
    // A check that cannot reach GitHub has not found a healthy schedule.
    console.error(`check-schedule: ${error.message}`);
    return 2;
  }

  const report = scheduleReport(runs, { maxAgeHours, workflowCreatedAt });
  if (report.ok) {
    console.log(`check-schedule: ${report.note}`);
    return 0;
  }
  console.error(`check-schedule: ${report.note}`);
  return 1;
}

if (process.argv[1] !== undefined && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exit(main(process.argv.slice(2)));
}
