import unittest

import numpy as np

from gimbal_lab.extract import Axis, centre, diffmean, gauge_fix, pca, unit


class UnitTest(unittest.TestCase):
    def test_normalizes_and_refuses_zero(self):
        np.testing.assert_allclose(unit([3.0, 4.0]), [0.6, 0.8])
        with self.assertRaises(ValueError):
            unit([0.0, 0.0])

    def test_rejects_nan(self):
        with self.assertRaises(ValueError):
            diffmean([[1.0, np.nan]], [True])


class GaugeTest(unittest.TestCase):
    def test_sign_is_fixed_by_the_first_significant_component(self):
        fixed = gauge_fix([0.0, -2.0, 3.0])
        self.assertGreater(fixed[1], 0)
        np.testing.assert_allclose(gauge_fix(-fixed), fixed)

    def test_gauge_is_idempotent(self):
        once = gauge_fix([0.0, 0.0, -1.0])
        np.testing.assert_array_equal(gauge_fix(once), once)


class DiffmeanTest(unittest.TestCase):
    def setUp(self):
        generator = np.random.default_rng(7)
        self.true = gauge_fix(generator.normal(size=8))
        labels = np.arange(400) % 2 == 0
        noise = generator.normal(scale=0.05, size=(400, 8))
        self.activations = noise + np.outer(labels.astype(float), self.true) + 0.3
        self.labels = labels

    def test_recovers_the_planted_direction(self):
        recovered = diffmean(self.activations, self.labels)
        self.assertGreater(float(np.dot(recovered, self.true)), 0.99)
        self.assertAlmostEqual(float(np.linalg.norm(recovered)), 1.0, places=12)

    def test_is_independent_of_row_order(self):
        order = np.random.default_rng(11).permutation(len(self.activations))
        shuffled = diffmean(self.activations[order], self.labels[order])
        np.testing.assert_allclose(shuffled, diffmean(self.activations, self.labels))

    def test_needs_both_classes(self):
        with self.assertRaises(ValueError):
            diffmean(self.activations, np.ones(len(self.activations), dtype=bool))


class PcaTest(unittest.TestCase):
    def test_recovers_the_planted_direction(self):
        generator = np.random.default_rng(3)
        true = gauge_fix(generator.normal(size=6))
        scores = generator.normal(scale=5.0, size=(300, 1))
        noise = generator.normal(scale=0.05, size=(300, 6))
        activations = scores * true + noise + 1.5

        directions = pca(activations, k=2)
        self.assertEqual(len(directions), 2)
        self.assertGreater(float(np.dot(directions[0], true)), 0.99)

    def test_rejects_k_outside_the_rank(self):
        with self.assertRaises(ValueError):
            pca(np.zeros((5, 3)), k=4)
        with self.assertRaises(ValueError):
            pca(np.zeros((5, 3)), k=0)


class CentreTest(unittest.TestCase):
    def test_removes_the_mean_without_mutating_the_input(self):
        activations = np.array([[1.0, 2.0], [3.0, 6.0]])
        centred = centre(activations)
        np.testing.assert_allclose(centred.mean(axis=0), [0.0, 0.0], atol=1e-12)
        np.testing.assert_array_equal(activations, [[1.0, 2.0], [3.0, 6.0]])


if __name__ == "__main__":
    unittest.main()
