"""Build the home page's three aggregate examples using the installed package."""
import json
from pathlib import Path

import pandas as pd

from causalguard import diagnose
from causalguard.demo import simulate


def imbalance():
    rows = []
    for label, arm, n, successes in [("低基线", 0, 200, 20), ("低基线", 1, 800, 160),
                                     ("高基线", 0, 800, 640), ("高基线", 1, 200, 180)]:
        rows.extend((label, arm, int(label == "高基线"), int(i < successes)) for i in range(n))
    frame = pd.DataFrame(rows, columns=["tier", "treatment", "prior_active", "retained"])
    frame["user_id"] = frame.index
    return frame


def reports(frame):
    return {model: diagnose(frame, unit="user_id", treatment="treatment", outcome="retained",
                            baseline="prior_active", strata="tier", learner=model)
            for model in ("t", "x")}


if __name__ == "__main__":
    retention = simulate()
    incomplete = retention[(retention.treatment == 0) | (retention.user_id % 4 != 0)]
    cases = [reports(f) for f in (retention, incomplete, imbalance())]
    output = Path(__file__).resolve().parents[1]/"web"/"data.js"
    output.write_text("const cases = " + json.dumps(cases, allow_nan=False, ensure_ascii=False) + ";",
                      encoding="utf-8")
