import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import pandas as pd
from scipy.stats import ttest_ind

from causalguard import diagnose, render_brief, render_html
from causalguard.inference import holm

ROOT = Path(__file__).resolve().parents[1]


def sample():
    i = np.arange(40)
    return pd.DataFrame(dict(id=i, arm=i % 2, pre=0., y=i % 5, d=i % 3 + 1,
                             other=i % 7, tier=i % 5))


def audit(frame, **kwargs):
    return diagnose(frame, unit="id", treatment="arm", outcome="y", baseline="pre", **kwargs)


def delta(frame):
    g = frame.groupby("arm")[["y", "d"]].sum()
    return g.y[1]/g.d[1] - g.y[0]/g.d[0]


class Inference(unittest.TestCase):
    def test_weighted_ratio_and_variance(self):
        f = sample()
        r = audit(f, denominator="d", strata="tier")
        raw = r["cuped"]["raw"]
        self.assertAlmostEqual(raw["effect"], delta(f))
        variance = 0
        for _, g in f.groupby("arm"):
            rate = g.y.sum()/g.d.sum()
            variance += (g.y-rate*g.d).var()/len(g)/g.d.mean()**2
        self.assertAlmostEqual(raw["variance"], variance)
        for level in r["simpson"]["levels"]:
            self.assertAlmostEqual(level["effect"], delta(f[f.tier == int(level["level"])]))

    def test_ratio_influence_against_refitting(self):
        f = sample()
        expected = [delta(f.drop(i)) for i in f.index]
        check = audit(f, denominator="d")["sensitivity"]
        np.testing.assert_allclose(check["raw_deletion_range"], [min(expected), max(expected)])
        self.assertEqual(check["undefined_deletions"], 0)

    def test_concentrated_denominator(self):
        f = sample()
        f.loc[f.arm == 1, "d"] = 0
        with self.assertRaises(ValueError):
            audit(f, denominator="d")
        f.loc[1, "d"] = 10
        r = audit(f, denominator="d")
        self.assertEqual(r["recommendation"]["label"], "Investigate")
        self.assertEqual(r["sensitivity"]["undefined_deletions"], 1)

    def test_holm_and_welch(self):
        np.testing.assert_allclose(holm([.03, .01, .04, .9]), [.09, .04, .09, .9])
        self.assertEqual(holm([None, .02]), [None, .04])
        f = sample()
        f["y"] += f.arm
        r = audit(f, secondary=["other"], looks=[40, 80], mde=.1)
        p = ttest_ind(f.y[f.arm == 1], f.y[f.arm == 0], equal_var=False).pvalue
        self.assertAlmostEqual(r["metrics"][0]["p_value"], p)
        self.assertAlmostEqual(r["metrics"][0]["holm_looks_p"], min(1., p*4))
        self.assertAlmostEqual(r["planning"]["alpha"], .0125)
        self.assertLess(r["cuped"]["adjusted"]["ci"][0], audit(f)["cuped"]["adjusted"]["ci"][0])
        self.assertIn("98.75%", render_html(r))
        self.assertIn("98.75%", render_brief(r))

    def test_interim_and_final(self):
        f = sample()
        r = audit(f, looks=[40, 80])
        self.assertFalse(r["testing"]["boundary_crossed"])
        self.assertEqual(r["recommendation"]["label"], "Continue sampling")
        f["y"] += 10*f.arm
        r = audit(f, looks=[40, 80])
        self.assertTrue(r["testing"]["boundary_crossed"])
        self.assertEqual(r["recommendation"]["label"], "Review early stop")
        self.assertEqual(audit(f, looks=[20, 40])["recommendation"]["label"], "Ship")
        self.assertEqual(audit(f, direction="down", looks=[40, 80])["recommendation"]["label"],
                         "Do not ship")

    def test_invalid_designs(self):
        f = sample()
        for kw in [dict(looks=x) for x in ([], [10, 30], [40, 40], [40, 20], [40.])]+[
                dict(secondary=["y"]), dict(secondary=["other", "other"]),
                dict(denominator="pre"), dict(denominator="d", secondary=["d"])]:
            with self.subTest(options=kw), self.assertRaises(ValueError):
                audit(f, **kw)
        for v in (-1, np.inf, np.nan):
            with self.assertRaises(ValueError):
                audit(f.assign(d=v), denominator="d")

    def test_srm_suppression(self):
        r = audit(sample().assign(arm=0), denominator="d", secondary=["other"], looks=[40, 80])
        self.assertEqual(r["status"], "investigate_srm")
        for key in ("metrics", "sensitivity", "ratio", "cuped", "cate"):
            self.assertNotIn(key, r)
        self.assertNotIn("boundary_crossed", r["testing"])

    def test_cli_exports(self):
        with TemporaryDirectory() as directory:
            path = Path(directory)
            subprocess.run([sys.executable, "-m", "causalguard.cli", "audit", "web/example.csv",
                            "--unit", "user_id", "--treatment", "treatment", "--baseline", "prior_active",
                            "--outcome", "clicks", "--denominator", "impressions",
                            "--secondary", "retained", "refund", "--looks", "1000", "2000", "4000",
                            "--brief", path/"brief.md", "--html", path/"report.html",
                            "--output", path/"report.json"], cwd=ROOT, check=True)
            r = json.loads((path/"report.json").read_text())
            self.assertEqual(len(r["metrics"]), 3)
            for file in ["report.html", "brief.md"]:
                text = (path/file).read_text()
                for value in [r["recommendation"]["label"], "clicks / impressions", "Look 3/3",
                              "99.44444%", "Holm", "deleting one unit", "refund"]:
                    self.assertIn(value, text)
