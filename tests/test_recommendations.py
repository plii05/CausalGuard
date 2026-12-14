import json
import unittest
from pathlib import Path

from causalguard import diagnose, render_brief, render_html
from causalguard.demo import simulate
from causalguard.report import recommend


def audit(frame, **kwargs):
    return diagnose(frame, unit="user_id", treatment="treatment", outcome="retained",
                    baseline="prior_active", strata="tier", **kwargs)


class Recommendations(unittest.TestCase):
    def test_shared_decision_cases(self):
        path = Path(__file__).with_name("recommendations.json")
        for direction, ci, segment, expected in json.loads(path.read_text()):
            with self.subTest(direction=direction, ci=ci, segment=segment):
                report = dict(status="analyzed", metadata=dict(direction=direction),
                              cuped=dict(adjusted=dict(ci=ci)),
                              cate=dict(segments=[dict(direction=segment)]))
                self.assertEqual(recommend(report)[0], expected)

    def test_exports_match_and_direction_does_not_change_estimates(self):
        frame = simulate()
        up = audit(frame)
        down = audit(frame, direction="down")
        self.assertEqual(up["cuped"], down["cuped"])
        self.assertEqual(up["recommendation"]["label"], "Hold rollout")
        for output in (render_brief(down), render_html(down)):
            for field in down["recommendation"].values():
                self.assertIn(field, output)
        with self.assertRaises(ValueError):
            audit(frame, direction="unknown")

    def test_blocked_and_missing_overlap(self):
        frame = simulate(1000)
        frame["tier"] = frame["treatment"]
        result = audit(frame)
        self.assertEqual(result["recommendation"]["label"], "Investigate")
        self.assertIn("standardized: —", render_brief(result))
        frame["treatment"] = [1]*900 + [0]*100
        blocked = audit(frame)
        self.assertIsNone(blocked["simpson"])
        self.assertNotIn("cuped", blocked)
        self.assertEqual(blocked["recommendation"]["label"], "Investigate")

    def test_zero_variance_and_unspecified_daily_traffic(self):
        frame = simulate()
        self.assertNotIn("None days", render_brief(audit(frame, mde=.02)))
        frame["retained"] = frame["treatment"]
        result = audit(frame, mde=.02)
        self.assertEqual(result["recommendation"]["label"], "Need more data")
        self.assertIn("not estimable", render_brief(result))
