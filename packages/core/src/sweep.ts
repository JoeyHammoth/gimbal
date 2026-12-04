/**
 * Dose–response sweeps and the Pareto strip (docs/02 LA14).
 *
 * A sweep is a list of *measurements*, one per strength: how strongly the
 * behaviour moved (`realization`), and what it cost (`fluency`). This module
 * summarises those points and marks which are Pareto-optimal. It does not run a
 * model and cannot invent a point: an empty or non-finite sweep is refused.
 *
 * The strip is the honest shape of the trade-off the literature reports —
 * concept gain rising, fluency eventually falling — so a point that gains more
 * realization *and* holds fluency dominates one that does not, and the front is
 * what a UI should plot.
 */
import { fail } from "./errors.js";
import { doseResponse, type DosePoint, type DoseResponse } from "./response.js";

export interface SweepPoint extends DosePoint {
  /** True when another measured point is at least as good on both axes. */
  readonly dominated: boolean;
}

export interface SweepReport extends DoseResponse {
  readonly points: readonly SweepPoint[];
  /** Points not dominated by any other: the Pareto strip. */
  readonly front: readonly SweepPoint[];
  readonly dominated: readonly SweepPoint[];
}

/**
 * Summarise a measured sweep.
 *
 * Guarantee: dominance is exact over the supplied numbers, maximising both
 * realization and fluency. Ties are not dominance — two identical points both
 * stay on the front, because choosing between them would be a claim the data
 * does not make.
 */
export function sweepReport(
  points: readonly DosePoint[],
  options: { readonly cliffFraction?: number } = {},
): SweepReport {
  if (points.length === 0) fail("GIMBAL_E_RESPONSE", "sweepReport: no points");
  for (const [index, point] of points.entries()) {
    for (const key of ["strength", "realization", "fluency"] as const) {
      if (!Number.isFinite(point[key])) {
        fail("GIMBAL_E_RESPONSE", `sweepReport: points[${index}].${key} must be a finite number`);
      }
    }
  }

  const base = doseResponse(points, { cliffFraction: options.cliffFraction });
  const marked: SweepPoint[] = base.points.map((point) => ({
    ...point,
    dominated: base.points.some(
      (other) =>
        other !== point &&
        other.realization >= point.realization &&
        other.fluency >= point.fluency &&
        (other.realization > point.realization || other.fluency > point.fluency),
    ),
  }));

  return {
    ...base,
    points: marked,
    front: marked.filter((point) => !point.dominated),
    dominated: marked.filter((point) => point.dominated),
  };
}

/** Human-readable strip for `gimbal sweep`; one row per measured point. */
export function formatSweep(report: SweepReport): string {
  const lines = ["strength  realization  fluency  pareto"];
  for (const point of report.points) {
    lines.push(
      `${point.strength.toFixed(2).padStart(8)} ${point.realization.toFixed(3).padStart(12)} ${point.fluency
        .toFixed(3)
        .padStart(8)}  ${point.dominated ? "dominated" : "front"}`,
    );
  }
  const orDash = (value: number | null): string => (value === null ? "—" : value.toFixed(2));
  lines.push("");
  lines.push(
    `front       ${report.front.length} of ${report.points.length} points · saturation ${orDash(
      report.saturation,
    )} · fluency cliff ${orDash(report.fluencyCliff)}`,
  );
  lines.push(`monotonicity ${report.monotonicity.toFixed(3)} (Spearman, realization over strength)`);
  lines.push("note        summary of recorded measurements; no model was run");
  return lines.join("\n");
}
