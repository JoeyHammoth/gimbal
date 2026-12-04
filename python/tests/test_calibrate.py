import unittest

import numpy as np

from gimbal_lab.calibrate import calibrate_sigma, stability_bootstrap
from gimbal_lab.extract import Axis, gauge_fix


class CalibrateTest(unittest.TestCase):
    def test_recovers_the_projection_standard_deviation(self):
        generator = np.random.default_rng(21)
        direction = gauge_fix(generator.normal(size=6))
        scores = generator.normal(scale=2.0, size=500)
        activations = np.outer(scores, direction)
        axis = Axis("terse", 3, direction)

        calibrated = calibrate_sigma([axis], activations)
        self.assertEqual(calibrated[0].id, "terse")
        expected = float(np.std(scores, ddof=1))
        self.assertAlmostEqual(calibrated[0].sigma or 0.0, expected, places=12)

    def test_dof_changes_the_estimate_like_the_core(self):
        activations = np.array([[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [3.0, 0.0]])
        axis = Axis("t", 1, np.array([1.0, 0.0]))
        with_dof = calibrate_sigma([axis], activations, degrees_of_freedom=1)[0].sigma
        with_zero = calibrate_sigma([axis], activations, degrees_of_freedom=0)[0].sigma
        self.assertAlmostEqual(with_dof or 0.0, float(np.std([0, 1, 2, 3], ddof=1)))
        self.assertLess(with_zero or 0.0, with_dof or 0.0)

    def test_constant_projection_is_refused(self):
        activations = np.ones((10, 4))
        with self.assertRaises(ValueError):
            calibrate_sigma([Axis("flat", 1, np.array([1.0, 0.0, 0.0, 0.0]))], activations)

    def test_width_mismatch_is_refused(self):
        with self.assertRaises(ValueError):
            calibrate_sigma([Axis("wide", 1, np.array([1.0, 0.0, 0.0]))], np.ones((5, 2)))


class StabilityTest(unittest.TestCase):
    def setUp(self):
        generator = np.random.default_rng(5)
        self.direction = gauge_fix(generator.normal(size=8))
        labels = np.arange(400) % 2 == 0
        noise = generator.normal(scale=0.02, size=(400, 8))
        self.activations = noise + np.outer(labels.astype(float), self.direction)
        self.labels = labels

    def test_a_strong_signal_is_stable(self):
        result = stability_bootstrap(self.activations, self.labels, runs=50, seed=7)
        self.assertEqual(result.runs, 50)
        self.assertLess(result.p95_angle_deg, 10.0)
        self.assertLess(result.median_angle_deg, result.p95_angle_deg)
        self.assertTrue(0.0 <= min(result.angles_deg))
        self.assertTrue(max(result.angles_deg) <= 90.0)

    def test_seed_is_deterministic(self):
        first = stability_bootstrap(self.activations, self.labels, runs=40, seed=11)
        second = stability_bootstrap(self.activations, self.labels, runs=40, seed=11)
        self.assertEqual(first.angles_deg, second.angles_deg)

    def test_pca_mode_needs_no_labels(self):
        result = stability_bootstrap(self.activations, runs=30, seed=3)
        self.assertEqual(result.runs, 30)
        self.assertLess(result.p95_angle_deg, 15.0)

    def test_a_single_class_corpus_is_refused(self):
        labels = np.zeros(20, dtype=bool)
        with self.assertRaises(ValueError):
            stability_bootstrap(np.random.default_rng(1).normal(size=(20, 4)), labels, runs=50, seed=2)


if __name__ == "__main__":
    unittest.main()
