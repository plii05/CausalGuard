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
| Missing stratum overlap, strict reversal flagged baseline imbalance or a single unit supplying all of an arm’s denominator | Investigate |
| Zero-width interval | Need more data |
| Entire adjusted interval indicates harm | Do not ship |
| A Bonferroni-adjusted holdout interval indicates harm, even if the average looks good | Hold rollout |
| Interim look with no earlier flag and interval including zero | Continue sampling |
| Interim look with no earlier flag and benefit boundary crossed | Review early stop |
| Final adjusted interval includes zero | Need more data |
| Adjusted interval indicates improvement and no earlier condition applies | Ship |

**Metric direction.** Use `--direction down` on `causalguard audit` or `direction="down"` in `diagnose` for latency, refund rates or costs. The default is `up`. Effects and segment signs always describe treatment minus control. For example, a negative difference in refund rate is beneficial.

The seeded retention example returns **Hold rollout**. [View the decision brief](examples/retention-brief.md). A favorable label does not rule out harm in untested segments. For minimum business improvements and guardrail checks, use the CSV workspace below.

## Browser workspace

[Run the click-through example](https://causalguard-experiment-lab.bushyolive1024.chatgpt.site/import.html?demo=ctr) and switch between 1,000, 2,000 and 4,000 units. Each switch restores the example defaults. Download the current sample and YAML together for replay.

For your own CSV, select a numerator and denominator or a user mean. Enter the full cumulative schedule and choose secondary outcomes. The browser shows corrected intervals, Holm-adjusted p-values, arm totals and single-unit sensitivity. Optional guardrails join the correction family using raw differences. Secondary outcomes use CUPED. Browser segment discovery uses a separate tree implementation and normal-approximation leaf intervals. Segment rules can differ from Python.

The workspace supports ratio-of-sums metrics, P99 capping, uptake/Wald estimates, cohort trends, and holdout-validated T/X-learner segments. Export segment rules as ANSI SQL. Download `experiment.yaml` and replay with:

```bash
node web/exp-review.cjs run web/example.csv --config experiment.yaml
```

## Planned looks and multiple metrics in Python

For a click-through experiment, analyze **total clicks divided by total impressions** in each arm. Include retention and refunds as secondary user-level means.

```bash
causalguard audit web/example.csv --unit user_id --treatment treatment \
  --outcome clicks --denominator impressions --baseline prior_active --strata tier \
  --secondary retained refund --looks 1000 2000 4000 \
  --brief ctr.md --html ctr.html --output ctr.json
```

[Read the example brief](examples/ctr-brief.md) or run `python examples/planned_looks.py` after installation to replay the synthetic file in row order.

| Cumulative units | Adjusted click-through difference | Simultaneous interval | Recommendation |
|---:|---:|---:|---|
| 1,000 | +3.27 pp | +1.36 to +5.19 pp | Review early stop |
| 2,000 | +3.48 pp | +2.13 to +4.82 pp | Review early stop |
| 4,000 | +3.34 pp | +2.41 to +4.27 pp | Ship |

- **Schedule.** Before collecting data, fix the outcomes, estimator, cumulative sample sizes and stopping rules. Run each look on the complete cumulative sample with the same full schedule. The API checks the current row count. It does not persist earlier looks or enforce preregistration. The replay shows all looks for illustration.
- **Multiplicity.** Two-sided CUPED intervals use α = 0.05 / (looks × metrics), including the primary. Three looks and three metrics give 99.44444% intervals. The primary interval determines boundary crossing. The report also gives Holm-adjusted p-values within each look multiplied by the number of looks and capped at one. These can differ from interval decisions. Secondary metrics are descriptive for rollout decisions. Holdout leaves form a separate family corrected across leaves and looks. Raw estimates are sensitivity checks.
- **Ratio inference.** Within each arm we use scores `r + (y - r*d)/mean(d)`, where `r = sum(y)/sum(d)`. These preserve the ratio and capture numerator-denominator covariance. Denominators must be finite and nonnegative with a positive total per arm. Discovery and each holdout leaf recompute scores independently. Inspect sparse denominators before trusting the large-sample approximation.
- **Sensitivity.** The report shows how CUPED shifts the estimate and the range of raw effects obtained by deleting each unit in turn. The range measures single-unit influence. A sign change merits review. Losing an entire denominator triggers investigation.
- **Planning.** Sample targets use the corrected interval α and approximate final-look power. They do not estimate expected enrollment under early stopping.

## Limitations

Use independent randomization units, two arms and a common planned treatment probability. Python supports a fixed horizon or a finite set of planned looks. The browser CSV workspace and Node replay support the same planned schedule. The original three illustrated scenarios use one look. Continuous peeking, adaptive allocation, cluster randomization and observational confounding are outside scope. Inference uses approximate per-look tests. An early crossing calls for review of the prespecified stopping policy.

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
