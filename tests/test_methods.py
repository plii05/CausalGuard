import unittest
from unittest.mock import patch

import numpy as np

from causalguard import diagnose, render_html
from causalguard.demo import simulate
from causalguard.planning import plan
from causalguard.segments import _discovery_effects
from causalguard.stats import cuped


def run_audit(f, **kw):
    return diagnose(f, unit="user_id", treatment="treatment", outcome="retained",
                    baseline="prior_active", strata="tier", **kw)


class Methods(unittest.TestCase):
    def test_hc2_against_matrix_sandwich(self):
        rng = np.random.default_rng(51)
        a = np.repeat([0, 1], [160, 40])
        x = rng.normal(size=200)
        y = 1 + a + x + rng.normal(size=200)*(1+a)
        design = np.column_stack((np.ones(len(a)), a, x))
        inverse = np.linalg.pinv(design)
        beta = inverse @ y
        leverage = (design*inverse.T).sum(axis=1)
        scale = (y-design@beta)**2/(1-leverage)
        expected = (inverse*scale) @ inverse.T
        result = cuped(y, a, x)["adjusted"]
        self.assertAlmostEqual(result["effect"], beta[1])
        self.assertAlmostEqual(result["variance"], expected[1, 1])

    def test_leverage_fallback(self):
        a = np.arange(40)%2
        x = np.zeros(40)
        x[0] = 1
        r = cuped(np.arange(40, dtype=float), a, x)
        self.assertEqual(r["raw"], r["adjusted"])
        self.assertIn("leverage", r["method"])

    def test_x_uses_counterfactuals_and_planned_probability(self):
        y = np.array([1., 3., 6., 2.])
        arm = np.array([0, 0, 0, 1])
        surfaces = [np.full(4, v) for v in [2., 4., 1., 3.]]
        with patch("causalguard.segments._surface", side_effect=surfaces) as fit:
            effect = _discovery_effects(np.zeros((4, 1)), arm, y, "x", .25, 42)
        np.testing.assert_array_equal(fit.call_args_list[2].args[1], 4-y)
        np.testing.assert_array_equal(fit.call_args_list[3].args[1], y-2)
        np.testing.assert_allclose(effect, 2.5)

    def test_x_recovers_harmed_segment(self):
        r = run_audit(simulate(), learner="x")
        self.assertTrue(any(s["direction"] == "negative" and any("tier=" in rule for rule in s["rule"])
                            for s in r["cate"]["segments"]))

    def test_planning_formula(self):
        r = plan({"raw":[1., 1.], "adjusted":[.5, .5]}, .5, .1, .8, 500)
        self.assertEqual(r["raw"]["total_units"], 3140)
        self.assertEqual(r["adjusted"]["recruitment_days"], 4)
        self.assertIsNone(plan({"raw":[0,0]}, .5, .1, .8, None)["raw"]["total_units"])

    def test_invalid_options(self):
        for options in [dict(learner="u"), dict(mde=0), dict(mde=float("inf")),
                        dict(power=1), dict(daily_users=10)]:
            with self.assertRaises(ValueError):
                run_audit(simulate(100), **options)

    def test_report_handles_srm_and_escapes_labels(self):
        f = simulate(1000)
        f["tier"] = "<script>bad()</script>"
        f["treatment"] = [1]*800+[0]*200
        html = render_html(run_audit(f, mde=.03))
        self.assertIn("暂停效应估计", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertNotIn("<script>", html)
        self.assertNotIn("后续实验招募计划", html)
