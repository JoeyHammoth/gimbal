import json
import math
import tempfile
import unittest
from pathlib import Path

from gimbal_lab.fluency import (
    SWEEP_FORMAT,
    HfReference,
    SweepGeneration,
    fluency_delta,
    measure_sweep,
    perplexity,
    write_sweep,
)


class FakeReference:
    """Maps text to recorded token log-probabilities; no model, no network."""

    def __init__(self, table: dict[str, list[float]]):
        self.table = table
        self.calls: list[str] = []

    def token_logprobs(self, text: str) -> list[float]:
        self.calls.append(text)
        if text not in self.table:
            raise AssertionError(f"unexpected text {text!r}")
        return self.table[text]


class PerplexityTest(unittest.TestCase):
    def test_perplexity_is_exp_of_minus_mean_logprob(self):
        self.assertAlmostEqual(perplexity([math.log(0.5), math.log(0.5)]), 2.0, places=12)
        self.assertAlmostEqual(perplexity([math.log(1.0)]), 1.0, places=12)

    def test_an_empty_sequence_is_refused(self):
        with self.assertRaises(ValueError):
            perplexity([])

    def test_a_positive_logprob_is_refused(self):
        with self.assertRaises(ValueError):
            perplexity([0.5])

    def test_a_nan_is_refused(self):
        with self.assertRaises(ValueError):
            perplexity([math.nan])

    def test_the_delta_is_a_fraction_of_the_baseline(self):
        baseline = [math.log(0.5), math.log(0.5)]  # ppl 2
        worse = [math.log(0.25), math.log(0.25)]  # ppl 4
        self.assertAlmostEqual(fluency_delta(worse, baseline), 1.0, places=12)
        self.assertAlmostEqual(fluency_delta(baseline, baseline), 0.0, places=12)


class MeasureSweepTest(unittest.TestCase):
    def reference(self) -> FakeReference:
        return FakeReference(
            {
                "baseline": [math.log(0.5)] * 2,
                "mild": [math.log(0.5)] * 2,
                "strong": [math.log(0.25)] * 2,
            }
        )

    def test_points_are_measured_against_the_unsteered_baseline(self):
        document = measure_sweep(
            [
                SweepGeneration(strength=0.0, output="baseline", realization=0.0, baseline=True),
                SweepGeneration(strength=1.0, output="strong", realization=0.7),
                SweepGeneration(strength=0.5, output="mild", realization=0.4),
            ],
            self.reference(),
        )

        self.assertEqual(document["format"], SWEEP_FORMAT)
        self.assertEqual([point["strength"] for point in document["points"]], [0.5, 1.0])
        self.assertAlmostEqual(document["points"][0]["fluency"], 0.0, places=12)
        self.assertAlmostEqual(document["points"][1]["fluency"], 1.0, places=12)

    def test_the_baseline_is_required_exactly_once(self):
        generations = [SweepGeneration(strength=1.0, output="mild", realization=0.4)]
        with self.assertRaises(ValueError):
            measure_sweep(generations, self.reference())

        twice = [
            SweepGeneration(strength=0.0, output="baseline", realization=0.0, baseline=True),
            SweepGeneration(strength=0.0, output="baseline", realization=0.0, baseline=True),
        ]
        with self.assertRaises(ValueError):
            measure_sweep(twice, self.reference())

    def test_a_non_finite_realization_is_refused(self):
        with self.assertRaises(ValueError):
            measure_sweep(
                [
                    SweepGeneration(strength=0.0, output="baseline", realization=0.0, baseline=True),
                    SweepGeneration(strength=1.0, output="mild", realization=math.inf),
                ],
                self.reference(),
            )

    def test_a_baseline_only_sweep_is_refused(self):
        with self.assertRaises(ValueError):
            measure_sweep(
                [SweepGeneration(strength=0.0, output="baseline", realization=0.0, baseline=True)],
                self.reference(),
            )

    def test_the_document_is_written_for_the_cli(self):
        document = measure_sweep(
            [
                SweepGeneration(strength=0.0, output="baseline", realization=0.0, baseline=True),
                SweepGeneration(strength=1.0, output="strong", realization=0.7),
            ],
            self.reference(),
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sweep.json"
            write_sweep(path, document)
            loaded = json.loads(path.read_text(encoding="utf-8"))

        self.assertEqual(loaded["format"], SWEEP_FORMAT)
        self.assertEqual(set(loaded["points"][0]), {"strength", "realization", "fluency"})

    def test_the_committed_fixture_matches_the_document_shape(self):
        fixture = json.loads(
            (Path(__file__).parent / "fixtures" / "sweep-points.json").read_text(encoding="utf-8")
        )
        self.assertEqual(fixture["format"], SWEEP_FORMAT)
        for point in fixture["points"]:
            self.assertEqual(set(point), {"strength", "realization", "fluency"})


class ReferencePathTest(unittest.TestCase):
    def test_an_empty_text_is_refused_even_without_the_hf_extra(self):
        reference = HfReference(model=object(), tokenizer=object())
        with self.assertRaises(ValueError):
            reference.token_logprobs("")


if __name__ == "__main__":
    unittest.main()
