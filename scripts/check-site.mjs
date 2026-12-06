#!/usr/bin/env node
/**
 * Headless-Chrome check of every published page.
 *
 * `smoke-cockpit.mjs` drives the Cockpit's behaviour under the Pages sub-path;
 * this check covers what a reader gets on all four pages: exactly one `h1`, no
 * horizontal overflow at a desktop and a phone width, no console errors, and
 * every internal link resolving. It serves `site/` itself, the same tree the
 * builder produces, so it needs `pnpm build && pnpm site` first.
 *
 * No npm dependency: it speaks the DevTools protocol directly and uses Node's
 * built-in WebSocket (Node 22 has it; Node 20 needs the flag, so the script
 * re-execs itself with it once).
 *
 *   node scripts/check-site.mjs                                 check the built site/
 *   node scripts/check-site.mjs --url https://example.com/base/  check a deployed site
 */
import { spawn, spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

if (typeof WebSocket === "undefined" && process.env.GIMBAL_SITE_CHECK_REEXEC !== "1") {
  const child = spawnSync(
    process.execPath,
    ["--experimental-websocket", import.meta.filename, ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, GIMBAL_SITE_CHECK_REEXEC: "1" } },
  );
  process.exit(child.status ?? 1);
}
if (typeof WebSocket === "undefined") {
  console.error("site check: this Node has no WebSocket; use Node >= 22 or --experimental-websocket");
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const siteDir = path.join(root, "site");
const args = process.argv.slice(2);
const urlIndex = args.indexOf("--url");
const remote = urlIndex === -1 ? undefined : args[urlIndex + 1];
if (urlIndex !== -1 && remote === undefined) {
  console.error("site check: --url needs a base URL");
  process.exit(1);
}
const PAGES = ["/", "/cli/", "/cockpit/", "/app/"];
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

const MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (remote === undefined) {
  try {
    await access(path.join(siteDir, "index.html"));
  } catch {
    console.error("site check: no built site; run `pnpm build && pnpm site` first");
    process.exit(1);
  }
}

let server;

if (remote === undefined) {
  server = createServer(async (request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    } catch {
      response.writeHead(400, { "content-type": "text/plain" }).end("bad request");
      return;
    }
    const relative = pathname.endsWith("/")
      ? `${pathname.slice(1)}index.html`
      : pathname.slice(1);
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
}

if (server !== undefined) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

const siteBase = (server === undefined
  ? remote
  : `http://127.0.0.1:${server.address().port}`
).replace(/\/$/, "");
const origin = new URL(siteBase).origin;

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

async function freePort() {
  const probe = createServer();
  const port = await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => resolve(probe.address().port));
  });
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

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
  const devtoolsPort = await freePort();
  const profileDir = await mkdtemp(path.join(tmpdir(), "gimbal-site-"));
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
      `--remote-debugging-port=${devtoolsPort}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  child.stderr.on("data", (chunk) => {
    chromeLog = `${chromeLog}${chunk}`.slice(-4000);
  });
  try {
    await waitForDevtools(devtoolsPort, () => child.exitCode === null);
  } catch (error) {
    child.kill("SIGKILL");
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  return { child, profileDir, devtoolsPort };
}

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

  reset() {
    this.exceptions = [];
    this.consoleErrors = [];
  }

  close() {
    this.#socket.close();
  }
}

// Doubling every computed font size approximates the browser's text-only zoom.
const ZOOM = [
  "(() => {",
  "  const nodes = [...document.querySelectorAll('body *')];",
  "  const sizes = nodes.map((node) => parseFloat(getComputedStyle(node).fontSize));",
  "  nodes.forEach((node, index) => { node.style.fontSize = sizes[index] * 2 + 'px'; });",
  "  const offenders = [...document.querySelectorAll('body *')].filter((node) => {",
  "    if (node.closest('pre, table')) return false;",
  "    const rect = node.getBoundingClientRect();",
  "    if (rect.width === 0 || rect.right <= window.innerWidth + 1) return false;",
  "    return getComputedStyle(node).overflowX === 'visible';",
  "  }).map((node) => {",
  "    const rect = node.getBoundingClientRect();",
  "    return node.tagName.toLowerCase() + '.' + (node.className || '-') + ' ' + Math.round(rect.width) + 'px';",
  "  });",
  "  return {",
  "    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,",
  "    offenders: offenders.slice(0, 5),",
  "  };",
  "})()",
].join("\n");

const PROBE = [
  "(() => {",
  "  const labels = new Set(['a', 'button', 'input', 'select', 'textarea']);",
  "  const small = [...document.querySelectorAll('a[href], button, input, select, textarea')]",
  "    .filter((node) => {",
  "      const rect = node.getBoundingClientRect();",
  "      if (rect.width === 0 || rect.height === 0) return false;",
  "      // Off-screen skip links only become targets when focused.",
  "      if (rect.right <= 0 || rect.left >= window.innerWidth) return false;",
  "      // Inline links in a sentence are exempt from the 24px minimum.",
  "      if (node.tagName === 'A' && node.closest('.content p, .content li, .content td, .content th, blockquote, .landing p, .demo p')) return false;",
  "      return rect.width < 24 || rect.height < 24;",
  "    })",
  "    .map((node) => {",
  "      const rect = node.getBoundingClientRect();",
  "      const text = (node.textContent || node.getAttribute('aria-label') || '').trim().slice(0, 30);",
  "      return node.tagName.toLowerCase() + '.' + (node.className || '-') + ' ' + Math.round(rect.width) + 'x' + Math.round(rect.height) + (text ? ' \"' + text + '\"' : '');",
  "    });",
  "  return {",
  "    h1s: [...document.querySelectorAll('h1')].map((node) => node.textContent.replace(/\\s+/g, ' ').trim()),",
  "    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,",
  "    textLength: document.body.innerText.trim().length,",
  "    links: [...document.querySelectorAll('a[href]')].map((node) => node.getAttribute('href')),",
  "    small,",
  "  };",
  "})()",
].join("\n");

async function waitForLoad(devtools) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const state = await devtools.evaluate("document.readyState").catch(() => "loading");
    if (state === "complete") return;
    await delay(100);
  }
  throw new Error("the page never reached readyState complete");
}

let chrome;
let devtools;
let profile = "";
let chromeLog = "";
let failures = 0;
const steps = [];
const links = new Set();

try {
  const chromePath = await findChrome();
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

  const target = await fetch(`http://127.0.0.1:${started.devtoolsPort}/json/new?about:blank`, {
    method: "PUT",
  }).then((response) => response.json());
  devtools = await Devtools.open(target.webSocketDebuggerUrl);
  await devtools.send("Runtime.enable");
  await devtools.send("Page.enable");

  for (const viewport of VIEWPORTS) {
    await devtools.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.width < 600,
    });
    for (const route of PAGES) {
      const label = `${route} at ${viewport.width}px`;
      devtools.reset();
      await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
      await waitForLoad(devtools);
      // Let the Cockpit's module graph mount; the pages are otherwise static.
      await delay(400);
      const info = await devtools.evaluate(PROBE);
      if (viewport.width === VIEWPORTS[0].width) {
        for (const href of info.links) {
          const absolute = new URL(href, `${siteBase}${route}`);
          if (absolute.origin === origin) links.add(absolute.href);
        }
      }
      const problems = [];
      if (info.h1s.length !== 1) problems.push(`${info.h1s.length} h1 elements`);
      else if (info.h1s[0] === "") problems.push("empty h1");
      if (info.overflow > 1) problems.push(`horizontal overflow of ${info.overflow}px`);
      if (info.small.length > 0) {
        problems.push(`targets under 24px: ${info.small.join(", ")}`);
      }
      // Mobile emulation auto-fits the layout viewport at 320px once the text
      // doubles, which makes that measurement report the fit rather than an
      // overflow. 320px is still checked at normal text; doubled text is checked
      // at the two widths where the layout viewport is stable.
      if (viewport.width >= 390) {
        const zoom = await devtools.evaluate(ZOOM);
        if (zoom.overflow > 1) {
          problems.push(
            `horizontal overflow of ${zoom.overflow}px at 200% text` +
              (zoom.offenders.length > 0 ? ` (${zoom.offenders.join(", ")})` : ""),
          );
        }
      }
      if (info.textLength < 200) problems.push(`thin body (${info.textLength} chars)`);
      if (devtools.exceptions.length > 0) {
        problems.push(`exceptions: ${devtools.exceptions.join(" | ").slice(0, 300)}`);
      }
      if (devtools.consoleErrors.length > 0) {
        problems.push(`console errors: ${devtools.consoleErrors.join(" | ").slice(0, 300)}`);
      }
      steps.push({ label, problems, heading: info.h1s[0], zoomed: viewport.width >= 390 });
    }
  }

  for (const step of steps) {
    if (step.problems.length === 0) {
      const zoomNote = step.zoomed ? " at normal or 200% text" : "";
      console.log(`ok - ${step.label}: one h1 ("${step.heading}"), no overflow${zoomNote}`);
    } else {
      failures += 1;
      console.error(`not ok - ${step.label}`);
      for (const problem of step.problems) console.error(`  ${problem}`);
    }
  }

  const broken = [];
  for (const href of links) {
    const response = await fetch(href, { redirect: "follow" });
    await response.arrayBuffer();
    if (!response.ok) broken.push(`${response.status} ${href}`);
  }
  if (broken.length === 0) {
    console.log(`ok - ${links.size} internal links resolve`);
  } else {
    failures += 1;
    console.error("not ok - internal links resolve");
    for (const link of broken) console.error(`  ${link}`);
  }
  console.log(`site check: ${steps.length} page loads, ${failures} failing check(s)`);
} catch (error) {
  failures += 1;
  console.error(`site check: ${error.message}`);
  if (chromeLog !== "") console.error(`Chrome stderr:\n${chromeLog}`);
} finally {
  devtools?.close();
  chrome?.kill("SIGKILL");
  server?.close();
  if (profile === "") {
    process.exitCode = failures > 0 ? 1 : 0;
  } else {
    await rm(profile, { recursive: true, force: true }).catch(() => {});
    process.exitCode = failures > 0 ? 1 : 0;
  }
}
