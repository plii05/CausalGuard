"""Portable T/X learners. Keep this deterministic algorithm in sync with web/discovery.js."""
from collections import Counter

import numpy as np

from .stats import contrast, linearize

MODEL = "bagged-cart-v1"


def _draws(seed, limits):
    """Same unsigned 32-bit generator and bounded indices as the browser."""
    state = int(seed)
    for bound in limits:
        state = (1664525*state + 1013904223) & 0xffffffff
        yield (state*bound) >> 32


def _split(arm, seed):
    train, hold = [], []
    for a in (0, 1):
        ids = np.flatnonzero(arm == a).tolist()
        for i, j in zip(range(len(ids)-1, 0, -1), _draws(seed+a, range(len(ids), 1, -1))):
            ids[i], ids[j] = ids[j], ids[i]
        cut = len(ids)//2
        train.extend(ids[:cut])
        hold.extend(ids[cut:])
    return np.asarray(train), np.asarray(hold)


def _candidates(frame, train, strata):
    """Build split predicates exclusively from discovery values."""
    predicates, columns = [], []
    for name in sorted(frame.columns):
        values = frame[name].to_numpy()
        try:
            numeric = values[train].astype(float)
        except ValueError:
            numeric = None
        if name != strata and numeric is not None and np.isfinite(numeric).all():
            numbers = values.astype(float)
            if not np.isfinite(numbers).all():
                raise ValueError(f"Non-finite feature: {name}")
            ordered = np.sort(numeric)
            cuts = sorted({float(ordered[int((len(train)-1)*q)]) for q in (.1, .25, .5, .75, .9)})
            for cut in cuts:
                if cut < ordered[-1]:
                    predicates.append((name, "<=", int(cut) if cut.is_integer() else cut))
                    columns.append(numbers <= cut)
        else:
            labels = values.astype(str)
            for value, count in sorted(Counter(labels[train].tolist()).most_common(8)):
                if 10 <= count < len(train):
                    predicates.append((name, "=", value))
                    columns.append(labels == value)
    return predicates, np.asarray(columns, dtype=bool).reshape(len(columns), len(frame))


def _tree(x, y, ids, depth, minimum):
    """Rows of x are cached split masks. Resolve equal gains in candidate order."""
    values = y[ids]
    mean = float(values.mean())
    if not depth or len(ids) < 2*minimum:
        return mean
    gain, best = 0., None
    for j, mask in enumerate(x):
        left = mask[ids]
        n = int(left.sum())
        if n < minimum or len(ids)-n < minimum:
            continue
        score = (values[left].sum()-n*mean)**2*len(ids)/(n*(len(ids)-n))
        if score > gain+1e-12*max(1., gain):
            gain, best = score, j
    if best is None:
        return mean
    left = x[best, ids]
    return (best, _tree(x, y, ids[left], depth-1, minimum),
            _tree(x, y, ids[~left], depth-1, minimum))


def _surface(x, target, mask, seed):
    ids = np.flatnonzero(mask)
    size = min(2000, len(ids))
    result = np.zeros(len(target))
    draws = np.fromiter(_draws(seed, [len(ids)]*(60*size)), dtype=int).reshape(60, size)

    def accumulate(node, rows):
        if isinstance(node, float):
            result[rows] += node
            return
        col, left, right = node
        test = x[col, rows]
        accumulate(left, rows[test])
        accumulate(right, rows[~test])

    for sample in draws:
        tree = _tree(x, target, ids[sample], 3, max(10, size//30))
        accumulate(tree, np.arange(len(target)))
    return result/60


def _discovery_effects(x, arm, y, learner, probability, seed):
    control, treated = arm == 0, arm == 1
    mu0 = _surface(x, y, control, seed)
    mu1 = _surface(x, y, treated, seed+1)
    if learner == "t":
        return mu1 - mu0
    tau0 = _surface(x, mu1-y, control, seed+2)
    tau1 = _surface(x, y-mu0, treated, seed+3)
    return probability*tau0 + (1-probability)*tau1


def discover(design, arm, y, seed, learner="t", probability=.5, denominator=None,
             alpha=.05, strata=None, winsor=False):
    out = dict(model=MODEL, seed=seed, learner=learner, features=sorted(design.columns), segments=[])
    if not len(design.columns):
        return dict(out, status="off")
    if min(np.bincount(arm, minlength=2)) < 80:
        return dict(out, status="small")
    train, hold = _split(arm, seed)
    out.update(discovery_n=len(train), validation_n=len(hold))
    predicates, masks = _candidates(design, train, strata)
    if winsor:
        cap = float(np.quantile(y[train], .99))
        out["p99_discovery_cutoff"] = cap
        y = np.minimum(y, cap)

    def scores(rows):
        d = None if denominator is None else denominator[rows]
        return linearize(y[rows], arm[rows], d)

    try:
        target = scores(train)
    except ValueError:
        return dict(out, status="zero discovery denominator")
    if not predicates:
        return dict(out, status="no_split")
    x = masks[:, train]
    effects = _discovery_effects(x, arm[train], target, learner, probability, seed)
    tree = _tree(x, effects, np.arange(len(train)), 2, max(30, (len(train)+19)//20))
    if isinstance(tree, float):
        return dict(out, status="no_split")
    leaves = []

    def visit(node, rows, conditions):
        if isinstance(node, float):
            leaves.append((rows, conditions))
            return
        j, left, right = node
        name, op, value = predicates[j]
        for branch, operator, test in [(left, op, masks[j]), (right, "<>" if op == "=" else ">", ~masks[j])]:
            visit(branch, rows & test, conditions+[dict(column=name, op=operator, value=value)])

    visit(tree, np.ones(len(y), dtype=bool), [])
    if any(mask.sum() < (len(y)+19)//20 for mask, _ in leaves):
        return dict(out, status="no_split")
    for mask, conditions in leaves:
        rows = hold[mask[hold]]
        n = np.bincount(arm[rows], minlength=2)
        rule = [f"{c['column']}{c['op']}{c['value']}" for c in conditions]
        result = dict(rule=rule, conditions=conditions, share=float(mask.mean()),
                      n=n.tolist(), direction="insufficient data")
        out["segments"].append(result)
        if min(n) < 20:
            continue
        try:
            target = scores(rows)
        except ValueError:
            result["direction"] = "zero denominator"
            continue
        estimate = contrast(target, arm[rows], alpha=alpha/len(leaves))
        lo, hi = estimate["ci"]
        result.update(estimate, direction="uncertain" if estimate["variance"] == 0 else
                      "positive" if lo > 0 else "negative" if hi < 0 else "uncertain")
    return dict(out, status="estimated")
