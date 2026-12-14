"""Learn a compact partition, then estimate leaf effects on untouched units."""
import numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeRegressor

from .stats import contrast, linearize


def _surface(x, target, mask, seed):
    model = RandomForestRegressor(n_estimators=60, min_samples_leaf=max(10, mask.sum()//30),
                                  random_state=seed)
    model.fit(x[mask], target[mask])
    return model.predict(x)


def _discovery_effects(x, arm, y, learner, probability, seed):
    control, treated = arm == 0, arm == 1
    mu0 = _surface(x, y, control, seed)
    mu1 = _surface(x, y, treated, seed)
    if learner == "t":
        return mu1 - mu0
    tau0 = _surface(x, mu1-y, control, seed)
    tau1 = _surface(x, y-mu0, treated, seed)
    return probability*tau0 + (1-probability)*tau1


def discover(design, arm, y, seed, learner="t", probability=.5, denominator=None, alpha=.05):
    train, check = train_test_split(np.arange(len(y)), test_size=.5, stratify=arm,
                                    random_state=seed)
    if min(np.bincount(arm[train], minlength=2)) < 20:
        return dict(status="insufficient discovery data", segments=[], learner=learner)
    x = design.to_numpy(dtype=float)
    def scores(rows):
        d = None if denominator is None else denominator[rows]
        return linearize(y[rows], arm[rows], d)

    try:
        target = scores(train)
    except ValueError:
        return dict(status="zero discovery denominator", segments=[], learner=learner)
    effects = _discovery_effects(x[train], arm[train], target, learner, probability, seed)
    tree = DecisionTreeRegressor(max_depth=2, min_samples_leaf=max(20, len(train)//10),
                                 random_state=seed, min_impurity_decrease=0.)
    tree.fit(x[train], effects)
    leaves = tree.apply(x[check])
    nodes = tree.tree_
    segments = []

    def visit(node, rule):
        left, right = nodes.children_left[node], nodes.children_right[node]
        if left != right:
            feature = design.columns[nodes.feature[node]]
            cut = nodes.threshold[node]
            visit(left, rule + [f"{feature} <= {cut:.8g}"])
            visit(right, rule + [f"{feature} > {cut:.8g}"])
            return
        rows = check[leaves == node]
        n = np.bincount(arm[rows], minlength=2)
        result = dict(rule=rule or ["all"], n=n.tolist(), direction="insufficient data")
        if min(n) >= 10:
            try:
                target = scores(rows)
            except ValueError:
                result["direction"] = "zero denominator"
                segments.append(result)
                return
            estimate = contrast(target, arm[rows], alpha=alpha/tree.get_n_leaves())
            lo, hi = estimate["ci"]
            result.update(estimate, direction="uncertain" if estimate["variance"] == 0 else
                          "positive" if lo > 0 else
                          "negative" if hi < 0 else "uncertain")
        segments.append(result)

    visit(0, [])
    return dict(status="estimated", learner=learner, discovery_n=len(train), validation_n=len(check),
                segments=segments)
