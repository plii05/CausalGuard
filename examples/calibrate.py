"""Run with python examples/calibrate.py after installing the package."""
import json
import numpy as np
from causalguard.demo import simulate
from causalguard.stats import cuped


def calibrate(repeats=1000, n=4000):
    # Population mean treatment effect is exactly zero across the two tiers.
    estimates = {"raw": [], "adjusted": []}
    coverage = dict.fromkeys(estimates, 0)
    for seed in range(repeats):
        f = simulate(n=n, seed=seed)
        result = cuped(f.retained.to_numpy(float), f.treatment.to_numpy(),
                       f.prior_active.to_numpy(float))
        for method, values in estimates.items():
            values.append(result[method]["effect"])
            lo, hi = result[method]["ci"]
            coverage[method] += int(lo <= 0 <= hi)
    variances = {k: np.var(v, ddof=1) for k, v in estimates.items()}
    return dict(repeats=repeats, users_per_trial=n, population_effect=0,
                mean_effect={k: np.mean(v) for k, v in estimates.items()},
                coverage={k: v/repeats for k, v in coverage.items()},
                empirical_variance_reduction=1-variances["adjusted"]/variances["raw"])


if __name__ == "__main__":
    print(json.dumps(calibrate(), indent=2))
