/**
 * The mathematics layer for the Pages site.
 *
 * The site's character is a terminal's: mono type, hairlines, square corners.
 * That is a good frame and a thin one on its own, so each surface gets one
 * structural picture from the mathematics the project is built on: the B2 root
 * system behind the hero, a commuting square, the character table of S3, and
 * the example pack's own orthogonalization numbers as bars.
 *
 * Everything here is HTML and inline SVG with CSS motion. There is no canvas,
 * no WebGL, no client-side JavaScript and no new dependency, so every figure is
 * in the served HTML and every animation is a stylesheet rule that
 * `prefers-reduced-motion: reduce` removes. The figures carry no text inside
 * SVGs: labels are HTML, which keeps them selectable and lets text-only zoom
 * reflow them the way it reflows prose.
 */

/** A coordinate on the unit circle, in SVG's y-down space. */
function point(cx, cy, radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return [
    Math.round((cx + radius * Math.cos(radians)) * 10) / 10,
    Math.round((cy - radius * Math.sin(radians)) * 10) / 10,
  ];
}

/** A circular arc from one angle to another; sweep follows the direction. */
function arc(cx, cy, radius, from, to) {
  const [x1, y1] = point(cx, cy, radius, from);
  const [x2, y2] = point(cx, cy, radius, to);
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  const sweep = to < from ? 1 : 0;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} ${sweep} ${x2} ${y2}`;
}

/**
 * The hero stage: the B2 root system.
 *
 * B2 has eight roots at two lengths — four on the axes and four on the
 * diagonals, which is why the diagonal roots sit at sqrt(2) times the axis
 * roots. The eight walls are the reflection axes; the wedges between them are
 * the eight Weyl chambers, and the highlighted wedge walks the orbit of the
 * group one chamber at a time. The dashed arc is the 37.3° closest pair the
 * example pack reports. All of it is decoration, so it is `aria-hidden` and the
 * same geometry is described in the hero's figcaption.
 */
export function heroStage() {
  const cx = 310;
  const cy = 270;
  const near = 118;
  const far = Math.round(near * Math.SQRT2); // 2^(1/2) is the B2 long-root ratio
  const ring = 235;

  const walls = [0, 45, 90, 135]
    .map((angle) => {
      const [x1, y1] = point(cx, cy, far, angle);
      const [x2, y2] = point(cx, cy, far, angle + 180);
      const dash = angle % 90 === 0 ? "" : ' stroke-dasharray="4 6"';
      return `<line class="stage-wall" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${dash}/>`;
    })
    .join("\n      ");

  const chambers = Array.from({ length: 8 }, (_, index) => {
    const from = index * 45;
    const [x1, y1] = point(cx, cy, far, from);
    const [x2, y2] = point(cx, cy, far, from + 45);
    return (
      `<path class="stage-chamber" style="--chamber:${index}" ` +
      `d="M ${cx} ${cy} L ${x1} ${y1} A ${far} ${far} 0 0 0 ${x2} ${y2} Z"/>`
    );
  }).join("\n      ");

  const spokes = Array.from({ length: 8 }, (_, index) => {
    const angle = index * 45;
    const radius = index % 2 === 0 ? near : far;
    const [x, y] = point(cx, cy, radius, angle);
    return `<line class="stage-spoke" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`;
  }).join("\n      ");

  const roots = Array.from({ length: 8 }, (_, index) => {
    const angle = index * 45;
    const radius = index % 2 === 0 ? near : far;
    const [x, y] = point(cx, cy, radius, angle);
    return `<circle class="stage-root" cx="${x}" cy="${y}" r="${index % 2 === 0 ? 3.4 : 2.6}"/>`;
  }).join("\n      ");

  const satellites = [0, 120, 240]
    .map((angle) => {
      const [x, y] = point(cx, cy, ring, angle);
      return `<circle class="stage-satellite" cx="${x}" cy="${y}" r="2.4"/>`;
    })
    .join("\n      ");

  return `<div class="hero-stage" aria-hidden="true">
    <svg viewBox="0 0 620 540" focusable="false">
      <g class="stage-orbit" style="transform-origin:${cx}px ${cy}px">
        <circle class="stage-ring-dash" cx="${cx}" cy="${cy}" r="${ring}"/>
        ${satellites}
      </g>
      ${chambers}
      ${walls}
      ${spokes}
      ${roots}
      <circle class="stage-ring" cx="${cx}" cy="${cy}" r="${near}"/>
      <circle class="stage-ring" cx="${cx}" cy="${cy}" r="${far}"/>
      <path class="stage-angle" d="${arc(cx, cy, 205, 47.3, 10)}"/>
    </svg>
  </div>`;
}

/**
 * A commutative square, drawn as a diagram rather than an image so its labels
 * stay real text. The rules animate along the arrows: a morphism is a path, and
 * "commutes" means the two paths from A to D are the same morphism.
 */
function naturalityFigure() {
  const node = (area, label) => `<span class="node" style="grid-area:${area}">${label}</span>`;
  const edge = (area, name, direction) =>
    `<span class="edge edge--${direction}" style="grid-area:${area}">` +
    `<i class="rail" aria-hidden="true"></i>` +
    `<span class="edge-name">${name}</span>` +
    `<i class="rail" aria-hidden="true"></i>` +
    `<i class="tip" aria-hidden="true"></i>` +
    `</span>`;

  return `<figure class="math-card">
  <p class="math-kicker">Category theory</p>
  <div class="square" role="img" aria-label="A commutative square: f maps A to B, h maps A to C, g maps B to D and k maps C to D. Both routes from A to D are the same morphism.">
    ${node("a", "A")}
    ${edge("fab", "f", "h")}
    ${node("b", "B")}
    ${edge("hac", "h", "v")}
    ${edge("gbd", "g", "v")}
    ${node("c", "C")}
    ${edge("kcd", "k", "h")}
    ${node("d", "D")}
  </div>
  <p class="math-law">g ∘ f = k ∘ h</p>
  <figcaption>A square commutes when both routes from A to D are the same
  morphism. Gimbal writes its laws the same way: a guarantee is a diagram with a
  named witness, not a sentence that sounds confident.</figcaption>
</figure>`;
}

/**
 * The character table of S3.
 *
 * Rows are the trivial, sign and standard irreducible characters, columns are
 * conjugacy classes with their sizes. Character orthogonality is a weighted
 * Gram matrix — the same test of independence the CLI applies to axes, written
 * in another alphabet.
 */
function characterFigure() {
  const rows = [
    ["trivial", ["1", "1", "1"]],
    ["sign", ["1", "−1", "1"]],
    ["standard", ["2", "0", "−1"]],
  ]
    .map(
      ([name, values]) =>
        `<tr><th scope="row">${name}</th>${values.map((value) => `<td>${value}</td>`).join("")}</tr>`,
    )
    .join("\n      ");

  return `<figure class="math-card">
  <p class="math-kicker">Representation theory</p>
  <table class="char-table">
    <caption>S₃ character table</caption>
    <thead>
      <tr><th scope="col">irrep</th><th scope="col">1</th><th scope="col">(12)</th><th scope="col">(123)</th></tr>
      <tr class="class-size"><th scope="col">size</th><td>1</td><td>3</td><td>2</td></tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  <figcaption>Rows are the irreducible representations of S₃; columns are its
  conjugacy classes. Distinct rows are orthogonal once weighted by class size —
  the same test of independence, in another alphabet.</figcaption>
</figure>`;
}

/** The documented collateral column of the example pack, as bars. */
const COLLATERAL = [
  ["caution", 1],
  ["terse", 0.999],
  ["formal", 0.917],
  ["hedging", 0.957],
  ["warm", 0.407],
];

function collateralFigure() {
  const bars = COLLATERAL.map(
    ([name, value]) =>
      `<li><span class="bar-name">${name}</span>` +
      `<span class="bar-value">${value.toFixed(3)}</span>` +
      `<span class="bar-track"><i style="--v:${value}" aria-hidden="true"></i></span></li>`,
  ).join("\n    ");

  return `<figure class="math-card">
  <p class="math-kicker">The example pack</p>
  <ul class="bars">
    ${bars}
  </ul>
  <figcaption>Orthogonalizing with
  <code>--order caution,terse,formal --lock caution</code>: each bar is the
  collateral column, the fraction of an axis kept. <code>caution</code> is
  locked, and <code>warm</code> keeps 0.407 — the CLI reports the 59.3% it
  loses rather than hiding it.</figcaption>
</figure>`;
}

/**
 * The short exact sequence behind orthogonalization.
 *
 * Locked axes span U inside the pack's span V; the quotient V/U is isomorphic
 * to U-perp under the pack's inner product, and that is the space the remaining
 * axes are rebuilt in. Every axis loses exactly its component in U, which is
 * the number the CLI prints as collateral.
 */
function moduleFigure() {
  const term = (label, extra = "") => `<span class="seq-term${extra}">${label}</span>`;
  const arrow = `<span class="seq-arrow">→</span>`;
  return `<figure class="math-card">
  <p class="math-kicker">Module theory</p>
  <div class="exact" role="img" aria-label="A short exact sequence: zero, U, V, V over U, zero, where U is the span of the locked axes.">
    <pre class="sequence">${term("0")} ${arrow} ${term("U", " seq-locked")} ${arrow} ${term("V")} ${arrow} ${term("V/U", " seq-quotient")} ${arrow} ${term("0")}</pre>
  </div>
  <p class="math-law">V = U ⊕ U⊥</p>
  <ul class="seq-legend">
    <li><span class="seq-key">U</span> — the span of the locked axes</li>
    <li><span class="seq-key">V/U</span> ≅ U⊥ — where the other axes are rebuilt</li>
  </ul>
  <figcaption>The sequence is exact: each arrow's image is the next one's
  kernel. An axis loses exactly its component in <code>U</code>, which is what
  the collateral column measures.</figcaption>
</figure>`;
}

/** The landing page's figures, between the coverage strip and the products. */
export function mathSection() {
  return `<section class="section math" aria-labelledby="math">
  <h2 id="math">The mathematics, drawn</h2>
  <p class="math-lede">Gimbal's claims are structural: directions span a space,
  independence is a Gram matrix, and a law is a diagram that commutes. Four
  pictures of the same idea.</p>
  <div class="figures">
${naturalityFigure()}
${characterFigure()}
${moduleFigure()}
${collateralFigure()}
  </div>
</section>`;
}

/**
 * A commutative triangle for the footers: two maps and the composite that the
 * two of them agree with. Small, decorative and drawn in `currentColor`.
 */
export function footGlyph() {
  return `<svg class="foot-glyph" viewBox="0 0 76 48" aria-hidden="true" focusable="false">
    <path d="M10 40 L38 8 L66 40 Z" fill="none" stroke="currentColor" stroke-width="1"/>
    <circle cx="10" cy="40" r="2.2" fill="currentColor"/>
    <circle cx="38" cy="8" r="2.2" fill="currentColor"/>
    <circle cx="66" cy="40" r="2.2" fill="currentColor"/>
  </svg>`;
}

/**
 * The 404's square: three sides closed and a fourth that stops short, so no
 * route closes. Decorative; the page copy carries the meaning.
 */
export function nonCommutingSquare() {
  return `<svg class="misfit" viewBox="0 0 200 140" aria-hidden="true" focusable="false">
    <g class="misfit-edge">
      <path d="M24 24 H150"/>
      <path d="M24 24 V110"/>
      <path d="M24 110 H150"/>
      <path d="M145 20 L152 24 L145 28"/>
      <path d="M20 103 L24 110 L28 103"/>
      <path d="M145 106 L152 110 L145 114"/>
    </g>
    <g class="misfit-edge misfit-edge--broken">
      <path d="M152 26 V62" stroke-dasharray="5 5"/>
      <path d="M152 88 V96" stroke-dasharray="5 5"/>
    </g>
    <circle class="misfit-node" cx="24" cy="24" r="2.4"/>
    <circle class="misfit-node" cx="152" cy="24" r="2.4"/>
    <circle class="misfit-node" cx="24" cy="110" r="2.4"/>
    <circle class="misfit-node" cx="152" cy="110" r="2.4"/>
  </svg>`;
}
