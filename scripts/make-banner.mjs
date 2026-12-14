#!/usr/bin/env node
/**
 * Generates the README banner (light + dark SVG), the 1280 × 640 social
 * preview, and a PNG copy of the social preview when a Chrome binary is
 * available.
 *
 * The palette is the `terminal` preset with this project's green hue; the
 * composition is the preset's: prompt glyph, block cursor, faint scanlines.
 * SVG renderers do not load web fonts and do not parse `oklch()`, so the
 * colours are hex and the type is a system mono stack.
 *
 *   node scripts/make-banner.mjs
 *
 * The script fails if any text pair drops below WCAG AA, so a hue change
 * cannot quietly make the banner unreadable. The PNG is a convenience for
 * GitHub's Settings → Social preview upload, which cannot be set by commit;
 * when Chrome is absent the SVG is still written and the PNG step is skipped.
 */
import { copyFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import config from "../site.config.mjs";

const OUT = path.join(import.meta.dirname, "..", ".github", "assets");
const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

export const palettes = {
  dark: { bg: "#0b1210", fg: "#e8f3ee", muted: "#9db3aa", accent: "#6ee7b7", accent2: "#ffcc66" },
  light: { bg: "#f7faf8", fg: "#12211b", muted: "#4d6159", accent: "#0f6b52", accent2: "#8a5a00" },
};

const escapeXml = (value) =>
  String(value).replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);

const channel = (value) => (value /= 255) <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

function luminance(hex) {
  const number = parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((number >> 16) & 255) +
    0.7152 * channel((number >> 8) & 255) +
    0.0722 * channel(number & 255)
  );
}

export function contrast(one, other) {
  const [bright, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (bright + 0.05) / (dark + 0.05);
}

export function assertContrast(palette, label) {
  const checks = [
    ["fg/bg", contrast(palette.fg, palette.bg), 4.5],
    ["muted/bg", contrast(palette.muted, palette.bg), 4.5],
    ["accent/bg", contrast(palette.accent, palette.bg), 3],
    ["accent2/bg", contrast(palette.accent2, palette.bg), 3],
  ];
  for (const [name, ratio, minimum] of checks) {
    if (ratio < minimum) {
      throw new Error(`${label}: ${name} contrast ${ratio.toFixed(2)} is below ${minimum}`);
    }
  }
}

/**
 * The same B2 root system as the hero, so the README and the site show one
 * picture: eight roots at two lengths, the four reflection axes, the eight
 * chambers and the example pack's 37.3° arc. Drawn to the right of the copy and
 * sized from the image height, so the 1280 × 320 banner and the 1280 × 640
 * social preview carry the same figure at their own scale. No text inside it,
 * so an SVG renderer needs no fonts to draw it.
 */
function rootSystem(palette, width, height) {
  const radius = Math.min(height * 0.4, 160);
  const cx = Math.round(width - 64 - radius);
  const cy = Math.round(height / 2);
  const near = Math.round(radius * 0.55);
  const far = Math.round(near * Math.SQRT2);
  const at = (mate, degrees) => {
    const radians = (degrees * Math.PI) / 180;
    return [
      Math.round((cx + mate * Math.cos(radians)) * 10) / 10,
      Math.round((cy - mate * Math.sin(radians)) * 10) / 10,
    ];
  };

  const walls = [0, 45, 90, 135]
    .map((angle) => {
      const [x1, y1] = at(far, angle);
      const [x2, y2] = at(far, angle + 180);
      const dash = angle % 90 === 0 ? "" : ' stroke-dasharray="4 6"';
      return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${palette.muted}" stroke-opacity=".45"${dash}/>`;
    })
    .join("");

  const chambers = Array.from({ length: 8 }, (_, index) => {
    const from = index * 45;
    const [x1, y1] = at(far, from);
    const [x2, y2] = at(far, from + 45);
    return `<path d="M${cx} ${cy}L${x1} ${y1}A${far} ${far} 0 0 0 ${x2} ${y2}Z" fill="${palette.accent}" fill-opacity=".055"/>`;
  }).join("");

  const spokes = Array.from({ length: 8 }, (_, index) => {
    const [x, y] = at(index % 2 === 0 ? near : far, index * 45);
    return `<path d="M${cx} ${cy}L${x} ${y}" stroke="${palette.accent}" stroke-opacity=".38"/>`;
  }).join("");

  const roots = Array.from({ length: 8 }, (_, index) => {
    const [x, y] = at(index % 2 === 0 ? near : far, index * 45);
    return `<circle cx="${x}" cy="${y}" r="${index % 2 === 0 ? 3.4 : 2.6}" fill="${palette.accent}" fill-opacity=".7"/>`;
  }).join("");

  return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${palette.muted}" stroke-opacity=".35" stroke-dasharray="3 8"/>${chambers}${walls}${spokes}${roots}<path d="M${at(radius * 0.86, 47.3).join(" ")}A${Math.round(radius * 0.86)} ${Math.round(radius * 0.86)} 0 0 1 ${at(radius * 0.86, 10).join(" ")}" fill="none" stroke="${palette.accent}" stroke-opacity=".7" stroke-width="1.6" stroke-dasharray="2 4"/>`;
}

/** The terminal motif: faint scanlines, a right-hand grid, the root system. */
function motif(palette, width, height) {
  const scanlines = Array.from({ length: Math.floor(height / 6) }, (_, index) => {
    return `<path d="M0 ${index * 6 + 3}H${width}" stroke="${palette.fg}" stroke-opacity=".035"/>`;
  }).join("");
  const grid = Array.from({ length: 8 }, (_, index) => {
    const x = width * 0.58 + index * ((width * 0.42) / 8);
    return `<path d="M${x.toFixed(0)} 0V${height}" stroke="${palette.muted}" stroke-opacity=".08"/>`;
  }).join("");
  // The cursor sits just past the wordmark, where the title's own type size
  // puts it: the wordmark is six mono characters at 0.26 × height, so the block
  // follows the glyph it would follow in a terminal rather than floating in the
  // gap before the figure.
  const cursor = Math.round(80 + height * 1.16 + 12);
  return `${scanlines}${grid}${rootSystem(palette, width, height)}
<rect x="${cursor}" y="${height / 2 - height * 0.09}" width="${Math.max(14, width * 0.014)}" height="${height * 0.18}" fill="${palette.accent}"/>`;
}

export function banner(scheme, width = 1280, height = 320) {
  const palette = palettes[scheme];
  assertContrast(palette, `terminal/${scheme}`);
  const title = escapeXml(config.site.name);
  const tagline = escapeXml(config.site.tagline);
  const eyebrow = "DEVELOPER DOCUMENTATION";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}: ${tagline}">
<title>${title}: ${tagline}</title>
<rect width="${width}" height="${height}" fill="${palette.bg}"/>
${motif(palette, width, height)}
<text x="80" y="${height * 0.26}" font-family="${MONO}" font-size="${height * 0.045}" letter-spacing="${height * 0.014}" fill="${palette.muted}">${eyebrow}</text>
<text x="80" y="${height * 0.62}" font-family="${MONO}" font-size="${height * 0.26}" font-weight="700" fill="${palette.accent}">&gt;</text>
<text x="${80 + height * 0.19}" y="${height * 0.62}" font-family="${MONO}" font-size="${height * 0.26}" font-weight="700" fill="${palette.fg}">${title}</text>
<text x="${80 + height * 0.19}" y="${height * 0.78}" font-family="${SANS}" font-size="${height * 0.068}" fill="${palette.muted}">${tagline}</text>
</svg>`;
}

/** Find a Chrome/Chromium binary without adding a dependency. */
export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  for (const name of ["google-chrome", "chromium", "chromium-browser"]) {
    const found = spawnSync("command", ["-v", name], { shell: true, encoding: "utf8" });
    if (found.status === 0 && found.stdout.trim() !== "") return found.stdout.trim();
  }
  return null;
}

/**
 * Render the social SVG to PNG through Chrome's own screenshot path. The HTML
 * wrapper removes the body margin so the PNG is exactly 1280 × 640.
 */
export async function renderPng(chrome, svg, out, attempt = 1) {
  const directory = await mkdtemp(path.join(tmpdir(), "gimbal-banner-"));
  const html = path.join(directory, "social.html");
  const data = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  await writeFile(
    html,
    `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#0b1210}img{display:block;width:1280px;height:640px}</style><img src="${data}" alt="">`,
    "utf8",
  );
  const shot = spawnSync(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-sandbox",
      "--force-device-scale-factor=1",
      "--window-size=1280,640",
      `--screenshot=${out}`,
      `file://${html}`,
    ],
    { encoding: "utf8" },
  );
  if (shot.status !== 0 || !existsSync(out)) {
    // Headless Chrome occasionally loses its display link on macOS; a second
    // fresh profile usually succeeds. The SVG is already written either way.
    if (attempt === 1) return renderPng(chrome, svg, out, 2);
    throw new Error(`Chrome could not render ${out}: ${(shot.stderr || "").slice(0, 400)}`);
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const scheme of ["dark", "light"]) {
    const svg = banner(scheme);
    await writeFile(path.join(OUT, `banner-${scheme}.svg`), `${svg}\n`, "utf8");
  }
  const social = banner(config.character.defaultTheme, 1280, 640);
  await writeFile(path.join(OUT, "social-preview.svg"), `${social}\n`, "utf8");

  const chrome = findChrome();
  if (chrome === null) {
    console.log("banner: wrote SVG assets; no Chrome found, so social-preview.png was not rendered");
    return;
  }
  // Render outside the repository and copy only a successful PNG into place, so
  // a failed Chrome run cannot leave a truncated or hidden artifact in git. The
  // PNG is a convenience for a manual Settings upload; the SVGs are the source of
  // truth.
  const target = path.join(OUT, "social-preview.png");
  const temporary = path.join(tmpdir(), `gimbal-social-preview-${process.pid}.png`);
  try {
    await renderPng(chrome, social, temporary);
    await copyFile(temporary, target);
    console.log("banner: wrote banner-dark.svg, banner-light.svg, social-preview.svg and social-preview.png");
    console.log("banner: upload social-preview.png under Settings → Social preview; it cannot be set by commit");
  } catch (error) {
    console.warn(`banner: SVG assets are current; ${error.message}`);
    console.warn("banner: kept the existing social-preview.png; upload it manually under Settings → Social preview");
  } finally {
    await rm(temporary, { force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
