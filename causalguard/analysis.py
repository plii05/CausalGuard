"""CausalGuard public API."""
import numpy as np
import pandas as pd
from pandas.api.types import is_numeric_dtype

from .inference import family, schedule, sensitivity
from .report import recommend
from ._version import __version__
from .planning import plan, validate_plan
from .segments import discover
from .stats import cuped, health, linearize, reversal


def diagnose(data, *, unit, treatment, outcome, baseline, features=(), strata=None,
             expected_treatment=.5, seed=42, learner="t", mde=None, power=.8, daily_users=None,
             direction="up", denominator=None, secondary=(), looks=None,
             segment_features=None, segment_p99=False):
    """Audit one row per randomized unit. Treatment is numeric 0/1.
    
    All features, baseline and strata must be measured before assignment.
    Supply the complete cumulative sample at a predeclared look. Secondary
    metrics are unit means. The primary can be a ratio of sums.
    Returns a JSON-compatible dictionary. See README for inference assumptions.
    """
    if direction not in ("up", "down"):
        raise ValueError("direction must be up or down")
    if isinstance(features, str):
        raise ValueError("features must be a sequence of column names")
    if isinstance(secondary, str):
        raise ValueError("secondary must be a sequence of metric names")
    secondary = list(secondary)
    testing = schedule(len(data), looks, 1+len(secondary))
    if any(min(k*expected_treatment, k-k*expected_treatment) < 5 for k in testing["sizes"]):
        raise ValueError("Every planned look needs expected counts >= 5 per arm")
    validate_plan(mde, power, daily_users)
    if not isinstance(seed, int) or not 0 <= seed <= 4294967295:
        raise ValueError("seed must be an unsigned 32-bit integer")
    if learner not in ("t", "x"):
        raise ValueError("learner must be t or x")
    features = list(features)
    covars = list(dict.fromkeys([baseline, *features, *([strata] if strata else [])]))
    if segment_features is None:
        segment_features = covars
    if isinstance(segment_features, str) or not set(segment_features).issubset(covars):
        raise ValueError("segment_features must select pre-assignment covariates")
    segment_features = list(dict.fromkeys(segment_features))
    if segment_p99 and denominator is not None:
        raise ValueError("Segment P99 capping requires a mean outcome")
    cols = [unit, treatment, outcome, *covars, *secondary]
    if denominator is not None:
        cols.append(denominator)
    if len(cols) != len(set(cols)) or not data.columns.is_unique:
        raise ValueError("metric and input roles must be distinct")
    if not set(cols).issubset(data.columns):
        raise ValueError(f"Missing columns: {sorted(set(cols)-set(data.columns))}")
    if data[cols].isna().any().any() or data[unit].duplicated().any():
        raise ValueError("Expected complete rows and unique randomization units")
    if not 0 < expected_treatment < 1 or not data[treatment].isin([0, 1]).all():
        raise ValueError("Expected binary treatment 0/1 and allocation strictly between 0 and 1")
    arm = data[treatment].to_numpy(dtype=int)
    y = data[outcome].to_numpy(dtype=float)
    x = data[baseline].to_numpy(dtype=float)
    d = None if denominator is None else data[denominator].to_numpy(dtype=float)
    if d is not None and (not np.isfinite(d).all() or (d < 0).any()):
        raise ValueError("Expected a finite nonnegative denominator")
    extra = {name: data[name].to_numpy(dtype=float) for name in secondary}
    if any(not np.isfinite(values).all() for values in extra.values()):
        raise ValueError("Expected finite secondary metrics")
    frame = data[covars].copy()
    frame[baseline] = x
    cats = [c for c in covars if not is_numeric_dtype(frame[c]) or c == strata]
    design = pd.get_dummies(frame, columns=cats, prefix_sep="=", dtype=float)
    if not design.columns.is_unique or not np.isfinite(design.to_numpy(dtype=float)).all() or not np.isfinite(y).all():
        raise ValueError("Expected finite metrics and unambiguous feature names")
    audit = health(arm, expected_treatment, design)
    estimable = min(np.bincount(arm, minlength=2)) >= 2
    report = dict(health=audit, status="analyzed", simpson=None, testing=testing)
    report["metadata"] = dict(version=__version__, segment_features=segment_features, segment_p99=segment_p99,
                               denominator=denominator, secondary=secondary,
                              direction=direction, seed=seed, unit=unit, outcome=outcome,
                              treatment=treatment, baseline=baseline, features=features,
                              strata=strata, learner=learner, expected_treatment=expected_treatment,
                              n=len(data), mde=mde, power=power, daily_users=daily_users)
    if estimable and strata and not audit["srm"]:
        report["simpson"] = reversal(y, arm, data[strata].to_numpy(), d)
    if audit["srm"]:
        report["status"] = "investigate_srm"
    elif not estimable:
        report["status"] = "insufficient_arm_data"
    else:
        scores = linearize(y, arm, d)
        estimates = cuped(scores, arm, x, alpha=testing["interval_alpha"])
        name = outcome
        if d is not None:
            name = f"{outcome} / {denominator}"
            report["ratio"] = [dict(numerator=float(y[arm == a].sum()),
                                    denominator=float(d[arm == a].sum()),
                                    value=float(y[arm == a].sum()/d[arm == a].sum()))
                               for a in (0, 1)]
        report["cuped"] = estimates
        report["metrics"] = family(name, estimates["adjusted"], extra, arm, x, testing)
        report["sensitivity"] = sensitivity(y, arm, d, estimates)
        report["cate"] = discover(frame[segment_features], arm, y, seed, learner, expected_treatment,
                                  strata=strata, winsor=segment_p99,
                                  denominator=d, alpha=.05/len(testing["sizes"]))
        if len(testing["sizes"]) > 1:
            crossed = report["metrics"][0]["excludes_zero"]
            testing["boundary_crossed"] = crossed
            testing["stage"] = "final" if len(data) == testing["sizes"][-1] else "interim"
        if mde is not None:
            report["planning"] = plan(report["cuped"]["arm_variances"], expected_treatment,
                                      mde, power, daily_users, alpha=testing["interval_alpha"])
    label, reason = recommend(report)
    report["recommendation"] = dict(label=label, reason=reason)
    return report
