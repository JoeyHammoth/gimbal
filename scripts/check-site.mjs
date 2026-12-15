#!/usr/bin/env node
/**
 * Headless-Chrome check of every published page.
 *
 * `smoke-cockpit.mjs` drives the Cockpit's behaviour under the Pages sub-path;
 * this check covers what a reader gets on all five pages: exactly one `h1`, no
 * horizontal overflow at 1280px, 1024px, 390px and 320px, no console errors,
 * and every internal link resolving. It doubles every font size at 1280px,
 * 1024px and 390px, and at 320px with a desktop viewport so the layout stays a
 * phone's width, and requires no horizontal overflow at either text size;
 * every page is also checked at 400% text in a 320px layout, where every docs
 * table must still hand a reader its last cell and every link in a cell through
 * its own scroller.
 * It also tabs through every page (a skip link first, a visible ring on every
 * stop, no trap) and repeats that at 400% text in a 320px layout (every stop on
 * screen, no sideways scroll, and the Cockpit's slider still moves and keeps
 * focus; a link inside a table's own scroller counts once the scroller shows
 * its start, and a planted pair proves that rule accepts and refuses),
 * activates the skip link and
 * requires focus to land inside `#main`, and measures every text colour against
 * its painted background in both light and dark mode on every page, at normal
 * text, again at 400% text in a 320px and a 390px layout, and again with
 * `:hover`, `:focus` and `:focus-visible` forced on every interactive element,
 * with the `filter` a control declares applied to its text first, and in both
 * schemes under `prefers-contrast: more` at 400% text in both narrow widths, and
 * checks the colour the stylesheet gives a visited prose link against the
 * backgrounds that link is painted on, at normal and at 400% text in both
 * narrow widths, and under `prefers-contrast: more` at both sizes (a script is
 * only shown the unvisited colour); the Cockpit
 * must declare both in `color-scheme`, and emulates `prefers-reduced-motion` on
 * every page after planting a transition and an animation on `#main` (both must
 * stop, and no element may keep either). On the Cockpit it taps a lock
 * and drags a slider by touch and requires every word in the inspector readouts
 * to stay whole
 * and inside its box at 1600px, 1280px, 1024px, 390px and 320px at normal and
 * doubled text, requires every code word in a docs table to stay whole at
 * 320px except after a hyphen, screenshots a fitting and a scrolling code
 * block in both schemes and measures their edge pixels (a fitting block must
 * show no shade, a scrolling one must), requires the panel's program block to
 * wrap rather than scroll sideways, reads Chrome's accessibility tree on every
 * page (one main landmark, named navigation landmarks, no control without an
 * accessible name), emulates `forced-colors: active` on every page (essential
 * content stays rendered, docs table cells keep their borders, and the panel's
 * lock state stays readable as text), alone and at 400% text in a 320px layout,
 * checks the targets bar's exact tick gap and that applying it meets the target,
 * loads a response matrix and solves a readout target through it (residual and
 * reachability, not an echoed coefficient), does the same from a
 * `gimbal matrix --json` report and from a picked file, flips an axis (which must not move
 * the budget) and turns the dial (which must
 * name its rotation in the coverage line), and compares the sweep strip's
 * front, saturation and cliff with `gimbal
 * sweep` on the committed synthetic points while the marker follows the
 * largest coefficient, and downloads the exported `.steer.yaml`:
 * once to compare its
 * full program id and pack hash with the demo pack via `gimbal check --pack` and
 * to measure its budget with `--mean-norm`, then again after reset and
 * Orthogonalize against the orthogonalized pack, and that its kappa/collateral
 * note matches `gimbal axes ortho` in both modes. The copy button must put that
 * id on the clipboard, report a rejected write and reset its label. It serves
 * `site/` itself and imports the
 * it needs `pnpm build && pnpm site` first, even with `--url`.
 *
 * No npm dependency: it speaks the DevTools protocol directly and uses Node's
 * built-in WebSocket (Node 22 has it; Node 20 needs the flag, so the script
 * re-execs itself with it once). Only Chromium browsers expose that protocol,
 * so Chrome or Chromium is required and Firefox or Safari cannot run this;
 * `CHROME` or `CHROME_PATH` points at a browser installed elsewhere.
 *
 *   node scripts/check-site.mjs                                 check the built site/
 *   node scripts/check-site.mjs --url https://example.com/base/  check a deployed site
 */
import { spawn, spawnSync } from "node:child_process";
import { access, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";

import {
  VISITED_MIN_DELTA,
  channelDelta,
  parseTone,
  readableRatio,
  resolveVar,
} from "./colour.mjs";
import { FILTER_SOURCE } from "./filter-model.mjs";
import {
  clippedWithoutScroller,
  endReachable,
  focusVisibility,
  insideScroller,
  linkReachable,
} from "./focus-visibility.mjs";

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
const PAGES = ["/", "/tutorials/", "/cli/", "/cockpit/", "/app/"];
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 1024, height: 768 },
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

/**
 * Why a deployed site is not the build under test, or null when it is.
 *
 * Every later pass compares the deployed pages with this checkout's CLI, so a
 * deploy that has not finished would report last build's readouts as page
 * bugs. The stamp `build-site.mjs` writes answers the question once, before
 * anything is measured.
 */
async function deployedBuildProblem() {
  const local = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  if (local.status !== 0) return null; // no git here: nothing to compare against
  const head = local.stdout.trim();
  let stamp;
  try {
    const response = await fetch(`${siteBase}/build.json`);
    if (!response.ok) return `the deployed site has no build.json (HTTP ${response.status})`;
    stamp = await response.json();
  } catch (error) {
    return `could not read the deployed build stamp: ${error.message}`;
  }
  const deployed = typeof stamp?.commit === "string" ? stamp.commit : "";
  if (deployed === "") return "the deployed build.json carries no commit";
  if (deployed === head) return null;
  return (
    `the deployed site was built from ${deployed.slice(0, 12)} but this checkout is ${head.slice(0, 12)}; ` +
    "the pages and the CLI under test would be different builds (wait for the deploy, or " +
    "check the deployed commit)"
  );
}

// Fail fast: a stale deploy makes every comparison below a comparison against
// another program, and four minutes of that buries the one sentence that
// explains it. Local runs check the working tree, so they skip this.
if (remote !== undefined) {
  const stale = await deployedBuildProblem();
  if (stale !== null) {
    console.error(`not ok - deployed build\n  ${stale}`);
    process.exit(1);
  }
}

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
  throw new Error(
    "no Chrome or Chromium found: this check speaks the DevTools protocol, which " +
      "Firefox and Safari do not expose; set CHROME to a Chromium executable",
  );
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
  "    // A pre or table carries its own horizontal scroll; its children are clipped.",
  "    // The container itself is named: a box that grew past the page is the bug.",
  "    const container = node.closest('pre, table');",
  "    if (container !== null && container !== node) return false;",
  "    const rect = node.getBoundingClientRect();",
  "    // Name anything past the right edge, including a scroll container whose",
  "    // box grew past the page: filtering by overflow-x hid those.",
  "    return rect.width > 0 && rect.right > window.innerWidth + 1;",
  "  }).map((node) => {",
  "    const rect = node.getBoundingClientRect();",
  "    return node.tagName.toLowerCase() + '.' + (node.className || '-') + ' ' + Math.round(rect.width) + 'px';",
  "  });",
  "  // A word can spill out of a box that fits, so text is measured too.",
  "  const spills = [];",
  "  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);",
  "  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {",
  "    const parent = node.parentElement;",
  "    if (parent === null || parent.closest('pre, table') !== null) continue;",
  "    for (const match of node.textContent.matchAll(/[^\\s]+/g)) {",
  "      const range = document.createRange();",
  "      range.setStart(node, match.index);",
  "      range.setEnd(node, match.index + match[0].length);",
  "      const past = [...range.getClientRects()].some((rect) => rect.right > window.innerWidth + 1);",
  "      if (past) {",
  "        spills.push(match[0].slice(0, 20) + ' in ' + parent.tagName.toLowerCase() + '.' + (parent.className || '-'));",
  "        break;",
  "      }",
  "    }",
  "  }",
  "  return {",
  "    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,",
  "    measured: nodes.length,",
  "    offenders: offenders.slice(0, 5),",
  "    spills: spills.slice(0, 4),",
  "  };",
  "})()",
].join("\n");

// Text-only zoom with each element's authored size kept: enlarged text counts
// as "large" for WCAG, which would relax its ratio to 3:1, so the contrast
// check has to know the size the page was written at.
const CONTRAST_ZOOM = [
  "(() => {",
  "  const nodes = [...document.querySelectorAll('body *')];",
  "  const sizes = nodes.map((node) => parseFloat(getComputedStyle(node).fontSize));",
  "  nodes.forEach((node, index) => {",
  "    node.dataset.contrastSize = node.dataset.contrastSize ?? String(sizes[index]);",
  "    node.style.fontSize = sizes[index] * 2 + 'px';",
  "  });",
  "})()",
].join("\n");

// The inspector's three readouts are three columns on wide screens and one on a
// phone. At 320px with doubled text, three columns leave so little room that
// "CLOSEST PAIR" and "expressible" break inside a word ("CLOS EST", "expr
// essi ble"), which a reader has to reassemble. Boxes and text stay exactly
// where they were, so overflow cannot see this: each word is measured with a
// Range, and more than one line box means the word was split.
const READOUTS = [
  "(() => {",
  "  const nodes = [...document.querySelectorAll('body *')];",
  "  // The caller measures at normal size first, then doubles on the same page.",
  "  const zoom = window.__readoutZoom === 1 ? 1 : 2;",
  "  const sizes = nodes.map((node) => parseFloat(getComputedStyle(node).fontSize));",
  "  if (zoom === 2) nodes.forEach((node, index) => { node.style.fontSize = sizes[index] * 2 + 'px'; });",
  "  const boxes = [...document.querySelectorAll('.readout')];",
  "  const escapes = [];",
  "  const splits = [];",
  "  for (const readout of boxes) {",
  "    const box = readout.getBoundingClientRect();",
  "    if (box.width === 0) continue;",
  "    const style = getComputedStyle(readout);",
  "    const left = box.left + parseFloat(style.paddingLeft) - 1;",
  "    const right = box.right - parseFloat(style.paddingRight) + 1;",
  "    const name = (readout.querySelector('.label').textContent || '').trim();",
  "    for (const child of [readout.querySelector('.label'), readout.querySelector('code')]) {",
  "      if (child === null) continue;",
  "      const rect = child.getBoundingClientRect();",
  "      if (rect.width > 2 && (rect.left < left || rect.right > right)) {",
  "        const text = (child.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24);",
  "        escapes.push(text + ' (' + Math.round(rect.width) + 'px in ' + Math.round(box.width) + 'px)');",
  "      }",
  "      const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);",
  "      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {",
  "        for (const match of node.textContent.matchAll(/[^\\s]+/g)) {",
  "          if (match[0].length < 2) continue;",
  "          const range = document.createRange();",
  "          range.setStart(node, match.index);",
  "          range.setEnd(node, match.index + match[0].length);",
  "          const lines = range.getClientRects().length;",
  "          if (lines > 1) splits.push(match[0] + ' in \"' + name + '\" over ' + lines + ' lines');",
  "        }",
  "      }",
  "    }",
  "  }",
  "  return { count: boxes.length, width: window.innerWidth, escapes: escapes.slice(0, 5), splits: splits.slice(0, 6) };",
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
  "    left: Math.round(rect.left),",
  "    right: Math.round(rect.right),",
  "    viewport: window.innerWidth,",
  "    scroller: (() => {",
  "      // A table scrolls on its own (`display: block; overflow-x: auto`), and",
  "      // focusing a link inside it moves that scroller rather than the page.",
  "      for (let box = node.parentElement; box !== null; box = box.parentElement) {",
  "        const boxStyle = getComputedStyle(box);",
  "        if (boxStyle.overflowX !== 'auto' && boxStyle.overflowX !== 'scroll') continue;",
  "        if (box.scrollWidth <= box.clientWidth) return null;",
  "        const area = box.getBoundingClientRect();",
  "        return {",
  "          left: Math.round(area.left),",
  "          right: Math.round(area.right),",
  "          viewport: window.innerWidth,",
  "          scrollable: true,",
  "        };",
  "      }",
  "      return null;",
  "    })(),",
  "    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,",
  "  };",
  "})()",
].join("\n");

// The policy is only as good as its answers on the live page, and a docs page
// may have no link that a scroller alone reveals. Plant them: a link 880px into
// a 200px scroller must count as visible once the scroller has been scrolled to
// it, the same link with the scroller removed must not, and a link wider than
// that 200px box must stay visible when the scroll has moved past its start.
const FOCUS_SCROLLER_PROBE = [
  "(() => {",
  "  const host = document.getElementById('main') || document.body;",
  "  const box = document.createElement('div');",
  "  box.style.cssText = 'position:relative;width:200px;max-width:100%;overflow-x:auto;';",
  "  const spacer = document.createElement('div');",
  "  spacer.style.cssText = 'width:900px;height:24px;';",
  "  const link = document.createElement('a');",
  "  link.href = '#main';",
  "  link.textContent = 'focus probe';",
  "  link.style.cssText = 'position:absolute;left:880px;top:0;display:inline-block;';",
  "  spacer.append(link);",
  "  box.append(spacer);",
  "  host.append(box);",
  "  link.focus();",
  "  const focused = document.activeElement === link;",
  "  const area = box.getBoundingClientRect();",
  "  const rect = link.getBoundingClientRect();",
  "  const probe = {",
  "    left: Math.round(rect.left),",
  "    right: Math.round(rect.right),",
  "    viewport: window.innerWidth,",
  "    scroller: {",
  "      left: Math.round(area.left),",
  "      right: Math.round(area.right),",
  "      viewport: window.innerWidth,",
  "      scrollable: true,",
  "    },",
  "  };",
  "  box.style.overflowX = 'visible';",
  "  const wide = link.getBoundingClientRect();",
  "  const parked = {",
  "    left: Math.round(wide.left),",
  "    right: Math.round(wide.right),",
  "    viewport: window.innerWidth,",
  "    scroller: null,",
  "  };",
  "  // A link wider than the 200px box, with the scroll moved past its start:",
  "  // the case a table at 400% text produced in CI.",
  "  box.style.overflowX = 'auto';",
  "  link.style.left = '0px';",
  "  link.style.width = '480px';",
  "  link.style.whiteSpace = 'nowrap';",
  "  box.scrollLeft = 120;",
  "  const clippedRect = link.getBoundingClientRect();",
  "  const clipped = {",
  "    left: Math.round(clippedRect.left),",
  "    right: Math.round(clippedRect.right),",
  "    viewport: window.innerWidth,",
  "    scroller: {",
  "      left: Math.round(area.left),",
  "      right: Math.round(area.right),",
  "      viewport: window.innerWidth,",
  "      scrollable: true,",
  "    },",
  "  };",
  "  box.remove();",
  "  return { probe, parked, clipped, focused };",
  "})()",
].join("\n");

// Each docs table scrolls on its own. Moving every one to its end must bring
// the last cell's right edge inside, and every link in a cell must be readable
// end to end, or a narrow reader has content the scroller cannot hand them.
const TABLE_REACH = [
  "(() => {",
  "  const rectOf = (node) => {",
  "    const rect = node.getBoundingClientRect();",
  "    return { left: Math.round(rect.left), right: Math.round(rect.right) };",
  "  };",
  "  return [...document.querySelectorAll('.content table')].map((table) => {",
  "    const area = table.getBoundingClientRect();",
  "    const box = { left: Math.round(area.left), right: Math.round(area.right) };",
  "    const max = Math.round(table.scrollWidth - table.clientWidth);",
  "    const cells = [...table.querySelectorAll('th, td')];",
  "    const last = cells.length === 0 ? null : cells[cells.length - 1];",
  "    table.scrollLeft = 0;",
  "    const lastAtStart = last === null ? null : rectOf(last);",
  "    table.scrollLeft = max;",
  "    const lastAtEnd = last === null ? null : rectOf(last);",
  "    const links = [...table.querySelectorAll('a[href]')].map((link) => {",
  "      link.scrollIntoView({ block: 'nearest', inline: 'start' });",
  "      const start = rectOf(link);",
  "      link.scrollIntoView({ block: 'nearest', inline: 'end' });",
  "      const end = rectOf(link);",
  "      return { text: (link.textContent || '').trim().slice(0, 30), start, end };",
  "    });",
  "    // A cell can cut its own text off; the table's scroller cannot undo that.",
  "    const clips = cells.map((cell) => ({",
  "      text: (cell.textContent || '').trim().slice(0, 30),",
  "      scrollWidth: cell.scrollWidth,",
  "      clientWidth: cell.clientWidth,",
  "      overflowX: getComputedStyle(cell).overflowX,",
  "    })).filter((cell) => cell.scrollWidth - cell.clientWidth > 1);",
  "    table.scrollLeft = 0;",
  "    return { box, max, cells: cells.length, lastAtStart, lastAtEnd, links, clips };",
  "  });",
  "})()",
].join("\n");

// The stylesheet opts out of motion; this checks that opt-out actually reaches
// every element, rather than trusting the rule to exist. A page with no motion
// of its own would pass that without the opt-out doing anything, so a
// transition and an animation are planted on `#main` first: the normal run must
// see them, and the reduced run must not.
const MOTION = [
  "(() => {",
  "  if (document.getElementById('motion-probe') === null) {",
  "    const style = document.createElement('style');",
  "    style.id = 'motion-probe';",
  "    style.textContent = '.motion-probe { transition: opacity 120ms linear;' +",
  "      ' animation: motion-probe 120ms linear infinite; }' +",
  "      '@keyframes motion-probe { from { opacity: 0.995 } to { opacity: 1 } }';",
  "    document.head.append(style);",
  "    const target = document.getElementById('main');",
  "    if (target !== null) target.classList.add('motion-probe');",
  "  }",
  "  const moving = [...document.querySelectorAll('body *')].filter((node) => {",
  "    const style = getComputedStyle(node);",
  "    const durations = style.transitionDuration.split(',').map((part) => parseFloat(part));",
  "    const animating = style.animationName !== 'none' && parseFloat(style.animationDuration) > 0;",
  "    return durations.some((duration) => duration > 0) || animating;",
  "  }).map((node) => node.tagName.toLowerCase() + '.' + (typeof node.className === 'string' ? node.className : ''));",
  "  return {",
  "    reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,",
  "    count: moving.length,",
  "    planted: moving.filter((name) => name.includes('motion-probe')).length,",
  "    moving: moving.slice(0, 8),",
  "  };",
  "})()",
].join("\n");

// Forced colours replace the palette, so nothing may depend on a custom colour
// to stay visible or to carry state. The lock glyphs are content, not styling.
const FORCED = [
  "(() => {",
  "  const name = (node) => node.tagName.toLowerCase() + '.' + (typeof node.className === 'string' ? node.className : '');",
  "  const essential = [...document.querySelectorAll(",
  "    '.lock, .slider, button, .readout, .controls, .prompt, #heatmap, ' +",
  "    '.masthead, .sidebar, #main, .content h1, .content pre, .content table, .content a[href], .skip',",
  "  )];",
  "  const invisible = essential.filter((node) => {",
  "    const style = getComputedStyle(node);",
  "    const rect = node.getBoundingClientRect();",
  "    return (",
  "      rect.width === 0 || rect.height === 0 || style.visibility === 'hidden' ||",
  "      style.display === 'none' || style.opacity === '0'",
  "    );",
  "  }).map(name);",
  "  const cells = [...document.querySelectorAll('.content th, .content td')];",
  "  const borderless = cells.filter((node) => {",
  "    const style = getComputedStyle(node);",
  "    return parseFloat(style.borderTopWidth) === 0 || style.borderTopStyle === 'none';",
  "  }).length;",
  "  const locks = [...document.querySelectorAll('.lock')].map((node) => ({",
  "    text: node.textContent.trim(),",
  "    pressed: node.getAttribute('aria-pressed'),",
  "  }));",
  "  const body = getComputedStyle(document.body);",
  "  return {",
  "    forced: matchMedia('(forced-colors: active)').matches,",
  "    invisible,",
  "    cells: cells.length,",
  "    borderless,",
  "    locked: locks.filter((lock) => lock.pressed === 'true' && lock.text !== '').length,",
  "    unlocked: locks.filter((lock) => lock.pressed === 'false' && lock.text !== '').length,",
  "    sameColour: body.color === body.backgroundColor,",
  "    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,",
  "  };",
  "})()",
].join("\n");

// Dark mode swaps the palette, so every text colour has to be measured against
// the background actually behind it, not against the token list by eye.
const CONTRAST = `(() => {
  const parse = (value) => {
    const match = /^rgba?\\(([^)]+)\\)$/.exec(value);
    if (match === null) return null;
    const parts = match[1].split(/[, /]+/).filter((part) => part !== '').map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  });
  const luminance = (colour) => {
    const channel = (value) => {
      const ratio = value / 255;
      return ratio <= 0.04045 ? ratio / 12.92 : Math.pow((ratio + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
  };
  const ratioOf = (one, other) => {
    const a = luminance(one);
    const b = luminance(other);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  // The filter model (parser and arithmetic) lives in a module the Node tests
  // exercise; the same source is embedded here, so the model measuring the page
  // is the one under test rather than a hand-written copy.
  ${FILTER_SOURCE}
  // An ancestor's filter paints after its descendant's, so walk up and prepend.
  const chainOf = (node) => {
    const chain = [];
    for (let current = node; current !== null; current = current.parentElement) {
      const own = filtersOf(getComputedStyle(current).filter);
      if (own === null) return null;
      chain.unshift.apply(chain, own);
    }
    return chain;
  };
  const nameOf = (node) =>
    node.tagName.toLowerCase() + '.' + (typeof node.className === 'string' ? node.className : '');
  // Walk up to the first opaque paint, then composite back down, so a partly
  // transparent ancestor contributes its real colour rather than being skipped.
  // A gradient or shadow is not a single colour: every colour it declares is a
  // candidate background for this text, and the worst of them has to pass. A
  // picture is a different problem, so it is still reported rather than guessed.
  const backgroundOf = (node, ownChain) => {
    const layers = [];
    const declared = [];
    for (let current = node; current !== null; current = current.parentElement) {
      const style = getComputedStyle(current);
      if (style.backgroundImage.includes('url(')) return null;
      if (style.backgroundImage !== 'none') {
        for (const match of style.backgroundImage.matchAll(/rgba?\\([^)]*\\)/g)) {
          let colour = parse(match[0]);
          if (colour === null) continue;
          if (current === node && ownChain.length > 0) colour = filtered(colour, ownChain);
          declared.push(colour);
        }
      }
      let colour = parse(style.backgroundColor);
      if (colour === null || colour.a === 0) continue;
      // The element's own background is painted inside its own filter; an
      // ancestor's background is outside every descendant filter.
      if (current === node && ownChain.length > 0) colour = filtered(colour, ownChain);
      layers.push(colour);
      if (colour.a >= 1) break;
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (let index = layers.length - 1; index >= 0; index -= 1) base = blend(layers[index], base);
    return [base].concat(declared.map((colour) => (colour.a >= 1 ? colour : blend(colour, base))));
  };
  const seen = new Set();
  const failures = [];
  const dimmedFailures = [];
  const signature = [];
  const unmodelled = [];
  // Every text element the page shows is either measured or skipped for a
  // counted reason. Without the count, a probe that quietly skipped a category
  // would report a smaller number and still pass.
  const skipped = { skipLink: 0, invisible: 0, emptyBox: 0, unmodelled: 0, unreadable: 0 };
  let considered = 0;
  let samples = 0;
  let worst = 99;
  let dimmed = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode.parentElement;
    if (node === null || node === document.body || seen.has(node)) continue;
    if (walker.currentNode.textContent.trim() === '') continue;
    seen.add(node);
    considered += 1;
    if (node.closest('.skip') !== null) {
      skipped.skipLink += 1;
      continue;
    }
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
      skipped.invisible += 1;
      continue;
    }
    const rect = node.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      skipped.emptyBox += 1;
      continue;
    }
    const own = filtersOf(style.filter);
    const chain = own === null ? null : chainOf(node);
    if (own === null || chain === null) {
      unmodelled.push(nameOf(node));
      skipped.unmodelled += 1;
      continue;
    }
    const backgrounds = backgroundOf(node, own);
    const foreground = parse(style.color);
    if (backgrounds === null || foreground === null || foreground.a === 0) {
      skipped.unreadable += 1;
      continue;
    }
    const painted = chain.length === 0 ? foreground : filtered(foreground, chain);
    signature.push(
      style.color + '|' + Math.round(backgrounds[0].r) + ',' + Math.round(backgrounds[0].g) +
      ',' + Math.round(backgrounds[0].b),
    );
    if (chain.length > 0) dimmed += 1;
    // Enlarged text is "large" for WCAG, which relaxes the ratio to 3:1; judge
    // the colour by the size it was authored at, so zoom cannot turn a failure
    // into a pass.
    const size = node.dataset.contrastSize === undefined
      ? parseFloat(style.fontSize)
      : Number(node.dataset.contrastSize);
    const weight = Number(style.fontWeight);
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const required = large ? 3 : 4.5;
    let ratio = 99;
    for (const background of backgrounds) {
      const text = painted.a < 1 ? blend(painted, background) : painted;
      ratio = Math.min(ratio, ratioOf(text, background));
    }
    samples += 1;
    worst = Math.min(worst, ratio);
    if (ratio + 0.005 < required) {
      const failure = {
        ratio: Math.round(ratio * 100) / 100,
        required,
        size: Math.round(size),
        label: nameOf(node),
        text: walker.currentNode.textContent.replace(/\\s+/g, ' ').trim().slice(0, 30),
      };
      failures.push(failure);
      if (chain.length > 0) dimmedFailures.push(failure);
    }
  }
  // Canvas paints with the same filter functions, so it can say whether the
  // model above is right. Without that, a matrix with a wrong coefficient would
  // silently measure a colour the browser never paints. One swatch per
  // function, the model's numbers against what the browser drew.
  const oracle = [];
  const swatch = document.createElement('canvas');
  swatch.width = 1;
  swatch.height = 1;
  const context = swatch.getContext('2d', { willReadFrequently: true });
  const probe = { r: 40, g: 120, b: 90, a: 1 };
  // Every function the model accepts, in a unit that has to be parsed, and one
  // chain that has to compose. The expression is parsed by filtersOf, so a
  // parser that reads a turn as a degree fails here too.
  const cases = [
    'grayscale(1)',
    'saturate(0)',
    'saturate(1.8)',
    'sepia(1)',
    'sepia(0.5)',
    'contrast(0.4)',
    'contrast(1.6)',
    'brightness(0.5)',
    'opacity(0.5)',
    'hue-rotate(90deg)',
    'hue-rotate(0.5turn)',
    'invert(1)',
    'invert(0.6)',
    'sepia(0.4) hue-rotate(120deg) invert(0.3)',
  ];
  if (context !== null) {
    for (const expression of cases) {
      context.filter = 'none';
      context.clearRect(0, 0, 1, 1);
      context.filter = expression;
      context.fillStyle = 'rgb(40, 120, 90)';
      context.fillRect(0, 0, 1, 1);
      const pixel = context.getImageData(0, 0, 1, 1).data;
      const chain = filtersOf(expression);
      const painted = chain === null ? null : filtered(probe, chain);
      oracle.push({
        expression,
        model:
          painted === null
            ? null
            : [painted.r, painted.g, painted.b, painted.a * 255].map(Math.round),
        browser: [pixel[0], pixel[1], pixel[2], pixel[3]],
      });
    }
    context.filter = 'none';
  }
  failures.sort((one, other) => one.ratio - other.ratio);
  return {
    oracle,
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    prefers: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    scheme: getComputedStyle(document.documentElement).colorScheme,
    contrastMore: matchMedia('(prefers-contrast: more)').matches,
    considered,
    skipped,
    samples,
    worst: Math.round(worst * 100) / 100,
    dimmed,
    dimmedFailures: dimmedFailures.slice(0, 5),
    unmodelled: unmodelled.slice(0, 3),
    signature: signature.join(';'),
    failures: failures.slice(0, 5),
  };
})()`;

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
  "  // Rendered Markdown must not leave backticks in visible prose; code blocks",
  "  // and inline code are markup, so they are exempt.",
  "  const strayMarkdown = [...document.querySelectorAll('body *')]",
  "    .filter((node) => !node.closest('pre, code'))",
  "    .filter((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.includes('`')))",
  "    .map((node) => node.tagName.toLowerCase() + '.' + (node.className || '-'));",
  "  // A file name in a docs table must not break between characters; the table",
  "  // scrolls as a whole, so the column can widen instead. A break after a",
  "  // hyphen is ordinary line breaking, so only the hyphen-separated pieces are",
  "  // measured.",
  "  const splitTableCode = [];",
  "  for (const code of document.querySelectorAll('table code')) {",
  "    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);",
  "    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {",
  "      for (const match of node.textContent.matchAll(/[^\\s]+/g)) {",
  "        let offset = 0;",
  "        for (const piece of match[0].split('-')) {",
  "          const start = match.index + offset;",
  "          offset += piece.length + 1;",
  "          if (piece.length < 2) continue;",
  "          const range = document.createRange();",
  "          range.setStart(node, start);",
  "          range.setEnd(node, start + piece.length);",
  "          if (range.getClientRects().length > 1) splitTableCode.push(piece);",
  "        }",
  "      }",
  "    }",
  "  }",
  "  return {",
  "    h1s: [...document.querySelectorAll('h1')].map((node) => node.textContent.replace(/\\s+/g, ' ').trim()),",
  "    strayMarkdown: strayMarkdown.slice(0, 5),",
  "    splitTableCode: splitTableCode.slice(0, 5),",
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

async function pressEnter() {
  await devtools.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    text: "\r",
    unmodifiedText: "\r",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
  await devtools.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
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

async function pressArrowRight() {
  for (const type of ["keyDown", "keyUp"]) {
    await devtools.send("Input.dispatchKeyEvent", {
      type,
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
      nativeVirtualKeyCode: 39,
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

/**
 * Keyboard only, at 400% text in a 320px layout. Every tab stop must stay on
 * screen and show its ring, tabbing must never introduce a sideways scroll,
 * and a slider must still move with the arrow keys: the rail is rebuilt on
 * every change, so focus has to survive the rebuild for a second press. A stop
 * inside a table's own scroller counts as on screen once that scroller shows
 * its start; `focusVisibility` holds that rule and `FOCUS_SCROLLER_PROBE`
 * checks both halves of it here.
 */
async function keyboardAtZoomReport(route) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 568,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
  await waitForLoad(devtools);
  await devtools.send("Page.bringToFront");
  if (route === "/app/") {
    await waitFor("document.querySelectorAll('#axes .axis').length", (count) => count === 6);
  }
  for (let step = 0; step < 2; step += 1) {
    await devtools.evaluate(ZOOM);
    await delay(150);
  }

  const stops = [];
  let stuck = null;
  for (let step = 0; step < 200; step += 1) {
    await pressTab();
    await delay(25);
    const focus = await devtools.evaluate(FOCUS);
    if (focus.tag === "body") break;
    if (stops.length > 0 && focus.index === stops[0].index) break;
    if (stops.length > 0 && focus.index === stops[stops.length - 1].index) {
      stuck = focus;
      break;
    }
    stops.push(focus);
  }

  const problems = [];
  if (stops.length === 0) problems.push("Tab reached no control at 400% text");
  // A table is its own horizontal scroller, so a link near its right edge can
  // sit past the viewport while the page is fine; `focusVisibility` accepts
  // that only once the scroller shows the link's start.
  const verdicts = stops.map((stop) => ({ stop, verdict: focusVisibility(stop) }));
  const offscreen = verdicts.filter(({ verdict }) => !verdict.visible);
  if (offscreen.length > 0) {
    problems.push(
      `focus lands off screen at 400% text: ${offscreen
        .slice(0, 3)
        .map(
          ({ stop, verdict }) =>
            `${stop.tag}.${stop.cls || "-"} ` +
            `(${verdict.reason}; ${stop.left}..${stop.right} of ${stop.viewport})`,
        )
        .join(", ")}`,
    );
  }
  const unringed = stops.filter((stop) => !stop.ring);
  if (unringed.length > 0) {
    problems.push(
      `no focus ring at 400% text on ${unringed
        .slice(0, 3)
        .map((stop) => `${stop.tag}.${stop.cls || "-"}`)
        .join(", ")}`,
    );
  }
  const sideways = stops.filter((stop) => stop.overflow > 1);
  if (sideways.length > 0) {
    problems.push(
      `the page scrolls sideways by ${sideways[0].overflow}px while tabbing at 400% text`,
    );
  }
  if (stuck !== null) {
    problems.push(`focus stayed on ${stuck.tag}.${stuck.cls || "-"} \"${stuck.text}\"`);
  }

  // Neither answer may go unexercised: a docs page can have no link that only
  // a scroller reveals, and then the exception would be dead code. The planted
  // pair proves both halves on this page.
  const probe = await devtools.evaluate(FOCUS_SCROLLER_PROBE);
  const scrolledIn = focusVisibility(probe.probe);
  const parked = focusVisibility(probe.parked);
  if (probe.focused !== true) problems.push("the planted focus probe did not take focus");
  if (!scrolledIn.visible) {
    problems.push(
      `a link inside a scroller is not accepted once the scroller shows its start ` +
        `(${scrolledIn.reason}; ${probe.probe.left}..${probe.probe.right} of ${probe.probe.viewport})`,
    );
  }
  if (parked.visible) {
    problems.push(`a link parked off screen with no scroller counts as visible (${parked.reason})`);
  }
  const clipped = focusVisibility(probe.clipped);
  if (!clipped.visible || clipped.reason !== "wider than its scroller") {
    problems.push(
      `a link wider than its scroller is rejected when the scroll passed its start ` +
        `(${clipped.reason}; ${probe.clipped.left}..${probe.clipped.right} of ` +
        `${probe.clipped.scroller.left}..${probe.clipped.scroller.right})`,
    );
  }
  const revealed = verdicts.filter(({ verdict }) => verdict.reason === "clipped by its scroller");

  const start =
    route === "/app/"
      ? await devtools.evaluate(`(() => {
    const slider = document.querySelector('[data-focus="slider:terse"]');
    if (slider === null) return null;
    slider.focus();
    slider.scrollIntoView({ block: 'center', inline: 'nearest' });
    return Number(slider.value);
  })()`)
      : null;
  if (route !== "/app/") {
    // The docs pages have no slider: the walk above is the whole check.
  } else if (start === null) {
    problems.push("no terse slider to adjust with the keyboard");
  } else {
    await pressArrowRight();
    await delay(200);
    const once = await devtools.evaluate(`(() => ({
      value: Number(document.querySelector('[data-focus="slider:terse"]').value),
      focused: document.activeElement?.dataset?.focus ?? '',
    }))()`);
    await pressArrowRight();
    await delay(200);
    const twice = await devtools.evaluate(`(() => ({
      value: Number(document.querySelector('[data-focus="slider:terse"]').value),
      focused: document.activeElement?.dataset?.focus ?? '',
    }))()`);
    if (!(once.value > start)) {
      problems.push(`ArrowRight left the slider at ${once.value} (was ${start})`);
    }
    if (once.focused !== "slider:terse") {
      problems.push(`the rebuilt rail moved focus to ${once.focused || "nothing"}`);
    }
    if (!(twice.value > once.value)) {
      problems.push(`a second ArrowRight did not move the slider (${once.value} then ${twice.value})`);
    }
  }

  return {
    problems,
    note:
      `${stops.length} stop(s) on screen with a ring` +
      (revealed.length > 0
        ? `, ${revealed.length} revealed by a table's own scroller`
        : "; planted links prove the scroller rule both ways, and that a link wider than its scroller stays visible") +
      (route === "/app/" ? "; ArrowRight moves the terse slider and keeps focus" : ""),
  };
}

/** The skip link must move focus into `#main`, not merely change the hash. */
async function skipReport(route) {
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

  await pressTab();
  await delay(60);
  const first = await devtools.evaluate(FOCUS);
  if (!/(^|\s)skip(\s|$)/.test(first.cls)) {
    return {
      problems: [`the first tab stop is ${first.tag}.${first.cls || "-"}, not the skip link`],
      note: "",
    };
  }

  await pressEnter();
  await delay(300);
  const landed = await devtools.evaluate(`(() => {
    const main = document.getElementById('main');
    const active = document.activeElement;
    return {
      hash: location.hash,
      mainExists: main !== null,
      tag: active === null ? '' : active.tagName.toLowerCase(),
      cls: active !== null && typeof active.className === 'string' ? active.className : '',
      inMain: main !== null && active !== null && main.contains(active) && active !== document.body,
    };
  })()`);

  const problems = [];
  if (!landed.mainExists) problems.push("the page has no #main target");
  if (landed.hash !== "#main") {
    problems.push(`activating the skip link left location.hash at \"${landed.hash}\"`);
  }
  let inMain = landed.inMain;
  let reached = `${landed.tag}.${landed.cls || "-"}`;
  if (!inMain) {
    // Chrome leaves activeElement on the body after a fragment jump to a
    // non-focusable element; the next Tab must then start inside #main.
    await pressTab();
    await delay(60);
    const after = await devtools.evaluate(`(() => {
      const main = document.getElementById('main');
      const active = document.activeElement;
      return {
        tag: active === null ? '' : active.tagName.toLowerCase(),
        cls: active !== null && typeof active.className === 'string' ? active.className : '',
        inMain: main !== null && active !== null && main.contains(active),
      };
    })()`);
    inMain = after.inMain;
    reached = `${after.tag}.${after.cls || "-"}`;
  }
  if (!inMain) {
    problems.push(`focus stayed outside #main (${reached}) after activating the skip link`);
  }
  return {
    problems,
    note: `Enter on the skip link moves focus into #main (${reached})`,
  };
}

/**
 * One scheme: every visible text colour meets WCAG AA on its painted background.
 * `factor: 4` repeats that at 400% text in a narrow layout, where the rules that
 * only apply below a breakpoint can paint a different background behind the same
 * tokens; `width` picks that layout, because 320px and 390px stack differently.
 */
async function contrastReport(
  route,
  { scheme = "dark", requireScheme = false, factor = 1, width = 320 } = {},
) {
  const viewport =
    factor > 1
      ? { width, height: width === 390 ? 844 : 568 }
      : { width: 1280, height: 900 };
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  try {
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
    await waitForLoad(devtools);
    await delay(300);
    for (let step = 0; step < factor / 2; step += 1) {
      await devtools.evaluate(CONTRAST_ZOOM);
      await delay(150);
    }
    const result = await devtools.evaluate(CONTRAST);

    const problems = [];
    if (result.prefers !== scheme) {
      problems.push(`the browser did not apply prefers-color-scheme: ${scheme}`);
    }
    // A page with no text would otherwise pass every ratio by measuring none.
    if (result.samples === 0) {
      problems.push(`no text colour on ${route} was measured, so no ratio is known`);
    }
    // Every text element is measured or skipped for a counted reason; if the
    // two lists do not cover the page, the pass measured less than it reports.
    const accounted = Object.values(result.skipped).reduce((sum, count) => sum + count, 0);
    if (result.samples + accounted !== result.considered) {
      problems.push(
        `${route}: ${result.samples} measured and ${accounted} skipped do not add up to the ` +
          `${result.considered} text element(s) the page shows`,
      );
    }
    // Only a text element nobody could see may go unmeasured: the skip link
    // parked off screen, a hidden one, a zero-size one. A readable element the
    // probe gave up on is the gap this check exists to close.
    if (result.skipped.unreadable > 0 || result.skipped.unmodelled > 0) {
      problems.push(
        `${route}: ${result.skipped.unreadable + result.skipped.unmodelled} visible text element(s) ` +
          `left unmeasured (${result.skipped.unreadable} over a background it cannot compute, ` +
          `${result.skipped.unmodelled} under a filter the model cannot read)`,
      );
    }
    if (requireScheme && !result.scheme.includes(scheme)) {
      problems.push(`the page does not declare a ${scheme} color-scheme (got "${result.scheme}")`);
    }
    for (const failure of result.failures) {
      problems.push(
        `${failure.ratio}:1 (needs ${failure.required}:1, ${failure.size}px) ` +
          `${failure.label} \"${failure.text}\"`,
      );
    }
    return {
      problems,
      note:
        `${result.samples} of ${result.considered} text colours checked in ${scheme} mode` +
        `${factor > 1 ? ` at ${factor * 100}% text in a ${viewport.width}px layout` : ""}` +
        `, worst ${result.worst}:1`,
    };
  } finally {
    await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  }
}

// The same nodes in the same order, as the colours that painting them would use.
// Comparing this before and after the forced states keeps the check from passing
// on a page where nothing changes under the pointer.
const HOVER_COLOURS = `(() => {
  const nodes = [...document.querySelectorAll(
    'a[href], button, input, select, textarea, [tabindex]',
  )];
  return nodes.map((node) => {
    const style = getComputedStyle(node);
    return style.color + ' on ' + style.backgroundColor;
  });
})()`;

// `:visited` is a privacy boundary: a script is shown the unvisited colour for a
// visited link, and cannot learn which links were visited. What is readable is
// the rule the theme declares, so collect each `:visited` colour and the
// backgrounds of the elements that rule (without the pseudo-class) matches.
const VISITED = `(() => {
  const collect = (selector) => {
    const backgrounds = [];
    const nodes = document.querySelectorAll(selector);
    for (const node of nodes) {
      for (let current = node; current !== null; current = current.parentElement) {
        const colour = getComputedStyle(current).backgroundColor;
        if (colour !== 'rgba(0, 0, 0, 0)') {
          if (backgrounds.indexOf(colour) === -1) backgrounds.push(colour);
          break;
        }
      }
    }
    return { count: nodes.length, backgrounds };
  };
  const rules = [];
  const walk = (list) => {
    for (const rule of list) {
      // Chrome gives a style rule its own (empty) cssRules for nesting, so
      // recursion is decided by selectorText, not by the presence of cssRules.
      if (rule.selectorText === undefined) {
        if (rule.cssRules !== undefined) walk(rule.cssRules);
        continue;
      }
      if (rule.selectorText.indexOf(':visited') === -1) continue;
      const targets = rule.selectorText.split(',').map((part) => {
        const selector = part.replace(/:visited/g, '').trim();
        let found = { count: 0, backgrounds: [] };
        try {
          found = collect(selector);
        } catch (error) {
          // A pseudo-element or an unsupported selector matches nothing here.
        }
        return { selector, count: found.count, backgrounds: found.backgrounds };
      });
      rules.push({
        selector: rule.selectorText,
        colour: rule.style.getPropertyValue('color'),
        targets,
      });
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules);
    } catch (error) {
      // A cross-origin sheet hides its rules; the theme's sheet is same-origin.
    }
  }
  const root = getComputedStyle(document.documentElement);
  const tokens = {};
  for (const rule of rules) {
    for (const match of rule.colour.matchAll(/var\\(\\s*(--[\\w-]+)/g)) {
      tokens[match[1]] = root.getPropertyValue(match[1]).trim();
    }
  }
  const firstLink = document.querySelector('.content a[href]');
  return {
    rules,
    tokens,
    ordinary: firstLink === null ? '' : getComputedStyle(firstLink).color,
    proseLinks: document.querySelectorAll('.content a[href]').length,
    contrastMore: matchMedia('(prefers-contrast: more)').matches,
  };
})()`;

/**
 * A visited link is the one state of a link the ordinary contrast pass cannot
 * measure, because the browser reports the unvisited colour to script for
 * privacy. The theme still declares the colour, so read that rule and measure
 * it against every background its links are painted on. Failing when the theme
 * declares no such rule is deliberate: the user-agent default cannot be
 * measured here, and this site would rather name that gap than pass without it.
 */
async function visitedReport(
  route,
  { scheme = "dark", contrast = false, factor = 1, width = 320 } = {},
) {
  const viewport =
    factor > 1
      ? { width, height: width === 390 ? 844 : 568 }
      : { width: 1280, height: 900 };
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  try {
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
    await waitForLoad(devtools);
    await delay(300);
    for (let step = 0; step < factor / 2; step += 1) {
      await devtools.evaluate(CONTRAST_ZOOM);
      await delay(150);
    }
    const before = await devtools.evaluate(VISITED);
    if (contrast) {
      await devtools.send("Emulation.setEmulatedMedia", {
        features: [
          { name: "prefers-color-scheme", value: scheme },
          { name: "prefers-contrast", value: "more" },
        ],
      });
      await delay(150);
    }
    const result = await devtools.evaluate(VISITED);

    const problems = [];
    if (contrast) {
      if (!result.contrastMore) {
        problems.push("the browser did not apply prefers-contrast: more");
      }
      if (result.tokens["--visited"] === before.tokens["--visited"]) {
        problems.push(
          "the palette does not change --visited under prefers-contrast: more, " +
            "so this check measures the ordinary palette twice",
        );
      }
    }
    if (result.proseLinks === 0) problems.push("no prose link on the page to visit");
    const colourRules = result.rules.filter((rule) => rule.colour !== "");
    if (colourRules.length === 0) {
      problems.push(
        "the stylesheet declares no :visited colour, so the browser default applies " +
          "and this check cannot measure it",
      );
    }
    let matched = 0;
    let worst = 99;
    let measured = 0;
    let linkDelta = null;
    for (const rule of colourRules) {
      const resolved = resolveVar(rule.colour, result.tokens);
      const colour = resolved === null ? null : parseTone(resolved);
      if (colour === null) {
        problems.push(`the :visited colour "${rule.colour}" (in ${rule.selector}) does not resolve`);
        continue;
      }
      // A visited rule that restates the ordinary link colour leaves the state
      // invisible. Compare against the colour the browser paints an unvisited
      // prose link (this is not the privacy-restricted `:visited` colour) and
      // require a channel difference large enough to be a visible change.
      const ordinary = result.ordinary === "" ? null : parseTone(result.ordinary);
      if (ordinary === null) {
        problems.push(`the ordinary link colour "${result.ordinary}" does not parse`);
      } else {
        const delta = channelDelta(colour, ordinary);
        linkDelta = linkDelta === null ? delta : Math.min(linkDelta, delta);
        if (delta < VISITED_MIN_DELTA) {
          problems.push(
            `the visited colour is within ${delta}/255 of the ordinary link colour ` +
              `in ${scheme} mode, so the visited state is not a visible change`,
          );
        }
      }
      for (const target of rule.targets) {
        if (target.count === 0) continue;
        matched += target.count;
        for (const value of target.backgrounds) {
          const background = parseTone(value);
          if (background === null) continue;
          const ratio = readableRatio(colour, background);
          measured += 1;
          worst = Math.min(worst, ratio);
          if (ratio + 0.005 < 4.5) {
            problems.push(
              `${Math.round(ratio * 100) / 100}:1 (needs 4.5:1) visited link ` +
                `${rule.selector} on ${value}`,
            );
          }
        }
      }
    }
    if (colourRules.length > 0 && matched === 0) {
      problems.push("no :visited rule applies to a link on this page, so nothing is measured");
    }
    return {
      problems: problems.slice(0, 5),
      note:
        `${matched} visited link(s) from ${colourRules.length} rule(s), ` +
        `measured on ${measured} background(s) in ${scheme} mode` +
        `${factor > 1 ? ` at ${factor * 100}% text in a ${width}px layout` : ""}` +
        `${contrast ? " under prefers-contrast: more" : ""}` +
        `${linkDelta === null ? "" : `, ${linkDelta}/255 from the ordinary link colour`}, ` +
        (worst === 99 ? "nothing to measure" : `worst ${Math.round(worst * 100) / 100}:1`),
    };
  } finally {
    await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  }
}

/**
 * Hover and focus colours exist only while the pointer or keyboard is there, so
 * the ordinary contrast pass never sees them. Chrome is asked to force
 * `:hover`, `:focus` and `:focus-visible` on every interactive element at once,
 * and the page is measured again: a menu label that turns pale only under the
 * pointer would otherwise ship unchecked. The probe also proves the forced
 * states changed something, so a page with no such rule cannot pass for free.
 */
async function hoverContrastReport(route, { scheme = "dark" } = {}) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  let nodeIds = [];
  try {
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
    await waitForLoad(devtools);
    await delay(300);
    const before = await devtools.evaluate(HOVER_COLOURS);
    await devtools.send("DOM.enable");
    await devtools.send("CSS.enable");
    const { root } = await devtools.send("DOM.getDocument", { depth: 0 });
    ({ nodeIds } = await devtools.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: "a[href], button, input, select, textarea, [tabindex]",
    }));
    for (const nodeId of nodeIds) {
      await devtools.send("CSS.forcePseudoState", {
        nodeId,
        forcedPseudoClasses: ["hover", "focus", "focus-visible"],
      });
    }
    await delay(150);
    const after = await devtools.evaluate(HOVER_COLOURS);
    const result = await devtools.evaluate(CONTRAST);

    const problems = [];
    if (result.prefers !== scheme) {
      problems.push(`the browser did not apply prefers-color-scheme: ${scheme}`);
    }
    if (after.length === 0) problems.push("no interactive element to hover");
    const changed = after.filter((value, index) => value !== before[index]).length;
    if (after.length > 0 && changed === 0) {
      problems.push(`no interactive element changes colour on hover or focus in ${scheme} mode`);
    }
    for (const failure of result.failures) {
      problems.push(
        `${failure.ratio}:1 (needs ${failure.required}:1, ${failure.size}px) ` +
          `${failure.label} \"${failure.text}\"`,
      );
    }
    return {
      problems,
      note:
        `${changed} of ${after.length} interactive element(s) change colour under the pointer; ` +
        `${result.samples} text colours checked in ${scheme} mode, worst ${result.worst}:1`,
    };
  } finally {
    for (const nodeId of nodeIds) {
      await devtools
        .send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] })
        .catch(() => {});
    }
    await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  }
}

/**
 * A `filter` dims a control without changing its computed colour, so a plain
 * measurement of `color` cannot see it. `CONTRAST` applies a filter chain to the
 * text before measuring — grayscale, opacity, brightness, contrast, saturate,
 * sepia, hue-rotate and invert — and fails on any other function rather than
 * skipping it. This pass requires the panel's filtered controls to exist and
 * still meet AA. The locks are the only filtered text at rest, and their glyph
 * is an emoji painted by the font, so what is measured is the button's text
 * colour whatever is drawn.
 */
async function filterReport(route, { scheme = "dark" } = {}) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  try {
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
    await waitForLoad(devtools);
    await waitFor("document.querySelectorAll('#axes .axis').length", (count) => count === 6);
    await delay(300);
    const result = await devtools.evaluate(CONTRAST);

    const problems = [];
    if (result.prefers !== scheme) {
      problems.push(`the browser did not apply prefers-color-scheme: ${scheme}`);
    }
    if (result.unmodelled.length > 0) {
      problems.push(`a filter this check cannot model: ${result.unmodelled.join(", ")}`);
    }
    if (result.dimmed === 0) problems.push("no filtered text to measure");
    // The model is only as good as its arithmetic, so the browser's own filter
    // implementation is the oracle: a canvas swatch painted with each function
    // must match the numbers the model uses. A wrong coefficient, or a parser
    // that reads a unit wrong, fails here instead of quietly measuring the
    // wrong colour.
    if (result.oracle.length < 14) {
      problems.push(`the browser painted ${result.oracle.length} of 14 filter probes`);
    }
    for (const probe of result.oracle) {
      if (probe.model === null) {
        problems.push(`the model cannot parse the filter "${probe.expression}"`);
      } else if (probe.model.some((value, index) => Math.abs(value - probe.browser[index]) > 2)) {
        problems.push(
          `the model paints ${probe.expression} as ${probe.model.join(",")} ` +
            `but the browser paints ${probe.browser.join(",")}`,
        );
      }
    }
    for (const failure of result.dimmedFailures) {
      problems.push(
        `${failure.ratio}:1 (needs ${failure.required}:1) after its filter: ` +
          `${failure.label} \"${failure.text}\"`,
      );
    }
    return {
      problems,
      note: `${result.dimmed} filtered element(s) measured with the filter applied, ` +
        `${result.oracle.length} filter function(s) match the browser's own painting, ` +
        `worst ${result.worst}:1 overall in ${scheme} mode`,
    };
  } finally {
    await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  }
}

/**
 * A reader can ask for more contrast as well as dark mode, and the palettes
 * answer that preference. This requires the page to paint something different
 * when it does — otherwise the pass would measure the ordinary palette twice —
 * and then re-measures AA at 400% text in a narrow layout, where the page is
 * densest.
 */
async function highContrastReport(route, { scheme = "dark", factor = 4, width = 320 } = {}) {
  const height = width === 390 ? 844 : 568;
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  try {
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
    await waitForLoad(devtools);
    await delay(300);
    for (let step = 0; step < factor / 2; step += 1) {
      await devtools.evaluate(CONTRAST_ZOOM);
      await delay(150);
    }
    const before = await devtools.evaluate(CONTRAST);
    await devtools.send("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-color-scheme", value: scheme },
        { name: "prefers-contrast", value: "more" },
      ],
    });
    await delay(150);
    const after = await devtools.evaluate(CONTRAST);

    const problems = [];
    if (!after.contrastMore) {
      problems.push("the browser did not apply prefers-contrast: more");
    }
    const was = before.signature.split(";");
    const now = after.signature.split(";");
    const changed = now.filter((part, index) => part !== was[index]).length;
    if (after.signature === before.signature) {
      problems.push(
        "the page paints the same colours with prefers-contrast: more, so this check measures nothing",
      );
    }
    for (const failure of after.failures) {
      problems.push(
        `${failure.ratio}:1 (needs ${failure.required}:1, ${failure.size}px) ` +
          `${failure.label} \"${failure.text}\"`,
      );
    }
    return {
      problems,
      note:
        `${changed} of ${after.samples} text colours grew stronger with prefers-contrast: more; ` +
        `${scheme} at ${factor * 100}% text in a ${width}px layout, worst ${after.worst}:1`,
    };
  } finally {
    await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  }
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
async function motionReport(route) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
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
  if (normal.planted !== 1) {
    problems.push(
      "the planted transition and animation did not run, so this check would pass " +
        "on a page with no motion whatever its stylesheet said",
    );
  }
  if (reduced.count > 0) {
    problems.push(
      `${reduced.count} element(s) still animate: ${reduced.moving.join(", ")}`,
    );
  }
  // Name the page's own motion, not just count it: the planted probe shows the
  // opt-out reaches *something*, but only the named element shows it reaches the
  // panel's real animation too.
  const own = normal.moving.filter((name) => !name.includes("motion-probe"));
  const survivors = own.filter((name) => reduced.moving.includes(name));
  if (survivors.length > 0) {
    problems.push(`still animating with reduced motion: ${survivors.join(", ")}`);
  }
  return {
    problems,
    note:
      own.length === 0
        ? "only the planted probe animates, and it stops with reduced motion"
        : `the planted probe stops with reduced motion, ${own.length === 1 ? "as does" : "as do"} ${own.join(", ")}`,
  };
}

/**
 * Forced colours replace every colour with the user's own; nothing may depend
 * on a palette entry to stay visible. Essential content on every page must
 * remain rendered, docs tables must keep their cell borders (the only grid
 * lines a reader gets), and the panel's lock state must stay readable as text.
 */
async function forcedColorsReport(route, { factor = 1 } = {}) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: factor > 1 ? 320 : 1280,
    height: factor > 1 ? 568 : 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
  await waitForLoad(devtools);
  await delay(400);
  if (route === "/app/") {
    await waitFor("document.querySelectorAll('#axes .axis').length", (count) => count === 6);
  }
  // Forced colours and a huge text size at once: a rule that hides a control
  // only under both would pass either check on its own.
  for (let step = 0; step < factor / 2; step += 1) {
    await devtools.evaluate(ZOOM);
    await delay(150);
  }
  await devtools.send("Emulation.setEmulatedMedia", {
    features: [{ name: "forced-colors", value: "active" }],
  });
  let result;
  try {
    await delay(150);
    result = await devtools.evaluate(FORCED);
  } finally {
    await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  }

  const problems = [];
  if (!result.forced) problems.push("the browser did not apply forced colors");
  if (result.invisible.length > 0) {
    problems.push(`not visible with forced colors: ${result.invisible.join(", ")}`);
  }
  if (result.sameColour) problems.push("text and background compute to the same colour");
  if (factor > 1 && result.overflow > 1) {
    problems.push(`horizontal overflow of ${result.overflow}px under forced colours`);
  }
  if (route === "/app/") {
    if (result.locked === 0 || result.unlocked === 0) {
      problems.push("the lock state is not readable as text");
    }
  } else if (route !== "/") {
    if (result.cells === 0) problems.push("no table cells to measure");
    else if (result.borderless > 0) {
      problems.push(`${result.borderless} of ${result.cells} table cell(s) lost their border`);
    }
  }
  return {
    problems,
    note:
      route === "/app/"
        ? `${result.locked} locked and ${result.unlocked} unlocked axe(s) keep a text state`
        : result.cells === 0
          ? "essential content stays visible; this page has no tables"
          : `${result.cells} table cell(s) keep their borders under forced colours`,
  };
}

/**
 * No inspector readout may break a word in the middle or push a label or value
 * out of its box, at the reader's own text size or at double it. The grid drops
 * to fewer columns as the text grows, which is what makes this hold; this
 * measures it rather than trusting the stylesheet.
 *
 * The viewport is emulated as desktop on purpose: mobile emulation auto-fits a
 * doubled-text layout at 320px, which widens the layout viewport past the
 * breakpoint and would measure the fit instead of the phone.
 */
async function readoutReport({ width, height }) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}/app/` });
  await waitForLoad(devtools);
  await delay(400);

  const normal = await devtools.evaluate(`window.__readoutZoom = 1; ${READOUTS}`);
  const doubled = await devtools.evaluate(`window.__readoutZoom = 2; ${READOUTS}`);

  const problems = [];
  if (Math.abs(doubled.width - width) > 1) {
    problems.push(`the layout viewport is ${doubled.width}px, not ${width}px`);
  }
  if (doubled.count !== 3) problems.push(`${doubled.count} readout boxes, expected 3`);
  for (const [size, result] of [
    ["", normal],
    [" at 200% text", doubled],
  ]) {
    if (result.escapes.length > 0) {
      problems.push(`text leaves its readout${size}: ${result.escapes.join(", ")}`);
    }
    if (result.splits.length > 0) {
      problems.push(`words break inside the readouts${size}: ${result.splits.join(", ")}`);
    }
  }
  return {
    problems,
    note: `${doubled.count} readout(s) keep every word whole at normal and 200% text`,
  };
}

/**
 * Doubled or quadrupled text must not widen a page. Mobile emulation auto-fits
 * the layout viewport at 320px once the text doubles, which reports the fit
 * rather than an overflow; a desktop viewport of the same width keeps the
 * layout at 320px, so this measures the phone a reader gets.
 */
async function zoomReport(route, { factor = 2 } = {}) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 568,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
  await waitForLoad(devtools);
  await delay(300);
  const width = await devtools.evaluate("window.innerWidth");
  // Each call doubles the sizes computed at that moment, so two calls are 400%.
  let zoom;
  for (let step = 0; step < factor / 2; step += 1) {
    zoom = await devtools.evaluate(ZOOM);
    await delay(150);
  }

  const problems = [];
  if (width !== 320) problems.push(`the layout viewport is ${width}px, not 320px`);
  // Without an element whose size was doubled, "no overflow" proves nothing.
  if (!(zoom.measured > 0)) {
    problems.push(`no box measured on ${route} at ${factor * 100}% text, so no overflow is known`);
  }
  if (zoom.overflow > 1) {
    problems.push(
      `horizontal overflow of ${zoom.overflow}px at ${factor * 100}% text` +
        (zoom.offenders.length > 0 ? ` (${zoom.offenders.join(", ")})` : "") +
        (zoom.spills.length > 0 ? `; words past the edge: ${zoom.spills.join(", ")}` : ""),
    );
  }
  return {
    problems,
    note: `no overflow at ${factor * 100}% text in a 320px layout`,
  };
}

/**
 * At 400% text in a 320px layout, every docs table must still hand a reader its
 * content through its own scroller: the last cell's right edge has to arrive
 * inside the table's box at the end of its scroll, and every link in a cell has
 * to be readable end to end. A table that stretches instead of scrolling, or a
 * cell whose right edge never arrives, leaves text nobody can read. The last
 * cell is allowed to be wider than a phone; requiring the whole cell would fail
 * a table no layout could fix. A link has the same problem at 400% text, so when
 * it does not arrive whole its start and its end are each brought into view and
 * both must land.
 */
async function tableReachReport(route) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 568,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
  await waitForLoad(devtools);
  await delay(300);
  for (let step = 0; step < 2; step += 1) {
    await devtools.evaluate(ZOOM);
    await delay(150);
  }
  const tables = await devtools.evaluate(TABLE_REACH);

  const problems = [];
  if (tables.length === 0) problems.push(`${route} has no docs table to measure at 400% text`);
  let links = 0;
  let room = 0;
  for (const [index, table] of tables.entries()) {
    room = Math.max(room, table.max);
    const scroller = { ...table.box, viewport: 320, scrollable: true };
    if (table.lastAtEnd === null) {
      problems.push(`${route}: table ${index + 1} has no cell to reach`);
      continue;
    }
    // A cell can be wider than the table shows, so only its right edge has to
    // arrive; a cell that never moves on a table with scroll room cannot be
    // reached at all.
    if (!endReachable({ right: table.lastAtEnd.right, scroller })) {
      problems.push(
        `${route}: the last cell of table ${index + 1} never arrives; its right edge ` +
          `stops at ${table.lastAtEnd.right} of ${scroller.right} ` +
          `(${table.max}px of scroll room)`,
      );
    } else if (table.max > 1 && table.lastAtEnd.left === table.lastAtStart.left) {
      problems.push(
        `${route}: table ${index + 1} has ${table.max}px of scroll room but its last cell ` +
          "does not move, so the table cannot scroll",
      );
    }
    for (const clip of table.clips) {
      if (clippedWithoutScroller(clip)) {
        problems.push(
          `${route}: \"${clip.text}\" in table ${index + 1} is cut off by its cell ` +
            `(${clip.scrollWidth}px of text in ${clip.clientWidth}px, overflow-x: ${clip.overflowX})`,
        );
      }
    }
    for (const link of table.links) {
      links += 1;
      const whole = insideScroller({ ...link.end, scroller });
      if (!whole && !linkReachable({ start: link.start, end: link.end, scroller })) {
        problems.push(
          `${route}: the link "${link.text}" in table ${index + 1} cannot be read end to end ` +
            `(start ${link.start.left}..${link.start.right}, end ${link.end.left}..${link.end.right} ` +
            `inside ${scroller.left}..${scroller.right})`,
        );
      }
    }
  }
  // A page with no link in a table would pass the link half of this rule by
  // measuring none, so each page that runs the pass has to plant one.
  if (links === 0) {
    problems.push(`${route} has no link in a table, so the link rule measures nothing`);
  }
  return {
    problems,
    note:
      `${tables.length} table(s), ${links} link(s) in a table, ${room}px of scroll room at 400% text; ` +
      "the last cell's right edge arrives and every link is readable end to end",
  };
}

/**
 * Decode an 8-bit, non-interlaced PNG (RGB or RGBA) to raw channel samples.
 * Chrome's screenshots are RGBA, which keeps this small; no image dependency.
 */
function decodePng(buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error("interlaced PNG");
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (channels === 0 || bitDepth !== 8) {
    throw new Error(`unsupported PNG (colour type ${colorType}, ${bitDepth}-bit)`);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) value += paeth(left, up, upLeft);
      pixels[y * stride + x] = value & 0xff;
    }
  }
  return { width, height, channels, pixels };
}

/** Average colour of a narrow column band across the middle rows of a block. */
function bandColour(image, from, to) {
  const top = Math.round(image.height * 0.46);
  const bottom = Math.round(image.height * 0.54);
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = Math.max(0, from); x < Math.min(image.width, to); x += 1) {
      const index = (y * image.width + x) * image.channels;
      red += image.pixels[index];
      green += image.pixels[index + 1];
      blue += image.pixels[index + 2];
      count += 1;
    }
  }
  return [red / count, green / count, blue / count];
}

/**
 * A code block that fits must show no shade; one that scrolls must show a
 * shade at the edge it can scroll towards. Both are painted by the stylesheet's
 * scrolling-shadow gradients, so a screenshot is the only place to measure
 * them: the strips just inside each edge are compared, and text is irrelevant
 * because the middle rows of a block's right padding hold no glyphs.
 */
async function shadeReport() {
  const problems = [];
  const measured = [];
  for (const scheme of ["light", "dark"]) {
    await devtools.send("Emulation.setDeviceMetricsOverride", {
      width: 1024,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await devtools.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}/cli/` });
    await waitForLoad(devtools);
    await delay(300);
    const blocks = await devtools.evaluate(`(() => [...document.querySelectorAll('pre')].map((pre, index) => ({
      index,
      fit: pre.scrollWidth <= pre.clientWidth + 1,
      head: (pre.textContent || '').trim().split('\\n')[0].slice(0, 24),
    })))()`);
    const fit = blocks.find((block) => block.fit);
    const scrolling = blocks.find((block) => !block.fit);
    if (fit === undefined || scrolling === undefined) {
      problems.push(`no fitting and scrolling code block in ${scheme} mode`);
      continue;
    }
    for (const [kind, block] of [
      ["fitting", fit],
      ["scrolling", scrolling],
    ]) {
      const box = await devtools.evaluate(`(() => {
        const pre = document.querySelectorAll('pre')[${block.index}];
        pre.scrollLeft = 0;
        pre.scrollIntoView({ block: 'center' });
        const rect = pre.getBoundingClientRect();
        return {
          x: rect.left + window.scrollX,
          y: rect.top + window.scrollY,
          width: rect.width,
          height: rect.height,
          background: getComputedStyle(pre).backgroundColor
            .match(/\\d+/g)
            .slice(0, 3)
            .map(Number),
        };
      })()`);
      await delay(200);
      const { background, ...clip } = box;
      const { data } = await devtools.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { ...clip, scale: 1 },
      });
      const image = decodePng(Buffer.from(data, "base64"));
      const left = bandColour(image, 2, 6);
      const right = bandColour(image, image.width - 6, image.width - 2);
      // The left edge must sit on the block's own background: the left cover
      // hides its shade there, and a cover that stops doing so paints both
      // edges. The right edge is compared with the left one, which cancels the
      // faint shade the fading right cover leaks at any text size.
      const leftAway = Math.max(
        ...left.map((value, index) => Math.abs(value - background[index])),
      );
      const delta =
        ((right[0] - left[0]) + (right[1] - left[1]) + (right[2] - left[2])) / 3;
      measured.push(`${scheme} ${kind} ${delta.toFixed(1)} (left ${leftAway.toFixed(1)})`);
      if (kind === "fitting" && (leftAway > 5 || Math.abs(delta) > 3)) {
        problems.push(
          `${scheme}: a code block that fits shows a shade (${delta.toFixed(1)}, ` +
            `left ${leftAway.toFixed(1)}, \"${block.head}\")`,
        );
      }
      if (kind === "scrolling") {
        const shaded = scheme === "light" ? delta <= -4 : delta >= 3;
        if (leftAway > 5) {
          problems.push(
            `${scheme}: a scrolling code block shades its left edge too (${leftAway.toFixed(1)}, \"${block.head}\")`,
          );
        } else if (!shaded) {
          problems.push(
            `${scheme}: a scrolling code block shows no edge shade (${delta.toFixed(1)}, \"${block.head}\")`,
          );
        }
      }
    }
  }
  await devtools.send("Emulation.setEmulatedMedia", { features: [] });
  return {
    problems,
    note: `edge shade measured either side of the text (${measured.join(", ")})`,
  };
}

/**
 * The program block wraps (`white-space: pre-wrap`), so a program is never
 * hidden behind a horizontal scrollbar a reader has to discover. A long axis
 * name would silently start one, so measure the width that is actually used.
 */
async function panelWrapReport() {
  const problems = [];
  const measured = [];
  for (const [width, height] of [
    [1280, 900],
    [320, 568],
  ]) {
    await devtools.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}/app/` });
    await waitForLoad(devtools);
    await waitFor(
      "document.querySelectorAll('#axes .axis').length",
      (count) => count === 6,
      "the Cockpit axes to render",
    );
    // A steered program is the longest text the block ever holds.
    await devtools.evaluate(`(() => {
      const slider = document.querySelector('[data-focus="slider:terse"]');
      slider.value = String(Number(slider.max) * 0.75);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await delay(250);
    const blocks = await devtools.evaluate(`(() => ['#controls', '#prompt', '.result']
      .map((selector) => document.querySelector(selector))
      .filter((node) => node !== null)
      .map((node) => ({
        select: node.id || node.className,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      })))()`);
    if (blocks.length < 3) problems.push(`${blocks.length} program block(s) at ${width}px, expected 3`);
    for (const block of blocks) {
      measured.push(`${width}px ${block.select} ${block.scrollWidth}/${block.clientWidth}`);
      if (block.scrollWidth > block.clientWidth + 1) {
        problems.push(
          `${width}px: ${block.select} scrolls sideways (${block.scrollWidth} over ${block.clientWidth})`,
        );
      }
    }
  }
  return {
    problems,
    note: `the program wraps instead of scrolling sideways (${measured.join(", ")})`,
  };
}

/**
 * What a screen reader is handed, structurally: one main landmark, no unnamed
 * navigation landmark, and no control without an accessible name. This reads
 * Chrome's accessibility tree; it does not drive a screen reader.
 */
async function accessibilityReport(route) {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  devtools.reset();
  await devtools.send("Page.navigate", { url: `${siteBase}${route}` });
  await waitForLoad(devtools);
  await delay(400);
  await devtools.send("Accessibility.enable");
  const { nodes } = await devtools.send("Accessibility.getFullAXTree");
  const exposed = nodes.filter((node) => node.ignored !== true);
  const roleOf = (node) => node.role?.value ?? "";
  const nameOf = (node) => (node.name?.value ?? "").trim();

  const problems = [];
  const mains = exposed.filter((node) => roleOf(node) === "main");
  if (mains.length !== 1) problems.push(`${mains.length} main landmarks, expected 1`);
  const navs = exposed.filter((node) => roleOf(node) === "navigation");
  const unnamedNavs = navs.filter((node) => nameOf(node) === "");
  if (unnamedNavs.length > 0) {
    problems.push(`${unnamedNavs.length} navigation landmark(s) without a name`);
  }
  const controlRoles = new Set(["button", "link", "textbox", "slider", "checkbox"]);
  const controls = exposed.filter((node) => controlRoles.has(roleOf(node)));
  const unnamed = controls.filter((node) => nameOf(node) === "");
  if (unnamed.length > 0) {
    problems.push(
      `${unnamed.length} control(s) without an accessible name: ${unnamed
        .slice(0, 3)
        .map((node) => roleOf(node))
        .join(", ")}`,
    );
  }
  return {
    problems,
    note: `${exposed.length} exposed nodes: 1 main, ${navs.length} named navigation landmark(s), ` +
      `${controls.length} named control(s)`,
  };
}

/** Write the panel's demo pack as JSON so `gimbal check --pack` can compare it. */
async function demoPackFile(directory) {
  const instrument = await import(
    pathToFileURL(path.join(root, "packages", "cockpit", "dist", "instrument.js")).href
  );
  const core = await import(
    pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href
  );
  const file = path.join(directory, "demo-pack.json");
  await writeFile(file, core.packToJson(instrument.demoPack()), "utf8");
  return file;
}

/**
 * The pack the panel's Orthogonalize produces from its reset state. Recomputing
 * it is what lets `gimbal check --pack` verify the second export's hash.
 */
async function orthogonalizedPackFile(directory) {
  const instrument = await import(
    pathToFileURL(path.join(root, "packages", "cockpit", "dist", "instrument.js")).href
  );
  const core = await import(
    pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href
  );
  const result = core.orthogonalize(instrument.demoPack(), {
    order: [],
    locks: ["caution"],
    mode: "modified-gs",
  });
  const file = path.join(directory, "ortho-pack.json");
  await writeFile(file, core.packToJson(result.pack), "utf8");
  return file;
}

/** The export must be a real download that `gimbal check` accepts. */
async function exportReport() {
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const downloadDir = await mkdtemp(path.join(tmpdir(), "gimbal-export-"));
  try {
    try {
      await devtools.send("Browser.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: downloadDir,
        eventsEnabled: true,
      });
    } catch {
      await devtools.send("Page.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: downloadDir,
      });
    }
    devtools.reset();
    await devtools.send("Page.navigate", { url: `${siteBase}/app/` });
    await waitForLoad(devtools);
    await waitFor(
      "document.querySelectorAll('#axes .axis').length",
      (count) => count === 6,
      "the Cockpit axes to render",
    );
    await devtools.send("Page.bringToFront");

    const clickAt = async (selector, fraction = 0.5) => {
      const box = await devtools.evaluate(`(() => {
        const node = document.querySelector('${selector}');
        node.scrollIntoView({ block: 'center' });
        const rect = node.getBoundingClientRect();
        return { x: rect.left + rect.width * ${fraction}, y: rect.top + rect.height / 2 };
      })()`);
      const hit = await devtools.evaluate(`(() => {
        const node = document.elementFromPoint(${box.x}, ${box.y});
        return node === null ? '' : node.id || node.tagName.toLowerCase();
      })()`);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await devtools.send("Input.dispatchMouseEvent", {
          type,
          x: box.x,
          y: box.y,
          button: "left",
          clickCount: 1,
        });
      }
      return hit;
    };

    const problems = [];
    const cli = path.join(root, "packages", "cli", "bin", "gimbal.mjs");
    const packOf = (yaml) => /^pack: (.*)$/m.exec(yaml)?.[1] ?? "";
    const nextDownload = async () => {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const names = await readdir(downloadDir).catch(() => []);
        const done = names.filter((name) => name.endsWith(".steer.yaml"));
        if (done.length > 0) return path.join(downloadDir, done[0]);
        await delay(100);
      }
      return undefined;
    };
    const assertPass = (file, label, extra = []) => {
      const check = spawnSync(process.execPath, [cli, "check", file, "--json", ...extra], {
        encoding: "utf8",
      });
      if (check.error !== undefined) {
        problems.push(`could not run gimbal check (${label}): ${check.error.message}`);
        return null;
      }
      if (check.status !== 0) {
        problems.push(
          `gimbal check (${label}) exited ${check.status}: ${`${check.stdout}${check.stderr}`
            .trim()
            .slice(0, 200)}`,
        );
        return null;
      }
      let parsed;
      try {
        parsed = JSON.parse(check.stdout);
      } catch {
        problems.push(
          `gimbal check --json (${label}) printed non-JSON: ${check.stdout.trim().slice(0, 120)}`,
        );
        return null;
      }
      if (parsed.pass !== true) problems.push(`the program does not pass (${label})`);
      if (!(parsed.terms >= 1)) problems.push(`the program has ${parsed.terms} term(s) (${label})`);
      if (!Array.isArray(parsed.locks) || parsed.locks.length === 0) {
        problems.push(`the program carries no locks (${label})`);
      }
      return parsed;
    };
    // The note must be the CLI's arithmetic, not its own approximation. The
    // demo pack and `caution` lock are the panel's state after reset.
    const assertOrthoNote = (mode, text) => {
      const match =
        /^orthogonalized \((modified-gs|lowdin)\): kappa (\d+\.\d{2}) → (\d+\.\d{2}); collateral (.+)$/.exec(
          text,
        );
      if (match === null) {
        problems.push(`the orthogonalize note is \"${text}\"`);
        return;
      }
      if (match[1] !== mode) problems.push(`the note says ${match[1]}, expected ${mode}`);
      const ortho = spawnSync(
        process.execPath,
        [cli, "axes", "ortho", demoPack, "--lock", "caution", "--mode", mode, "--json"],
        { encoding: "utf8" },
      );
      let expected = null;
      try {
        expected = JSON.parse(ortho.stdout);
      } catch {
        expected = null;
      }
      if (ortho.status !== 0 || expected === null) {
        problems.push(
          `could not run gimbal axes ortho (${mode}): ${`${ortho.stdout}${ortho.stderr}`
            .trim()
            .slice(0, 160)}`,
        );
        return;
      }
      if (match[2] !== expected.kappaBefore.toFixed(2)) {
        problems.push(
          `the ${mode} note says kappa ${match[2]} before, the CLI says ${expected.kappaBefore.toFixed(2)}`,
        );
      }
      if (match[3] !== expected.kappaAfter.toFixed(2)) {
        problems.push(
          `the ${mode} note says kappa ${match[3]} after, the CLI says ${expected.kappaAfter.toFixed(2)}`,
        );
      }
      const collateral = expected.reports
        .map((report) => `${report.id} ${(report.collateral * 100).toFixed(0)}%`)
        .join(", ");
      if (match[4] !== collateral) {
        problems.push(
          `the ${mode} note's collateral \"${match[4]}\" differs from the CLI's \"${collateral}\"`,
        );
      }
    };

    // The budget needs `--mean-norm`; its line is only printed without --json.
    // The panel's bar is checked against that line, not against its own second
    // formula: a well-formed number that disagrees with the CLI is the bug a
    // format check cannot see.
    const assertBudget = async (file, packFile, label) => {
      const run = spawnSync(
        process.execPath,
        [cli, "check", file, "--pack", packFile, "--mean-norm", "1"],
        { encoding: "utf8" },
      );
      const text = `${run.stdout ?? ""}${run.stderr ?? ""}`;
      // A failing budget is a conformance exit, not a broken command.
      const cliOver = /^RESULT\s+fail$/m.test(text);
      if (run.status !== 0 && !cliOver) {
        problems.push(
          `gimbal check with --mean-norm (${label}) exited ${run.status}: ${text.trim().slice(0, 200)}`,
        );
      }
      const match = /^budget\s+(\d+\.\d{3}) of (\d+\.\d{3}) \((\d+)%\)$/m.exec(text);
      if (match === null) {
        const line = /^budget\s+(.+)$/m.exec(text)?.[1] ?? "";
        problems.push(`gimbal check did not measure the budget (${label}, line \"${line}\")`);
        return;
      }
      const [, worst, cap, percent] = match;
      const shown = await devtools.evaluate(`(() => ({
        text: document.getElementById('budget-text').textContent,
        width: parseFloat(document.getElementById('budget-bar').style.width),
      }))()`);
      const expected = `${Number(worst).toFixed(2)} / ${Number(cap).toFixed(2)}`;
      if (shown.text !== expected) {
        problems.push(`the budget bar reads \"${shown.text}\", the CLI measured \"${expected}\" (${label})`);
      }
      // The fill clamps at 100%; the percentage does not.
      const filled = Math.min(100, Number(percent));
      if (!(Math.abs(shown.width - filled) <= 1)) {
        problems.push(`the budget bar is ${shown.width}% full, the CLI measured ${percent}% (${label})`);
      }
      // The verdict, not just its arithmetic: "within budget" over a red bar, or
      // the reverse, is a statement the numbers alone would not catch.
      const said = await devtools.evaluate(`(() => ({
        over: document.getElementById('budget-bar').dataset.over,
        note: document.getElementById('note').textContent,
      }))()`);
      if ((said.over === "true") !== cliOver) {
        problems.push(
          `the panel marks the budget over=${said.over} while the CLI's verdict is ` +
            `${cliOver ? "fail" : "pass"} (${label})`,
        );
      }
      if (cliOver && !said.note.includes("over budget")) {
        problems.push(`the CLI fails the budget but the note reads \"${said.note}\" (${label})`);
      }
      if (!cliOver && said.note.includes("over budget")) {
        problems.push(`the CLI passes the budget but the note reads \"${said.note}\" (${label})`);
      }
    };

    // The coverage line names the terms the prompt cannot express. The CLI
    // prints the same list for the same file, so the two must agree word for
    // word -- a panel that says "all terms expressible" over a term the CLI
    // drops is telling the user their prompt carries something it does not.
    // The count of exports that carried such a term is checked at the end: a
    // run whose downloads were all `add` terms compares the empty form only.
    let inexpressibleExports = 0;
    const assertCoverage = async (file, packFile, label) => {
      const run = spawnSync(process.execPath, [cli, "prompt", file, "--pack", packFile], {
        encoding: "utf8",
      });
      if (run.status !== 0) {
        problems.push(
          `could not run gimbal prompt (${label}): ${`${run.stdout}${run.stderr}`
            .trim()
            .slice(0, 160)}`,
        );
        return;
      }
      const line = /^not expressible as text: (.+)$/m.exec(run.stdout);
      if (line !== null) inexpressibleExports += 1;
      const expected =
        line === null
          ? "all terms expressible"
          : `${line[1].split(", ").length} not expressible: ${line[1]}`;
      const shown = await devtools.evaluate(
        "document.getElementById('coverage').textContent.trim()",
      );
      if (shown !== expected) {
        problems.push(`the coverage line reads \"${shown}\", the CLI says \"${expected}\" (${label})`);
      }
    };

    // κ and the closest pair are the pack's geometry; the CLI computes them
    // from the same JSON the panel imported. Comparing the two catches a
    // second implementation or a stale readout, which the budget check cannot.
    const assertReadouts = async (packFile, label, { note = false } = {}) => {
      const run = spawnSync(process.execPath, [cli, "axes", "check", packFile, "--json"], {
        encoding: "utf8",
      });
      let parsed = null;
      try {
        parsed = JSON.parse(run.stdout);
      } catch {
        parsed = null;
      }
      // The demo pack's closest pair trips the default 20° angle policy, so
      // the command exits non-zero while still printing the report; the
      // numbers are what this compares, not the policy verdict.
      if (parsed === null) {
        problems.push(
          `could not run gimbal axes check (${label}): ${`${run.stdout}${run.stderr}`
            .trim()
            .slice(0, 160)}`,
        );
        return;
      }
      const expectedKappa = Number.isFinite(parsed.kappa) ? parsed.kappa.toFixed(2) : "∞";
      const expectedAngle =
        Array.isArray(parsed.axes) && parsed.axes.length > 1
          ? `${parsed.minAngleDeg.toFixed(1)}°`
          : "—";
      // The lane fills after the synchronous render; wait for both rows rather
      // than reading an empty list and calling it agreement.
      try {
        await waitFor(
          "document.querySelectorAll('#verifiers .verifier').length",
          (count) => typeof count === "number" && count >= 2,
          "the verifier lane",
          5_000,
        );
      } catch (error) {
        problems.push(`the verifier lane did not render (${label}): ${error.message}`);
      }
      const shown = await devtools.evaluate(`(() => ({
        kappa: document.getElementById('kappa').textContent.trim(),
        angle: document.getElementById('angle').textContent.trim(),
        hot: document.getElementById('heatmap').dataset.hotPairs,
        note: document.getElementById('note').textContent.trim(),
        verifiers: Array.from(document.querySelectorAll('#verifiers .verifier')).map((node) => ({
          id: node.dataset.verifier,
          verdict: node.querySelector('.verdict')?.textContent.trim(),
          evidence: node.querySelector('.verifier-evidence')?.textContent.trim(),
        })),
      }))()`);
      if (shown.kappa !== expectedKappa) {
        problems.push(`the panel says kappa ${shown.kappa}, the CLI says ${expectedKappa} (${label})`);
      }
      if (shown.angle !== expectedAngle) {
        problems.push(
          `the panel says closest pair ${shown.angle}, the CLI says ${expectedAngle} (${label})`,
        );
      }
      // The heat map outlines exactly the pairs the CLI's angle policy flags, so
      // an outline set that disagrees with `warning` is a picture of a pack the
      // report does not describe.
      const hot = Number(shown.hot);
      if (!Number.isInteger(hot)) {
        problems.push(`the heat map recorded no hot-pair count (${label})`);
      } else if ((hot > 0) !== (parsed.warning !== null)) {
        problems.push(
          `the heat map outlines ${hot} pair(s) while the CLI's warning is ` +
            `${parsed.warning === null ? "absent" : "present"} (${label})`,
        );
      }
      // The panel and the CLI hold the same axes in different orders (the JSON
      // round trip normalises them) and `gramReport` names the worst pair in
      // iteration order, so one says "warm" and "hedging" and the other says
      // "hedging" and "warm". Compare the pair, angle and threshold, not the
      // order the two runtimes happened to visit the matrix in.
      const warningShape = (text) => {
        const match = /axes "([^"]+)" and "([^"]+)" are ([\d.]+)° apart \(threshold (\d+)°\)/.exec(
          text ?? "",
        );
        return match === null
          ? null
          : {
              pair: [match[1], match[2]].sort().join(" | "),
              angle: match[3],
              threshold: match[4],
            };
      };
      const cliWarning = warningShape(parsed.warning);
      const noteWarning = warningShape(shown.note);
      if (note && cliWarning !== null && noteWarning === null) {
        problems.push(`the note does not carry the CLI's Gram warning \"${parsed.warning}\" (${label})`);
      } else if (
        note &&
        cliWarning !== null &&
        (noteWarning.pair !== cliWarning.pair ||
          noteWarning.angle !== cliWarning.angle ||
          noteWarning.threshold !== cliWarning.threshold)
      ) {
        problems.push(
          `the note's warning is \"${noteWarning.pair} ${noteWarning.angle}°\", the CLI's is ` +
            `\"${cliWarning.pair} ${cliWarning.angle}°\" (${label})`,
        );
      } else if (note && cliWarning === null && noteWarning !== null) {
        problems.push(`the note claims a Gram warning the CLI does not report (${label})`);
      }
      // The lane is a report, not decoration: the laws it runs must pass for
      // the program on screen, the backend line must stay `unknown`, and every
      // row must carry an id and evidence. A lane that renders two blank rows
      // would otherwise look like a measured result.
      const law = shown.verifiers.find((entry) => entry.id === "program-laws");
      const backend = shown.verifiers.find((entry) => entry.id === "backend-output");
      if (law === undefined || law.verdict !== "pass") {
        problems.push(
          `the verifier lane has no passing program-laws row (${label}: ${JSON.stringify(
            shown.verifiers,
          )})`,
        );
      }
      if (backend === undefined || backend.verdict !== "unknown") {
        problems.push(
          `the verifier lane invents a backend verdict instead of unknown (${label})`,
        );
      }
      for (const entry of shown.verifiers) {
        if (!entry.id || !entry.verdict || !entry.evidence) {
          problems.push(`a verifier row is missing its id, verdict or evidence (${label})`);
        }
      }
    };

    // 1. A program exported from the demo pack must carry that pack's hash, so
    // `gimbal check --pack` accepts it. Steer first: the panel refuses to
    // export an empty program, and this is the state a user exports from.
    await clickAt('[data-focus="slider:terse"]', 0.75);
    await delay(200);
    const steered = await devtools.evaluate(
      "Number(document.querySelector('[data-focus=\"slider:terse\"]').value)",
    );
    if (!(steered > 0)) problems.push(`steering the slider left it at ${steered}`);
    const panelId = await devtools.evaluate(
      "document.getElementById('program-id').dataset.programId ?? ''",
    );
    const shownId = await devtools.evaluate(
      "document.getElementById('program-id').textContent.trim()",
    );
    if (shownId !== panelId) {
      problems.push(`the panel shows \"${shownId.slice(0, 20)}…\" but carries ${panelId.slice(0, 12)}…`);
    }

    await devtools
      .send("Browser.grantPermissions", {
        origin,
        permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
      })
      .catch(() => {});
    const copyHit = await clickAt("#copy-id");
    await delay(200);
    const copied = await devtools.evaluate(`(async () => {
      try {
        return await navigator.clipboard.readText();
      } catch (error) {
        return 'error: ' + (error && error.message ? error.message : String(error));
      }
    })()`);
    if (copyHit !== "copy-id") problems.push(`the copy click hit \"${copyHit}\"`);
    if (copied !== panelId) {
      problems.push(`copy put \"${String(copied).slice(0, 40)}\" on the clipboard, not the program id`);
    }

    // A rejected write must say so, not claim a copy that did not happen.
    await devtools.evaluate(`(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
    })()`);
    await clickAt("#copy-id");
    await delay(150);
    const blocked = await devtools.evaluate("document.getElementById('copy-id').textContent");
    if (blocked !== "copy blocked") {
      problems.push(`with the clipboard denied the button says \"${blocked}\"`);
    }
    await delay(1600);
    const resetLabel = await devtools.evaluate("document.getElementById('copy-id').textContent");
    if (resetLabel !== "copy") {
      problems.push(`the copy button still says \"${resetLabel}\" after its timeout`);
    }

    await clickAt("#export");
    const first = await nextDownload();
    if (first === undefined) {
      problems.push("clicking Export wrote no .steer.yaml download");
      return { problems, note: "" };
    }
    if (path.basename(first) !== "review-bot.steer.yaml") {
      problems.push(`the download is named ${path.basename(first)}`);
    }
    const demoPack = await demoPackFile(downloadDir);
    await assertReadouts(demoPack, "the demo pack", { note: true });
    const firstYaml = await readFile(first, "utf8");
    const firstParsed = assertPass(first, "against the demo pack", ["--pack", demoPack]);
    if (firstParsed !== null && firstParsed.programId !== panelId) {
      problems.push(
        `the file's program id ${firstParsed.programId} does not match the panel's ${panelId}`,
      );
    }
    if (panelId.length !== 64) problems.push(`the panel shows no full program id ("${panelId}")`);

    await assertBudget(first, demoPack, "against the demo pack");
    await assertCoverage(first, demoPack, "against the demo pack");

    // 1b. Pin the current program, change one slider, and require the compare
    // lane to name the axis that moved. The exact tick wording is pinned in the
    // Cockpit's unit tests; here the live page must show A, now and a diff, and
    // the reset below must take the pins with it.
    const compareState = () =>
      devtools.evaluate(`(() => ({
        pinned: document.getElementById('compare').dataset.pinned,
        differing: document.getElementById('compare').dataset.differing,
        labels: Array.from(document.querySelectorAll('#compare .compare-program .compare-label')).map((node) => node.textContent.trim()),
        rows: document.querySelectorAll('#compare .compare-program').length,
        diff: document.querySelector('#compare .compare-diff')?.textContent.trim() ?? '',
        hint: document.querySelector('#compare .compare-empty')?.textContent.trim() ?? '',
      }))()`);
    const pinHit = await clickAt("#pin");
    await delay(200);
    if (pinHit !== "pin") problems.push(`the pin click hit \"${pinHit}\"`);
    const pinned = await compareState();
    if (pinned.rows !== 2 || pinned.labels.join(",") !== "A,now") {
      problems.push(
        `pinning a program shows ${pinned.rows} row(s) labelled \"${pinned.labels.join(",")}\"`,
      );
    }
    if (pinned.pinned !== "1" || pinned.differing !== "0") {
      problems.push(
        `after pinning, the lane reports ${pinned.pinned} pin(s) and ${pinned.differing} differing axis(es)`,
      );
    }
    if (!/no axis differs/.test(pinned.diff)) {
      problems.push(`pinning the current program prints \"${pinned.diff}\" instead of equality`);
    }

    await clickAt('[data-focus="slider:terse"]', 0.625);
    await delay(250);
    const compared = await compareState();
    if (compared.differing !== "1") {
      problems.push(`the compare lane reports ${compared.differing} differing axis(es) after a change`);
    }
    if (!/\bterse\b/.test(compared.diff) || !/\bA\b/.test(compared.diff) || !/\bnow\b/.test(compared.diff)) {
      problems.push(`the compare difference does not name terse, A and now: \"${compared.diff}\"`);
    }

    // 1c. Targets and the sweep strip. A typed target must show the exact tick
    // gap and applying it must meet the target; the strip's front, saturation
    // and cliff must equal `gimbal sweep` on the committed synthetic points,
    // and its marker must follow the largest coefficient.
    const targetState = () =>
      devtools.evaluate(`(() => {
        const report = document.getElementById('target-report');
        return {
          differing: report.dataset.differing,
          residual: Number(report.dataset.residual),
          text: report.textContent.trim(),
        };
      })()`);
    const setTarget = async (axis, value) => {
      await devtools.evaluate(`(() => {
        const input = document.querySelector('[data-target="${axis}"]');
        input.value = ${JSON.stringify(String(value))};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await delay(150);
    };
    await setTarget("terse", 1);
    const targeted = await targetState();
    if (targeted.differing !== "1" || !(targeted.residual > 0) || !/\bterse\b/.test(targeted.text)) {
      problems.push(`the targets bar reports ${JSON.stringify(targeted)} after typing terse=1`);
    }
    const applyHit = await clickAt("#apply-targets");
    await delay(200);
    if (applyHit !== "apply-targets") problems.push(`the apply-targets click hit \"${applyHit}\"`);
    const met = await targetState();
    if (met.differing !== "0" || met.residual !== 0 || !/target met/.test(met.text)) {
      problems.push(`applying the target left ${JSON.stringify(met)}`);
    }

    // 1d. A loaded response matrix turns the same fields into readout targets.
    // The synthetic button supplies observations the page computes with the
    // exact core; the bar must switch mode, name the matrix, and solve instead
    // of copying the readout into a coefficient.
    const matrixHit = await clickAt("#load-synthetic");
    await delay(300);
    if (matrixHit !== "load-synthetic") {
      problems.push(`the synthetic-matrix click hit \"${matrixHit}\"`);
    }
    const matrixState = await devtools.evaluate(`(() => {
      const report = document.getElementById('target-report');
      return {
        mode: report.dataset.mode,
        matrix: document.getElementById('matrix-report').textContent.trim(),
        text: report.textContent.trim(),
      };
    })()`);
    if (matrixState.mode !== "readout") {
      problems.push(`loading a matrix left the targets in mode \"${matrixState.mode}\"`);
    }
    if (!/leakage/.test(matrixState.matrix) || !/no model was run/.test(matrixState.matrix)) {
      problems.push(`the matrix line is \"${matrixState.matrix}\"`);
    }
    await setTarget("terse", 0.8);
    await delay(150);
    const solved = await devtools.evaluate(`(() => {
      const report = document.getElementById('target-report');
      return {
        mode: report.dataset.mode,
        text: report.textContent.trim(),
        residual: Number(report.dataset.residual),
      };
    })()`);
    if (solved.mode !== "readout" || !/reachable/.test(solved.text) || solved.residual > 1e-3) {
      problems.push(`the readout target reports ${JSON.stringify(solved)}`);
    }
    const solveHit = await clickAt("#apply-targets");
    await delay(200);
    if (solveHit !== "apply-targets") {
      problems.push(`the readout apply click hit \"${solveHit}\"`);
    }
    const appliedProgram = await devtools.evaluate(`document.getElementById('result').textContent`);
    if (!/\bterse\b/.test(appliedProgram)) {
      problems.push(`applying a readout target left \"${appliedProgram}\"`);
    }

    // 1e. The report `gimbal matrix --json` prints loads directly. The page must
    // read M from the report (not re-estimate it from samples), name the source,
    // and keep the readout-target mode. The report is built here with the built
    // core from the observations the synthetic button left in the box.
    const core = await import(
      pathToFileURL(path.join(root, "packages", "core", "dist", "src", "index.js")).href
    );
    const observations = JSON.parse(
      await devtools.evaluate("document.getElementById('observations').value"),
    );
    const response = core.estimateResponse(observations.samples);
    const reportText = JSON.stringify(
      { axes: observations.axes, m: response.m.map((row) => Array.from(row)) },
      null,
      2,
    );
    await devtools.evaluate(`(() => {
      document.getElementById('observations').value = ${JSON.stringify(reportText)};
    })()`);
    const reportHit = await clickAt("#load-matrix");
    await delay(250);
    if (reportHit !== "load-matrix") problems.push(`the load-matrix click hit \"${reportHit}\"`);
    const reportState = await devtools.evaluate(`(() => ({
      mode: document.getElementById('target-report').dataset.mode,
      matrix: document.getElementById('matrix-report').textContent.trim(),
    }))()`);
    if (reportState.mode !== "readout") {
      problems.push(`a gimbal matrix report left the targets in mode \"${reportState.mode}\"`);
    }
    if (!/gimbal matrix report supplied/.test(reportState.matrix)) {
      problems.push(`the matrix line for a report reads \"${reportState.matrix}\"`);
    }

    // The solved controls can be larger than any slide the later checks set;
    // clear them and restore the coefficient target those checks assume.
    await clickAt("#load-repo");
    await delay(200);
    await setTarget("terse", 1);
    await clickAt("#apply-targets");
    await delay(200);

    // 1f. A saved JSON file loads through the picker, not the text box. Reset
    // left the panel in coefficient mode, so a handler that did nothing would
    // leave it there. The File is built in the page; nothing is uploaded.
    const beforePick = await devtools.evaluate(
      "document.getElementById('target-report').dataset.mode",
    );
    if (beforePick !== "coefficient") {
      problems.push(`the file-picker setup left the targets in mode \"${beforePick}\"`);
    }
    const pickedName = await devtools.evaluate(`(() => {
      const input = document.getElementById('matrix-file');
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(reportText)}], 'cockpit-matrix.json', { type: 'application/json' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return input.files[0].name;
    })()`);
    await delay(300);
    const picked = await devtools.evaluate(`(() => ({
      mode: document.getElementById('target-report').dataset.mode,
      matrix: document.getElementById('matrix-report').textContent.trim(),
      note: document.getElementById('note').textContent.trim(),
    }))()`);
    if (pickedName !== "cockpit-matrix.json") {
      problems.push(`the picker reported \"${pickedName}\" as the file name`);
    }
    if (picked.mode !== "readout") {
      problems.push(`a picked JSON file left the targets in mode \"${picked.mode}\"`);
    }
    if (!/gimbal matrix report supplied/.test(picked.matrix)) {
      problems.push(`the picked file's matrix line reads \"${picked.matrix}\"`);
    }
    if (!picked.note.includes("cockpit-matrix.json")) {
      problems.push(`the picked file's note reads \"${picked.note}\"`);
    }
    // The name lives in the matrix line as well as the note, so the line stays
    // clear about which file the numbers came from after the note changes.
    if (!picked.matrix.includes("cockpit-matrix.json")) {
      problems.push(`the picked file's matrix line reads \"${picked.matrix}\"`);
    }

    // 1f2. Clear drops the matrix without resetting the panel: the targets go
    // back to coefficients, the box keeps its text so it can be loaded again.
    await clickAt("#clear-matrix");
    await delay(200);
    const cleared = await devtools.evaluate(`(() => ({
      mode: document.getElementById('target-report').dataset.mode,
      matrix: document.getElementById('matrix-report').textContent.trim(),
      note: document.getElementById('note').textContent.trim(),
      box: document.getElementById('observations').value.length,
    }))()`);
    if (cleared.mode !== "coefficient") {
      problems.push(`clear left the targets in mode \"${cleared.mode}\"`);
    }
    if (!/no response matrix loaded/.test(cleared.matrix)) {
      problems.push(`the cleared matrix line reads \"${cleared.matrix}\"`);
    }
    if (!cleared.note.includes("matrix cleared")) {
      problems.push(`the clear note reads \"${cleared.note}\"`);
    }
    if (cleared.box === 0) {
      problems.push("clear emptied the matrix box instead of keeping its text");
    }

    // 1g. Reset to coefficient mode again, then drop a file on the box: a drop
    // takes the same loader path as a pick. Observations here prove the drop
    // reads the dropped file rather than re-reading the report still on screen.
    await clickAt("#load-repo");
    await delay(200);
    await setTarget("terse", 1);
    await clickAt("#apply-targets");
    await delay(200);
    const droppedMode = await devtools.evaluate(`(() => {
      const box = document.getElementById('observations');
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(JSON.stringify(observations))}], 'dropped-observations.json', { type: 'application/json' }));
      box.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      return document.getElementById('target-report').dataset.mode;
    })()`);
    await delay(300);
    const droppedState = await devtools.evaluate(`(() => ({
      mode: document.getElementById('target-report').dataset.mode,
      matrix: document.getElementById('matrix-report').textContent.trim(),
      note: document.getElementById('note').textContent.trim(),
    }))()`);
    if (droppedMode !== "coefficient") {
      problems.push(`the drop setup left the targets in mode \"${droppedMode}\"`);
    }
    if (droppedState.mode !== "readout") {
      problems.push(`a dropped JSON file left the targets in mode \"${droppedState.mode}\"`);
    }
    if (!/observations supplied/.test(droppedState.matrix)) {
      problems.push(`the dropped file's matrix line reads \"${droppedState.matrix}\"`);
    }
    if (!droppedState.note.includes("dropped-observations.json")) {
      problems.push(`the dropped file's note reads \"${droppedState.note}\"`);
    }
    if (!droppedState.matrix.includes("dropped-observations.json")) {
      problems.push(`the dropped file's matrix line reads \"${droppedState.matrix}\"`);
    }

    // 1h. A report for another pack's axes is refused, not permuted. The picker
    // carries this case so the refusal path is the one a reader gets from disk.
    const wrongReport = JSON.stringify(
      { ...JSON.parse(reportText), axes: [...observations.axes].reverse() },
      null,
      2,
    );
    await devtools.evaluate(`(() => {
      const input = document.getElementById('matrix-file');
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(wrongReport)}], 'another-pack.json', { type: 'application/json' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await delay(300);
    const refusedFile = await devtools.evaluate(`(() => ({
      mode: document.getElementById('target-report').dataset.mode,
      matrix: document.getElementById('matrix-report').textContent.trim(),
      note: document.getElementById('note').textContent.trim(),
    }))()`);
    if (refusedFile.mode !== "refused") {
      problems.push(`a file for other axes left the targets in mode \"${refusedFile.mode}\"`);
    }
    if (!/matrix refused/.test(refusedFile.matrix) || !/this pack's axes are/.test(refusedFile.matrix)) {
      problems.push(`the refused file's matrix line reads \"${refusedFile.matrix}\"`);
    }
    if (!refusedFile.note.includes("another-pack.json")) {
      problems.push(`the refused file's note reads \"${refusedFile.note}\"`);
    }

    const sweepState = () =>
      devtools.evaluate(`(() => {
        const report = document.getElementById('sweep-report');
        return {
          front: report.dataset.front,
          saturation: report.dataset.saturation,
          cliff: report.dataset.cliff,
          marker: report.dataset.marker,
          text: report.textContent.trim(),
        };
      })()`);
    const sweepRun = spawnSync(
      process.execPath,
      [cli, "sweep", path.join(root, "examples", "cockpit", "sweep.json"), "--json"],
      { encoding: "utf8" },
    );
    if (sweepRun.status !== 0) {
      problems.push(`gimbal sweep on the panel's points exited ${sweepRun.status}`);
    } else {
      const expected = JSON.parse(sweepRun.stdout);
      const want = {
        front: String(expected.front.length),
        saturation: expected.saturation === null ? "" : expected.saturation.toFixed(2),
        cliff: expected.fluencyCliff === null ? "" : expected.fluencyCliff.toFixed(2),
      };
      const shown = await sweepState();
      for (const key of ["front", "saturation", "cliff"]) {
        if (shown[key] !== want[key]) {
          problems.push(`the sweep strip's ${key} is \"${shown[key]}\", the CLI says \"${want[key]}\"`);
        }
      }
      if (!/no model was run/.test(shown.text)) {
        problems.push("the sweep strip does not label its points as synthetic");
      }
      if (shown.marker !== "1.00") {
        problems.push(`the sweep marker is ${shown.marker} with terse at 1.0σ`);
      }
    }
    await clickAt('[data-focus="slider:terse"]', 0.875);
    await delay(200);
    const movedSweep = await sweepState();
    // A click lands on the slider's own value, not on an assumed one: compare
    // the marker with what the control says, and require that it moved.
    const movedTo = await devtools.evaluate(
      `Number(document.querySelector('[data-focus="slider:terse"]').value)`,
    );
    if (movedSweep.marker !== movedTo.toFixed(2) || movedSweep.marker === "1.00") {
      problems.push(
        `the sweep marker stayed at ${movedSweep.marker} while terse reads ${movedTo}`,
      );
    }

    // 1d. Flip and the dial. A flip is a reflection, not a push: the budget
    // must not move, but the Applied line and the program id must. A rotation
    // is a term a prompt cannot carry, so the coverage line must name it. Both
    // are cleared by reset, which is checked in step 2.
    const panelOps = () =>
      devtools.evaluate(`(() => ({
        applied: document.getElementById('result').textContent,
        coverage: document.getElementById('coverage').textContent,
        id: document.getElementById('program-id').dataset.programId,
        budget: document.getElementById('budget-text').textContent,
      }))()`);
    const beforeOps = await panelOps();
    await clickAt('[data-focus="flip:terse"]');
    await delay(200);
    const flipped = await panelOps();
    if (!/flip\(terse\)/.test(flipped.applied)) {
      problems.push(`flipping terse left the Applied line as \"${flipped.applied}\"`);
    }
    if (flipped.id === beforeOps.id) {
      problems.push("flipping an axis did not change the program id");
    }
    if (flipped.budget !== beforeOps.budget) {
      problems.push(`a flip changed the norm budget from ${beforeOps.budget} to ${flipped.budget}`);
    }
    await clickAt('[data-focus="flip:terse"]');
    await delay(150);
    const unflipped = await panelOps();
    if (/flip\(terse\)/.test(unflipped.applied)) {
      problems.push("flipping terse twice did not remove the reflection");
    }

    const dialSet = await devtools.evaluate(`(() => {
      const a = document.getElementById('rotation-a');
      a.value = 'terse';
      a.dispatchEvent(new Event('change', { bubbles: true }));
      const b = document.getElementById('rotation-b');
      b.value = 'formal';
      b.dispatchEvent(new Event('change', { bubbles: true }));
      const angle = document.getElementById('rotation-angle');
      angle.value = '30';
      angle.dispatchEvent(new Event('input', { bubbles: true }));
      return { a: a.value, b: b.value, angle: angle.value };
    })()`);
    if (dialSet.a !== "terse" || dialSet.b !== "formal" || dialSet.angle !== "30") {
      problems.push(`the dial reads ${JSON.stringify(dialSet)} after terse→formal at 30°`);
    }
    await clickAt("#rotation");
    await delay(200);
    const rotated = await panelOps();
    if (!/rot\(terse, formal, 30°\)/.test(rotated.applied)) {
      problems.push(`the dial left the Applied line as \"${rotated.applied}\"`);
    }
    if (!/1 not expressible: rot\(terse, formal, 30°\)/.test(rotated.coverage)) {
      problems.push(`the coverage line reads \"${rotated.coverage}\" for a rotation`);
    }
    if (rotated.id === unflipped.id) {
      problems.push("turning the dial did not change the program id");
    }
    if (rotated.budget !== unflipped.budget) {
      problems.push(`a rotation changed the norm budget from ${unflipped.budget} to ${rotated.budget}`);
    }
    const dialPressed = await devtools.evaluate(
      "document.getElementById('rotation').getAttribute('aria-pressed')",
    );
    if (dialPressed !== "true") problems.push("the dial does not report itself as on");

    // 1e. The run drawer must check a pasted Run Record against the program on
    // screen, not echo it back. A matching record verifies; one naming another
    // program is a mismatch with a problem line; malformed JSON is refused
    // before any row is drawn; clear closes it.
    const drawerState = () =>
      devtools.evaluate(`(() => {
        const report = document.getElementById('record-report');
        return {
          state: report.dataset.state,
          runId: report.dataset.runId,
          problems: Number(report.dataset.problems),
          rows: Array.from(document.querySelectorAll('#record-report .record-row')).map((row) => row.textContent.trim()),
          result: document.querySelector('#record-report .record-result')?.textContent.trim() ?? '',
          hint: document.querySelector('#record-report .record-empty')?.textContent.trim() ?? '',
        };
      })()`);
    const drawerSeed = await devtools.evaluate(`(() => {
      const report = document.getElementById('record-report');
      return { programId: report.dataset.programId, packHash: report.dataset.packHash };
    })()`);
    const recordFor = (programId) =>
      JSON.stringify({
        runId: 'drawer-check',
        ts: '2026-12-08T00:00:00.000Z',
        programId,
        packHash: drawerSeed.packHash,
        backend: { kind: 'prompt', model: 'demo', revision: '0' },
        seed: 7,
        prompt_hash: 'drawer',
        params: { bench: 'smoke-001', cell: 'cell-1' },
        output: 'a measured response',
        tokens: { prompt: 3, completion: 2 },
        timings: { ttft_ms: 4, tps: 5 },
        readouts: [0.5],
        client: { version: '0.1.0' },
      });
    const pasteRecord = async (text) => {
      await devtools.evaluate(`(() => {
        const record = document.getElementById('record');
        record.value = ${JSON.stringify(text)};
        record.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await clickAt('#open-record');
      await delay(200);
    };
    if (!/^[0-9a-f]{64}$/.test(drawerSeed.programId) || !/^[0-9a-f]{64}$/.test(drawerSeed.packHash)) {
      problems.push(
        `the run drawer does not carry the panel's program id and pack hash (${JSON.stringify(drawerSeed)})`,
      );
    } else {
      await pasteRecord(recordFor(drawerSeed.programId));
      const opened = await drawerState();
      if (opened.state !== "verified" || opened.runId !== "drawer-check" || opened.problems !== 0) {
        problems.push(
          `opening a matching Run Record left state \"${opened.state}\" with ${opened.problems} problem(s)`,
        );
      }
      if (opened.result !== "matches this program and pack") {
        problems.push(`the drawer's verdict reads \"${opened.result}\" for a matching record`);
      }
      if (!opened.rows.some((row) => row.includes("bench=smoke-001"))) {
        problems.push(`the drawer's rows do not carry the record's params: ${JSON.stringify(opened.rows)}`);
      }

      // Another program's record is refused, with the problem in words.
      await pasteRecord(recordFor("0".repeat(64)));
      const mismatched = await drawerState();
      if (mismatched.state !== "mismatch" || mismatched.problems < 1) {
        problems.push(
          `a record for another program left state \"${mismatched.state}\" with ${mismatched.problems} problem(s)`,
        );
      }
      if (!mismatched.result.includes("does not match")) {
        problems.push(
          `the drawer's verdict reads \"${mismatched.result}\" for another program's record`,
        );
      }

      // Garbage is refused before a row is drawn, and clear closes the drawer.
      await pasteRecord('{"runId": "x"}');
      const refused = await drawerState();
      if (refused.state !== "refused" || refused.problems !== 1 || refused.rows.length !== 0) {
        problems.push(
          `a malformed record left state \"${refused.state}\" with ${refused.rows.length} row(s)`,
        );
      }
      await clickAt("#clear-record");
      await delay(150);
      const cleared = await drawerState();
      if (cleared.state !== "closed" || !cleared.hint) {
        problems.push(`clear left the drawer in state \"${cleared.state}\" with no hint`);
      }
      // Leave a record open so reset has to close it with the pack change.
      await pasteRecord(recordFor(drawerSeed.programId));
    }

    // 2. Reset re-locks and disables Export; orthogonalize then changes the pack.
    // The next export must still be a valid program, naming the new pack.
    await clickAt("#load-repo");
    await delay(200);
    const reset = await devtools.evaluate(`(() => ({
      result: document.getElementById('result').textContent,
      disabled: document.getElementById('export').disabled,
      value: Number(document.querySelector('[data-focus="slider:terse"]').value),
      pinned: document.getElementById('compare').dataset.pinned,
      hint: document.querySelector('#compare .compare-empty') !== null,
      record: document.getElementById('record-report').dataset.state,
      targetResidual: Number(document.getElementById('target-report').dataset.residual),
      targetMode: document.getElementById('target-report').dataset.mode,
      targetText: document.getElementById('target-report').textContent.trim(),
      matrixText: document.getElementById('matrix-report').textContent.trim(),
      sweepMarker: document.getElementById('sweep-report').dataset.marker,
      flipPressed: document.querySelector('[data-focus="flip:terse"]').getAttribute('aria-pressed'),
      rotationPressed: document.getElementById('rotation').getAttribute('aria-pressed'),
      rotationLabel: document.getElementById('rotation').textContent.trim(),
      coverage: document.getElementById('coverage').textContent,
    }))()`);
    if (reset.result !== "no steering" || reset.value !== 0) {
      problems.push(`reset left \"${reset.result}\" with terse at ${reset.value}`);
    }
    if (!reset.disabled) problems.push("Export stays enabled with nothing to export");
    if (reset.pinned !== "0" || !reset.hint) {
      problems.push(`reset left ${reset.pinned} pinned program(s) in the compare lane`);
    }
    if (reset.record !== "closed") {
      problems.push(`reset left the run drawer in state \"${reset.record}\"`);
    }
    if (reset.targetResidual !== 0 || !/target met/.test(reset.targetText)) {
      problems.push(`reset left the targets bar at residual ${reset.targetResidual}: \"${reset.targetText}\"`);
    }
    if (reset.targetMode !== "coefficient" || !/no response matrix loaded/.test(reset.matrixText)) {
      problems.push(
        `reset left the targets in mode \"${reset.targetMode}\" with matrix line \"${reset.matrixText}\"`,
      );
    }
    if (reset.sweepMarker !== "0.00") {
      problems.push(`reset left the sweep marker at ${reset.sweepMarker}`);
    }
    if (reset.flipPressed !== "false") {
      problems.push("reset left an axis flipped");
    }
    if (reset.rotationPressed !== "false" || reset.rotationLabel !== "rot 45°") {
      problems.push(
        `reset left the dial at \"${reset.rotationLabel}\" with aria-pressed=${reset.rotationPressed}`,
      );
    }
    if (reset.coverage !== "all terms expressible") {
      problems.push(`reset left the coverage line as \"${reset.coverage}\"`);
    }

    const orthoHit = await clickAt("#ortho");
    await delay(300);
    if (orthoHit !== "ortho") problems.push(`the orthogonalize click hit \"${orthoHit}\"`);
    if (devtools.exceptions.length > 0) {
      problems.push(`orthogonalize threw: ${devtools.exceptions.join(" | ").slice(0, 200)}`);
    }
    const orthoNote = await devtools.evaluate("document.getElementById('note').textContent");
    assertOrthoNote("modified-gs", orthoNote);
    await delay(400);
    const orthoLater = await devtools.evaluate("document.getElementById('note').textContent");
    if (orthoLater !== orthoNote) {
      problems.push("the orthogonalize note did not survive the next frame");
    }
    await clickAt('[data-focus="slider:terse"]', 0.75);
    await delay(200);
    const afterSteer = await devtools.evaluate("document.getElementById('note').textContent");
    if (afterSteer.startsWith("orthogonalized")) {
      problems.push("the orthogonalize note stayed after the next change");
    }
    await rm(first, { force: true });
    await clickAt("#export");
    const second = await nextDownload();
    if (second === undefined) {
      problems.push("Export after orthogonalize wrote no .steer.yaml download");
      return { problems, note: "" };
    }
    const orthoPack = await orthogonalizedPackFile(downloadDir);
    await assertReadouts(orthoPack, "after orthogonalize");
    assertPass(second, "after orthogonalize", ["--pack", orthoPack]);
    await assertBudget(second, orthoPack, "after orthogonalize");
    await assertCoverage(second, orthoPack, "after orthogonalize");
    const secondYaml = await readFile(second, "utf8");
    if (packOf(secondYaml) === packOf(firstYaml)) {
      problems.push("orthogonalize did not change the pack the export names");
    }

    // 3. The other orthogonalization mode must report the CLI's numbers too.
    await clickAt("#load-repo");
    await delay(200);
    const modeHit = await clickAt("#mode");
    await delay(150);
    const modeLabel = await devtools.evaluate("document.getElementById('mode').textContent");
    if (modeHit !== "mode" || modeLabel !== "lowdin") {
      problems.push(`switching the mode hit \"${modeHit}\" and left \"${modeLabel}\"`);
    }
    await clickAt("#ortho");
    await delay(300);
    const lowdinNote = await devtools.evaluate("document.getElementById('note').textContent");
    assertOrthoNote("lowdin", lowdinNote);

    // 4. Push every coefficient to its maximum, where the verdict flips. A note
    // that keeps saying "within budget" over a bar the CLI fails is the lie the
    // number check cannot see; this compares the words with the CLI's RESULT.
    await clickAt("#load-repo");
    await delay(200);
    await devtools.evaluate(`(() => {
      for (const slider of document.querySelectorAll('.slider')) {
        slider.value = slider.max;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    await delay(300);
    await rm(second, { force: true });
    await clickAt("#export");
    const third = await nextDownload();
    if (third === undefined) {
      problems.push("Export with every coefficient at its maximum wrote no download");
      return { problems, note: "" };
    }
    await assertBudget(third, demoPack, "with every coefficient at its maximum");

    // 5. A clamp is a term a prompt cannot carry, and the sliders never produce
    // one, so steps 1 to 4 could only ever compare "all terms expressible" with
    // itself. The guardrail control reaches the other branch, and the coverage
    // line is compared with `gimbal prompt` on the file that carries it too.
    // Its band is the reader's, so this export sets a non-default one: the file
    // and the CLI must carry that band, not the default.
    await clickAt("#load-repo");
    await delay(200);
    // The guardrail bounds one axis and the reader picks which; a control fixed
    // on `caution` would export a term nobody asked for.
    const chosen = await devtools.evaluate(`(() => {
      const select = document.getElementById('clamp-axis');
      select.value = 'sycophancy';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return {
        value: select.value,
        label: document.getElementById('clamp').textContent.trim(),
        pressed: document.getElementById('clamp').getAttribute('aria-pressed'),
      };
    })()`);
    if (chosen.value !== "sycophancy" || chosen.label !== "clamp sycophancy") {
      problems.push(
        `picking sycophancy left the select on \"${chosen.value}\" and the button reading ` +
          `\"${chosen.label}\"`,
      );
    }
    if (chosen.pressed !== "false") {
      problems.push(
        `picking an axis switched the guardrail on by itself (aria-pressed=\"${chosen.pressed}\")`,
      );
    }
    const clampHit = await clickAt("#clamp");
    await delay(200);
    const clamped = await devtools.evaluate(`(() => ({
      pressed: document.getElementById('clamp').getAttribute('aria-pressed'),
      coverage: document.getElementById('coverage').textContent.trim(),
    }))()`);
    if (clampHit !== "clamp" || clamped.pressed !== "true") {
      problems.push(`the clamp click hit \"${clampHit}\" and left aria-pressed=\"${clamped.pressed}\"`);
    }
    if (clamped.coverage !== "1 not expressible: clamp(sycophancy)") {
      problems.push(
        `with the guardrail on sycophancy the coverage line reads \"${clamped.coverage}\"`,
      );
    }
    // The select stays live while the guardrail is on: moving it must move the
    // term, not leave the axis the reader first picked in the file.
    const moved = await devtools.evaluate(`(() => {
      const select = document.getElementById('clamp-axis');
      const before = document.getElementById('program-id').dataset.programId;
      select.value = 'warm';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return {
        coverage: document.getElementById('coverage').textContent.trim(),
        applied: document.getElementById('result').textContent.trim(),
        label: document.getElementById('clamp').textContent.trim(),
        before,
        after: document.getElementById('program-id').dataset.programId,
      };
    })()`);
    if (
      moved.coverage !== "1 not expressible: clamp(warm)" ||
      !moved.applied.includes("clamp(warm, ") ||
      moved.label !== "clamp warm"
    ) {
      problems.push(
        `moving the guardrail to warm left \"${moved.coverage}\", \"${moved.applied}\" and ` +
          `\"${moved.label}\"`,
      );
    }
    if (moved.after === moved.before) {
      problems.push("moving the guardrail to another axis did not change the program id");
    }
    // A control that only relabelled itself would pass everything above, so the
    // reader moves the band and the export below has to carry it.
    const band = await devtools.evaluate(`(() => {
      const input = document.getElementById('clamp-range');
      input.value = '2';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { value: input.value, label: document.getElementById('clamp-range-value').textContent };
    })()`);
    if (band.value !== "2" || band.label !== "2.0") {
      problems.push(`setting the clamp band to 2 left value=\"${band.value}\" and label=\"${band.label}\"`);
    }
    await clickAt('[data-focus="slider:terse"]', 0.75);
    await delay(200);
    const applied = await devtools.evaluate("document.getElementById('result').textContent");
    await rm(third, { force: true });
    await clickAt("#export");
    const fourth = await nextDownload();
    if (fourth === undefined) {
      problems.push("Export with a clamp wrote no .steer.yaml download");
      return { problems, note: "" };
    }
    assertPass(fourth, "with a clamp", ["--pack", demoPack]);
    await assertBudget(fourth, demoPack, "with a clamp");
    await assertCoverage(fourth, demoPack, "with a clamp");

    // The file is the program: it must hold the band the reader set, in σ.
    const fourthYaml = await readFile(fourth, "utf8");
    const clampLine = /op: clamp, axis: (\w+)[^}]*lo: (-?[\d.]+),[^}]*hi: ([\d.]+)/.exec(
      fourthYaml,
    );
    if (
      clampLine === null ||
      clampLine[1] !== "warm" ||
      Number(clampLine[2]) !== -2 ||
      Number(clampLine[3]) !== 2
    ) {
      problems.push(
        `the downloaded clamp is ` +
          `${
            clampLine === null
              ? "absent"
              : `${clampLine[1]} ${clampLine[2]}..${clampLine[3]}σ`
          }, ` +
          "not the ±2σ guardrail the reader set on warm",
      );
    }
    // `gimbal check --json` names the program the file holds; the program id
    // covers the clamp's exact bounds, so the file's id must be the id the
    // panel compiled -- no second tick arithmetic here.
    const cliJson = spawnSync(
      process.execPath,
      [cli, "check", fourth, "--pack", demoPack, "--json"],
      { encoding: "utf8" },
    );
    let cliProgram = null;
    try {
      cliProgram = JSON.parse(cliJson.stdout);
    } catch {
      cliProgram = null;
    }
    const clampPanelId = await devtools.evaluate(
      "document.getElementById('program-id').dataset.programId ?? ''",
    );
    if (cliProgram === null) {
      problems.push(
        `gimbal check --json did not report the clamp export: ` +
          `${`${cliJson.stdout}${cliJson.stderr}`.trim().slice(0, 160)}`,
      );
    } else if (cliProgram.programId !== clampPanelId) {
      problems.push(
        `the clamp file's program id ${String(cliProgram.programId).slice(0, 12)}… does not ` +
          `match the panel's ${clampPanelId.slice(0, 12)}…`,
      );
    }
    // The Applied readout is the same program in words; a clamp there must name
    // the axis, or the terms column would hide the guardrail.
    if (!applied.includes("clamp(warm, ")) {
      problems.push(`the panel's applied terms read \"${applied}\" with no clamp on warm`);
    }

    // Reset must take the band back with the rest of the panel, not leave the
    // last reader's setting behind.
    await clickAt("#load-repo");
    await delay(200);
    const afterReset = await devtools.evaluate(`(() => ({
      band: document.getElementById('clamp-range').value,
      pressed: document.getElementById('clamp').getAttribute('aria-pressed'),
      coverage: document.getElementById('coverage').textContent.trim(),
      axis: document.getElementById('clamp-axis').value,
      label: document.getElementById('clamp').textContent.trim(),
    }))()`);
    if (
      afterReset.band !== "1.5" ||
      afterReset.pressed !== "false" ||
      afterReset.coverage !== "all terms expressible" ||
      afterReset.axis !== "caution" ||
      afterReset.label !== "clamp caution"
    ) {
      problems.push(
        `reset left the clamp band at ${afterReset.band}, aria-pressed=\"${afterReset.pressed}\", ` +
          `axis ${afterReset.axis} labelled \"${afterReset.label}\" and ` +
          `\"${afterReset.coverage}\"`,
      );
    }

    // Every export above is allowed to have no inexpressible term; without this
    // the step that reaches the non-zero form could be dropped and the coverage
    // check would keep passing on the empty form alone.
    if (inexpressibleExports === 0) {
      problems.push(
        "no exported file carried a term a prompt cannot express, so the coverage check " +
          'compared only "all terms expressible"',
      );
    }

    return {
      problems,
      note:
        `${path.basename(second)} matches both packs and budgets, the budget bar, the verdict and ` +
        "the kappa and closest-pair readouts match the CLI, the heat map's outlines agree with its " +
        "warning, the verifier lane runs the program laws and leaves the backend unknown, " +
        "the note numbers match it in both modes, the compare lane pins A and diffs the live " +
        "program by exact ticks, the targets bar measures its exact tick gap and applying it meets " +
        "the target, and with a loaded matrix it solves a readout target instead of echoing it, " +
        "the sweep strip's front, saturation and cliff equal `gimbal sweep` and its " +
        "marker follows the largest coefficient, the run drawer verifies a pasted Run Record and " +
        "refuses another program's, and the reader's clamp axis and band reach the exported file " +
        "and the program id the CLI reports",
    };
  } finally {
    await rm(downloadDir, { recursive: true, force: true }).catch(() => {});
  }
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
      // overflow. 320px is checked at normal text here; `zoomReport` checks it
      // at doubled text with a desktop viewport, where the layout stays 320px.
      if (viewport.width >= 390) {
        const zoom = await devtools.evaluate(ZOOM);
        if (zoom.overflow > 1) {
          problems.push(
            `horizontal overflow of ${zoom.overflow}px at 200% text` +
              (zoom.offenders.length > 0 ? ` (${zoom.offenders.join(", ")})` : ""),
          );
        }
      }
      if (info.strayMarkdown.length > 0) {
        problems.push(`literal backticks in prose: ${info.strayMarkdown.join(", ")}`);
      }
      if (viewport.width === 320 && info.splitTableCode.length > 0) {
        problems.push(`code words split inside a table: ${info.splitTableCode.join(", ")}`);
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
  // Resolving no link proves nothing: a probe that stopped collecting them
  // would otherwise report a green pass over an empty set.
  if (links.size === 0) {
    failures += 1;
    console.error(
      "not ok - internal links resolve\n  no internal link was collected from any page, so none was resolved",
    );
  } else if (broken.length === 0) {
    console.log(`ok - ${links.size} internal links resolve`);
  } else {
    failures += 1;
    console.error("not ok - internal links resolve");
    for (const link of broken) console.error(`  ${link}`);
  }

  for (const route of PAGES) {
    await pass(`${route} keyboard`, () => keyboardReport(route));
    await pass(`${route} skip link`, () => skipReport(route));
  }
  for (const route of ["/", "/tutorials/", "/cli/", "/cockpit/"]) {
    for (const scheme of ["light", "dark"]) {
      await pass(`${route} ${scheme} contrast`, () => contrastReport(route, { scheme }));
    }
  }
  for (const scheme of ["light", "dark"]) {
    await pass(`/app/ ${scheme} contrast`, () =>
      contrastReport("/app/", { scheme, requireScheme: true }));
  }
  // Doubling text would otherwise relax every ratio to the 3:1 large-text
  // allowance; this pass keeps the authored size as the yardstick and also
  // measures the backgrounds the narrow layout paints. 320px and 390px stack
  // differently, so both are measured.
  for (const route of PAGES) {
    for (const scheme of ["light", "dark"]) {
      await pass(`${route} ${scheme} contrast at 400% text in a 320px layout`, () =>
        contrastReport(route, { scheme, factor: 4 }));
      await pass(`${route} ${scheme} contrast at 400% text in a 390px layout`, () =>
        contrastReport(route, { scheme, factor: 4, width: 390 }));
    }
  }
  // A hover or focus colour is painted only while the pointer or keyboard is
  // there, so the passes above never measure it.
  for (const route of PAGES) {
    for (const scheme of ["light", "dark"]) {
      await pass(`${route} ${scheme} hover and focus contrast`, () =>
        hoverContrastReport(route, { scheme }));
    }
  }
  // A high-contrast palette at 400% text in both narrow widths, in both schemes:
  // each answer to `prefers-contrast: more` is a separate block, and a pass that
  // only measured dark would leave the light one unread. The pass fails if the
  // palette did not change, so a page ignoring the preference cannot pass by
  // measuring the ordinary palette twice.
  for (const route of PAGES) {
    for (const scheme of ["light", "dark"]) {
      for (const width of [320, 390]) {
        await pass(`${route} ${scheme} high contrast at 400% text in a ${width}px layout`, () =>
          highContrastReport(route, { scheme, width }));
      }
    }
  }
  // `filter` dims the locks without touching their computed colour.
  for (const scheme of ["light", "dark"]) {
    await pass(`/app/ ${scheme} filtered colours`, () => filterReport("/app/", { scheme }));
  }
  // A visited colour is declared by the theme and readable from its rule; the
  // pages with prose links are the ones where it is painted.
  for (const route of ["/tutorials/", "/cli/", "/cockpit/"]) {
    for (const scheme of ["light", "dark"]) {
      await pass(`${route} ${scheme} visited links`, () => visitedReport(route, { scheme }));
      await pass(`${route} ${scheme} visited links under prefers-contrast: more`, () =>
        visitedReport(route, { scheme, contrast: true }));
      for (const width of [320, 390]) {
        await pass(`${route} ${scheme} visited links at 400% text in a ${width}px layout`, () =>
          visitedReport(route, { scheme, factor: 4, width }));
        await pass(
          `${route} ${scheme} visited links at 400% text in a ${width}px layout under ` +
            "prefers-contrast: more",
          () => visitedReport(route, { scheme, contrast: true, factor: 4, width }),
        );
      }
    }
  }
  await pass("/app/ touch", touchReport);
  for (const route of PAGES) {
    await pass(`${route} reduced motion`, () => motionReport(route));
  }
  for (const route of PAGES) {
    await pass(`${route} forced colors`, () => forcedColorsReport(route));
  }
  for (const route of PAGES) {
    await pass(`${route} forced colors at 400% text in a 320px layout`, () =>
      forcedColorsReport(route, { factor: 4 }));
  }
  for (const [width, height] of [
    [1600, 1000],
    [1280, 900],
    [1024, 768],
    [390, 844],
    [320, 568],
  ]) {
    await pass(`/app/ readouts at ${width}px`, () => readoutReport({ width, height }));
  }
  for (const route of PAGES) {
    await pass(`${route} at 200% text in a 320px layout`, () => zoomReport(route));
  }
  for (const route of PAGES) {
    await pass(`${route} at 400% text in a 320px layout`, () =>
      zoomReport(route, { factor: 4 }));
  }
  // Only these three pages carry docs tables; running the pass on a page without
  // one would be a check that measures nothing.
  for (const route of ["/tutorials/", "/cli/", "/cockpit/"]) {
    await pass(`${route} tables at 400% text in a 320px layout`, () => tableReachReport(route));
  }
  await pass("/app/ program block", panelWrapReport);
  for (const route of PAGES) {
    await pass(`${route} keyboard at 400% text in a 320px layout`, () =>
      keyboardAtZoomReport(route));
  }
  for (const route of PAGES) {
    await pass(`${route} accessibility tree`, () => accessibilityReport(route));
  }
  await pass("/cli/ code-block shade", shadeReport);
  await pass("/app/ export", exportReport);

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
