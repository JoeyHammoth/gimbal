/**
 * The B2 root system, as geometry rather than markup.
 *
 * The Pages hero and the generated README banner both draw this figure, and a
 * second copy of the trigonometry would let the two drift into two pictures.
 * The shape lives here: eight roots at two lengths — the diagonals at sqrt(2)
 * times the axis roots, which is what makes this B2 and not A2 — the four
 * reflection axes, the eight Weyl chambers, and the example pack's 37.3°
 * closest pair. Callers choose the centre and the short-root length and render
 * the primitives in their own styling: the hero through CSS classes, the banner
 * through presentation attributes.
 */
function point(cx, cy, radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return [
    Math.round((cx + radius * Math.cos(radians)) * 10) / 10,
    Math.round((cy - radius * Math.sin(radians)) * 10) / 10,
  ];
}

export function rootSystem({
  cx,
  cy,
  near,
  far = near * Math.SQRT2,
  arcFrom = 47.3,
  arcTo = 10,
  arcRadius = far * 1.23,
}) {
  const walls = [0, 45, 90, 135].map((angle) => {
    const [x1, y1] = point(cx, cy, far, angle);
    const [x2, y2] = point(cx, cy, far, angle + 180);
    return { x1, y1, x2, y2, axis: angle % 90 === 0 };
  });

  const chambers = Array.from({ length: 8 }, (_, index) => {
    const from = index * 45;
    const [x1, y1] = point(cx, cy, far, from);
    const [x2, y2] = point(cx, cy, far, from + 45);
    return `M ${cx} ${cy} L ${x1} ${y1} A ${Math.round(far)} ${Math.round(far)} 0 0 0 ${x2} ${y2} Z`;
  });

  const spokes = Array.from({ length: 8 }, (_, index) => {
    const [x2, y2] = point(cx, cy, index % 2 === 0 ? near : far, index * 45);
    return { x1: cx, y1: cy, x2, y2 };
  });

  const roots = Array.from({ length: 8 }, (_, index) => {
    const short = index % 2 === 0;
    const [x, y] = point(cx, cy, short ? near : far, index * 45);
    return { x, y, short, size: short ? 3.4 : 2.6 };
  });

  const radius = Math.round(arcRadius);
  const [ax1, ay1] = point(cx, cy, radius, arcFrom);
  const [ax2, ay2] = point(cx, cy, radius, arcTo);
  const arc = `M ${ax1} ${ay1} A ${radius} ${radius} 0 0 1 ${ax2} ${ay2}`;

  // The rings are drawn from these, so they are rounded the way the points are;
  // `far` itself stays exact for callers that need the ratio.
  return {
    near: Math.round(near),
    far: Math.round(far),
    arcRadius: radius,
    walls,
    chambers,
    spokes,
    roots,
    arc,
  };
}
