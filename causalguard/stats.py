"""Two-arm, fixed-horizon statistics on independent randomization units."""
import numpy as np
import pandas as pd
from scipy.stats import chisquare, t


def contrast(y, arm, alpha=.05):
    groups = [y[arm == a] for a in (0, 1)]
    delta = float(groups[1].mean() - groups[0].mean())
    parts = np.array([g.var(ddof=1) / len(g) for g in groups])
    variance = float(parts.sum())
    radius = 0.
    if variance:
        df = variance**2 / sum(v**2 / (len(g)-1) for v, g in zip(parts, groups))
        radius = float(t.ppf(1-alpha/2, df) * np.sqrt(variance))
    return dict(effect=delta, ci=[delta-radius, delta+radius], variance=variance)


def health(arm, probability, design):
    counts = np.bincount(arm, minlength=2)
    expected = len(arm) * np.array([1-probability, probability])
    if min(expected) < 5:
        raise ValueError("SRM chi-square requires expected counts >= 5 per arm")
    stat, p = chisquare(counts, expected)
    balance = []
    for name, series in design.items():
        a, b = [series[arm == j] for j in (0, 1)]
        if min(len(a), len(b)) < 2:
            balance.append(dict(feature=name, smd=None, flagged=None))
            continue
        diff = float(b.mean() - a.mean())
        scale = np.sqrt((a.var() + b.var()) / 2)
        smd = float(diff / scale) if scale else (None if diff else 0.)
        balance.append(dict(feature=name, smd=smd, flagged=smd is None or abs(smd) >= .1))
    return dict(counts=counts.tolist(), expected=expected.tolist(), chi2=float(stat),
                p_value=float(p), srm=bool(p < .001), balance=balance)


def cuped(y, arm, x):
    # Remove between-arm covariance before fitting a common slope.
    xc, yc = x.copy(), y.copy()
    for a in (0, 1):
        mask = arm == a
        xc[mask] -= x[mask].mean()
        yc[mask] -= y[mask].mean()
    denom = np.sum(xc**2)
    raw = contrast(y, arm)
    adjusted = raw.copy()
    theta, method = 0., "raw: no within-arm baseline variation"
    counts = np.bincount(arm, minlength=2)
    if denom > 0:
        # The within-arm-centered covariate is orthogonal to both arm indicators.
        leverage = 1/counts[arm] + xc**2 / denom
        if np.max(leverage) < 1 - 1e-12:
            theta = float(np.sum(xc*yc) / denom)
            gap = x[arm == 1].mean() - x[arm == 0].mean()
            weights = (2*arm-1)/counts[arm] - gap*xc/denom
            variance = float(np.sum(weights**2 * (yc-theta*xc)**2 / (1-leverage)))
            effect = float(raw["effect"] - theta*gap)
            radius = float(t.ppf(.975, len(y)-3) * np.sqrt(variance))
            adjusted = dict(effect=effect, variance=variance, ci=[effect-radius, effect+radius])
            method = "OLS HC2"
        else:
            method = "raw: unit leverage"
    adjusted_y = y - theta*(x-x.mean())
    arm_variances = {key: [float(values[arm == a].var(ddof=1)) for a in (0, 1)]
                     for key, values in [("raw", y), ("adjusted", adjusted_y)]}
    ratio = adjusted["variance"]/raw["variance"] if raw["variance"] else None
    return dict(raw=raw, adjusted=adjusted, theta=theta, method=method, arm_variances=arm_variances, sample_ratio=ratio,
                estimated_saving=None if ratio is None else 1-ratio)


def reversal(y, arm, strata):
    levels = []
    for value in pd.unique(strata):
        mask = strata == value
        control, treated = [y[mask & (arm == j)] for j in (0, 1)]
        counts = [len(control), len(treated)]
        effect = float(treated.mean()-control.mean()) if min(counts) else None
        levels.append(dict(level=str(value), n=counts, effect=effect))
    crude = float(y[arm == 1].mean()-y[arm == 0].mean())
    overlap = all(row["effect"] is not None for row in levels)
    standardized = sum(sum(r["n"])*r["effect"] for r in levels)/len(y) if overlap else None
    flag = (len(levels) > 1 and all(crude*r["effect"] < 0 for r in levels)) if overlap else None
    return dict(crude=crude, standardized=standardized, strict_reversal=flag, levels=levels)
