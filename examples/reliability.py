"""Monte Carlo stress checks for CausalGuard's inference and segment engines."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from math import sqrt
from pathlib import Path

import numpy as np
import pandas as pd

from causalguard.inference import holm, schedule
from causalguard.segments import discover
from causalguard.stats import cuped

LOOKS = [1000, 2000, 4000]
N = LOOKS[-1]
SHIFT = .04
SEED = 20261214


def rate(hits, trials):
    """95% Wilson interval for a Monte Carlo event frequency."""
    hits = int(hits)
    p, z = hits/trials, 1.95996398454
    center = p + z*z/(2*trials)
    radius = z*sqrt(p*(1-p)/trials + z*z/(4*trials*trials))
    scale = 1 + z*z/trials
    return dict(hits=hits, trials=trials, rate=p,
                mc95=[max(0., (center-radius)/scale), min(1., (center+radius)/scale)])


def experiment(seed):
    rng = np.random.default_rng([SEED, 0, seed])
    arm = rng.integers(0, 2, N)
    x = rng.integers(0, 2, N).astype(float)
    p = .22 + .56*x
    u = rng.random(N)
    y = (u < p).astype(float)
    other = (rng.random(N) < p).astype(float)
    out = {}
    for effect, label in [(0., 'null'), (SHIFT, 'lift')]:
        target = y if not effect else (u < p+effect*arm).astype(float)
        estimates = cuped(target, arm, x)
        for method in ('raw', 'adjusted'):
            result = estimates[method]
            lo, hi = result['ci']
            key = label+'_'+method
            out[key+'_reject'] = lo > 0 or hi < 0
            out[key+'_cover'] = lo <= effect <= hi
            out[key+'_estimate'] = result['effect']
    # Same null trials, two outcomes and three cumulative looks.
    naive = bonferroni = holm_looks = False
    for n in LOOKS:
        design = schedule(n, LOOKS, 2)
        estimates = [cuped(v[:n], arm[:n], x[:n], design['interval_alpha'])['adjusted']
                     for v in (y, other)]
        ps = [e['p_value'] for e in estimates]
        naive |= min(ps) < .05
        bonferroni |= any(e['ci'][0] > 0 or e['ci'][1] < 0 for e in estimates)
        holm_looks |= min(holm(ps))*len(LOOKS) < .05
    out.update(naive=naive, bonferroni=bonferroni, holm_looks=holm_looks)
    return out


def segment_trial(seed, n=N):
    rng = np.random.default_rng([SEED, 1, seed] if n == N else [SEED, 2, seed])
    arm = rng.integers(0, 2, n)
    x = rng.integers(0, 2, n)
    premium = rng.random(n) < .2
    features = pd.DataFrame(dict(prior_active=x, tier=np.where(premium, 'premium', 'standard')))
    p = .22 + .56*x
    u = rng.random(n)
    out = {}
    for learner in ('t', 'x'):
        for label, change in [('null', 0.), ('mixed', np.where(premium, -.14, .035))]:
            y = (u < p+arm*change).astype(float)
            model = discover(features, arm, y, 42, learner, strata='tier')
            leaves = model['segments']
            if label == 'null':
                out[learner+'_false_alarm'] = any(s['direction'] in ('positive', 'negative') for s in leaves)
                continue
            # Evaluate the union of flagged rules on all four population cells.
            cells = pd.DataFrame(dict(prior_active=[0, 1, 0, 1],
                                      tier=['premium', 'premium', 'standard', 'standard']))
            flagged = np.zeros(4, dtype=bool)
            for leaf in leaves:
                if leaf['direction'] != 'negative':
                    continue
                match = np.ones(4, dtype=bool)
                for c in leaf['conditions']:
                    v = cells[c['column']].to_numpy()
                    op, value = c['op'], c['value']
                    if op == '=':
                        match &= v == value
                    elif op == '<>':
                        match &= v != value
                    elif op == '<=':
                        match &= v <= value
                    else:
                        match &= v > value
                flagged |= match
            out[learner+'_detected'] = flagged[:2].any()
            out[learner+'_exact'] = flagged[:2].all() and not flagged[2:].any()
            out[learner+'_spill'] = flagged[2:].any()
    return out


def large_trial(seed):
    return segment_trial(seed, n=24000)


def summarize(rows):
    return {key: rate(sum(row[key] for row in rows), len(rows))
            for key in rows[0] if not key.endswith('_estimate')}


def run(repeats=2000, segments=200, workers=1):
    if repeats < 2 or segments < 1 or workers < 1:
        raise ValueError('Need at least two overall trials, one segment trial and one worker')
    with ProcessPoolExecutor(max_workers=workers) as pool:
        rows = list(pool.map(experiment, range(repeats), chunksize=10))
        leaves = list(pool.map(segment_trial, range(segments), chunksize=2))
        large = list(pool.map(large_trial, range(segments), chunksize=2))
    variances = {k: float(np.var([r['null_'+k+'_estimate'] for r in rows], ddof=1))
                 for k in ('raw', 'adjusted')}
    return dict(seed=SEED, users=N, lift=SHIFT, looks=LOOKS, metrics=2,
                overall=summarize(rows), segments=summarize(leaves),
                large_users=24000, large_segments=summarize(large),
                null_variance_reduction=1-variances['adjusted']/variances['raw'])


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--workers', type=int, default=1)
    cli.add_argument('--output', type=Path)
    args = cli.parse_args()
    payload = json.dumps(run(workers=args.workers), indent=2, allow_nan=False)+'\n'
    if args.output:
        args.output.write_text(payload, encoding='utf-8')
    else:
        print(payload, end='')
