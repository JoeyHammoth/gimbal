#!/usr/bin/env node
/**
 * Serve `site/` locally; ES modules need a real server, not file://.
 *
 *   node scripts/serve-site.mjs           serve at http://localhost:4321/ until stopped
 *   node scripts/serve-site.mjs --check   fetch each published path once, then exit
 *
 * `--check` is what the docs check replays: it answers for the landing page, the
 * two product sections, the Cockpit and its core module, and exits non-zero if
 * any of them is not 200. It needs `pnpm build && pnpm site` first.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "site");
const check = process.argv.includes("--check");
const port = Number(process.env.PORT ?? (check ? 0 : 4321));

const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

const server = createServer(async (request, response) => {
  let pathname;
  try {
    const url = new URL(request.url ?? "/", `http://localhost:${port}`);
    pathname = decodeURIComponent(url.pathname);
  } catch {
    // A malformed request path (for example `//`) must not take the
    // development server down.
    response.writeHead(400, { "content-type": "text/plain" }).end("bad request");
    return;
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const file = path.join(root, pathname);
  if (!file.startsWith(root)) {
    response.writeHead(403).end("forbidden");
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, { "content-type": types.get(path.extname(file)) ?? "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }
});

if (check) {
  if (!existsSync(path.join(root, "index.html"))) {
    console.error("site: no built site; run `pnpm build && pnpm site` first");
    process.exit(1);
  }
  const listening = await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
  const paths = ["/", "/cli/", "/cockpit/", "/app/index.html", "/core/index.js"];
  const results = [];
  let failed = false;
  for (const route of paths) {
    const response = await fetch(`http://127.0.0.1:${listening}${route}`);
    results.push(`${route} ${response.status}`);
    if (!response.ok) failed = true;
    await response.arrayBuffer();
  }
  server.close();
  console.log(`site: ${results.join(", ")}`);
  process.exitCode = failed ? 1 : 0;
} else {
  server.listen(port, () => {
    console.log(`site: http://localhost:${port}/`);
  });
}
