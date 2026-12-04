#!/usr/bin/env python3
"""Rewrite the docs so they are Gimbal's, not a commentary on another project.

Rules applied in order, longest first. Attribution that the MIT license requires
(the copyright holder, the repository, the notice) stays and lives in NOTICE and
THIRD_PARTY_NOTICES; everything else describes Gimbal's own design.
"""
import pathlib
import re
import sys

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"

RULES = {
    "02-mathematical-foundations.md": [
        ("(from Spaceship §6.7)", "(prior art §6.7)"),
        (
            "Spaceship's bet: *if axes are near-independent",
            "The premise Gimbal inherits and tests: *if axes are near-independent",
        ),
        (
            "Spaceship counted six meanings of \"normalization\"",
            "The prior art counted six meanings of \"normalization\"",
        ),
        ("(Spaceship's 0.8–0.9 target)", "(the 0.8–0.9 explained-variance target)"),
        ("Add what Spaceship lacks: **stability**", "Add what that approach lacks: **stability**"),
        (
            "cf. the `range>0.1` guard in Spaceship's contrast code",
            "cf. the `range>0.1` guard used in prior art's contrast code",
        ),
        (
            "Spaceship asks a model for \"independent axes, most consequential first.\"",
            "The prior art asks a model for \"independent axes, most consequential first.\"",
        ),
        (
            "Spaceship's focus monitor shows influence per sentence;",
            "A focus monitor shows influence per sentence;",
        ),
        ("(Spaceship's loop, but numeric)", "(the prior-art loop, made numeric)"),
        (
            "This is the mathematically honest version of Spaceship's *polar fan*:",
            "This is the mathematically honest version of the *polar fan* control:",
        ),
        (
            "Generalizes Spaceship's 5×3 grade quantization (which exists to bound regenerations).",
            "Generalizes the 5×3 grade quantization of the prior art (which exists to bound regenerations).",
        ),
        (
            "(a genuine capability difference; Spaceship had to truncate and regenerate)",
            "(a genuine capability difference; a prompt-only loop must truncate and regenerate)",
        ),
        (
            "(natural-language rendering as in Spaceship)",
            "(natural-language rendering)",
        ),
        (
            "the empirical content of Spaceship's \"conditioned, not summed\"",
            "the empirical content of \"conditioned, not summed\"",
        ),
        ("(Spaceship §12.4", "(prior art §12.4"),
        ("Spaceship §", "prior art §"),
    ],
    "03-product-design-and-ux.md": [
        (
            "| What they need that Spaceship doesn't give |",
            "| What they need that a knob panel does not give |",
        ),
        (
            "(secondary, Spaceship's audience)",
            "(secondary, the expressive-control audience)",
        ),
        ("**Standalone IDE** (Spaceship-style)", "**Standalone IDE** (radial-knob style)"),
        (
            "This is the largest UX departure from Spaceship, where state lives in knobs.",
            "This is the largest departure from a knob panel, where state lives in knobs.",
        ),
        (
            "| **Axes rail** | Spaceship future knobs + `takenOf` |",
            "| **Axes rail** | prior-art future knobs + `takenOf` |",
        ),
        ("| **Dial** | Spaceship fan |", "| **Dial** | prior-art fan |"),
        ("(Spaceship's dwell of ~100 ms)", "(a ~100 ms dwell)"),
        (
            "### 4.4 What of Spaceship's feel survives",
            "### 4.4 What of the gestural feel survives",
        ),
        ("— Spaceship's seam style", "— the same seam style as the prior art"),
        (
            "(Spaceship's time-to-first-token vs throughput split is retained)",
            "(the time-to-first-token vs throughput split is retained)",
        ),
        ("Spaceship", "the prior art"),
    ],
    "04-architecture-and-infrastructure.md": [
        (
            "(matches Spaceship's stack, easiest for web contributors, browser-native)",
            "(easiest for web contributors, browser-native)",
        ),
        (
            "Reusing Spaceship geometry (knob placement, fan-axis fit, link clipping) is permitted by its MIT license; copied files keep headers and go in `THIRD_PARTY_NOTICES`.",
            "No code is copied from prior art. If geometry is reused later (knob placement, fan-axis fit, link clipping), the copied files keep their original headers and are recorded in `THIRD_PARTY_NOTICES.md` — the MIT notice is in `NOTICE`.",
        ),
        (
            "Rendered instruction block (Spaceship's `CONTROLS` format:",
            "Rendered instruction block (`[[gimbal controls]]`:",
        ),
        (
            "### 4.3 Seams (kept from Spaceship, extended)",
            "### 4.3 Seams",
        ),
        (
            "(Spaceship invariant #4)",
            "(the asynchronous invariant: every call takes an `AbortSignal`)",
        ),
        (
            "(Spaceship invariants #4, #10, #12)",
            "(the single-flight, serialization and FIFO-cache invariants)",
        ),
        (
            "Spaceship's compose function generalized: system prompt defines semantics",
            "Prompt composition: the system prompt defines semantics",
        ),
        (
            "(decision-model style question, as Spaceship)",
            "(decision-model style question)",
        ),
        (
            "(Spaceship stores keys in `localStorage` and flags the risk)",
            "(if a key is persisted, the risk must be displayed next to it)",
        ),
        (
            "100 ms dwell (Spaceship's value)",
            "100 ms dwell (a debounce default)",
        ),
        (
            "| Matches Spaceship; one language for CLI, Cockpit and contract types; easiest web-contributor on-ramp |",
            "| One language for CLI, Cockpit and contract types; easiest web-contributor on-ramp |",
        ),
        ("Spaceship", "the prior art"),
    ],
    "05-formal-verification-bend2.md": [
        (
            "where Spaceship used a probability",
            "where a judge model returned a probability",
        ),
        (
            "| **State machines** from Spaceship §11 (single-flight,",
            "| **State machines** (single-flight,",
        ),
        (
            "### 5.1 Candidate laws (from Spaceship §11 and 02)",
            "### 5.1 Candidate laws (from the invariants in 02)",
        ),
        (
            "Spaceship's reverse pipeline measures whether text obeyed a control using a decision-model probability and pins at confidence ≥ 0.8.",
            "A reverse pipeline can measure whether text obeyed a control using a decision-model probability and pin at confidence ≥ 0.8.",
        ),
        ("| Judge model (Spaceship) | probability | statistical |", "| Judge model | probability | statistical |"),
        ("Spaceship §", "prior art §"),
        ("Spaceship", "the prior art"),
    ],
    "06-research-program.md": [
        (
            "Authored axes are already near-independent (Spaceship §6.7's \"κ≈1\" outcome)",
            "Authored axes are already near-independent (the \"κ≈1\" outcome reported for authored axes)",
        ),
        (
            "(B) sliders without algebra (Spaceship-like)",
            "(B) sliders without algebra (knob-panel style)",
        ),
        ("credit Spaceship per its requested citation", "keep the attributions in NOTICE current"),
        ("| Spaceship §6.7 |", "| prior art §6.7 |"),
        ("Spaceship", "the prior art"),
    ],
    "07-roadmap-and-implementation-plan.md": [
        ("+ Spaceship-parity demo", "+ prompt-parity demo"),
        ("THIRD_PARTY_NOTICES (Spaceship MIT)", "THIRD_PARTY_NOTICES (prior-art MIT notice)"),
        (
            "port Spaceship's steered-prompt composition; quantizer ticks→words",
            "steered-prompt composition; quantizer ticks→words",
        ),
        (
            "static SPA on Pages `/app/` (sim mode, as Spaceship)",
            "static SPA on Pages `/app/` (simulation mode)",
        ),
        (
            "Contact Spaceship's author; agree credit/citation line",
            "Confirm the attribution lines in NOTICE",
        ),
        (
            "| **M0 — \"Spaceship parity\"** (end Phase 0)",
            "| **M0 — \"Prompt parity\"** (end Phase 0)",
        ),
        (
            "Prompt backend passes parity tests against Spaceship's prompt format",
            "Prompt backend passes parity tests on the rendered prompt format",
        ),
        ("Contact Spaceship author; confirm citation text", "Confirm attribution text in NOTICE"),
        ("Spaceship", "the prior art"),
    ],
    "08-open-source-governance-ci-docs-site.md": [
        (
            "5. **Attribution.** Credit Spaceship (MIT) and the literature; follow citation requests.",
            "5. **Attribution.** Credit prior art and the literature. The MIT notice for any reused code lives in `NOTICE`; per-file provenance in `THIRD_PARTY_NOTICES.md`.",
        ),
        (
            "compatible with MIT-licensed Spaceship code (keep its notice)",
            "compatible with the MIT-licensed prior art (notice kept in `NOTICE`)",
        ),
        (
            "`THIRD_PARTY_NOTICES.md` (Spaceship MIT notice with copyright line; any other copied code)",
            "`THIRD_PARTY_NOTICES.md` (the MIT notice with its copyright line, once any code is reused; any other copied code)",
        ),
        (
            "do not claim authorship of Spaceship's code",
            "do not claim authorship of reused code",
        ),
        (
            "(Spaceship's own process used an AI coding assistant and kept a human in the loop for UX/cache-invalidation judgement; an `AGENTS.md` can document house style for coding agents.)",
            "(A precedent worth copying: an AI assistant with a human in the loop for judgement calls that a test cannot check; `AGENTS.md` documents house style for coding agents.)",
        ),
        (
            "Vite `base` must be set to the repo sub-path for the Cockpit (Spaceship does the same with `base: \"/spaceship/\"`).",
            "Scripts and styles are referenced relatively, so the site works under the `/gimbal/` project sub-path with no rewrite pass and no `base` setting to get wrong.",
        ),
        (
            "**Astro Starlight** (static, accessible, Pagefind search, good Markdown/MDX; KaTeX via remark-math/rehype-katex for the mathematics). Alternatives: VitePress (Spaceship's Vite lineage) or Docusaurus.",
            "**A zero-dependency static builder** (`scripts/build-site.mjs`: `marked` renders Markdown, one stylesheet, one layout). Alternatives if the docs grow: Astro Starlight (Pagefind search, KaTeX via remark-math/rehype-katex) or VitePress.",
        ),
        (
            "**Binnacle** (the housing of a ship's compass — extends the Spaceship nautical theme)",
            "**Binnacle** (the housing of a ship's compass — the nautical theme already in the name)",
        ),
        ("Spaceship", "the prior art"),
    ],
}


def main() -> int:
    changed = 0
    for name, rules in RULES.items():
        path = DOCS / name
        text = path.read_text()
        original = text
        for old, new in rules:
            text = text.replace(old, new)
        if text != original:
            path.write_text(text)
            changed += 1

    leftovers = []
    for path in sorted(DOCS.glob("*.md")):
        for number, line in enumerate(path.read_text().splitlines(), 1):
            if re.search("spaceship", line, re.IGNORECASE):
                leftovers.append(f"{path.name}:{number}: {line[:160]}")
    print(f"rewrote {changed} file(s)")
    if leftovers:
        print(f"{len(leftovers)} reference(s) remain:")
        print("\n".join(leftovers))
    return 0


if __name__ == "__main__":
    sys.exit(main())
