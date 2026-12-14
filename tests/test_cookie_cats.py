"""Check the published aggregates independently, with optional full CSV replay."""
import json
import os
from pathlib import Path
import tempfile
import unittest

import numpy as np
import pandas as pd
from scipy.stats import chisquare, ttest_ind_from_stats, t

from examples.cookie_cats import SHA256, analyze, build

ROOT = Path(__file__).resolve().parents[1]
REPORT = json.loads((ROOT/"web"/"cookie-cats.json").read_text(encoding="utf-8"))


class CookieCats(unittest.TestCase):
    def test_public_counts_and_inference(self):
        self.assertEqual(REPORT["players"], 90189)
        self.assertEqual(REPORT["health"]["counts"], [44700, 45489])
        self.assertEqual(REPORT["decision"], "keep_gate_30")
        n = np.array([44700, 45489])
        self.assertAlmostEqual(REPORT["health"]["p_value"], chisquare(n).pvalue)
        self.assertTrue(.001 < REPORT["health"]["p_value"] < .01)
        for day, hits in [(7, [8502, 8279]), (1, [20034, 20119])]:
            r = REPORT["retention"][f"retention_{day}"]
            self.assertEqual(r["returned"], hits)
            rates = hits/n
            sd = np.sqrt(rates*(1-rates)*n/(n-1))
            p = ttest_ind_from_stats(rates[1], sd[1], n[1], rates[0], sd[0], n[0],
                                     equal_var=False).pvalue
            self.assertAlmostEqual(r["p_value"], p)
            self.assertAlmostEqual(r["holm_p"], p*(2 if day == 7 else 1))
            parts = sd**2/n
            df = parts.sum()**2/(parts**2/(n-1)).sum()
            diff = rates[1]-rates[0]
            self.assertAlmostEqual(r["effect"], diff)
            np.testing.assert_allclose(r["ci"], diff+t.ppf([.0125, .9875], df)*np.sqrt(parts.sum()))
        self.assertLess(REPORT["retention"]["retention_7"]["ci"][1], 0)
        self.assertGreater(REPORT["retention"]["retention_1"]["ci"][1], 0)

    def test_rounds_and_privacy(self):
        self.assertEqual(REPORT["source"]["sha256"], SHA256)
        self.assertNotIn("userid", json.dumps(REPORT))
        self.assertEqual((REPORT["p99"], REPORT["maximum"]), (493, 49854))
        self.assertEqual(REPORT["zero_rounds"], 3994)
        self.assertEqual(REPORT["capped_players"], 898)
        for key, diff in [("all", -1.15748845), ("p99", -.28191820)]:
            row = REPORT["rounds"][key]
            self.assertAlmostEqual(row["effect"], diff)
            self.assertLess(row["ci"][0], 0)
            self.assertGreater(row["ci"][1], 0)
        self.assertEqual(REPORT["replication"]["raw"]["total_units"], 193428)

    def test_validation_and_srm(self):
        f = pd.DataFrame(dict(userid=range(100), version=["gate_30"]*90+["gate_40"]*10,
                              retention_1=False, retention_7=True, sum_gamerounds=1))
        blocked = analyze(f)
        self.assertEqual(blocked["status"], "investigate_srm")
        self.assertNotIn("retention", blocked)
        for bad in [f.assign(userid=0), f.assign(version="x"), f.assign(retention_1=3),
                    f.assign(sum_gamerounds=-1), f.assign(retention_7=np.nan)]:
            with self.assertRaises(ValueError):
                analyze(bad)
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp)/"bad.csv"
            file.write_text("wrong file")
            with self.assertRaisesRegex(ValueError, "Unexpected CSV"):
                build(file)

    @unittest.skipUnless(os.getenv("COOKIE_CATS_CSV"), "Set COOKIE_CATS_CSV to replay the pinned source")
    def test_full_source(self):
        actual = json.loads(json.dumps(build(Path(os.environ["COOKIE_CATS_CSV"]))))
        def compare(a, b):
            if isinstance(b, dict):
                self.assertEqual(set(a), set(b))
                for k in b:
                    compare(a[k], b[k])
            elif isinstance(b, list):
                self.assertEqual(len(a), len(b))
                for x, y in zip(a, b):
                    compare(x, y)
            elif isinstance(b, float):
                self.assertAlmostEqual(a, b, places=10)
            else:
                self.assertEqual(a, b)
        compare(actual, REPORT)
