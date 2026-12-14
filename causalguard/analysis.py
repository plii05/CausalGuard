"""CausalGuard public API."""
import numpy as np
import pandas as pd
from pandas.api.types import is_numeric_dtype

from .report import recommend
from .planning import plan, validate_plan
from .segments import discover
from .stats import cuped, health, reversal


def diagnose(data, *, unit, treatment, outcome, baseline, features=(), strata=None,
             expected_treatment=.5, seed=42, learner="t", mde=None, power=.8, daily_users=None,
             direction="up"):
    """Audit one row per randomized unit. Treatment is numeric 0/1.
    
    All features, baseline and strata must be measured before assignment.
    Returns a JSON-compatible dictionary. See README for inference assumptions.
    """
    if direction not in ("up", "down"):
        raise ValueError("direction must be up or down")
    if isinstance(features, str):
        raise ValueError("features must be a sequence of column names")
    validate_plan(mde, power, daily_users)
    if learner not in ("t", "x"):
        raise ValueError("learner must be t or x")
    features = list(features)
    covars = list(dict.fromkeys([baseline, *features, *([strata] if strata else [])]))
    cols = [unit, treatment, outcome, *covars]
    if len(cols) != len(set(cols)) or not data.columns.is_unique:
        raise ValueError("unit, treatment, outcome and pre-treatment roles must be distinct")
    if not set(cols).issubset(data.columns):
        raise ValueError(f"Missing columns: {sorted(set(cols)-set(data.columns))}")
    if data[cols].isna().any().any() or data[unit].duplicated().any():
        raise ValueError("Expected complete rows and unique randomization units")
    if not 0 < expected_treatment < 1 or not data[treatment].isin([0, 1]).all():
        raise ValueError("Expected binary treatment 0/1 and allocation strictly between 0 and 1")
    arm = data[treatment].to_numpy(dtype=int)
    y = data[outcome].to_numpy(dtype=float)
    x = data[baseline].to_numpy(dtype=float)
    frame = data[covars].copy()
    frame[baseline] = x
    cats = [c for c in covars if not is_numeric_dtype(frame[c]) or c == strata]
    design = pd.get_dummies(frame, columns=cats, prefix_sep="=", dtype=float)
    if not design.columns.is_unique or not np.isfinite(design.to_numpy(dtype=float)).all() or not np.isfinite(y).all():
        raise ValueError("Expected finite metrics and unambiguous feature names")
    audit = health(arm, expected_treatment, design)
    estimable = min(np.bincount(arm, minlength=2)) >= 2
    report = dict(health=audit, status="analyzed", simpson=None)
    report["metadata"] = dict(version="0.4.0", direction=direction, seed=seed, unit=unit, outcome=outcome,
                              treatment=treatment, baseline=baseline, features=features,
                              strata=strata, learner=learner, expected_treatment=expected_treatment,
                              n=len(data), mde=mde, power=power, daily_users=daily_users)
    if estimable and strata and not audit["srm"]:
        report["simpson"] = reversal(y, arm, data[strata].to_numpy())
    if audit["srm"]:
        report["status"] = "investigate_srm"
    elif not estimable:
        report["status"] = "insufficient_arm_data"
    else:
        report.update(cuped=cuped(y, arm, x), cate=discover(design, arm, y, seed, learner, expected_treatment))
        if mde is not None:
            report["planning"] = plan(report["cuped"]["arm_variances"], expected_treatment,
                                      mde, power, daily_users)
    label, reason = recommend(report)
    report["recommendation"] = dict(label=label, reason=reason)
    return report
