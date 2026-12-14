"""Retrospective demonstration only. File order defines simulated arrival order."""
from pathlib import Path

import pandas as pd

from causalguard import diagnose

data = pd.read_csv(Path(__file__).resolve().parents[1]/"web"/"example.csv")
sizes = [1000, 2000, 4000]
for n in sizes:
    report = diagnose(data.iloc[:n], unit="user_id", treatment="treatment",
                      outcome="clicks", denominator="impressions", baseline="prior_active",
                      strata="tier", secondary=["retained", "refund"], looks=sizes)
    print(n, report["recommendation"]["label"], end="  ")
    if "metrics" in report:
        primary = report["metrics"][0]
        print(f"effect {primary['effect']:+.2%}  CI {primary['ci'][0]:+.2%} to "
              f"{primary['ci'][1]:+.2%}  crossed={report['testing']['boundary_crossed']}")
    else:
        print(report["status"])
