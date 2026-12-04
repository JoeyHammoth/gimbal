/**
 * The metrics registry.
 *
 * A metric is a pure function of a Run Record, so two people can recompute the
 * same number from the artifact and get the same answer. The registry is
 * deliberately small: adding a metric that cannot be computed from the record
 * would make it depend on a live backend, which is not a metric.
 */
import { fail } from "./errors.js";
import type { RunRecord } from "./run.js";

export interface RunMetric {
  /** Stable name used on the CLI and in reports. */
  readonly name: string;
  readonly unit: string;
  readonly description: string;
  /** Pure function of the record; no I/O, no clock. */
  readonly eval: (run: RunRecord) => number;
}

export const metrics: readonly RunMetric[] = [
  {
    name: "timings.tps",
    unit: "tok/s",
    description: "decoded tokens per second",
    eval: (run) => run.timings.tps,
  },
  {
    name: "timings.ttft_ms",
    unit: "ms",
    description: "time to first token",
    eval: (run) => run.timings.ttftMs,
  },
  {
    name: "tokens.completion",
    unit: "tokens",
    description: "completion tokens",
    eval: (run) => run.tokens.completion,
  },
  {
    name: "tokens.prompt",
    unit: "tokens",
    description: "prompt tokens",
    eval: (run) => run.tokens.prompt,
  },
  {
    name: "readouts.mean",
    unit: "readout",
    description: "mean of the recorded readouts",
    eval: (run) => run.readouts.reduce((sum, value) => sum + value, 0) / run.readouts.length,
  },
];

export function metricByName(name: string): RunMetric | undefined {
  return metrics.find((metric) => metric.name === name);
}

export function requireMetric(name: string): RunMetric {
  const metric = metricByName(name);
  if (metric === undefined) {
    fail(
      "GIMBAL_E_SCOPE",
      `unknown metric "${name}"`,
      `available: ${metrics.map((entry) => entry.name).join(", ")}`,
    );
  }
  return metric;
}

export interface MetricValue {
  readonly name: string;
  readonly unit: string;
  readonly value: number;
}

/** Evaluate the named metrics (default: all) in registry order. */
export function evaluateMetrics(
  run: RunRecord,
  names?: readonly string[],
): MetricValue[] {
  const selected = names === undefined ? metrics : names.map((name) => requireMetric(name));
  return selected.map((metric) => ({
    name: metric.name,
    unit: metric.unit,
    value: metric.eval(run),
  }));
}
