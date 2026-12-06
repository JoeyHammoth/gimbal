#!/usr/bin/env node
/**
 * Headless-Chrome check of every published page.
 *
 * `smoke-cockpit.mjs` drives the Cockpit's behaviour under the Pages sub-path;
 * this check covers what a reader gets on all four pages: exactly one `h1`, no
 * horizontal overflow at a desktop and a phone width, no console errors, and
 * every internal link resolving. It also tabs through every page (a skip link
 * first, a visible ring on every stop, no trap) and, on the Cockpit, taps a lock
 * and drags a slider by touch, then emulates reduced motion and forced colours.
 * It serves `site/` itself, the same tree the builder produces, so it needs
 * `pnpm build && pnpm site` first.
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

// Every stop the Tab key reaches must show where focus is; a keyboard user has
// no pointer to reveal it. `outline: auto` is Chrome's own ring.
const FOCUS = [
  "(() => {",
  "  const node = document.activeElement;",
  "  if (!(node instanceof HTMLElement) || node === document.body) return { tag: 'body' };",
  "  const style = getComputedStyle(node);",
  "  const rect = node.getBoundingClientRect();",
  "  const width = parseFloat(style.outlineWidth);",
  "  // Any element, not just the usual controls: Chrome also tabs to scrollable\n",
  "  // regions such as a wide code block, and those need a stable identity too.\n",
  "  const all = [...document.querySelectorAll('body *')];",
  "  const index = all.indexOf(node);",
  "  return {",
  "    tag: node.tagName.toLowerCase(),",
  "    cls: typeof node.className === 'string' ? node.className : '',",
  "    text: (node.textContent || node.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 40),",
  "    index,",
  "    ring: (style.outlineStyle !== 'none' && width > 0) || style.boxShadow !== 'none',",
  "    visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden',",
  "  };",
  "})()",
].join("\n");

// The stylesheet opts out of motion; this checks that opt-out actually reaches
// every element, rather than trusting the rule to exist.
const MOTION = [
  "(() => {",
  "  const moving = [...document.querySelectorAll('body *')].filter((node) => {",
  "    const style = getComputedStyle(node);",
  "    const durations = style.transitionDuration.split(',').map((part) => parseFloat(part));",
  "    const animating = style.animationName !== 'none' && parseFloat(style.animationDuration) > 0;",
  "    return durations.some((duration) => duration > 0) || animating;",
  "  }).map((node) => node.tagName.toLowerCase() + '.' + (typeof node.className === 'string' ? node.className : ''));",
  "  return {",
  "    reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,",
  "    count: moving.length,",
  "    moving: moving.slice(0, 5),",
  "  };",
  "})()",
].join("\n");

// Forced colours replace the palette, so nothing may depend on a custom colour
// to stay visible or to carry state. The lock glyphs are content, not styling.
const FORCED = [
  "(() => {",
  "  const name = (node) => node.tagName.toLowerCase() + '.' + (typeof node.className === 'string' ? node.className : '');",
  "  const essential = [...document.querySelectorAll('.lock, .slider, button, .readout, .controls, .prompt, #heatmap')];",
  "  const invisible = essential.filter((node) => {",
  "    const style = getComputedStyle(node);",
  "    const rect = node.getBoundingClientRect();",
  "    return (",
  "      rect.width === 0 || rect.height === 0 || style.visibility === 'hidden' ||",
  "      style.display === 'none' || style.opacity === '0'",
  "    );",
  "  }).map(name);",
  "  const locks = [...document.querySelectorAll('.lock')].map((node) => ({",
  "    text: node.textContent.trim(),",
  "    pressed: node.getAttribute('aria-pressed'),",
  "  }));",
  "  const body = getComputedStyle(document.body);",
  "  return {",
  "    forced: matchMedia('(forced-colors: active)').matches,",
  "    invisible,",
  "    locked: locks.filter((lock) => lock.pressed === 'true' && lock.text !== '').length,",
  "    unlocked: locks.filter((lock) => lock.pressed === 'false' && lock.text !== '').length,",
  "    sameColour: body.color === body.backgroundColor,",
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

async function waitFor(expression, predicate, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await devtools.evaluate(expression).catch(() => undefined);
    if (predicate(last)) return last;
    await delay(100);
  }
  throw new Error(`timed out waiting for ${label} (last value: ${JSON.stringify(last)})`);
}

async function pressTab() {
  for (const type of ["keyDown", "keyUp"]) {
    await devtools.send("Input.dispatchKeyEvent", {
      type,
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    });
  }
}

/** Tab through one page: skip link first, a ring on every stop, no trap. */
async function keyboardReport(route) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
  await waitForLoad(devtools);
  await devtools.send("Page.bringToFront");
  await delay(250);

  const stops = [];
  let stuck = null;
  for (let step = 0; step < 200; step += 1) {
    await pressTab();
    await delay(20);
    const focus = await devtools.evaluate(FOCUS);
    if (focus.tag === "body") break;
    // Coming back to the first stop means the whole page has been traversed.
    if (stops.length > 0 && focus.index === stops[0].index) break;
    if (stops.length > 0 && focus.index === stops[stops.length - 1].index) {
      stuck = focus;
      break;
    }
    stops.push(focus);
  }

  const problems = [];
  if (stops.length === 0) problems.push("Tab reached no control");
  const unringed = stops.filter((stop) => !stop.ring);
  if (unringed.length > 0) {
    problems.push(
      `no focus ring on ${unringed
        .slice(0, 3)
        .map((stop) => `${stop.tag}.${stop.cls || "-"} \"${stop.text}\"`)
        .join(", ")}`,
    );
  }
  const hidden = stops.filter((stop) => !stop.visible);
  if (hidden.length > 0) {
    problems.push(`focused element is not rendered: ${hidden[0].tag}.${hidden[0].cls || "-"}`);
  }
  if (stuck !== null) {
    problems.push(`focus stayed on ${stuck.tag}.${stuck.cls || "-"} \"${stuck.text}\"`);
  }
  if (stops.length > 0 && !/(^|\s)skip(\s|$)/.test(stops[0].cls)) {
    problems.push(`first tab stop is ${stops[0].tag}.${stops[0].cls || "-"}, not the skip link`);
  }
  return { problems, note: `${stops.length} stops, every stop shows a focus ring` };
}

async function tap(x, y) {
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
  });
  await delay(60);
  await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function drag(from, to) {
  const point = (position) => [
    { x: position.x, y: position.y, id: 1, radiusX: 2, radiusY: 2, force: 1 },
  ];
  await devtools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from) });
  await delay(40);
  await devtools.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(to) });
  await delay(120);
  await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** On a touch phone, a tap toggles a lock and a drag moves a slider. */
async function touchReport() {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}/app/` });
  await waitForLoad(devtools);
  await waitFor(
    "document.querySelectorAll('#axes .axis').length",
    (count) => count === 6,
    "the Cockpit axes to render",
  );

  const problems = [];
  const lock = await devtools.evaluate(`(() => {
    const node = document.querySelector('[data-focus="lock:terse"]');
    node.scrollIntoView({ block: 'center' });
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, pressed: node.getAttribute('aria-pressed') };
  })()`);
  await tap(lock.x, lock.y);
  await delay(200);
  const pressed = await devtools.evaluate(
    "document.querySelector('[data-focus=\"lock:terse\"]').getAttribute('aria-pressed')",
  );
  if (lock.pressed === pressed) {
    problems.push(`a tap did not toggle the lock (still aria-pressed=${pressed})`);
  }

  const track = await devtools.evaluate(`(() => {
    const node = document.querySelector('[data-focus="slider:terse"]');
    node.scrollIntoView({ block: 'center' });
    const rect = node.getBoundingClientRect();
    return { left: rect.left, width: rect.width, y: rect.top + rect.height / 2 };
  })()`);
  await drag(
    { x: track.left + track.width / 2, y: track.y },
    { x: track.left + track.width * 0.75, y: track.y },
  );
  await delay(200);
  const steered = await devtools.evaluate(`(() => ({
    value: Number(document.querySelector('[data-focus="slider:terse"]').value),
    result: document.getElementById('result').textContent,
  }))()`);
  if (!(steered.value > 0)) problems.push(`a touch drag left the slider at ${steered.value}`);
  if (!/^terse \d+t$/.test(steered.result)) {
    problems.push(`a touch drag did not compile a terse term (result "${steered.result}")`);
  }

  await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  return { problems, note: "a tap toggles a lock and a drag moves a slider" };
}

/** Reduced motion must actually stop the transitions the stylesheet declares. */
async function motionReport() {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Page.navigate", { url: `${siteBase}/app/` });
  await waitForLoad(devtools);
  await delay(500);
  const normal = await devtools.evaluate(MOTION);
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await delay(150);
  const reduced = await devtools.evaluate(MOTION);
  await devtools.send("Emulation.setEmulatedMedia", { features: [] });

  const problems = [];
  if (!reduced.reduce) problems.push("the browser did not apply prefers-reduced-motion");
  if (reduced.count > 0) {
    problems.push(
      `${reduced.count} element(s) still animate: ${reduced.moving.join(", ")}`,
    );
  }
  return {
    problems,
    note: `${normal.count} animated element(s) normally, none with reduced motion`,
  };
}

/** Forced colours: essential controls stay visible and lock state stays text. */
async function forcedColorsReport() {
  await devtools.send("Page.navigate", { url: `${siteBase}/app/` });
  await waitForLoad(devtools);
  await delay(400);
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "forced-colors", value: "active" }],
  });
  await delay(150);
  const result = await devtools.evaluate(FORCED);
  await devtools.send("Emulation.setEmulatedMedia", { features: [] });

  const problems = [];
  if (!result.forced) problems.push("the browser did not apply forced colors");
  if (result.invisible.length > 0) {
    problems.push(`not visible with forced colors: ${result.invisible.join(", ")}`);
  }
  if (result.locked === 0 || result.unlocked === 0) {
    problems.push("the lock state is not readable as text");
  }
  if (result.sameColour) problems.push("text and background compute to the same colour");
  return {
    problems,
    note: `${result.locked} locked and ${result.unlocked} unlocked axe(s) keep a text state`,
  };
}

async function pass(label, run) {
  try {
    const { problems, note } = await run();
    if (problems.length === 0) {
      console.log(`ok - ${label}: ${note}`);
    } else {
      failures += 1;
      console.error(`not ok - ${label}`);
      for (const problem of problems) console.error(`  ${problem}`);
    }
  } catch (error) {
    failures += 1;
    console.error(`not ok - ${label}\n  ${error.message}`);
  }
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

  for (const route of PAGES) {
    await pass(`${route} keyboard`, () => keyboardReport(route));
  }
  await pass("/app/ touch", touchReport);
  await pass("/app/ reduced motion", motionReport);
  await pass("/app/ forced colors", forcedColorsReport);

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
