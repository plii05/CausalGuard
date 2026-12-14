import json
import os
from pathlib import Path
import unittest

import pandas as pd

from examples.sql_review import cookie_cats, funnel, retention


class SqlReview(unittest.TestCase):
    def test_funnel_order_deduplication_and_followup(self):
        result = funnel()
        self.assertEqual(result.assigned.tolist(), [3, 3])
        self.assertEqual(result.viewed.tolist(), [2, 2])
        self.assertEqual(result.clicked.tolist(), [1, 2])
        self.assertEqual(result.purchased.tolist(), [1, 1])
        self.assertEqual(result.purchase_per_assigned.tolist(), [1/3, 1/3])
        self.assertEqual(result.purchase_per_clicker.tolist(), [1, .5])
        self.assertEqual(funnel(604901).assigned.tolist(), [3, 4])
        self.assertTrue(funnel(604899).empty)

    def test_unconditional_retention(self):
        frame = pd.DataFrame(dict(userid=[1, 2, 3], version=['gate_30', 'gate_40', 'gate_40'],
                                  retention_1=[True, False, False], retention_7=[False, True, False],
                                  sum_gamerounds=[1, 3, 0]))
        result = retention(frame)
        self.assertEqual(result.d1.tolist(), [1, 0])
        self.assertEqual(result.d7.tolist(), [0, .5])
        self.assertEqual(result.zero_rounds.tolist(), [0, 1])
        self.assertAlmostEqual(result.allocation.sum(), 1.)
        with self.assertRaises(ValueError):
            retention(frame.assign(userid=1))

    @unittest.skipUnless(os.environ.get('COOKIE_CATS_CSV'), 'Set COOKIE_CATS_CSV for full SQL replay')
    def test_real_csv(self):
        r = cookie_cats(Path(os.environ['COOKIE_CATS_CSV']))
        report = json.loads((Path(__file__).parents[1]/'web'/'cookie-cats.json').read_text())
        self.assertEqual(r.version.tolist(), report['groups'])
        self.assertEqual(r.assigned.tolist(), report['health']['counts'])
        self.assertEqual(r.zero_rounds.sum(), report['zero_rounds'])
        for day in (1, 7):
            metric = report['retention'][f'retention_{day}']
            self.assertEqual(r[f'returned_d{day}'].tolist(), metric['returned'])
            self.assertEqual(r[f'd{day}'].tolist(), metric['rates'])
