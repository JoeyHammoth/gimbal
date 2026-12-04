/**
 * Prompt rendering: the same program as instructions.
 *
 * A prompt backend cannot apply coefficients numerically, so the program is
 * compiled to text. This is lossy by nature — the *functoriality defect* is
 * measured by comparing readouts against the activation backend, not assumed to
 * be zero. The banner in the Cockpit says so.
 */
import type { Program, Term } from "./program.js";
import { canonicalize } from "./program.js";
import { scopeText } from "./scope.js";
import type { AxisPack } from "./axes.js";

export interface RenderOptions {
  /** Words per σ-unit; `0.8σ` becomes `+0.8`, so 1 is the plain reading. */
  readonly wordScale?: number;
  readonly includePackId?: boolean;
}

export interface RenderedPrompt {
  readonly text: string;
  /** Terms that a prompt cannot express, e.g. rotations and clamps. */
  readonly inexpressible: string[];
}

export function renderPrompt(
  program: Program,
  pack: AxisPack | null,
  options: RenderOptions = {},
): RenderedPrompt {
  const canonical = canonicalize(program);
  const lines: string[] = [];
  lines.push("[[gimbal controls");
  if (options.includePackId !== false) {
    const model = pack === null ? canonical.pack : `${pack.model} L${pack.layer}`;
    lines.push(`pack: ${model}`);
  }
  lines.push("units: sigma");

  const inexpressible: string[] = [];
  for (const current of canonical.terms) {
    const scope = scopeText(current.scope);
    const suffix = scope === "all" ? "" : ` (scope: ${scope})`;
    switch (current.op) {
      case "add": {
        const sigma = current.c / 8;
        const strength = describeStrength(sigma);
        lines.push(`- ${current.axis}: ${format(sigma)}${strength ? `, ${strength}` : ""}${suffix}`);
        break;
      }
      case "ablate":
        lines.push(`- ${current.axis}: remove entirely${suffix}`);
        break;
      case "flip":
        lines.push(`- ${current.axis}: invert, keep magnitude${suffix}`);
        break;
      case "clamp":
        inexpressible.push(`clamp(${current.axis})`);
        lines.push(`- ${current.axis}: stay between ${current.lo / 8} and ${current.hi / 8}${suffix}`);
        break;
      case "rot":
        inexpressible.push(`rot(${current.a}, ${current.b}, ${current.angleDeg}°)`);
        break;
    }
  }
  lines.push("]]");
  return { text: lines.join("\n"), inexpressible };
}

function format(value: number): string {
  return `${value > 0 ? "+" : ""}${Number(value.toFixed(3))}`;
}

function describeStrength(sigma: number): string {
  const magnitude = Math.abs(sigma);
  if (magnitude >= 1.5) return sigma > 0 ? "strong" : "strongly reduced";
  if (magnitude >= 0.6) return sigma > 0 ? "moderate" : "moderately reduced";
  if (magnitude > 0) return sigma > 0 ? "slight" : "slightly reduced";
  return "";
}

/** The share of terms a prompt backend can express, in [0, 1]. */
export function promptCoverage(program: Program): number {
  const terms = canonicalize(program).terms;
  if (terms.length === 0) return 1;
  const expressible = terms.filter((term: Term) => term.op === "add" || term.op === "ablate" || term.op === "flip").length;
  return expressible / terms.length;
}
