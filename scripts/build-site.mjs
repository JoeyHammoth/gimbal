#!/usr/bin/env node
/**
 * Build the documentation site for GitHub Pages.
 *
 * The site is static: docs are rendered from Markdown, the Cockpit and the core
 * are copied from their build output. Relative links only, so the site works
 * under the `/gimbal/` project sub-path without a rewrite pass.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { marked } from "marked";

const root = path.resolve(import.meta.dirname, "..");
const docsDir = path.join(root, "docs");
const siteDir = path.join(root, "site");
const assetsDir = path.join(root, "scripts", "assets");

marked.setOptions({ gfm: true, headerIds: false, mangle: false });

const TITLE = "Gimbal";
const TAGLINE = "Steer by laws, not by vibes.";

function slug(file) {
  return file.replace(/\.md$/, "");
}

function titleOf(markdown, file) {
  const heading = /^#\s+(.+)$/m.exec(markdown);
  if (heading !== null) return heading[1].replace(/[#*`]/g, "").trim();
  return file;
}

/** Rewrite Markdown links to the rendered pages, keeping anchors intact. */
function rewriteLinks(html) {
  return html
    .replace(/href="([^"]*?)README\.md(#[^"]*)?"/g, 'href="$1index.html$2"')
    .replace(/href="([^":]*?)\.md(#[^"]*)?"/g, 'href="$1.html$2"')
    .replace(/href="\.\.\/README\.md(#[^"]*)?"/g, 'href="../index.html$1"');
}

/**
 * Shared page shell. `depth` is the number of directories between the page and
 * `site/`: 1 for `docs/*.html`, 2 for `docs/adr/*.html`. Nav paths are stored
 * relative to `site/docs/`, so one sidebar definition works at both depths.
 */
function layout({ title, body, nav, active, depth }) {
  const up = "../".repeat(depth);
  // Nav paths are relative to `site/docs/`, one level up from an ADR page.
  const navUp = "../".repeat(depth - 1);
  const items = nav
    .map(
      (entry) =>
        `<li><a href="${navUp}${entry.path}"${entry.path === active ? ' aria-current="page"' : ""}>${entry.title}</a></li>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${TITLE}</title>
<meta name="description" content="${TAGLINE}">
<link rel="stylesheet" href="${up}assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <a class="brand" href="${up}index.html">${TITLE}</a>
  <nav aria-label="Sections"><a href="${up}app/index.html">Cockpit</a><a href="${up}index.html">Overview</a></nav>
</header>
<div class="shell">
<nav class="sidebar" aria-label="Documents"><ul>${items}</ul></nav>
<main id="main" class="content">
${body}
<footer class="foot">
  <p>Apache-2.0 code · CC BY 4.0 documents. Every empirical claim carries an evidence level, and nothing here is measured on a model unless a run record says so.</p>
</footer>
</main>
</div>
</body>
</html>
`;
}

/**
 * Fail the build on a broken local link. Applied to the ADR pages, whose
 * `../doc.md` links are the ones most likely to rot when a file is renamed;
 * a stale link must not ship just because it renders.
 */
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

async function build() {
  if (!existsSync(docsDir)) throw new Error("docs/ is missing");
  await rm(siteDir, { recursive: true, force: true });
  await mkdir(path.join(siteDir, "docs"), { recursive: true });
  await mkdir(path.join(siteDir, "assets"), { recursive: true });

  const files = (await readdir(docsDir)).filter((file) => file.endsWith(".md")).sort();

  // Architecture decision records live in `docs/adr/` and get their own pages,
  // so a decision is readable on the site rather than only in the repository.
  const adrDir = path.join(docsDir, "adr");
  const adrFiles = existsSync(adrDir)
    ? (await readdir(adrDir)).filter((file) => file.endsWith(".md")).sort()
    : [];
  const adrDocs = [];
  for (const file of adrFiles) {
    const markdown = await readFile(path.join(adrDir, file), "utf8");
    const name = slug(file);
    adrDocs.push({
      name,
      markdown,
      path: `adr/${name}.html`,
      title: titleOf(markdown, file).replace(/^ADR\s+(\d+)\s+—\s+/, "ADR $1 · "),
    });
  }

  const nav = [
    ...files.map((file) => {
      const name = slug(file);
      return {
        path: name === "README" ? "index.html" : `${name}.html`,
        title: name === "README" ? "Overview" : name.replace(/-/g, " ").replace(/^(\d+)/, "$1 ·"),
      };
    }),
    ...adrDocs.map((doc) => ({ path: doc.path, title: doc.title })),
  ];

  const pendingGuards = [];
  for (const file of files) {
    const markdown = await readFile(path.join(docsDir, file), "utf8");
    const name = slug(file);
    const href = name === "README" ? "index.html" : `${name}.html`;
    const html = rewriteLinks(await marked.parse(markdown));
    const pagePath = path.join(siteDir, "docs", href);
    const page = layout({ title: titleOf(markdown, file), body: html, nav, active: href, depth: 1 });
    pendingGuards.push({ page, pagePath, label: `docs/${name}` });
    await writeFile(pagePath, page, "utf8");
  }

  if (adrDocs.length > 0) await mkdir(path.join(siteDir, "docs", "adr"), { recursive: true });
  for (const doc of adrDocs) {
    const html = rewriteLinks(await marked.parse(doc.markdown));
    const pagePath = path.join(siteDir, "docs", doc.path);
    const page = layout({
      title: titleOf(doc.markdown, doc.name),
      body: html,
      nav,
      active: doc.path,
      depth: 2,
    });
    pendingGuards.push({ page, pagePath, label: `docs/adr/${doc.name}` });
    await writeFile(pagePath, page, "utf8");
  }

  await cp(path.join(assetsDir, "style.css"), path.join(siteDir, "assets", "style.css"));

  // Cockpit and core are plain ESM: copy the build output unchanged.
  const cockpitDist = path.join(root, "packages", "cockpit", "dist");
  const coreDist = path.join(root, "packages", "core", "dist", "src");
  if (!existsSync(cockpitDist) || !existsSync(coreDist)) {
    throw new Error("build the packages first: pnpm build");
  }
  await mkdir(path.join(siteDir, "app"), { recursive: true });
  await cp(path.join(root, "packages", "cockpit", "index.html"), path.join(siteDir, "app", "index.html"));
  await cp(path.join(root, "packages", "cockpit", "styles.css"), path.join(siteDir, "app", "styles.css"));
  await cp(cockpitDist, path.join(siteDir, "app"), { recursive: true });
  await cp(coreDist, path.join(siteDir, "core"), { recursive: true });

  await writeFile(
    path.join(siteDir, "index.html"),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE} — ${TAGLINE}</title>
<meta name="description" content="Lawful steering for language models: calibrated axes, measured independence, and guarantees with named witnesses.">
<link rel="stylesheet" href="./assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead"><span class="brand">${TITLE}</span>
<nav aria-label="Sections"><a href="./app/index.html">Cockpit</a><a href="./docs/index.html">Docs</a></nav></header>
<main id="main" class="content landing">
<h1>${TAGLINE}</h1>
<p class="lede">A library, a CLI and an instrument panel for steering language models with
<em>laws</em>: every guarantee has a named witness — a proof, a property test, or a runtime
monitor — and every approximate law reports a measured defect.</p>
<ul class="cards">
<li><a href="./app/index.html"><strong>Cockpit</strong><span>Try the panel: calibrated sliders, a measured Gram matrix, a norm budget.</span></a></li>
<li><a href="./docs/index.html"><strong>Documents</strong><span>Research synthesis, the mathematics, the specification cards, the roadmap.</span></a></li>
<li><a href="./docs/09-lawful-steering-specification.html"><strong>Specification</strong><span>What “lawful steering” means, with laws, tiers and falsifiers.</span></a></li>
<li><a href="./docs/03-product-design-and-ux.html"><strong>CLI &amp; grammar</strong><span>The steering grammar, the file format, and exit codes CI can trust.</span></a></li>
</ul>
<footer class="foot"><p>Apache-2.0 code · CC BY 4.0 documents.</p></footer>
</main>
</body>
</html>
`,
    "utf8",
  );

  // The guards run last: the shell links to the landing page, which is written
  // below, so every referenced file exists only at this point.
  for (const { page, pagePath, label } of pendingGuards) {
    assertLinksResolve(page, pagePath, label);
  }

  // Every docs page, every ADR, the Cockpit and the landing page.
  const pages = files.length + adrDocs.length + 2;
  console.log(`site: ${pages} pages written to ${path.relative(root, siteDir)}/`);
}

await build();
