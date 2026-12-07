import argparse
import json
from pathlib import Path

import pandas as pd

from . import diagnose, render_html
from .demo import simulate


def main():
    parser = argparse.ArgumentParser(description="Audit a randomized two-arm experiment")
    commands = parser.add_subparsers(dest="command", required=True)
    demo = commands.add_parser("demo", help="Run the seeded retention case study")
    audit = commands.add_parser("audit", help="Read an experiment CSV")
    audit.add_argument("csv", type=Path)
    for key in ("unit", "treatment", "outcome", "baseline"):
        audit.add_argument("--"+key, required=True)
    audit.add_argument("--features", nargs="*", default=[])
    audit.add_argument("--strata")
    audit.add_argument("--expected-treatment", type=float, default=.5)
    for sub in (demo, audit):
        sub.add_argument("--learner", choices=["t", "x"], default="t")
        sub.add_argument("--mde", type=float, help="Absolute effect in outcome units")
        sub.add_argument("--power", type=float, default=.8)
        sub.add_argument("--daily-users", type=float, help="Total new units enrolled per day")
        sub.add_argument("--html", type=Path, help="Write an offline HTML report")
        sub.add_argument("--seed", type=int, default=42)
        sub.add_argument("--output", type=Path)
    args = vars(parser.parse_args())
    output = args.pop("output")
    html = args.pop("html")
    try:
        if html and output and html.resolve() == output.resolve():
            raise ValueError("HTML and JSON require distinct output paths")
        if args.pop("command") == "demo":
            frame = simulate(seed=args["seed"])
            args.update(unit="user_id", treatment="treatment", outcome="retained",
                        baseline="prior_active", strata="tier")
        else:
            source = args.pop("csv")
            if any(path and path.resolve() == source.resolve() for path in (html, output)):
                raise ValueError("Output would overwrite input CSV")
            frame = pd.read_csv(source, dtype={args["unit"]: str})
        result = diagnose(frame, **args)
        report = json.dumps(result, indent=2, allow_nan=False)
        if html:
            html.write_text(render_html(result), encoding="utf-8")
        if output:
            output.write_text(report+"\n", encoding="utf-8")
        else:
            print(report)
    except (ValueError, OSError) as exc:
        parser.exit(2, f"causalguard: {exc}\n")


if __name__ == "__main__":
    main()
