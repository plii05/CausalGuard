# CausalGuard

**English** · [中文说明与文件导航](README.zh-CN.md) · [Design notes / 设计说明](docs/design.zh-CN.md) · [Changelog](CHANGELOG.md)

**[Live demo](https://plii05.github.io/CausalGuard/)** · [![Tests](https://github.com/plii05/CausalGuard/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/plii05/CausalGuard/actions/workflows/tests.yml)

A Python library and browser workspace for auditing two-arm randomized experiments. Check whether traffic arrived as planned, measure precision gains from pre-experiment covariates (CUPED), discover heterogeneous treatment effects, and produce a portable decision brief with an explicit recommendation.

[![CausalGuard diagnoses a retention drop among premium users in a simulated experiment](docs/images/workspace-en.png)](https://plii05.github.io/CausalGuard/)

**[Cookie Cats · 90,189 players](https://plii05.github.io/CausalGuard/cookie-cats.html)** · [Business analysis and reproduction](docs/cookie-cats.zh-CN.md) · [Aggregate JSON](web/cookie-cats.json)

Moving the first wait from level 30 to 40 reduced observed day 7 retention from 19.02% to 18.20% (−0.82 pp, Bonferroni interval −1.40 to −0.24 pp). Keep level 30 pending an allocation audit. Under an assumed 50/50 split, SRM p = 0.00861. The public file has no pre-assignment covariates, so this case uses unadjusted estimates. Player records are not included.

<details>
<summary>View the Cookie Cats retention comparison</summary>

[![Day 7 retention and the allocation warning for Cookie Cats](docs/images/cookie-cats-en.png)](https://plii05.github.io/CausalGuard/cookie-cats.html)

</details>

**Simulated case.** The default simulation has 24,000 users. Standard users (80%) have a +3.5 pp retention effect; premium users (20%) have −14 pp. The overall true effect is exactly zero. The tools surface the hidden harm.

**[Reliability dashboard](https://plii05.github.io/CausalGuard/reliability.html)** · [Results](web/reliability.json) · [Simulation code](examples/reliability.py)

In 2,000 paired trials of 4,000 users, checking two null outcomes at three planned looks gave at least one false alarm in 20.25% of trials without correction and 3.70% after correction. [See assumptions and limits](#simulation-validation).

### Reproduce the evidence

| Question | Run the analysis | Explore |
|---|---|---|
| Should the first wait move to level 40? | [01 · Cookie Cats](notebooks/01_cookie_cats_analysis.ipynb) | [SQL retention and funnel queries](sql/) |
| How much power does a predictive baseline add? | [02 · CUPED](notebooks/02_cuped_validation.ipynb) | [Reliability dashboard](https://plii05.github.io/CausalGuard/reliability.html) |
| What if just 5% of users are harmed? | [03 · Segment discovery](notebooks/03_heterogeneous_effects.ipynb) | [Compare four methods](https://plii05.github.io/CausalGuard/reliability.html#benchmark) |

The notebooks include Chinese explanations and saved outputs. They work offline with the checked-in aggregates. To replay the player-level analysis, point `COOKIE_CATS_CSV` at the [pinned CSV](docs/cookie-cats.zh-CN.md#7-来源与复现).

## Repository map

| Directory | What to look for |
|---|---|
| [causalguard/](causalguard/) | Python API, statistical methods, segment discovery, CLI and report generation |
| [web/](web/) | Browser workspace, sample CSV, offline HTML and Node.js replay |
| [examples/](examples/) | Reproducible analyses, simulation scripts and example decision briefs |
| [notebooks/](notebooks/) · [sql/](sql/) | Executable analyses, an ordered conversion funnel and an independent check of retention counts |
| [docs/](docs/) | [Design notes](docs/design.zh-CN.md) and [Cookie Cats analysis](docs/cookie-cats.zh-CN.md) in Chinese |
| [tests/](tests/) | Statistical checks, decision rules and Python–JavaScript parity tests |
| [scripts/](scripts/) | Rebuild the simulated cases and offline tools |

## Quick start

```bash
python -m pip install .
causalguard demo --brief brief.md --html report.html --output report.json
```

Open `web/offline.html` or run `python -m http.server 8000 --directory web` for the interactive workspace. All processing stays on the device.

## Analysis workflow

```mermaid
flowchart TD
    A[Randomized user records] --> B{Allocation and input checks}
    B -->|Invalid or SRM| C[Pause and investigate]
    B -->|Eligible| D[Estimate overall effects]
    B -->|Baseline features| E[Train T or X learner on discovery users]
    D --> F[Adjust for outcomes and planned looks]
    E --> G[Validate segment rules on held-out users]
    F --> H[Review benefit and harm]
    G --> H
    H --> I[Decision and aggregate report]
```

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
| Missing stratum overlap, strict reversal, flagged baseline imbalance or a single unit supplying all of an arm’s denominator | Investigate |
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

[Run the click-through example](https://plii05.github.io/CausalGuard/import.html?demo=ctr) and switch between 1,000, 2,000 and 4,000 units. Each switch restores the example defaults. Download the current sample and YAML together for replay.

To reproduce the balance check, declare the same baseline, strata and pre-experiment features in both runtimes. The browser checks the selected features. Python checks all declared covariates, even if discovery uses a subset. Each categorical level is checked separately. Absolute standardized differences of at least 0.1 or unequal constant groups require review, even without a reversal of effects.

For your own CSV, select a numerator and denominator or a user mean. Enter the full cumulative schedule and choose secondary outcomes. The browser shows corrected intervals, Holm-adjusted p-values, arm totals and single-unit sensitivity. Optional guardrails join the correction family using raw differences. Secondary outcomes use CUPED. Python, the browser, offline HTML and Node replay use the same deterministic segment algorithm. See [segment reproducibility](#segment-reproducibility).

The workspace supports ratio-of-sums metrics, P99 capping, uptake/Wald estimates, cohort trends, and holdout-validated T/X-learner segments. Export segment rules as ANSI SQL. Download `experiment.yaml` and replay with:

```bash
node web/exp-review.cjs run web/example.csv --config experiment.yaml
```

## Segment reproducibility

Use the same rows **in the same order**, feature values, planned allocation, learner, look schedule and seed (default 42). In the web workspace choose **Automatic segment discovery**. The exported YAML includes the seed and model identifier. To reproduce the retention sample with the X-learner:

```bash
causalguard audit web/example.csv --unit user_id --treatment treatment \
  --outcome retained --baseline prior_active --strata tier --learner x --seed 42 \
  --segment-features prior_active tier --output audit.json
```

- `bagged-cart-v1` splits each arm with the same seeded shuffle. Half goes to discovery, rounded down. All remaining units go to validation. Training uses quantile cuts and frequent categories learned only from discovery data.
- Each T/X regression averages 60 depth-3 bootstrap trees with up to 2,000 draws per tree. A depth-2 tree extracts rules. A usable partition needs at least 80 observations per arm and 5% population coverage per leaf. Effect estimates require 20 holdout units per arm per leaf. Welch t intervals account for leaves and planned looks.
- Use matching categorical labels and up to eight selected features. Declare extra covariates with `--features`. The optional `--segment-features` selects a subset of baseline, strata and extra covariates. For capped web outcomes, `--segment-p99` reproduces discovery-only capping for segments. It leaves Python's overall metric unchanged.
- Compare Python `cate.segments` and web `discovery.leaves` by structured `conditions`, holdout counts, effects and intervals. The two JSON schemas retain their original field names. Earlier releases used different models. Rebuild historical results before comparing versions.
- With Python and Node installed, run `python -m unittest discover -s tests -p test_segment_parity.py` to compare both engines directly. Regenerate the illustrated scenarios with `python scripts/build-cases.py` after installing the package.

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

### Overall effects

The generator assigns each user independently to treatment with probability 0.5. Baseline activity is binary and equally likely. The untreated probability of retention is 22% for inactive users and 78% for active users. The paired scenarios use the same users and random draws. One has zero effect for everyone and the other adds four percentage points to the treatment probability.

| Single endpoint, 2,000 trials of 4,000 users | Raw | CUPED |
|---|---:|---:|
| False positive rate at zero effect | 4.75% | 4.05% |
| Coverage at zero effect | 95.25% | 95.95% |
| Power at +4 pp | 71.25% | 86.95% |
| Coverage at +4 pp | 94.95% | 95.80% |

Power counts two-sided 95% intervals excluding zero. Coverage counts intervals containing the true effect. The baseline is strongly predictive here. The 33.63% reduction in empirical variance under the null is specific to this design. The [earlier calibration](examples/calibration.json) uses heterogeneous effects averaging to zero, a different data-generating process.

### Repeated looks

For two outcomes conditionally independent given the same baseline, both with zero effect, the same cumulative trial is checked at 1,000, 2,000 and 4,000 users. An error means **any** false rejection. Without correction, 405/2,000 trials had an error. Bonferroni across all six tests and Holm within each look with a three-look correction each yielded 74/2,000. Their first rejection thresholds agree under the complete null.

### Segment discovery

In separate simulations, 20% of users lose 14 pp and 80% gain 3.5 pp. The true harmed tier is observable as a pre-assignment feature. Each learner uses seed 42 and independent holdout validation. A full recovery flags both premium activity groups and neither standard group. Partial detections and trials without splits count against full recovery.

| Trial event, 200 trials per size | 4,000 users | 24,000 users |
|---|---:|---:|
| At least one harmed cell flagged | 145/200 | 200/200 |
| Exact recovery | 44/200 | 200/200 |
| Standard cell falsely flagged as harmed | 1/200 | 0/200 |
| Any significant leaf in matched all-null trials | 13/200 | 6/200 |

T and X learners produced the same aggregate event counts on this simple four-cell design. This is no evidence of equivalence on richer data. At 4,000 users, the all-null leaf false alarm rate was 6.50% (95% Wilson interval 3.84–10.80%). At 24,000 users, 200/200 exact recoveries still have a lower Wilson bound of 98.12%. These simulations measure estimators and discovery directly, independent of SRM and business decisions. They cannot establish causal accuracy for the Cookie Cats records.

### Stress tests for segment discovery

Across eight scenarios, four strategies use the same random assignments and validation users. With 4,000 users, an observable 20% premium tier loses 14 pp and the rest gain 3.5 pp. The fixed tier rule knows the relevant feature in advance. The linear baseline fits separate regressions in each arm and splits on the sign of the predicted effect. Both validate two groups. T and X validate up to four leaves. All methods require 20 validation users per arm in a group and adjust for the number of groups tested.

| Mean fraction of harmed validation users flagged, 400 trials each | Fixed tier | Linear interactions | T | X |
|---|---:|---:|---:|---:|
| Reference | 73.75% | 42.92% | 31.58% | 31.98% |
| 10% treatment allocation | 30.25% | 12.25% | 6.54% | 6.56% |
| 20 irrelevant features | 73.75% | 9.81% | 29.60% | 31.17% |
| Nonlinear effect of prior usage | 1.50% | 1.62% | 4.04% | 4.26% |
| Only 5% harmed | 18.75% | 2.62% | 0.33% | 2.03% |

Silent runs contribute zero. In the reference scenario X raised an alert in 208/400 trials, yet flagged only 31.98% of harmed users on average. Prespecify critical segments and plan their validation sample sizes. Small differences between learners do not establish superiority. [Explore all scenarios, spill and null alerts](https://plii05.github.io/CausalGuard/reliability.html#benchmark) · [Design and limitations](docs/segment-benchmark.zh-CN.md) · [Frozen JSON](web/segment-benchmark.json)

### Reproduce

```bash
python -m examples.reliability --workers 4 --output results.json
python -m examples.segment_benchmark --workers 4 --output segments.json
python -m examples.sql_review
python -m unittest discover -s tests -p test_reliability.py
```

The frozen [JSON report](web/reliability.json) includes hits, denominators and 95% Wilson intervals for Monte Carlo proportions. Worker count only changes scheduling. Independent seed streams separate overall trials and each segment sample size.

## Development checks

Run these commands from the repository root after installing the project. Node.js 22 is used in CI. The browser and notebook dependencies are optional for library users.

```bash
python -m unittest discover -s tests
node tests/review.cjs
python -m pip install nbclient nbformat ipykernel playwright==1.62.0
python -m playwright install --only-shell chromium
python tests/run_notebooks.py
python tests/browser_e2e.py
```

Use `python tests/browser_e2e.py --screenshots` to refresh the README images with a CJK font installed. The browser tests serve the local web directory, upload the sample CSV, check the displayed results and download the JSON reports. Generated files are marked in [.gitattributes](.gitattributes) so the repository language breakdown reflects the maintained sources.

## Method references

- Deng et al. (2013), CUPED
- Künzel et al. (2019), Metalearners
- Fabijan et al. (2019), SRM diagnosis

## License

Apache License 2.0. See [LICENSE](LICENSE).
