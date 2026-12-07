import json
import unittest

import numpy as np
import pandas as pd
from scipy.stats import chisquare

from causalguard import diagnose
from causalguard.demo import simulate
from causalguard.stats import cuped


def audit(frame, **kwargs):
    return diagnose(frame, unit="user_id", treatment="treatment", outcome="retained",
                    baseline="prior_active", strata="tier", **kwargs)


class Diagnostics(unittest.TestCase):
    def test_retention_recovery(self):
        r = audit(simulate())
        self.assertTrue(.2 < r["cuped"]["estimated_saving"] < .4)
        self.assertLess(r["cuped"]["adjusted"]["ci"][0], 0)
        self.assertGreater(r["cuped"]["adjusted"]["ci"][1], 0)
        self.assertTrue(any(s["direction"] == "negative" and any("tier=" in rule for rule in s["rule"])
                            for s in r["cate"]["segments"]))
        self.assertFalse(r["simpson"]["strict_reversal"])
        json.dumps(r, allow_nan=False)

    def test_srm_and_non_equal_plan(self):
        frame = simulate(1000)
        frame["treatment"] = [0]*800+[1]*200
        r = audit(frame)
        self.assertEqual(r["status"], "investigate_srm")
        self.assertNotIn("cuped", r)
        self.assertEqual(r["health"]["chi2"], chisquare([800, 200]).statistic)
        self.assertFalse(audit(frame, expected_treatment=.2)["health"]["srm"])

    def test_absent_arm(self):
        frame = simulate(1000)
        frame["treatment"] = 1
        self.assertEqual(audit(frame)["status"], "investigate_srm")

    def test_constant_baseline(self):
        y = np.arange(40, dtype=float)
        r = cuped(y, np.arange(40)%2, np.ones_like(y))
        self.assertEqual(r["estimated_saving"], 0)
        self.assertEqual(r["raw"], r["adjusted"])

    def test_zero_variance(self):
        frame = simulate(1000)
        frame["retained"] = 1
        self.assertIsNone(audit(frame)["cuped"]["sample_ratio"])

    def test_strict_simpson_and_balance(self):
        # Treatment helps in BOTH tiers. Lower-baseline users dominate treatment.
        parts = []
        for tier, arm, n, retained in [("low", 0, 20, 2), ("low", 1, 80, 16),
                                       ("high", 0, 80, 64), ("high", 1, 20, 18)]:
            parts.extend([(tier, arm, int(i < retained)) for i in range(n)])
        f = pd.DataFrame(parts, columns=["tier", "treatment", "retained"])
        f["user_id"], f["prior_active"] = np.arange(len(f)), 0.
        r = audit(f)
        self.assertTrue(r["simpson"]["strict_reversal"])
        self.assertAlmostEqual(r["simpson"]["standardized"], .1)
        self.assertAlmostEqual(r["simpson"]["crude"], -.32)
        self.assertTrue(any(b["flagged"] for b in r["health"]["balance"]))
        f = f.loc[~((f.tier == "low") & (f.treatment == 0))]
        self.assertIsNone(audit(f)["simpson"]["strict_reversal"])

    def test_invalid_inputs(self):
        f = simulate(200)
        for invalid in (pd.concat([f, f]), f.assign(retained=np.nan), f.assign(treatment=2)):
            with self.assertRaises(ValueError):
                audit(invalid)
        with self.assertRaises(ValueError):
            audit(f, features=["retained"])
