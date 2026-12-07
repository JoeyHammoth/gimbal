#!/usr/bin/env node
/**
 * Checks the schedules themselves.
 *
 * A scheduled workflow is the one failure the repository cannot report from
 * inside it: nothing runs, so nothing goes red. This asks GitHub when each
 * scheduled workflow last ran and fails when one is not recent, so the next
 * push or manual run says so. `--workflow` checks one file; `--all` (the
 * watchdog's mode) finds every workflow that declares a cron, so a schedule
 * added later is covered without remembering to list it.
 *
 * A workflow that has never been scheduled yet is not overdue: when there is no
 * scheduled run on record, the workflow's own creation date is the yardstick, so
 * a schedule added an hour ago passes and one that has missed a day does not.
 *
 * The allowance is the schedule's own longest gap plus slack, not one number
 * for all crons: a weekly workflow is not dead after a day, and a daily one does
 * not get a week of silence. `--max-age-hours` overrides it for every workflow.
 *
 * A workflow GitHub has switched off is reported whatever its last run says: a
 * disabled workflow will not fire again, so a run from an hour ago is history,
 * not evidence. Without that check a workflow turned off a minute after its
 * run reads as healthy and is only called missing hours later, as though the
 * cron had failed.
 *
 * It cannot wake itself, so it hangs off `push` and `workflow_dispatch`. A
 * repository that receives neither stays silent for as long as the schedule
 * does; this narrows that silence, it does not remove it.
 *
 *   node scripts/check-schedule.mjs
 *   node scripts/check-schedule.mjs --workflow live-check.yml --max-age-hours 36
 *   node scripts/check-schedule.mjs --all
 */
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_WORKFLOW = "live-check.yml";
export const DEFAULT_MAX_AGE_HOURS = 36;
export const DEFAULT_SLACK_HOURS = 12;

const HOUR = 3_600_000;
const root = path.resolve(import.meta.dirname, "..");

/**
 * Hours between a cron's furthest-apart fires, or null when the expression is
 * not one this understands. Only the day fields change the gap: a schedule
 * without a day restriction fires at least daily, whatever its clock fields,
 * so the longest gap is a day and finer detail cannot make the allowance
 * stricter than that.
 */
export function cronIntervalHours(cron) {
  const parts = String(cron).trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
  if (!/^[\d*/,-]+$/.test(minute) || !/^[\d*/,-]+$/.test(hour)) return null;
  if (month !== "*" && !/^\d+(?:,\d+)*$/.test(month)) return null;

  if (dayOfWeek !== "*") {
    const days = dayOfWeek.split(",").map((day) => {
      const value = Number(day);
      if (!Number.isInteger(value) || value < 0 || value > 7) return null;
      return value === 7 ? 0 : value;
    });
    if (days.some((day) => day === null)) return null;
    const sorted = [...new Set(days)].sort((one, other) => one - other);
    // Fully specified days: the longest gap may wrap past Sunday.
    let gap = 7 - sorted[sorted.length - 1] + sorted[0];
    for (let index = 1; index < sorted.length; index += 1) {
      gap = Math.max(gap, sorted[index] - sorted[index - 1]);
    }
    return gap * 24;
  }
  if (dayOfMonth !== "*") {
    // A day-of-month rule repeats about monthly; 31 days is its longest gap.
    if (!/^\d+(?:,\d+)*$/.test(dayOfMonth)) return null;
    return 31 * 24;
  }
  return 24;
}

/** Every `- cron:` expression in a workflow file, quoted or bare. */
export function cronsFromYaml(text) {
  const crons = [];
  const pattern = /^\s*-\s*cron:\s*(?:"([^"]+)"|'([^']+)'|([^#\n]+))/gm;
  for (const match of String(text).matchAll(pattern)) {
    const cron = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (cron !== "") crons.push(cron);
  }
  return crons;
}

/**
 * The workflows that declare a cron, each with its tightest interval: with two
 * crons, the more frequent one is the one whose silence matters first.
 */
export function schedulesFromWorkflows(files) {
  const entries = [];
  for (const file of files) {
    const intervals = cronsFromYaml(file.text)
      .map(cronIntervalHours)
      .filter((hours) => hours !== null);
    if (intervals.length === 0) continue;
    entries.push({ file: file.name, intervalHours: Math.min(...intervals) });
  }
  return entries.sort((one, other) => one.file.localeCompare(other.file));
}

/**
 * Decide whether the schedule is alive from what GitHub reports.
 *
 * `runs` is what `gh run list --event schedule` returns (`createdAt` as GitHub
 * writes it). `workflowCreatedAt` is the workflow's `created_at`, used only when
 * no scheduled run exists. `workflowState` is GitHub's `state` for the
 * workflow: anything but `active` means it will not fire. Returns
 * `{ ok, ageHours, note }`: `ageHours` is null when there is no scheduled run to
 * age, and `disabled` is true when the workflow itself is switched off.
 */
export function scheduleReport(
  runs,
  { now = Date.now(), maxAgeHours = DEFAULT_MAX_AGE_HOURS, workflowCreatedAt, workflowState } = {},
) {
  // `active` is the only state in which a cron fires. GitHub also reports
  // `disabled_manually` and `disabled_inactivity`, and a workflow disabled for
  // either reason must not be judged by the recency of runs it made before it
  // was switched off.
  if (workflowState !== undefined && workflowState !== "active") {
    return {
      ok: false,
      ageHours: null,
      disabled: true,
      note:
        `the workflow is ${workflowState}, so it will not fire again` +
        " (re-enable it with `gh workflow enable`)",
    };
  }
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

/** What GitHub says about one workflow's scheduled runs. */
function githubSchedule(workflow) {
  const runs = JSON.parse(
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
  const info = JSON.parse(
    gh([
      "api",
      `repos/{owner}/{repo}/actions/workflows/${workflow}`,
      "--jq",
      "{createdAt: .created_at, state: .state}",
    ]),
  );
  return { runs, createdAt: info.createdAt, state: info.state };
}

/** The allowance for one workflow: its own interval plus slack, unless given. */
async function allowanceFor(workflow, { maxAgeHours, slackHours }) {
  if (maxAgeHours !== null) return maxAgeHours;
  let text = "";
  try {
    text = await readFile(path.join(root, ".github", "workflows", workflow), "utf8");
  } catch {
    // A workflow this checkout does not have: fall back to the flat default.
  }
  const intervals = cronsFromYaml(text)
    .map(cronIntervalHours)
    .filter((hours) => hours !== null);
  return intervals.length === 0 ? DEFAULT_MAX_AGE_HOURS : Math.min(...intervals) + slackHours;
}

async function mainOne({ workflow, maxAgeHours, slackHours }) {
  const allowance = await allowanceFor(workflow, { maxAgeHours, slackHours });
  let report;
  try {
    const { runs, createdAt, state } = githubSchedule(workflow);
    report = scheduleReport(runs, {
      maxAgeHours: allowance,
      workflowCreatedAt: createdAt,
      workflowState: state,
    });
  } catch (error) {
    console.error(`check-schedule: ${error.message}`);
    return 2;
  }
  if (report.ok) {
    console.log(`check-schedule: ${workflow}: ${report.note}`);
    return 0;
  }
  console.error(`check-schedule: ${workflow}: ${report.note}`);
  return 1;
}

async function mainAll({ maxAgeHours, slackHours }) {
  const directory = path.join(root, ".github", "workflows");
  let entries;
  try {
    const names = (await readdir(directory)).filter((name) => /\.ya?ml$/.test(name));
    const files = [];
    for (const name of names) {
      files.push({ name, text: await readFile(path.join(directory, name), "utf8") });
    }
    entries = schedulesFromWorkflows(files);
  } catch (error) {
    console.error(`check-schedule: ${error.message}`);
    return 2;
  }
  // A run that checked nothing is not a pass, the same rule the other checks
  // follow: zero schedules means the discovery broke, not that all is well.
  if (entries.length === 0) {
    console.error(
      "check-schedule: no workflow in .github/workflows declares a cron, so nothing was checked",
    );
    return 2;
  }

  let failed = 0;
  for (const entry of entries) {
    const allowance = maxAgeHours ?? entry.intervalHours + slackHours;
    let report;
    try {
      const { runs, createdAt, state } = githubSchedule(entry.file);
      report = scheduleReport(runs, {
        maxAgeHours: allowance,
        workflowCreatedAt: createdAt,
        workflowState: state,
      });
    } catch (error) {
      console.error(`check-schedule: ${entry.file}: ${error.message}`);
      failed += 1;
      continue;
    }
    const line = `${entry.file} (${entry.intervalHours}h, allowance ${allowance}h): ${report.note}`;
    if (report.ok) {
      console.log(`check-schedule: ${line}`);
    } else {
      // "MISSING" would send a reader looking for a delivery problem when the
      // workflow is simply switched off, so the two failures say which they are.
      console.error(`check-schedule: ${report.disabled ? "DISABLED" : "MISSING"} ${line}`);
      failed += 1;
    }
  }
  return failed === 0 ? 0 : 1;
}

async function main(argv) {
  const option = (name, fallback) => {
    const index = argv.indexOf(`--${name}`);
    return index === -1 || argv[index + 1] === undefined ? fallback : argv[index + 1];
  };
  const maxAgeRaw = option("max-age-hours", "");
  const maxAgeHours = maxAgeRaw === "" ? null : Number(maxAgeRaw);
  const slackHours = Number(option("slack-hours", String(DEFAULT_SLACK_HOURS)));
  if (maxAgeHours !== null && (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0)) {
    console.error("check-schedule: --max-age-hours must be a positive number");
    return 2;
  }
  if (!Number.isFinite(slackHours) || slackHours < 0) {
    console.error("check-schedule: --slack-hours must be zero or more");
    return 2;
  }
  if (argv.includes("--all")) return mainAll({ maxAgeHours, slackHours });
  return mainOne({
    workflow: option("workflow", DEFAULT_WORKFLOW),
    maxAgeHours,
    slackHours,
  });
}

if (process.argv[1] !== undefined && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exit(await main(process.argv.slice(2)));
}
