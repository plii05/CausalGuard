"""Run the synthetic funnel and optionally verify real Cookie Cats counts in SQLite."""
import argparse
from contextlib import closing
import hashlib
from pathlib import Path
import sqlite3

import pandas as pd

from examples.cookie_cats import SHA256, validate

SQL = Path(__file__).resolve().parents[1] / 'sql'


def query(name):
    return (SQL / f'{name}.sql').read_text(encoding='utf-8')


def funnel(as_of=604900):
    with closing(sqlite3.connect(':memory:')) as conn:
        conn.execute('PRAGMA foreign_keys = ON')
        conn.executescript(query('fixture'))
        return pd.read_sql_query(query('funnel'), conn, params={'as_of': as_of})


def retention(frame):
    validate(frame)
    with closing(sqlite3.connect(':memory:')) as conn:
        frame.to_sql('cookie_cats', conn, index=False)
        return pd.read_sql_query(query('cookie_cats'), conn)


def cookie_cats(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Use the pinned cookie_cats.csv from the case study')
    return retention(pd.read_csv(path))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--csv', type=Path)
    args = parser.parse_args()
    print(funnel().to_string(index=False))
    if args.csv:
        print(cookie_cats(args.csv).to_string(index=False))
