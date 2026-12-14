"""Paired holdout benchmark. Run from the repo root with python -m examples.segment_benchmark."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path

import numpy as np
import pandas as pd

from causalguard.segments import MODEL, _split, discover
from causalguard.stats import contrast
from examples.reliability import rate

SEED = 20261214
SPLIT = 42
METHODS = ('tier', 'linear', 't', 'x')
CASES = {
    'reference': {},
    'imbalanced': {'allocation': .1},
    'noise': {'irrelevant': 20},
    'nonlinear': {'curve': True},
    'rare': {'share': .05},
    'weak': {'loss': .04},
    'small': {'n': 1000},
    'null': {'loss': 0.},
}


def sample(case, trial):
    params = dict(n=4000, allocation=.5, share=.2, loss=.14, irrelevant=0, curve=False)
    params.update(CASES[case])
    # Match the random streams across scenarios where possible.
    rng = np.random.default_rng([SEED, trial])
    n = params['n']
    arm = (rng.random(n) < params['allocation']).astype(int)
    active = rng.integers(0, 2, n)
    premium = rng.random(n) < params['share']
    usage = rng.uniform(-1, 1, n)
    features = pd.DataFrame(dict(active=active, premium=premium.astype(int), usage=usage))
    if params['curve']:
        effect = .06 - .18*usage**2
    else:
        effect = params['loss'] * np.where(premium, -1., params['share']/(1-params['share']))
    y = (rng.random(n) < .35 + .20*active + arm*effect).astype(float)
    for j in range(params['irrelevant']):
        features[f'noise{j:02}'] = rng.integers(0, 2, n)
    return features, arm, y, effect, params['allocation']


def validate_partition(group, y, arm, hold):
    """Check the two prespecified sides with the same per-arm minimum and correction."""
    flagged = np.zeros(len(hold), dtype=bool)
    for side in (group[hold], ~group[hold]):
        ids = hold[side]
        if min(np.bincount(arm[ids], minlength=2)) < 20:
            continue
        estimate = contrast(y[ids], arm[ids], alpha=.05/2)
        if estimate['variance'] > 0 and estimate['ci'][1] < 0:
            flagged |= side
    return flagged


def linear_partition(features, y, arm, train):
    """Separate least squares per arm equals a fully interacted linear probability model."""
    x = np.column_stack([np.ones(len(y)), features])
    def fit(a):
        rows = train[arm[train] == a]
        return np.linalg.lstsq(x[rows], y[rows], rcond=None)[0]
    return x @ (fit(1)-fit(0)) < 0


def negative_leaves(features, leaves, hold):
    # All benchmark features are numeric. Apply the actual validated rules to holdout users.
    flagged = np.zeros(len(hold), dtype=bool)
    for leaf in leaves:
        if leaf['direction'] != 'negative':
            continue
        match = np.ones(len(hold), dtype=bool)
        for rule in leaf['conditions']:
            values = features[rule['column']].to_numpy()[hold]
            compare = {'<=': np.less_equal, '>': np.greater}[rule['op']]
            match &= compare(values, rule['value'])
        flagged |= match
    return flagged


def measure(flagged, harm):
    """Count silent runs too. Recall is undefined when no held-out user is harmed."""
    return dict(any_negative=bool(flagged.any()),
                recall=float(flagged[harm].mean()) if harm.any() else None,
                spill=float(flagged[~harm].mean()) if (~harm).any() else None)


def experiment(case, trial):
    features, arm, y, effect, allocation = sample(case, trial)
    train, hold = _split(arm, SPLIT)
    flags = {}
    for method, group in [('tier', features.premium.to_numpy() == 1),
                          ('linear', linear_partition(features, y, arm, train))]:
        flags[method] = validate_partition(group, y, arm, hold)
    for learner in ('t', 'x'):
        report = discover(features, arm, y, SPLIT, learner, probability=allocation)
        flags[learner] = negative_leaves(features, report['segments'], hold)
    return {key: measure(mask, effect[hold] < 0) for key, mask in flags.items()}


def summarize(rows):
    def mean(key):
        values = [row[key] for row in rows if row[key] is not None]
        return float(np.mean(values)) if values else None
    return dict(any_negative=rate(sum(row['any_negative'] for row in rows), len(rows)),
                recall=mean('recall'), spill=mean('spill'))


def run(trials=400, workers=1):
    if min(trials, workers) < 1:
        raise ValueError('trials and workers must be positive')
    results = {}
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for case in CASES:
            rows = list(pool.map(experiment, [case]*trials, range(trials)))
            results[case] = {key: summarize([r[key] for r in rows]) for key in METHODS}
    return dict(seed=SEED, split_seed=SPLIT, model=MODEL, trials=trials, cases=results)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--trials', type=int, default=400)
    parser.add_argument('--workers', type=int, default=1)
    parser.add_argument('--output', type=Path, default=Path('web/segment-benchmark.json'))
    args = parser.parse_args()
    args.output.write_text(json.dumps(run(args.trials, args.workers), indent=2, allow_nan=False)+'\n')
