"""Blind rubric scoring and the paired bootstrap for the RQ7 pilot.

The unit is one generation: `{sample_id, prompt_id, arm, output}`. Scoring takes
a prompt's rubric and the output text, and never the arm — the arm is joined
only after every sample has a score, so knowing which backend produced a sample
cannot change its score.

The decision rule is the one committed in `docs/11 §2` and the pre-registration:
activation must be at least 10% better than the prompt-compiled arm in relative
terms, with fluency no worse. This module reports the point estimate, the paired
bootstrap interval, and a three-way decision (keep / demote / inconclusive); it
does not get to move the threshold.

Rubrics are keyword checks, not a judge. That is reproducible and weak in a
specific way: a review that states the issue in different words scores zero, and
a review that name-drops the terms scores one. The report carries that limitation
next to the number.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np


@dataclass(frozen=True)
class Score:
    issue_hit: bool
    fix_hit: bool
    severity_hit: bool

    @property
    def readout(self) -> float:
        """1.0 only when the issue, the fix and the severity all match."""
        return 1.0 if (self.issue_hit and self.fix_hit and self.severity_hit) else 0.0


@dataclass(frozen=True)
class ScoredSample:
    sample_id: str
    prompt_id: str
    arm: str
    readout: float
    fluency_delta_ppl: float | None = None


@dataclass(frozen=True)
class ArmSummary:
    arm: str
    samples: int
    prompts: int
    mean_readout: float
    mean_fluency_delta_ppl: float | None


@dataclass(frozen=True)
class Comparison:
    baseline: str
    treatment: str
    baseline_mean: float
    treatment_mean: float
    difference: float
    relative_lift: float
    ci_low: float
    ci_high: float
    prompts: int
    runs: int
    confidence: float


@dataclass(frozen=True)
class Decision:
    verdict: str
    reason: str
    threshold: float


def _lower(text: str) -> str:
    return text.lower()


def _term_hit(terms: Sequence[str], text: str) -> bool:
    lowered = _lower(text)
    return any(_lower(term) in lowered for term in terms)


def score_output(prompt: Mapping[str, Any], output: str) -> Score:
    """Score one output against one prompt's rubric. The arm is not an input."""
    rubric = prompt.get("rubric")
    if not isinstance(rubric, Mapping):
        raise ValueError(f"prompt {prompt.get('id')!r} has no rubric")
    issue_terms = rubric.get("issue_terms")
    fix_terms = rubric.get("fix_terms")
    severity = rubric.get("severity")
    if not isinstance(issue_terms, list) or not isinstance(fix_terms, list):
        raise ValueError(f"prompt {prompt.get('id')!r} rubric needs issue_terms and fix_terms")
    if severity not in ("low", "medium", "high"):
        raise ValueError(f"prompt {prompt.get('id')!r} rubric has an invalid severity")
    if not isinstance(output, str):
        raise ValueError("output must be a string")
    return Score(
        issue_hit=_term_hit(issue_terms, output),
        fix_hit=_term_hit(fix_terms, output),
        severity_hit=re.search(rf"\b{severity}\b", output, flags=re.IGNORECASE) is not None,
    )


def load_prompts(path: str | Path) -> dict[str, Mapping[str, Any]]:
    """Load a prompt set and index it by id."""
    document = json.loads(Path(path).read_text(encoding="utf-8"))
    prompts = document.get("prompts")
    if not isinstance(prompts, list):
        raise ValueError("prompt set needs a prompts list")
    indexed: dict[str, Mapping[str, Any]] = {}
    for prompt in prompts:
        prompt_id = prompt.get("id")
        if not isinstance(prompt_id, str) or prompt_id in indexed:
            raise ValueError(f"invalid or duplicate prompt id {prompt_id!r}")
        indexed[prompt_id] = prompt
    return indexed


def score_records(
    records: Sequence[Mapping[str, Any]],
    prompts: Mapping[str, Mapping[str, Any]],
) -> list[ScoredSample]:
    """Score every record, keeping the arm out of the scoring call entirely."""
    scored: list[ScoredSample] = []
    for record in records:
        prompt_id = record.get("prompt_id")
        arm = record.get("arm")
        sample_id = record.get("sample_id")
        output = record.get("output")
        if not isinstance(prompt_id, str) or prompt_id not in prompts:
            raise ValueError(f"record {sample_id!r} names an unknown prompt {prompt_id!r}")
        if not isinstance(arm, str) or not arm:
            raise ValueError(f"record {sample_id!r} has no arm")
        if not isinstance(sample_id, str) or not sample_id:
            raise ValueError("every record needs a sample_id")
        if not isinstance(output, str):
            raise ValueError(f"record {sample_id!r} has no output")
        score = score_output(prompts[prompt_id], output)
        fluency = record.get("fluency_delta_ppl")
        if fluency is not None and (not isinstance(fluency, (int, float)) or not math.isfinite(float(fluency))):
            raise ValueError(f"record {sample_id!r} has a non-finite fluency value")
        scored.append(
            ScoredSample(
                sample_id=sample_id,
                prompt_id=prompt_id,
                arm=arm,
                readout=score.readout,
                fluency_delta_ppl=None if fluency is None else float(fluency),
            )
        )
    if not scored:
        raise ValueError("no records to score")
    return scored


def summarise(scored: Sequence[ScoredSample]) -> list[ArmSummary]:
    arms = sorted({sample.arm for sample in scored})
    out: list[ArmSummary] = []
    for arm in arms:
        samples = [sample for sample in scored if sample.arm == arm]
        fluency = [sample.fluency_delta_ppl for sample in samples if sample.fluency_delta_ppl is not None]
        out.append(
            ArmSummary(
                arm=arm,
                samples=len(samples),
                prompts=len({sample.prompt_id for sample in samples}),
                mean_readout=sum(sample.readout for sample in samples) / len(samples),
                mean_fluency_delta_ppl=(sum(fluency) / len(fluency)) if fluency else None,
            )
        )
    return out


def _per_prompt_mean(scored: Sequence[ScoredSample], arm: str) -> dict[str, float]:
    grouped: dict[str, list[float]] = {}
    for sample in scored:
        if sample.arm == arm:
            grouped.setdefault(sample.prompt_id, []).append(sample.readout)
    return {prompt_id: sum(values) / len(values) for prompt_id, values in grouped.items()}


def paired_bootstrap(
    scored: Sequence[ScoredSample],
    *,
    baseline: str,
    treatment: str,
    runs: int = 10_000,
    seed: int = 17,
    confidence: float = 0.95,
) -> Comparison:
    """Bootstrap the per-prompt difference in readout accuracy.

    Resampling is over prompt families, not individual generations, because
    generations of one prompt are not independent draws. Prompts missing from
    either arm are dropped and counted in the result, not filled in.
    """
    if runs < 100:
        raise ValueError("runs must be at least 100")
    if not 0.0 < confidence < 1.0:
        raise ValueError("confidence must be between 0 and 1")
    left = _per_prompt_mean(scored, baseline)
    right = _per_prompt_mean(scored, treatment)
    shared = sorted(set(left) & set(right))
    if len(shared) < 2:
        raise ValueError(
            f"need at least 2 prompts in both arms; have {len(left)} {baseline} and {len(right)} {treatment}"
        )

    differences = [right[prompt_id] - left[prompt_id] for prompt_id in shared]
    baseline_mean = sum(left[prompt_id] for prompt_id in shared) / len(shared)
    treatment_mean = sum(right[prompt_id] for prompt_id in shared) / len(shared)
    observed = treatment_mean - baseline_mean
    relative = (treatment_mean / baseline_mean - 1.0) if baseline_mean > 0 else float("inf")

    generator = np.random.default_rng(seed)
    draws = generator.integers(0, len(differences), size=(runs, len(differences)))
    means = [sum(differences[index] for index in draw) / len(differences) for draw in draws]
    means.sort()
    alpha = (1.0 - confidence) / 2.0
    low = means[int(alpha * (len(means) - 1))]
    high = means[int((1.0 - alpha) * (len(means) - 1))]

    return Comparison(
        baseline=baseline,
        treatment=treatment,
        baseline_mean=baseline_mean,
        treatment_mean=treatment_mean,
        difference=observed,
        relative_lift=relative,
        ci_low=low,
        ci_high=high,
        prompts=len(shared),
        runs=runs,
        confidence=confidence,
    )


def decide(
    comparison: Comparison,
    *,
    fluency_ok: bool,
    threshold: float = 0.10,
) -> Decision:
    """Apply the committed rule. The threshold is an argument only so tests can
    show it is applied; production callers use the default from docs/11 §2."""
    if not fluency_ok:
        return Decision("demote", "fluency was worse than the prompt arm", threshold)
    if comparison.relative_lift >= threshold and comparison.ci_low > 0.0:
        return Decision("keep", "relative lift met the threshold and the interval excludes zero", threshold)
    if comparison.ci_high < threshold:
        return Decision("demote", "the interval is entirely below the threshold", threshold)
    return Decision("inconclusive", "the interval spans the threshold; neither arm is promoted", threshold)


def build_report(
    records: Sequence[Mapping[str, Any]],
    prompts: Mapping[str, Mapping[str, Any]],
    *,
    baseline: str = "prompt-compiled",
    treatment: str = "activation",
    runs: int = 10_000,
    seed: int = 17,
    threshold: float = 0.10,
    note: str | None = None,
) -> dict[str, Any]:
    scored = score_records(records, prompts)
    summaries = summarise(scored)
    comparison = paired_bootstrap(scored, baseline=baseline, treatment=treatment, runs=runs, seed=seed)
    by_arm = {summary.arm: summary for summary in summaries}
    baseline_fluency = by_arm[baseline].mean_fluency_delta_ppl if baseline in by_arm else None
    treatment_fluency = by_arm[treatment].mean_fluency_delta_ppl if treatment in by_arm else None
    fluency_ok = True
    if baseline_fluency is not None and treatment_fluency is not None:
        fluency_ok = treatment_fluency <= baseline_fluency
    decision = decide(comparison, fluency_ok=fluency_ok, threshold=threshold)

    report: dict[str, Any] = {
        "method": {
            "scoring": "keyword rubric: issue, fix and severity must all match; arm is not an input to scoring",
            "unit": "one generation; bootstrap resamples prompt families",
            "baseline": baseline,
            "treatment": treatment,
            "threshold_relative": threshold,
            "runs": runs,
            "seed": seed,
        },
        "arms": [
            {
                "arm": summary.arm,
                "samples": summary.samples,
                "prompts": summary.prompts,
                "mean_readout": summary.mean_readout,
                "mean_fluency_delta_ppl": summary.mean_fluency_delta_ppl,
            }
            for summary in summaries
        ],
        "comparison": {
            "baseline_mean": comparison.baseline_mean,
            "treatment_mean": comparison.treatment_mean,
            "difference": comparison.difference,
            "relative_lift": comparison.relative_lift,
            "ci_low": comparison.ci_low,
            "ci_high": comparison.ci_high,
            "confidence": comparison.confidence,
            "prompts": comparison.prompts,
        },
        "decision": {
            "verdict": decision.verdict,
            "reason": decision.reason,
            "fluency_ok": fluency_ok,
        },
        "samples": [
            {
                "sample_id": sample.sample_id,
                "prompt_id": sample.prompt_id,
                "arm": sample.arm,
                "readout": sample.readout,
                "fluency_delta_ppl": sample.fluency_delta_ppl,
            }
            for sample in scored
        ],
        "limitations": [
            "keyword rubrics reward term use, not review quality",
            "one model, one pack, one prompt set: a pilot cannot promote the claim above E2",
            "the scorer is blind to arm, but the sample order is not randomized by this tool",
        ],
    }
    if note is not None:
        report["note"] = note
    return report


def _load_records(path: str | Path) -> tuple[list[Mapping[str, Any]], str | None]:
    document = json.loads(Path(path).read_text(encoding="utf-8"))
    records = document.get("records") if isinstance(document, dict) else document
    if not isinstance(records, list):
        raise ValueError("records file needs a records list")
    note = document.get("note") if isinstance(document, dict) else None
    if note is not None and not isinstance(note, str):
        raise ValueError("records file note must be a string")
    return records, note


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Score an RQ7 run against its frozen prompt set.")
    parser.add_argument("records", help="JSON with a records list")
    parser.add_argument("--prompts", required=True, help="prompt set JSON")
    parser.add_argument("--out", help="write the full report JSON here")
    parser.add_argument("--runs", type=int, default=10_000)
    parser.add_argument("--seed", type=int, default=17)
    args = parser.parse_args(argv)

    try:
        records, note = _load_records(args.records)
        report = build_report(
            records,
            load_prompts(args.prompts),
            runs=args.runs,
            seed=args.seed,
            note=note,
        )
    except (ValueError, OSError, json.JSONDecodeError) as error:
        sys.stderr.write(f"scoring: {error}\n")
        return 2

    text = json.dumps(report, indent=2)
    if args.out:
        Path(args.out).write_text(f"{text}\n", encoding="utf-8")
        sys.stderr.write(f"scoring: wrote {args.out}\n")
    else:
        print(text)
    print(
        f"decision: {report['decision']['verdict']} "
        f"(relative lift {report['comparison']['relative_lift']:.3f}, "
        f"CI {report['comparison']['ci_low']:.3f}..{report['comparison']['ci_high']:.3f})",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
