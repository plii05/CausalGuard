"""Rebuild the aggregate Cookie Cats report from the pinned public CSV."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

from causalguard.inference import holm, schedule
from causalguard.planning import plan
from causalguard.stats import contrast, health

REPO = "https://github.com/ryanschaub/Mobile-Games-A-B-Testing-with-Cookie-Cats"
REVISION = "ad75e91cd0d5a6e6ca2197e4d8f2ed65a2994e54"
SHA256 = "5ab54d761fbddcd50de7b88e4eaf7837cba4569474f50c043a4d17ee342c46bd"
GROUPS = ("gate_30", "gate_40")
METRICS = ("retention_7", "retention_1")


def validate(frame):
    columns = {"userid", "version", "sum_gamerounds", *METRICS}
    if set(frame.columns) != columns or frame.isna().any().any():
        raise ValueError("Expected five complete Cookie Cats columns")
    if frame.userid.duplicated().any() or set(frame.version) != set(GROUPS):
        raise ValueError("Expected unique players and both gate groups")
    if any(not frame[key].isin([False, True]).all() for key in METRICS):
        raise ValueError("Invalid retention flags")
    if not pd.api.types.is_integer_dtype(frame.sum_gamerounds) or (frame.sum_gamerounds < 0).any():
        raise ValueError("Expected nonnegative integer rounds")


def analyze(frame):
    validate(frame)
    arm = (frame.version == GROUPS[1]).to_numpy(dtype=int)
    audit = health(arm, .5, pd.DataFrame(index=frame.index))
    result = dict(players=len(frame), groups=GROUPS, assumed_allocation=.5, health=audit,
                  srm_threshold=.001, status="investigate_srm" if audit["srm"] else "analyzed")
    if audit["srm"]:
        return result
    testing = schedule(len(frame), None, len(METRICS))
    retention = {}
    for key in METRICS:
        y = frame[key].to_numpy(dtype=float)
        counts = [int(y[arm == a].sum()) for a in (0, 1)]
        rates = [hits/n for hits, n in zip(counts, audit["counts"])]
        retention[key] = dict(returned=counts, rates=rates,
                              **contrast(y, arm, alpha=testing["interval_alpha"]))
    adjusted = holm([m["p_value"] for m in retention.values()])
    for row, p in zip(retention.values(), adjusted):
        row["holm_p"] = p

    rounds = frame.sum_gamerounds.to_numpy(dtype=float)
    cap = float(np.quantile(rounds, .99))
    focus = retention["retention_7"]
    result.update(zero_rounds=int((rounds == 0).sum()), capped_players=int((rounds > cap).sum()),
                  testing=testing, retention=retention, p99=cap, maximum=int(rounds.max()),
                  decision="keep_gate_30" if focus["ci"][1] < 0 else "review")
    result["rounds"] = {}
    for name, values in (("all", rounds), ("p99", np.minimum(rounds, cap))):
        means = [float(values[arm == a].mean()) for a in (0, 1)]
        result["rounds"][name] = dict(means=means, **contrast(values, arm))
    # At the control rate, approximate a new single-endpoint experiment.
    p = focus["rates"][0]
    result["replication"] = plan({"raw": [p*(1-p)]*2}, .5, .005, .8, None)
    return result


def build(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Unexpected CSV bytes. Use the pinned cookie_cats.csv with LF endings.")
    report = analyze(pd.read_csv(path))
    report["source"] = dict(url=f"{REPO}/blob/{REVISION}/cookie_cats.csv", sha256=SHA256,
                            definitions=f"{REPO}/blob/{REVISION}/notebook.py")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output and args.output.resolve() == args.csv.resolve():
        parser.error("Output would overwrite the input CSV")
    payload = json.dumps(build(args.csv), indent=2, allow_nan=False) + "\n"
    if args.output:
        args.output.write_text(payload, encoding="utf-8")
    else:
        print(payload, end="")
