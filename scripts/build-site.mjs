#!/usr/bin/env node
/**
 * Build the developer-documentation site for GitHub Pages.
 *
 * The site publishes documentation for the two product surfaces — the `gimbal`
 * CLI and the Cockpit — and nothing else. The project documents in `docs/`
 * (research, mathematics, roadmap, governance, ADRs) are for contributors and
 * are deliberately not published.
 *
 * Sources are `docs/product/cli/*.md` and `docs/product/cockpit/*.md`. A section
 * with no files renders as an explicit "no developer documentation yet" on the
 * landing page: an empty section is honest, while a placeholder page describing
 * an interface nobody wrote down would not be.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { marked } from "marked";

const root = path.resolve(import.meta.dirname, "..");
const productDir = path.join(root, "docs", "product");
const siteDir = path.join(root, "site");
const assetsDir = path.join(root, "scripts", "assets");

marked.setOptions({ gfm: true, headerIds: false, mangle: false });

const TITLE = "Gimbal";
const PRODUCTS = [
  {
    id: "cli",
    title: "CLI",
    blurb: "The `gimbal` command: packs, programs, runs and checks.",
  },
  {
    id: "cockpit",
    title: "Cockpit",
    blurb: "The browser instrument panel: axes, the Gram matrix, the norm budget.",
  },
];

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

function shell({ title, body, nav, section, depth }) {
  const up = "../".repeat(depth);
  const items = nav
    .map(
      (entry) =>
        `<li><a href="${entry.path}"${entry.current ? ' aria-current="page"' : ""}>${entry.title}</a></li>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${TITLE} ${section}</title>
<meta name="description" content="Developer documentation for the ${section}.">
<link rel="stylesheet" href="${up}assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <a class="brand" href="${up}index.html">${TITLE}</a>
  <nav aria-label="Sections"><span>${section}</span></nav>
</header>
<div class="shell">
<nav class="sidebar" aria-label="Pages"><ul>${items}</ul></nav>
<main id="main" class="content">
${body}
<footer class="foot">
  <p>Developer documentation for the ${section}. Project planning and research documents are not published here.</p>
</footer>
</main>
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

function landing(cards) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE} — developer documentation</title>
<meta name="description" content="Developer documentation for the Gimbal CLI and Cockpit.">
<link rel="stylesheet" href="./assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead"><span class="brand">${TITLE}</span>
<nav aria-label="Sections"><span>Developer documentation</span></nav></header>
<main id="main" class="content landing">
<h1>Developer documentation</h1>
<p class="lede">The product is the <code>gimbal</code> command line and the Cockpit instrument
panel. This site documents those two surfaces and nothing else.</p>
<ul class="cards">
${cards}
</ul>
<footer class="foot"><p>Project planning, research and governance documents live in the
repository and are not published here.</p></footer>
</main>
</body>
</html>
`;
}

async function build() {
  await rm(siteDir, { recursive: true, force: true });
  await mkdir(path.join(siteDir, "assets"), { recursive: true });
  await cp(path.join(assetsDir, "style.css"), path.join(siteDir, "assets", "style.css"));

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

  await writeFile(path.join(siteDir, "index.html"), landing(cards), "utf8");

  const pending = [];
  for (const section of sections) {
    if (section.docs.length === 0) continue;
    const outDir = path.join(siteDir, section.id);
    await mkdir(outDir, { recursive: true });
    for (const doc of section.docs) {
      const html = rewriteLinks(await marked.parse(doc.markdown));
      const nav = section.docs.map((entry) => ({
        path: entry.href,
        title: entry.title,
        current: entry.name === doc.name,
      }));
      const page = shell({
        title: doc.title,
        body: html,
        nav,
        section: section.title,
        depth: 1,
      });
      const pagePath = path.join(outDir, doc.href);
      pending.push({ page, pagePath, label: `${section.id}/${doc.name}` });
      await writeFile(pagePath, page, "utf8");
    }
  }

  for (const { page, pagePath, label } of pending) {
    assertLinksResolve(page, pagePath, label);
  }

  const empty = sections.filter((section) => section.docs.length === 0);
  const pages = 1 + sections.reduce((count, section) => count + section.docs.length, 0);
  console.log(
    `site: ${pages} page(s) written to site/ — product docs only` +
      (empty.length > 0 ? `; empty sections: ${empty.map((entry) => entry.id).join(", ")}` : ""),
  );
}

await build();
