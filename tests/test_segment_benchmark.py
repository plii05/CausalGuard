import json
from pathlib import Path
import unittest

import numpy as np
import pandas as pd

from examples import segment_benchmark as bench


class SegmentBenchmark(unittest.TestCase):
    def test_held_out_rule_union(self):
        features = pd.DataFrame(dict(a=[-2., 0., 1., 2.], b=[1, 0, 1, 0]))
        leaves = [dict(direction='negative', conditions=[
            dict(column='a', op='>', value=0), dict(column='b', op='<=', value=0)]),
            dict(direction='negative', conditions=[dict(column='a', op='<=', value=-1)]),
            dict(direction='positive', conditions=[dict(column='a', op='<=', value=0)])]
        mask = bench.negative_leaves(features, leaves, np.array([3, 1, 0]))
        self.assertEqual(mask.tolist(), [True, False, True])
        self.assertEqual(bench.measure(mask, np.array([True, True, False])),
                         dict(any_negative=True, recall=.5, spill=1.))
        self.assertIsNone(bench.measure(mask, np.zeros(3, dtype=bool))['recall'])

    def test_silent_runs_and_null(self):
        truth = np.array([True, False])
        rows = [bench.measure(mask, truth) for mask in [truth, np.zeros_like(truth)]]
        self.assertEqual(bench.summarize(rows)['recall'], .5)
        for result in bench.experiment('null', 7).values():
            self.assertIsNone(result['recall'])

    def test_controls_are_paired(self):
        x, arm, y, effect, _ = bench.sample('reference', 0)
        xn, an, yn, en, _ = bench.sample('noise', 0)
        self.assertEqual(len(xn.columns), len(x.columns)+20)
        pd.testing.assert_frame_equal(x, xn[x.columns])
        for a, b in [(arm, an), (y, yn), (effect, en)]:
            np.testing.assert_array_equal(a, b)
        first = bench.experiment('reference', 0)
        self.assertEqual(first, bench.experiment('reference', 0))
        self.assertEqual(first['tier'], bench.experiment('noise', 0)['tier'])

    def test_published_events(self):
        data = json.loads((Path(__file__).parents[1]/'web'/'segment-benchmark.json').read_text())
        self.assertEqual((data['seed'], data['split_seed'], data['model']),
                         (bench.SEED, bench.SPLIT, bench.MODEL))
        self.assertEqual(set(data['cases']), set(bench.CASES))
        for case, methods in data['cases'].items():
            self.assertEqual(set(methods), set(bench.METHODS))
            for row in methods.values():
                event = row['any_negative']
                self.assertEqual(event, bench.rate(event['hits'], data['trials']))
                self.assertEqual(row['recall'] is None, case == 'null')
                for v in (row['recall'], row['spill']):
                    if v is not None:
                        self.assertTrue(0 <= v <= event['rate']+1e-12)
