"""Planned looks, simultaneous metric inference and unit influence diagnostics."""
import numpy as np

from .stats import cuped


def schedule(n, looks, metrics):
    sizes = [n] if looks is None else list(looks)
    if (not sizes or any(type(k) is not int or k <= 0 for k in sizes)
            or sizes != sorted(set(sizes)) or n not in sizes):
        raise ValueError("looks must be increasing positive integer sizes including current row count")
    return dict(sizes=sizes, current=sizes.index(n)+1, family_size=metrics,
                alpha=.05, interval_alpha=.05/(len(sizes)*metrics))


def holm(values):
    """Holm adjusted p-values in original order, including untestable slots."""
    order = sorted(range(len(values)), key=lambda i: 1 if values[i] is None else values[i])
    adjusted = [None]*len(values)
    floor = 0.
    for rank, i in enumerate(order):
        if values[i] is not None:
            floor = max(floor, min(1., (len(values)-rank)*values[i]))
            adjusted[i] = floor
    return adjusted


def family(primary, estimate, secondary, arm, baseline, design):
    rows = []
    for name, values in [(primary, None), *secondary.items()]:
        result = estimate if values is None else cuped(
            values, arm, baseline, alpha=design["interval_alpha"])["adjusted"]
        rows.append(dict(metric=name, **result))
    corrected = holm([row["p_value"] for row in rows])
    for row, p in zip(rows, corrected):
        row["holm_looks_p"] = None if p is None else min(1., p*len(design["sizes"]))
        lo, hi = row["ci"]
        row["excludes_zero"] = p is not None and (lo > 0 or hi < 0)
    return rows


def sensitivity(y, arm, denominator, estimates):
    """Exact leave-one-unit-out range for the raw contrast in linear time."""
    d = np.ones_like(y) if denominator is None else denominator
    raw = estimates["raw"]["effect"]
    adjusted = estimates["adjusted"]["effect"]
    bounds = []
    missing = 0
    for a in (0, 1):
        mask = arm == a
        num, den = y[mask], d[mask]
        total, weight = num.sum(), den.sum()
        valid = weight > den
        missing += int((~valid).sum())
        if valid.any():
            deleted = (total-num[valid])/(weight-den[valid])
            effects = raw + (2*a-1)*(deleted-total/weight)
            bounds.extend([float(effects.min()), float(effects.max())])
    limits = [min(bounds), max(bounds)] if bounds else None
    return dict(adjustment_shift=adjusted-raw, adjustment_sign_change=bool(np.sign(adjusted) != np.sign(raw)),
                raw_deletion_range=limits, undefined_deletions=missing,
                deletion_sign_change=None if not limits else any(np.sign(v) != np.sign(raw) for v in limits))
