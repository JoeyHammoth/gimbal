#!/usr/bin/env node
/**
 * Build the developer-documentation site for GitHub Pages.
 *
 * The site publishes the two product surfaces — the `gimbal` CLI and the
 * Cockpit — and nothing else. The project documents in `docs/` (research,
 * mathematics, roadmap, governance, ADRs) are for contributors and are
 * deliberately not published.
 *
 * Sources are `docs/product/cli/*.md` and `docs/product/cockpit/*.md`, plus the
 * built Cockpit itself under `app/` so the demo is reachable. A section with no
 * files renders as an explicit "no developer documentation yet" on the landing
 * page: an empty section is honest, while a placeholder page describing an
 * interface nobody wrote down would not be.
 *
 * The visual character comes from `site.config.mjs` (the terminal preset):
 * mono navigation, square corners, hairline rules, a faux-terminal hero and a
 * faint grid. There is no client-side JavaScript and no 3D: documentation is
 * readable first, and the whole site stays auditable.
 */
import { spawnSync } from "node:child_process";
import { access, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { marked } from "marked";
import theme from "../site.config.mjs";
import { footGlyph, heroStage, mathSection, nonCommutingSquare } from "./site-math.mjs";

const root = path.resolve(import.meta.dirname, "..");
const productDir = path.join(root, "docs", "product");
const siteDir = path.join(root, "site");
const assetsDir = path.join(root, "scripts", "assets");
const cockpitSource = path.join(root, "packages", "cockpit");
const coreSource = path.join(root, "packages", "core", "dist", "src");
const bannerSource = path.join(root, ".github", "assets", "social-preview.png");

marked.setOptions({ gfm: true, headerIds: false, mangle: false });

const TITLE = theme.site.name;
const SITE_URL = theme.site.url;
const BASE = theme.site.base;
const ORIGIN = `${SITE_URL}${BASE}`;
const PRODUCTS = [
  {
    id: "tutorials",
    title: "Tutorials",
    blurb: "A guided first walk from an Axis Pack to a compiled program.",
  },
  {
    id: "cli",
    title: "CLI",
    blurb: "The <code>gimbal</code> command: packs, programs, runs and checks.",
  },
  {
    id: "cockpit",
    title: "Cockpit",
    blurb: "The browser instrument panel: axes, the Gram matrix, the norm budget.",
  },
];

/**
 * The commit this build came from, written to `build.json` beside the pages.
 *
 * A deployed page and the CLI that checks it must be one build: `check-site
 * --url` compares this stamp with the checkout, so a deploy that has not
 * finished fails as "built from X" instead of reporting the differences as
 * page bugs. `GITHUB_SHA` covers CI; `dirty` records a local build that is not
 * exactly its commit.
 */
function buildStamp() {
  const run = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const head = run(["rev-parse", "HEAD"]);
  const status = run(["status", "--porcelain", "--untracked-files=no"]);
  return {
    commit: process.env.GITHUB_SHA ?? (head.status === 0 ? head.stdout.trim() : ""),
    dirty: status.status === 0 ? status.stdout.trim() !== "" : null,
  };
}

function slug(file) {
  return file.replace(/\.md$/, "");
}

function titleOf(markdown, fallback) {
  const heading = /^#\s+(.+)$/m.exec(markdown);
  if (heading !== null) return heading[1].replace(/[#*`]/g, "").trim();
  return fallback;
}

/** Rewrite Markdown links to rendered pages, keeping anchors intact. */
function rewriteLinks(html) {
  return html
    .replace(/href="([^"]*?)README\.md(#[^"]*)?"/g, 'href="$1index.html$2"')
    .replace(/href="([^":]*?)\.md(#[^"]*)?"/g, 'href="$1.html$2"');
}

function escapeAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A heading's URL fragment: ASCII words, hyphens, stable within a page. */
function slugify(text) {
  const base = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base === "" ? "section" : base;
}

/**
 * A heading's visible text, without its inline markup.
 *
 * A single character pass is deliberate: stripping tags with a regular
 * expression can leave a fragment such as `<script` behind on malformed input,
 * which is both the wrong label and an injection risk if it ever reaches HTML.
 * Everything that reaches the page is escaped again at the sink.
 */
function plainText(html) {
  let output = "";
  let insideTag = false;
  for (const character of html) {
    if (character === "<") insideTag = true;
    else if (character === ">" && insideTag) insideTag = false;
    else if (!insideTag) output += character;
  }
  return output
    .replace(/&[^;]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Give every h2/h3 an id and collect an "On this page" list.
 *
 * The docs pages carry a right-hand contents rail, as the style guide asks for
 * the docs shell. `marked` no longer emits heading ids, so they are added here
 * and the list is built from the same pass; a heading rename cannot leave a
 * stale entry behind.
 */
function withHeadings(html) {
  const entries = [];
  const used = new Map();
  const rewritten = html.replace(/<h([23])>(.*?)<\/h\1>/gs, (match, level, inner) => {
    const text = plainText(inner);
    let id = slugify(text);
    const seen = used.get(id) ?? 0;
    used.set(id, seen + 1);
    if (seen > 0) id = `${id}-${seen + 1}`;
    entries.push({ level: Number(level), id, text });
    return `<h${level} id="${escapeAttribute(id)}">${inner}</h${level}>`;
  });
  return { html: rewritten, entries };
}

function tocMarkup(entries) {
  if (entries.length < 2) return "";
  const items = entries
    .map(
      (entry) =>
        `<li class="toc-level-${entry.level}"><a href="#${escapeAttribute(entry.id)}">${escapeText(entry.text)}</a></li>`,
    )
    .join("\n");
  return `<nav class="toc" aria-label="On this page">
<p class="toc-title">On this page</p>
<ul>${items}</ul>
</nav>`;
}

function metaTags({ title, description, canonical, type = "website" }) {
  return `<meta name="description" content="${escapeAttribute(description)}">
<link rel="canonical" href="${escapeAttribute(canonical)}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#0b1210" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#f7faf8" media="(prefers-color-scheme: light)">
<meta property="og:type" content="${escapeAttribute(type)}">
<meta property="og:site_name" content="${escapeAttribute(TITLE)}">
<meta property="og:title" content="${escapeAttribute(title)}">
<meta property="og:description" content="${escapeAttribute(description)}">
<meta property="og:url" content="${escapeAttribute(canonical)}">
<meta property="og:image" content="${escapeAttribute(`${ORIGIN}assets/social-preview.png`)}">
<meta name="twitter:card" content="summary_large_image">`;
}

function masthead({ depth }) {
  const up = "../".repeat(depth);
  return `<header class="masthead">
  <a class="brand" href="${up}index.html"><span class="brand-prompt" aria-hidden="true">&gt;</span>${TITLE}</a>
  <nav aria-label="Sections">
    <a href="${up}tutorials/index.html">Tutorial</a>
    <a href="${up}cli/index.html">CLI</a>
    <a href="${up}cockpit/index.html">Cockpit</a>
    <a href="${up}app/index.html">Demo</a>
    <a href="${escapeAttribute(theme.site.repo)}">GitHub</a>
  </nav>
</header>`;
}

function shell({ title, description, body, nav, section, toc, canonical }) {
  const items = nav
    .map(
      (entry) =>
        `<li><a href="${entry.path}"${entry.current ? ' aria-current="page"' : ""}>${escapeText(entry.title)}</a></li>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en" data-preset="terminal">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeText(title)} · ${TITLE} ${section}</title>
${metaTags({ title: `${title} · ${TITLE}`, description, canonical })}
<link rel="icon" href="../assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${masthead({ depth: 1 })}
<div class="shell">
<nav class="sidebar" aria-label="Pages">
<p class="sidebar-title">${section}</p>
<ul>${items}</ul>
<p class="sidebar-back"><a href="../index.html">All docs</a></p>
</nav>
<main id="main" class="content">
${body}
<footer class="foot">
  ${footGlyph()}
  <p>Developer documentation for the ${section}. Project planning and research documents are not published here.</p>
  <p>Code is Apache-2.0; documents are CC BY 4.0. <a href="${escapeAttribute(theme.site.repo)}">Source and issues</a>.</p>
</footer>
</main>
${toc}
</div>
</body>
</html>
`;
}

/** One section's Markdown files, sorted; missing directory means "no docs". */
async function readSection(product) {
  const directory = path.join(productDir, product.id);
  if (!existsSync(directory)) return [];
  const files = (await readdir(directory)).filter((file) => file.endsWith(".md")).sort();
  const docs = [];
  for (const file of files) {
    const markdown = await readFile(path.join(directory, file), "utf8");
    const name = slug(file);
    docs.push({
      name,
      markdown,
      title: titleOf(markdown, product.title),
      href: name === "README" ? "index.html" : `${name}.html`,
    });
  }
  return docs;
}

/** Fail the build on a broken local link, as the old site did. */
function assertLinksResolve(html, pagePath, label) {
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1];
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) continue;
    const target = href.split("#")[0].split("?")[0];
    if (target === "") continue;
    const resolved = path.resolve(path.dirname(pagePath), decodeURIComponent(target));
    if (!existsSync(resolved)) {
      throw new Error(`${label}: broken local link ${href}`);
    }
  }
}

export function landing(cards) {
  return `<!doctype html>
<html lang="en" data-preset="terminal">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE} — ${escapeText(theme.site.tagline)}</title>
${metaTags({
  title: `${TITLE} — ${theme.site.tagline}`,
  description: theme.site.description,
  canonical: ORIGIN,
})}
<link rel="icon" href="./assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="./assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <a class="brand" href="./index.html"><span class="brand-prompt" aria-hidden="true">&gt;</span>${TITLE}</a>
  <nav aria-label="Sections">
    <a href="./tutorials/index.html">Tutorial</a>
    <a href="./cli/index.html">CLI</a>
    <a href="./cockpit/index.html">Cockpit</a>
    <a href="./app/index.html">Demo</a>
    <a href="${escapeAttribute(theme.site.repo)}">GitHub</a>
  </nav>
</header>
<main id="main" class="content landing">
<section class="hero">
${heroStage()}
  <p class="eyebrow">Developer documentation</p>
  <h1>Steer by laws, not by vibes.</h1>
  <p class="lede">Gimbal is a library, a CLI and an instrument panel for steering language
  models with structure: calibrated axes, measured independence, and guarantees that
  have a named witness.</p>
  <p class="actions">
    <a class="button" href="./cli/index.html">Read the CLI docs</a>
    <a class="button button-quiet" href="./app/index.html">Open the Cockpit</a>
  </p>
  <figure class="terminal">
    <pre><span class="term-path">~/gimbal</span> <span class="term-prompt">$</span> gimbal axes check examples/review-bot/pack.json
pack        review-bot/synthetic  (toy-review-2b (synthetic; no model was run) L14)
axes        5 (5 calibrated)
kappa       25.615   closest pair 37.3°
policy      max kappa 10.0 · min angle 20°
RESULT      fail
<span class="term-note"># exit 3 — the example pack fails on purpose</span></pre>
    <figcaption>Two axes that are 8° apart are the same knob. Naming them differently
    does not make them independent; measuring the Gram matrix does.</figcaption>
  </figure>
</section>

<section class="section" aria-labelledby="what">
  <h2 id="what">What the site covers</h2>
  <dl class="strip">
    <div><dt>Exact core</dt><dd>Integer ticks; merge, undo and diff compute exactly.</dd></div>
    <div><dt>Measured geometry</dt><dd>Gram matrix, κ and principal angles, not labels.</dd></div>
    <div><dt>Model-free</dt><dd>No model is run; the demo pack says so in its id.</dd></div>
    <div><dt>Auditable</dt><dd>Zero-runtime-dependency core, static docs, named witnesses.</dd></div>
  </dl>
</section>

${mathSection()}

<section class="section" aria-labelledby="product">
  <h2 id="product">Two views of one program</h2>
  <p>The CLI is a shell over files; the Cockpit is a panel over the same files. Both
  read the same Axis Pack and the same <code>.steer.yaml</code>.</p>
  <ul class="cards">
${cards}
  </ul>
</section>

<section class="section" aria-labelledby="start">
  <h2 id="start">Three commands</h2>
  <p>Requires Node.js 20 or newer and pnpm 9. The third command prints the failing
  report above; the failure is the demonstration.</p>
  <pre><code>pnpm install
pnpm build
pnpm steer axes check examples/review-bot/pack.json</code></pre>
  <p>Next: <a href="./tutorials/index.html">your first steering vector</a> is a
  fifteen-minute walkthrough; <a href="./cli/index.html">the CLI tour</a> covers
  packs, grammar, programs, conformance and the bench; <a href="./cockpit/index.html">the Cockpit guide</a>
  explains every control in the panel.</p>
</section>

<section class="demo" aria-labelledby="demo">
  <h2 id="demo">Cockpit demo</h2>
  <p>The panel runs the compiled core in the browser: move a coefficient, lock an axis,
  orthogonalize the pack, and export the result as <code>.steer.yaml</code>.</p>
  <p><a class="button" href="./app/index.html">Open the Cockpit</a></p>
  <p class="tiny">The demo pack is synthetic. Gram, κ and the norm budget are computed
  exactly; behavioural claims are never inferred from geometry.</p>
</section>

<footer class="foot">
  ${footGlyph()}
  <p>Code is Apache-2.0; documents are CC BY 4.0. The
  <a href="${escapeAttribute(theme.site.repo)}">repository</a> carries the
  specification, research program and governance documents; they are not published
  here.</p>
</footer>
</main>
</body>
</html>
`;
}

function notFound() {
  return `<!doctype html>
<html lang="en" data-preset="terminal">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found · ${TITLE}</title>
${metaTags({
  title: `Page not found · ${TITLE}`,
  description: "This path is not part of the Gimbal developer documentation.",
  canonical: `${ORIGIN}404.html`,
})}
<link rel="icon" href="./assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="./assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${masthead({ depth: 0 })}
<main id="main" class="content landing">
<div class="not-found">
<p class="eyebrow">404</p>
<h1>No such page</h1>
${nonCommutingSquare()}
<p>The path is not part of the published documentation. The site publishes the CLI
and Cockpit pages, plus the Cockpit demo; project planning and research documents
stay in the repository.</p>
<p class="actions">
  <a class="button" href="./index.html">Documentation home</a>
  <a class="button button-quiet" href="./cli/index.html">CLI reference</a>
</p>
</div>
</main>
</body>
</html>
`;
}

/** A plain-text index for downstream tools; the pages remain canonical. */
function llmsIndex(sections) {
  const lines = [
    `# ${TITLE}`,
    "",
    `> ${theme.site.description}`,
    "",
    "The published site covers the product surfaces only. Project planning, research",
    "and governance documents stay in the repository and are not published here.",
    "",
    "## Documentation",
    "",
  ];
  for (const section of sections) {
    if (section.docs.length === 0) continue;
    for (const doc of section.docs) {
      const url = `${ORIGIN}${section.id}/${doc.href}`;
      lines.push(`- [${doc.title}](${url})`);
    }
  }
  lines.push(
    "",
    "## Repository",
    "",
    `- [Source, specification and research program](${theme.site.repo})`,
    "",
  );
  return lines.join("\n");
}

/** Copy the built Cockpit beside its core build, exactly as Pages serves it. */
async function stageCockpit() {
  try {
    await access(path.join(cockpitSource, "dist", "app.js"));
    await access(path.join(coreSource, "index.js"));
  } catch {
    throw new Error("site: the Cockpit core build is missing; run `pnpm build` first");
  }
  const appDir = path.join(siteDir, "app");
  const coreDir = path.join(siteDir, "core");
  await mkdir(appDir, { recursive: true });
  await mkdir(coreDir, { recursive: true });
  await cp(path.join(cockpitSource, "index.html"), path.join(appDir, "index.html"));
  await cp(path.join(cockpitSource, "styles.css"), path.join(appDir, "styles.css"));
  await cp(path.join(cockpitSource, "dist"), appDir, { recursive: true });
  await cp(coreSource, coreDir, { recursive: true });
}

async function build() {
  await rm(siteDir, { recursive: true, force: true });
  await mkdir(path.join(siteDir, "assets"), { recursive: true });
  await cp(path.join(assetsDir, "style.css"), path.join(siteDir, "assets", "style.css"));
  await cp(path.join(assetsDir, "favicon.svg"), path.join(siteDir, "assets", "favicon.svg"));
  if (existsSync(bannerSource)) {
    await cp(bannerSource, path.join(siteDir, "assets", "social-preview.png"));
  }
  await writeFile(
    path.join(siteDir, "build.json"),
    `${JSON.stringify(buildStamp(), null, 2)}\n`,
    "utf8",
  );

  const sections = [];
  for (const product of PRODUCTS) {
    sections.push({ ...product, docs: await readSection(product) });
  }

  const cards = sections
    .map((section) =>
      section.docs.length === 0
        ? `<li><div><strong>${section.title}</strong><span>${section.blurb} No developer documentation yet.</span></div></li>`
        : `<li><a href="./${section.id}/index.html"><strong>${section.title}</strong><span>${section.blurb} ${section.docs.length} page(s).</span></a></li>`,
    )
    .join("\n");

  const pending = [];
  const home = landing(cards);
  const homePath = path.join(siteDir, "index.html");
  await writeFile(homePath, home, "utf8");
  pending.push({ page: home, pagePath: homePath, label: "landing" });
  await stageCockpit();

  for (const section of sections) {
    if (section.docs.length === 0) continue;
    const outDir = path.join(siteDir, section.id);
    await mkdir(outDir, { recursive: true });
    for (const doc of section.docs) {
      const rendered = rewriteLinks(await marked.parse(doc.markdown));
      const { html, entries } = withHeadings(rendered);
      const nav = section.docs.map((entry) => ({
        path: entry.href,
        title: entry.title,
        current: entry.name === doc.name,
      }));
      const canonical = `${ORIGIN}${section.id}/${doc.name === "README" ? "" : doc.href}`;
      const page = shell({
        title: doc.title,
        description: `${doc.title} — developer documentation for the Gimbal ${section.title}.`,
        body: html,
        nav,
        section: section.title,
        toc: tocMarkup(entries),
        canonical,
      });
      const pagePath = path.join(outDir, doc.href);
      pending.push({ page, pagePath, label: `${section.id}/${doc.name}` });
      await writeFile(pagePath, page, "utf8");
    }
  }

  const missing = notFound();
  const missingPath = path.join(siteDir, "404.html");
  pending.push({ page: missing, pagePath: missingPath, label: "404" });
  await writeFile(missingPath, missing, "utf8");

  await writeFile(path.join(siteDir, "llms.txt"), `${llmsIndex(sections)}\n`, "utf8");

  for (const { page, pagePath, label } of pending) {
    assertLinksResolve(page, pagePath, label);
  }

  const empty = sections.filter((section) => section.docs.length === 0);
  const pages = 1 + sections.reduce((count, section) => count + section.docs.length, 0);
  console.log(
    `site: ${pages} page(s), a 404 and llms.txt, plus the Cockpit demo at /app/ — product docs only` +
      (empty.length > 0 ? `; empty sections: ${empty.map((entry) => entry.id).join(", ")}` : ""),
  );
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await build();
}
