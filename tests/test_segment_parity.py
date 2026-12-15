"""Exercise the actual browser sources and Python on identical CSV rows."""
import json
from pathlib import Path
import shutil
import subprocess
import unittest

import numpy as np
import pandas as pd

from causalguard import diagnose
from causalguard.demo import simulate
from causalguard.segments import _split

ROOT = Path(__file__).resolve().parents[1]
RUN = """
const fs=require('node:fs'),vm=require('node:vm');
const code=['engine','inference','discovery','decision','methods','config']
 .map(name=>fs.readFileSync('web/'+name+'.js','utf8')).join('\\n');
const {csv,options}=JSON.parse(fs.readFileSync(0,'utf8'));
const result=vm.runInNewContext(code+`
 const d=readCSV(csv),col=name=>d.head.indexOf(name);
 const c={unit:col('user_id'),arm:col('treatment'),base:col('prior_active'),
          seg:col('tier'),y:col(options.outcome)};
 const s={model:options.learner,seed:options.seed,features:(options.segment_features??['tier','prior_active',...options.features]).map(col),
          den:col(options.denominator),winsor:options.segment_p99??false,looks:options.looks,exposure:-1,day:-1,
          guards:[],min:'',direction:'up'};
 const k=exportConfig(d.head,c,options.expected_treatment,s,null);
 const cfg=fromConfig(d,parseConfig(yamlText(k)));
 review(d,cfg.c,cfg.p,cfg.s)
`,{csv,options,L:(zh,en)=>en});
console.log(JSON.stringify(options.full_report ? result : result.discovery));
"""


def python_model(frame, **options):
    return diagnose(frame, unit="user_id", treatment="treatment", baseline="prior_active",
                    strata="tier", **options)["cate"]


class SegmentParity(unittest.TestCase):
    def compare(self, frame, **changes):
        if not shutil.which("node"):
            self.skipTest("Node required for live browser comparison")
        options = dict(outcome="retained", learner="t", seed=42, features=[],
                       expected_treatment=.5, looks=None, denominator=None)
        options.update(changes)
        py = python_model(frame, **options)
        js = json.loads(subprocess.check_output(
            ["node", "-e", RUN], cwd=ROOT, text=True,
            input=json.dumps(dict(csv=frame.to_csv(index=False), options=options))))
        for key in ("model", "seed", "learner", "features", "status", "discovery_n", "validation_n"):
            self.assertEqual(py.get(key), js.get(key), key)
        self.assertEqual(py.get("p99_discovery_cutoff"), js.get("p99_discovery_cutoff"))
        self.assertEqual(len(py["segments"]), len(js["leaves"]))
        for a, b in zip(py["segments"], js["leaves"]):
            self.assertEqual(a["conditions"], b["conditions"])
            self.assertEqual(a["rule"], b["rule"])
            self.assertEqual(a["n"], b["counts"])
            self.assertEqual(a["share"], b["share"])
            self.assertEqual(a["direction"], {"up":"positive", "down":"negative", "small":"insufficient data",
                             "degenerate":"uncertain"}.get(b["status"], b["status"]))
            if "effect" in a:
                np.testing.assert_allclose(a["ci"], b["interval"], atol=1e-10, rtol=1e-9)
                for key in ("effect", "variance", "p_value"):
                    self.assertAlmostEqual(a[key], b[key], places=9)
            else:
                self.assertNotIn("effect", b)
        return py

    def test_retention_and_ratios(self):
        data = pd.read_csv(ROOT/"web"/"example.csv")
        for learner in ("t", "x"):
            self.assertTrue(self.compare(simulate(), learner=learner)["segments"])
            for n in (1000, 2000, 4000):
                with self.subTest(n=n, learner=learner):
                    self.compare(data.iloc[:n], outcome="clicks", denominator="impressions",
                                 looks=[1000, 2000, 4000], learner=learner)

    def test_custom_features_and_allocation(self):
        f = simulate(1801)
        rng = np.random.default_rng(44)
        f["treatment"] = rng.binomial(1, .3, len(f))
        f["level"] = rng.integers(0, 80, len(f))
        f["region"] = rng.choice(["南", "东", "北"], len(f))
        f["retained"] = rng.normal(size=len(f))+f.treatment*(f.level>40)*4
        for learner in ("t", "x"):
            self.assertTrue(self.compare(f, seed=907, learner=learner, expected_treatment=.3,
                                         features=["region", "level"])["segments"])

    def test_feature_subset_and_discovery_only_cap(self):
        data = pd.read_csv(ROOT/"web"/"example.csv")
        r = self.compare(data, segment_features=["tier"], segment_p99=True, outcome="spend")
        self.assertIn("p99_discovery_cutoff", r)
        self.assertEqual(self.compare(data, segment_features=[])["status"], "off")

    def test_small_or_constant(self):
        self.assertEqual(self.compare(simulate(100))["status"], "small")
        self.assertEqual(self.compare(simulate(1000).assign(retained=1))["status"], "no_split")

    def test_holdout_outcomes_cannot_change_rules(self):
        f = simulate(4000)
        train, hold = _split(f.treatment.to_numpy(), 42)
        self.assertFalse(set(train).intersection(hold))
        self.assertEqual(len(set(train).union(hold)), len(f))
        before = self.compare(f)
        f.loc[hold, "retained"] += f.loc[hold, "treatment"]*10
        after = self.compare(f)
        self.assertTrue(before["segments"])
        for a, b in zip(before["segments"], after["segments"]):
            self.assertEqual(a["conditions"], b["conditions"])
            self.assertEqual(a["n"], b["n"])
            self.assertAlmostEqual(b["effect"]-a["effect"], 10)


class DecisionParity(unittest.TestCase):
    def setUp(self):
        self.frame = pd.DataFrame([
            (a*500+i, a, i % 5, "VIP" if i < (400 if a else 100) else "basic", int(i % 10 < 3+2*a))
            for a in (0, 1) for i in range(500)
        ], columns=["user_id", "treatment", "prior_active", "tier", "retained"])

    def check_balance(self, frame, learner="t", features=None, expected="review"):
        options = dict(outcome="retained", learner=learner, features=features or [],
                       seed=42, expected_treatment=.5)
        py = diagnose(frame, unit="user_id", treatment="treatment", baseline="prior_active",
                      strata="tier", **options)
        self.assertEqual(py["recommendation"]["label"], "Investigate" if expected == "review" else "Ship")
        js = json.loads(subprocess.check_output(
            ["node", "-e", RUN], cwd=ROOT, text=True,
            input=json.dumps(dict(csv=frame.to_csv(index=False), options=dict(options, full_report=True)))))
        self.assertAlmostEqual(js["effects"]["adjusted"]["effect"], py["cuped"]["adjusted"]["effect"])
        self.assertEqual(js["recommendation"], expected)
        check = {r["feature"]: r for r in js["balance"]}
        for a in py["health"]["balance"]:
            b = check[a["feature"]]
            self.assertEqual(a["flagged"], b["flagged"])
            if a["smd"] is None:
                self.assertIsNone(b["smd"])
            else:
                self.assertAlmostEqual(a["smd"], b["smd"])

    @unittest.skipUnless(shutil.which("node"), "Node required for decision comparison")
    def test_strata_imbalance_without_effect_reversal(self):
        for learner in ("t", "x"):
            self.check_balance(self.frame, learner)

    @unittest.skipUnless(shutil.which("node"), "Node required for decision comparison")
    def test_balanced_and_additional_covariates(self):
        f = self.frame.assign(tier=self.frame.user_id % 2, flat=3)
        self.check_balance(f, features=["flat"], expected="benefit")
        self.check_balance(f.assign(region=self.frame.tier), features=["region"])
        self.check_balance(f.assign(score=self.frame.treatment), features=["score"])

    def test_export_version_matches_package(self):
        import causalguard
        report = diagnose(self.frame, unit="user_id", treatment="treatment", baseline="prior_active",
                          strata="tier", outcome="retained")
        self.assertEqual(report["metadata"]["version"], causalguard.__version__)
        self.assertIn("CausalGuard " + causalguard.__version__, causalguard.render_brief(report))
