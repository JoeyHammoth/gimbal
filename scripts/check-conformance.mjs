#!/usr/bin/env node
/**
 * The GSP conformance suite over the reference server and its seeded bugs.
 *
 * A suite that the reference passes and that catches every deliberately broken
 * server is evidence the checks measure something. It is not evidence that a
 * hosted backend passes: that needs the backend.
 *
 * The suite is then run again through `gimbal serve`, over HTTP, against the
 * reference, a seeded bug, and a quantized server. That is the transport check:
 * the same laws must pass the same server when it is a process, must still catch
 * a broken one, and must let a server whose activations are rounded pass only
 * when the caller declares the tolerance, which the report then states.
 *
 * Exit 0 only when the reference passes every check and every seeded bug is
 * caught by at least one check, in-process and over HTTP.
 */
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import {
  createReferenceServer,
  resetSeededBugState,
  runConformance,
  seededBugs,
} from "../packages/core/dist/src/index.js";

const cli = path.join(import.meta.dirname, "..", "packages", "cli", "bin", "gimbal.mjs");

resetSeededBugState();
const reference = await runConformance(createReferenceServer());
console.log(
  `reference   ${reference.ok ? "pass" : "FAIL"} (${reference.checks.length} checks)`,
);
for (const check of reference.checks) {
  if (!check.ok) console.log(`  ${check.id}: ${check.detail}`);
}

const results = [];
for (const bug of seededBugs()) results.push({ bug, report: await runConformance(bug.server) });
const caught = results.filter((entry) => !entry.report.ok);
console.log(
  `seeded bugs ${caught.length} of ${results.length} caught (${Math.round(
    (caught.length / results.length) * 100,
  )}%)`,
);
for (const { bug, report } of results) {
  console.log(
    `  ${report.ok ? "MISSED" : "caught"}  ${bug.id}${
      report.ok ? ` — ${bug.description}` : `  (${report.failed.join(", ")})`
    }`,
  );
}

/** Start `gimbal serve --port 0` and wait for the URL it prints. */
function startServer(extra = []) {
  const child = spawn(process.execPath, [cli, "serve", "--port", "0", ...extra], {
    cwd: path.join(import.meta.dirname, ".."),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = { text: "", stderr: "" };
  child.stderr.on("data", (chunk) => {
    output.stderr += chunk;
  });
  const url = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`server printed no URL within 10s\n${output.text}${output.stderr}`)),
      10_000,
    );
    child.stdout.on("data", (chunk) => {
      output.text += chunk;
      const match = /http:\/\/127\.0\.0\.1:\d+/.exec(output.text);
      if (match !== null) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited ${code} before printing a URL\n${output.text}${output.stderr}`));
    });
  });
  return { child, url, output };
}

function runCli(url, extra = []) {
  const result = spawnSync(
    process.execPath,
    [cli, "conformance", "--url", url, "--json", ...extra],
    { cwd: path.join(import.meta.dirname, ".."), encoding: "utf8" },
  );
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  return { status: result.status, report, stdout: result.stdout, stderr: result.stderr };
}

const httpProblems = [];

const good = startServer();
try {
  const url = await good.url;
  const run = runCli(url);
  if (run.status !== 0 || run.report?.ok !== true) {
    httpProblems.push(
      `the HTTP reference did not pass: ${run.stdout}${run.stderr}`.trim(),
    );
  }
  console.log(
    `http        reference ${run.status === 0 && run.report?.ok === true ? "pass" : "FAIL"} (${
      run.report?.checks?.length ?? 0
    } checks) at ${url}`,
  );
} catch (error) {
  httpProblems.push(`the HTTP reference did not start: ${error.message}`);
  console.log(`http        reference FAIL (${error.message})`);
} finally {
  good.child.kill("SIGTERM");
}

const broken = startServer(["--break", "stale-program-id"]);
try {
  const url = await broken.url;
  const run = runCli(url);
  const named = Array.isArray(run.report?.failed) && run.report.failed.includes("program-id");
  if (run.status !== 3 || named !== true) {
    httpProblems.push(
      `a broken HTTP server was not caught by name: exit ${run.status}, failed ${JSON.stringify(
        run.report?.failed ?? null,
      )}`,
    );
  }
  console.log(
    `http        broken stale-program-id ${
      run.status === 3 && named ? "caught (program-id)" : "MISSED"
    } at ${url}`,
  );
} catch (error) {
  httpProblems.push(`the broken HTTP server did not start: ${error.message}`);
  console.log(`http        broken FAIL (${error.message})`);
} finally {
  broken.child.kill("SIGTERM");
}

const quantized = startServer(["--break", "quantized-activation"]);
try {
  const url = await quantized.url;
  const strict = runCli(url);
  const loose = runCli(url, ["--tolerance", "1e-2"]);
  const strictCaught = strict.status === 3;
  const loosePassed =
    loose.status === 0 && loose.report?.ok === true && loose.report?.tolerance === 1e-2;
  if (!strictCaught) {
    httpProblems.push(
      `a quantized HTTP server passed at the default tolerance: exit ${strict.status}`,
    );
  }
  if (!loosePassed) {
    httpProblems.push(
      `a quantized HTTP server did not pass at tolerance 1e-2: exit ${loose.status}, tolerance ${loose.report?.tolerance ?? "missing"}`,
    );
  }
  console.log(
    `http        quantized activation ${
      strictCaught ? "caught at 1e-9" : "MISSED at 1e-9"
    }, ${loosePassed ? "passes at 1e-2" : "FAILS at 1e-2"} at ${url}`,
  );
} catch (error) {
  httpProblems.push(`the quantized HTTP server did not start: ${error.message}`);
  console.log(`http        quantized activation FAIL (${error.message})`);
} finally {
  quantized.child.kill("SIGTERM");
}

for (const problem of httpProblems) console.log(`problem     ${problem}`);

const ok = reference.ok && caught.length === results.length && httpProblems.length === 0;
console.log(`RESULT      ${ok ? "pass" : "fail"}`);
process.exitCode = ok ? 0 : 1;
