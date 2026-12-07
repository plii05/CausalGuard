"""Seeded randomized retention experiment with known counterfactual probabilities."""
import numpy as np
import pandas as pd


def simulate(n=24000, seed=42):
    rng = np.random.default_rng(seed)
    history = rng.integers(0, 2, n)
    premium = rng.random(n) < .2
    arm = rng.integers(0, 2, n)
    probability = .22 + .56*history + arm*np.where(premium, -.14, .035)
    return pd.DataFrame(dict(user_id=np.arange(n), treatment=arm, prior_active=history,
                             tier=np.where(premium, "premium", "standard"),
                             retained=(rng.random(n) < probability).astype(int)))
