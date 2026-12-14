"""Approximate recruitment size for a future fixed-horizon experiment."""
from math import ceil, isfinite
from scipy.stats import norm


def validate_plan(mde, power, daily_users):
    if not .5 < power < 1:
        raise ValueError("power must be between .5 and 1")
    if mde is not None and (not isfinite(mde) or mde <= 0):
        raise ValueError("mde must be finite and positive in outcome units")
    if daily_users is not None and (mde is None or daily_users <= 0 or not isfinite(daily_users)):
        raise ValueError("daily_users requires an mde and positive finite traffic")


def plan(variances, probability, mde, power, daily_users, alpha=.05):
    multiplier = ((norm.isf(alpha/2) + norm.ppf(power)) / mde) ** 2
    result = dict(mde=mde, power=power, alpha=alpha, daily_users=daily_users)
    for key, (control, treated) in variances.items():
        scale = control / (1-probability) + treated / probability
        total = ceil(scale * multiplier) if scale > 0 else None
        result[key] = dict(total_units=total, recruitment_days=(
            ceil(total/daily_users) if total and daily_users else None))
    return result
