# CausalGuard

**[Live demo](https://causalguard-experiment-lab.bushyolive1024.chatgpt.site)** · [![Tests](https://github.com/plii05/CausalGuard/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/plii05/CausalGuard/actions/workflows/tests.yml)

A Python library and browser workspace for auditing two-arm randomized experiments. Check whether traffic arrived as planned, measure precision gains from pre-experiment covariates (CUPED), discover heterogeneous treatment effects, and produce a portable decision brief with an explicit recommendation.

**Case study.** The default simulation has 24,000 users. Standard users (80%) have a +3.5 pp retention effect; premium users (20%) have −14 pp. The overall true effect is exactly zero. The tools surface the hidden harm.

## Quick start

```bash
python -m pip install .
causalguard demo --brief brief.md --html report.html --output report.json
```

Open `web/offline.html` or run `python -m http.server 8000 --directory web` for the interactive workspace. All processing stays on the device.

## Decision outputs

| Output | How to produce | Purpose |
|--------|----------------|---------|
| JSON report | `--output report.json` | Full machine-readable audit |
| HTML report | `--html report.html` | Shareable offline summary with recommendation in the header |
| Markdown brief | `--brief brief.md` | Concise decision note that opens with a clear recommendation label |

The Python JSON report stores the same label and reason as the HTML and Markdown outputs under `recommendation`. The three built-in browser scenarios use these rules too.

| First matching condition | Recommendation |
|---|---|
| Sample ratio mismatch | Investigate |
| Too few observations | Need more data |
| Missing stratum overlap, strict reversal or flagged baseline imbalance | Investigate |
| Zero-width interval | Need more data |
| Entire adjusted interval indicates harm | Do not ship |
| A Bonferroni-adjusted holdout interval indicates harm, even if the average looks good | Hold rollout |
| Adjusted interval includes zero | Need more data |
| Adjusted interval indicates improvement and no earlier condition applies | Ship |

**Metric direction.** Use `--direction down` on `causalguard audit` or `direction="down"` in `diagnose` for latency, refund rates or costs. The default is `up`. Effects and segment signs always describe treatment minus control. For example, a negative difference in refund rate is beneficial.

The seeded retention example returns **Hold rollout**. [View the decision brief](examples/retention-brief.md). A favorable label does not rule out harm in untested segments. For minimum business improvements and guardrail checks, use the CSV workspace below.

## Browser workspace

The workspace supports ratio-of-sums metrics, P99 capping, uptake/Wald estimates, cohort trends, and holdout-validated T/X-learner segments. Export segment rules as ANSI SQL. Download `experiment.yaml` and replay with:

```bash
node web/exp-review.cjs run web/example.csv --config experiment.yaml
```

## Limitations

CausalGuard is designed for **fixed-horizon, independent-unit, two-arm randomized designs** with a common planned treatment probability.

It does **not** currently support:
- Clustered or sequential designs
- Time-varying allocation or observational confounding
- Ratio-of-sums metrics in the Python API (available in the browser workspace)
- Automatic multiple-testing corrections beyond Bonferroni on discovered leaves
- Early-stopping bounds

Always verify that baseline features were measured before assignment and that all randomized units are included. An SRM flag suppresses effect estimates by design.

## How to read results

- **Recommendation.** Transparent rules based on status, CUPED interval, and holdout segments.
- **Health.** Chi-square SRM test (flag if p < 0.001). Absolute SMD ≥ 0.1 suggests reviewing a covariate.
- **CUPED.** Common-slope adjustment with HC2 robust variance. Reports variance reduction.
- **CATE.** Discovery/validation split. T- or X-learner + depth-2 tree rules. Effects estimated only on untouched holdout with Bonferroni intervals.
- **Simpson check.** Descriptive comparison of crude vs within-stratum and standardized effects.

## Audit a CSV

```bash
causalguard audit experiment.csv \
  --unit user_id --treatment treatment --outcome retained \
  --baseline prior_active --strata tier \
  --expected-treatment 0.5 \
  --brief brief.md --html report.html --output report.json
```

Python API:

```python
from causalguard import diagnose, render_brief
from causalguard.demo import simulate

report = diagnose(simulate(), unit="user_id", treatment="treatment",
                  outcome="retained", baseline="prior_active", strata="tier")
print(render_brief(report))
```

## Simulation validation

`python examples/calibrate.py` runs 1,000 simulations. CUPED reduced variance by ~27.7% with near-nominal coverage in this generator.

## Method references

- Deng et al. (2013), CUPED
- Künzel et al. (2019), Metalearners
- Fabijan et al. (2019), SRM diagnosis

## License

Apache License 2.0. See [LICENSE](LICENSE).

---

*Previous detailed statistical descriptions remain available in the repository history and `docs/`.*
