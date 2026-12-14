import json
from pathlib import Path
import unittest

from examples.reliability import experiment, rate, run

ROOT = Path(__file__).resolve().parents[1]


class Reliability(unittest.TestCase):
    def test_parallel_replay(self):
        self.assertEqual(run(4, 2, 1), run(4, 2, 2))

    def test_trial_invariants(self):
        for seed in range(16):
            row = experiment(seed)
            for method in ('raw', 'adjusted'):
                self.assertNotEqual(row['null_'+method+'_cover'], row['null_'+method+'_reject'])
            self.assertEqual(row['bonferroni'], row['holm_looks'])
            self.assertFalse(row['bonferroni'] and not row['naive'])

    def test_published_counts(self):
        data = json.loads((ROOT/'web'/'reliability.json').read_text())
        self.assertEqual(data['looks'][-1], data['users'])
        for key, trials in [('overall', 2000), ('segments', 200), ('large_segments', 200)]:
            for row in data[key].values():
                self.assertEqual(row, rate(row['hits'], trials))
                self.assertLessEqual(row['mc95'][0], row['rate'])
                self.assertGreaterEqual(row['mc95'][1], row['rate'])
        for group in ('segments', 'large_segments'):
            for method in ('t', 'x'):
                values = data[group]
                self.assertLessEqual(values[method+'_exact']['hits'], values[method+'_detected']['hits'])

    def test_boundary_uncertainty(self):
        self.assertLess(rate(200, 200)['mc95'][0], 1)
        self.assertGreater(rate(0, 200)['mc95'][1], 0)
