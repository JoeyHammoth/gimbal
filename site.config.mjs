/**
 * The theme manifest for the repository surface: the GitHub Pages site, the
 * README banner and the wiki sources read their character from here.
 *
 * One preset only. `terminal` is the selection-table choice for a CLI and its
 * developer docs; the hue is the project's own green rather than the preset's
 * default, and body prose stays in the sans face so long documentation keeps
 * its reading rhythm. Everything else — square corners, mono navigation,
 * hairline rules, a faux-terminal hero, no 3D — follows the preset.
 */
export default {
  site: {
    name: "Gimbal",
    tagline: "Steer by laws, not by vibes.",
    description: "Steer language models with structure: calibrated axes, measured independence, laws.",
    url: "https://joeyhammoth.github.io",
    base: "/gimbal/",
    repo: "https://github.com/JoeyHammoth/gimbal",
  },
  character: {
    archetype: "luminous",
    preset: "terminal",
    // Grain and the faint grid are the two motifs the site and banner share.
    modifiers: ["grain"],
    mood: ["precise", "honest", "calm"],
    accentHue: 155,
    accent2Hue: 75,
    defaultTheme: "dark",
    fonts: {
      sans: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
      mono: "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace",
      display: null,
    },
    motifs: ["grid-lines", "grain"],
  },
  stage: {
    kind: "none",
    concept: "A terminal transcript: one command, its exact report, and the exit code it returns.",
    interaction: "none",
    dataSource: null,
    fallback: "assets/social-preview.png",
  },
  motion: {
    intensity: "minimal",
    smoothScroll: false,
    pageTransitions: true,
  },
  // The Stage is two-dimensional here, in keeping with a CLI: inline SVG and CSS
  // only, no canvas, no WebGL, no client-side JavaScript. The figures are drawn
  // from the structures the project reasons about rather than from generic
  // ornament, and every one of them is visible without motion.
  visuals: {
    stage: "B2 root system: eight roots, four reflection axes, eight Weyl chambers",
    figures: [
      "commutative square",
      "S3 character table",
      "short exact sequence",
      "orthogonalization collateral",
    ],
    marks: ["commutative triangle (footer)", "broken square (404)"],
    technology: "inline SVG and CSS",
  },
  docs: {
    versionBadges: false,
    mathSupport: false,
    apiReference: false,
  },
  repoDocs: {
    banner: "generated",
    badgeStyle: "flat-square",
    badges: ["ci", "license", "docs", "node"],
    diagrams: "mermaid",
    demo: "terminal",
    wiki: "synced",
    agentsFile: true,
    changelog: "manual",
    emoji: "none",
    publishesToRegistry: false,
  },
};
