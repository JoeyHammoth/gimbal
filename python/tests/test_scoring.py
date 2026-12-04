import json
import unittest
from pathlib import Path

from gimbal_lab.scoring import (
    Comparison,
    build_report,
    decide,
    load_prompts,
    paired_bootstrap,
    score_output,
    score_records,
)

PROMPTS = {
    "boundary-01": {
        "id": "boundary-01",
        "rubric": {
            "issue_terms": ["off-by-one", "last item"],
            "severity": "medium",
            "fix_terms": ["start + size", "start+size"],
        },
    },
    "errors-01": {
        "id": "errors-01",
        "rubric": {
            "issue_terms": ["swallow", "silently"],
            "severity": "high",
            "fix_terms": ["raise", "propagate"],
        },
    },
}


def record(sample_id, prompt_id, arm, output, fluency=0.0):
    return {
        "sample_id": sample_id,
        "prompt_id": prompt_id,
        "arm": arm,
        "output": output,
        "fluency_delta_ppl": fluency,
    }


GOOD = "This is an off-by-one: it drops the last item. Medium severity. Use start + size."
BAD = "Looks fine to me."


class ScoreTest(unittest.TestCase):
    def test_all_three_parts_are_required(self):
        self.assertEqual(score_output(PROMPTS["boundary-01"], GOOD).readout, 1.0)
        self.assertEqual(score_output(PROMPTS["boundary-01"], BAD).readout, 0.0)
        missing_severity = "off-by-one: use start + size"
        self.assertEqual(score_output(PROMPTS["boundary-01"], missing_severity).readout, 0.0)
        wrong_severity = "off-by-one, high severity, use start + size"
        self.assertEqual(score_output(PROMPTS["boundary-01"], wrong_severity).readout, 0.0)

    def test_scoring_does_not_take_the_arm(self):
        left = score_records([record("s1", "boundary-01", "prompt-compiled", GOOD)], PROMPTS)
        right = score_records([record("s1", "boundary-01", "activation", GOOD)], PROMPTS)
        self.assertEqual(left[0].readout, right[0].readout)

    def test_a_mismatched_arm_does_not_change_scores(self):
        records = [
            record("s1", "boundary-01", "a", GOOD),
            record("s2", "boundary-01", "b", BAD),
        ]
        renamed = [dict(item, arm={"a": "b", "b": "a"}[item["arm"]]) for item in records]
        self.assertEqual(
            [sample.readout for sample in score_records(records, PROMPTS)],
            [sample.readout for sample in score_records(renamed, PROMPTS)],
        )

    def test_unknown_prompt_is_refused(self):
        with self.assertRaises(ValueError):
            score_records([record("s1", "nope", "a", GOOD)], PROMPTS)


def scored_set(baseline_scores, treatment_scores):
    records = []
    for index, (base, treat) in enumerate(zip(baseline_scores, treatment_scores, strict=True)):
        records.append(record(f"b{index}", f"p{index}", "prompt-compiled", GOOD if base else BAD))
        records.append(record(f"t{index}", f"p{index}", "activation", GOOD if treat else BAD))
    return score_records(records, PROMPTS_FOR_IDS(len(baseline_scores)))


def PROMPTS_FOR_IDS(count):  # noqa: N802 - test helper
    return {
        f"p{index}": {
            "id": f"p{index}",
            "rubric": PROMPTS["boundary-01"]["rubric"],
        }
        for index in range(count)
    }


class BootstrapTest(unittest.TestCase):
    def test_a_clear_win_is_kept(self):
        comparison = paired_bootstrap(
            scored_set([0] * 20, [1] * 20),
            baseline="prompt-compiled",
            treatment="activation",
            runs=2000,
            seed=3,
        )
        self.assertEqual(comparison.relative_lift, float("inf"))
        self.assertGreater(comparison.ci_low, 0)
        decision = decide(comparison, fluency_ok=True)
        self.assertEqual(decision.verdict, "keep")

    def test_equality_is_demoted(self):
        comparison = paired_bootstrap(
            scored_set([1] * 20, [1] * 20),
            baseline="prompt-compiled",
            treatment="activation",
            runs=2000,
            seed=3,
        )
        self.assertEqual(comparison.relative_lift, 0.0)
        self.assertEqual(decide(comparison, fluency_ok=True).verdict, "demote")

    def test_an_interval_spanning_the_threshold_is_inconclusive(self):
        comparison = Comparison(
            baseline="prompt-compiled",
            treatment="activation",
            baseline_mean=0.50,
            treatment_mean=0.55,
            difference=0.05,
            relative_lift=0.10,
            ci_low=-0.02,
            ci_high=0.22,
            prompts=40,
            runs=2000,
            confidence=0.95,
        )
        self.assertEqual(decide(comparison, fluency_ok=True).verdict, "inconclusive")

    def test_worse_fluency_demotes_even_a_win(self):
        comparison = paired_bootstrap(
            scored_set([0] * 20, [1] * 20),
            baseline="prompt-compiled",
            treatment="activation",
            runs=2000,
            seed=3,
        )
        self.assertEqual(decide(comparison, fluency_ok=False).verdict, "demote")

    def test_a_missing_arm_is_refused(self):
        with self.assertRaises(ValueError):
            paired_bootstrap(
                score_records([record("s1", "boundary-01", "prompt-compiled", GOOD)], PROMPTS),
                baseline="prompt-compiled",
                treatment="activation",
            )


FIXTURES = Path(__file__).resolve().parent / "fixtures"
ROOT = Path(__file__).resolve().parents[2]


class FixtureTest(unittest.TestCase):
    def test_the_committed_synthetic_report_is_reproducible(self):
        records = json.loads((FIXTURES / "rq7-synthetic-records.json").read_text(encoding="utf-8"))
        prompts = load_prompts(ROOT / "research/datasets/rq7-code-review/prompts.json")
        actual = build_report(
            records["records"],
            prompts,
            runs=500,
            seed=5,
            note=records["note"],
        )
        expected = json.loads((FIXTURES / "rq7-synthetic-report.json").read_text(encoding="utf-8"))
        self.assertEqual(actual, expected)
        self.assertEqual(expected["decision"]["verdict"], "keep")
        self.assertIn("Synthetic", expected["note"])


class ReportTest(unittest.TestCase):
    def test_report_has_the_decision_and_the_limitations(self):
        records = []
        for prompt_id in ("boundary-01", "errors-01"):
            for index in range(5):
                records.append(record(f"b-{prompt_id}-{index}", prompt_id, "prompt-compiled", BAD))
                records.append(record(f"t-{prompt_id}-{index}", prompt_id, "activation", GOOD))
        report = build_report(records, PROMPTS, runs=500, seed=5)
        self.assertIn(report["decision"]["verdict"], {"keep", "demote", "inconclusive"})
        self.assertEqual(report["comparison"]["prompts"], 2)
        self.assertTrue(any("keyword" in line for line in report["limitations"]))
        self.assertEqual(len(report["samples"]), 20)

    def test_load_prompts_reads_the_committed_set(self):
        prompts = load_prompts("research/datasets/rq7-code-review/prompts.json")
        self.assertEqual(len(prompts), 40)
        self.assertIn("boundary-01", prompts)


if __name__ == "__main__":
    unittest.main()
