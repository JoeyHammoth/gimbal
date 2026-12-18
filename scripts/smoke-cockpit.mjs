#!/usr/bin/env node
/**
 * Headless-Chrome smoke test for the built Cockpit (issue #17).
 *
 * The unit tests cover `instrument.ts`; this covers what only breaks in a
 * browser: the import map under the Pages sub-path, the element ids `app.ts`
 * looks up, a keyboard-only adjustment, and a visible budget refusal.
 *
 * The test serves the site the builder produces, under `/gimbal/` exactly as
 * Pages would, so what is checked is what ships: `site/app/index.html` and the
 * core build the import map names.
 *
 * No npm dependency: it drives Chrome over the DevTools protocol and uses the
 * WebSocket client built into Node (Node 22 has it; Node 20 needs the flag, so
 * this script re-execs itself with it once). Assertions are on text a reader
 * can see, never on styling.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

// Node 20 ships WebSocket behind a flag; Node 22 has it on by default.
// Re-exec once rather than require a particular invocation from the caller.
if (typeof WebSocket === "undefined" && process.env.GIMBAL_SMOKE_REEXEC !== "1") {
  const child = spawnSync(
    process.execPath,
    ["--experimental-websocket", import.meta.filename, ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, GIMBAL_SMOKE_REEXEC: "1" } },
  );
  process.exit(child.status ?? 1);
}
if (typeof WebSocket === "undefined") {
  console.error("smoke: this Node has no WebSocket; use Node >= 22 or --experimental-websocket");
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
// Pages serves a project site under /<repo>/, so the test uses that prefix:
// an absolute asset path that works at / would fail here, as it would in
// production.
const PREFIX = "/gimbal";
const PAGE = `${PREFIX}/app/index.html`;
const siteDir = path.join(root, "site");

const MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".map", "application/json; charset=utf-8"],
]);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  await access(path.join(siteDir, "app", "index.html"));
  await access(path.join(siteDir, "core", "index.js"));
  await access(path.join(siteDir, "app", "app.js"));
} catch {
  console.error("smoke: no built site; run `pnpm build && pnpm site` first");
  process.exit(1);
}

/** Static server for the staged page, mounted at PREFIX like GitHub Pages. */
const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
  if (!pathname.startsWith(`${PREFIX}/`)) {
    response.writeHead(404, { "content-type": "text/plain" }).end("not found");
    return;
  }
  const relative = pathname.slice(PREFIX.length + 1).replace(/\/$/, "/index.html");
  const file = path.resolve(siteDir, relative);
  if (file !== siteDir && !file.startsWith(`${siteDir}${path.sep}`)) {
    response.writeHead(403, { "content-type": "text/plain" }).end("forbidden");
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": MIME.get(path.extname(file)) ?? "application/octet-stream",
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }
});

const port = await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});

async function findChrome() {
  const candidates = [
    process.env.CHROME,
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || candidate === "") continue;
    try {
      await access(candidate);
      return candidate;
    } catch {
      // try the next one
    }
  }
  throw new Error("no Chrome or Chromium found; set CHROME to its executable path");
}

/** An ephemeral localhost port: bind, read it, release it. */
async function freePort() {
  const probe = createServer();
  const port = await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => resolve(probe.address().port));
  });
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/**
 * Wait until the DevTools HTTP endpoint answers.
 *
 * This used to poll the `DevToolsActivePort` file, which Chrome did not write
 * on one CI run. A fixed port plus an HTTP probe is a direct readiness signal
 * and does not depend on that file appearing.
 */
async function waitForDevtools(port, alive) {
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (!alive()) throw new Error("Chrome exited before its DevTools endpoint answered");
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await delay(200);
  }
  throw new Error(`Chrome did not answer on DevTools port ${port}`);
}

async function startChrome(chromePath) {
  const port = await freePort();
  const profileDir = await mkdtemp(path.join(tmpdir(), "gimbal-cockpit-"));
  const child = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--mute-audio",
      `--user-data-dir=${profileDir}`,
      `--remote-debugging-port=${port}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  child.stderr.on("data", (chunk) => {
    chromeLog = `${chromeLog}${chunk}`.slice(-4000);
  });
  try {
    await waitForDevtools(port, () => child.exitCode === null);
  } catch (error) {
    child.kill("SIGKILL");
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  return { child, profileDir, port };
}

/** Minimal DevTools client: request/response plus the events the test needs. */
class Devtools {
  #socket;
  #next = 1;
  #pending = new Map();
  exceptions = [];
  consoleErrors = [];

  static async open(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    return new Devtools(socket);
  }

  constructor(socket) {
    this.#socket = socket;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== undefined) {
        const pending = this.#pending.get(message.id);
        if (pending === undefined) return;
        this.#pending.delete(message.id);
        if (message.error !== undefined) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      if (message.method === "Runtime.exceptionThrown") {
        const details = message.params.exceptionDetails;
        this.exceptions.push(details?.exception?.description ?? details?.text ?? "uncaught exception");
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        this.consoleErrors.push(
          message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "),
        );
      }
    });
  }

  send(method, params = {}) {
    const id = this.#next;
    this.#next += 1;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails !== undefined) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  }

  close() {
    this.#socket.close();
  }
}

async function waitFor(devtools, expression, predicate, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await devtools.evaluate(expression);
    } catch {
      last = undefined;
    }
    if (predicate(last)) return last;
    await delay(100);
  }
  throw new Error(`timed out waiting for ${label} (last value: ${JSON.stringify(last)})`);
}

let chrome;
let devtools;
let profile = "";
let chromeLog = "";

try {
  const chromePath = await findChrome();
  // A runner occasionally starts Chrome without a usable DevTools socket; one
  // fresh attempt is cheaper than a red build.
  let started;
  for (let attempt = 1; ; attempt += 1) {
    try {
      started = await startChrome(chromePath);
      break;
    } catch (error) {
      if (attempt >= 2) throw error;
      chromeLog = `${chromeLog}\nretrying Chrome after: ${error.message}\n`.slice(-4000);
    }
  }
  chrome = started.child;
  profile = started.profileDir;

  const target = await fetch(`http://127.0.0.1:${started.port}/json/new?about:blank`, {
    method: "PUT",
  }).then((response) => response.json());

  devtools = await Devtools.open(target.webSocketDebuggerUrl);
  await devtools.send("Runtime.enable");
  await devtools.send("Page.enable");
  await devtools.send("Page.navigate", { url: `http://127.0.0.1:${port}${PAGE}` });

  // Six axes render only if `app.js` loaded, the import map resolved
  // `@gimbal-llm/core` from the sub-path, and every element id `app.ts` looks up
  // exists. This is the wiring check the unit tests cannot make.
  await waitFor(
    devtools,
    "document.querySelectorAll('#axes .axis').length",
    (count) => count === 6,
    "the axes rail to render six axes",
  );

  const steps = [
    [
      "the page is served from the Pages sub-path",
      async () => {
        assert.equal(await devtools.evaluate("location.pathname"), PAGE);
      },
    ],
    [
      "the panel has one visible page heading",
      async () => {
        assert.equal(await devtools.evaluate("document.querySelectorAll('h1').length"), 1);
        assert.equal(
          await devtools.evaluate(
            "document.querySelector('h1').textContent.replace(/\\s+/g, ' ').trim()",
          ),
          "gimbal cockpit",
        );
      },
    ],
    [
      "the axes rail shows every axis in the pack",
      async () => {
        const labels = await devtools.evaluate(
          "[...document.querySelectorAll('#axes .axis-name')].map((node) => node.textContent)",
        );
        assert.deepEqual(labels, ["terse", "caution", "formal", "sycophancy", "warm", "hedging"]);
      },
    ],
    [
      "kappa and the closest pair are read out",
      async () => {
        const kappaText = await devtools.evaluate("document.getElementById('kappa').textContent");
        const kappa = Number(kappaText);
        assert.ok(Number.isFinite(kappa) && kappa > 10, `kappa should be a finite lock, saw ${kappaText}`);
        const angle = await devtools.evaluate("document.getElementById('angle').textContent");
        assert.match(angle, /^\d+\.\d°$/);
      },
    ],
    [
      "a program id and a text render are shown",
      async () => {
        const id = await devtools.evaluate("document.getElementById('program-id').textContent");
        assert.match(id, /^[0-9a-f]{64}$/);
        const data = await devtools.evaluate(
          "document.getElementById('program-id').dataset.programId",
        );
        assert.equal(data, id);
        const result = await devtools.evaluate("document.getElementById('result').textContent");
        assert.equal(result, "no steering");
        const coverage = await devtools.evaluate(
          "document.getElementById('coverage').textContent",
        );
        assert.equal(coverage, "all terms expressible");
      },
    ],
    [
      "an axis can be adjusted with the keyboard alone",
      async () => {
        await devtools.evaluate(
          "document.querySelector('input[aria-label=\"terse coefficient in sigma units\"]').focus()",
        );
        for (const type of ["keyDown", "keyUp"]) {
          await devtools.send("Input.dispatchKeyEvent", {
            type,
            key: "ArrowRight",
            code: "ArrowRight",
            windowsVirtualKeyCode: 39,
            nativeVirtualKeyCode: 39,
          });
        }
        await waitFor(
          devtools,
          "document.getElementById('result').textContent",
          (text) => text === "terse 1t",
          "the arrow key to compile one tick",
        );
        // Focus must survive the re-render, otherwise the second press lands on
        // the body and the panel is mouse-only after one adjustment.
        assert.equal(
          await devtools.evaluate("document.activeElement.getAttribute('aria-label')"),
          "terse coefficient in sigma units",
        );
      },
    ],
    [
      "an over-budget program says so, in visible text",
      async () => {
        await devtools.evaluate(`(() => {
          const slider = document.querySelector('input[aria-label="terse coefficient in sigma units"]');
          slider.value = "2";
          slider.dispatchEvent(new Event("input", { bubbles: true }));
        })()`);
        await waitFor(
          devtools,
          "document.getElementById('note').textContent",
          (text) => typeof text === "string" && text.startsWith("over budget: lower a coefficient"),
          "the budget refusal",
        );
        assert.equal(
          await devtools.evaluate("document.getElementById('budget-bar').dataset.over"),
          "true",
        );
      },
    ],
    [
      "the panel fits a phone-width viewport",
      async () => {
        await devtools.send("Emulation.setDeviceMetricsOverride", {
          width: 390,
          height: 844,
          deviceScaleFactor: 1,
          mobile: true,
        });
        await delay(250);
        const overflow = await devtools.evaluate(
          "document.documentElement.scrollWidth - document.documentElement.clientWidth",
        );
        assert.ok(overflow <= 1, `page overflows a 390px viewport by ${overflow}px`);
        const columns = await devtools.evaluate(
          "getComputedStyle(document.querySelector('.panel')).gridTemplateColumns.split(' ').length",
        );
        assert.equal(columns, 1, "the panel should stack to one column at 390px");
      },
    ],
    [
      "the page raised no exceptions or console errors",
      async () => {
        assert.deepEqual(devtools.exceptions, []);
        assert.deepEqual(devtools.consoleErrors, []);
      },
    ],
  ];

  let failures = 0;
  for (const [name, run] of steps) {
    try {
      await run();
      console.log(`ok - ${name}`);
    } catch (error) {
      failures += 1;
      console.error(`not ok - ${name}\n  ${error.message.split("\n")[0]}`);
    }
  }

  if (failures > 0) {
    if (chromeLog !== "") console.error(`\nChrome stderr:\n${chromeLog}`);
    console.error(`\nsmoke: ${failures} of ${steps.length} checks failed`);
    process.exitCode = 1;
  } else {
    console.log(`smoke: ${steps.length} checks passed against ${PAGE}`);
  }
} catch (error) {
  console.error(`smoke: ${error.message}`);
  if (chromeLog !== "") console.error(`Chrome stderr:\n${chromeLog}`);
  process.exitCode = 1;
} finally {
  devtools?.close();
  chrome?.kill("SIGKILL");
  server.close();
  if (profile !== "") await rm(profile, { recursive: true, force: true }).catch(() => {});
}
