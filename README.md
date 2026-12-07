# CausalGuard

**[在线体验 · Live demo](https://causalguard-experiment-lab.bushyolive1024.chatgpt.site)**　[![Python and Node.js tests on main](https://github.com/plii05/CausalGuard/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/plii05/CausalGuard/actions/workflows/tests.yml)

A Python library for auditing two-arm randomized experiments. Check whether traffic arrived as planned, measure the precision gained from pre-experiment data, and find customer segments whose response is hidden by the average.

**案例 · 一项留存实验是否值得全量上线？** 默认样例包含 24,000 名模拟用户。普通用户占总体的 80%，策略对其留存概率的设定效应为 +3.5 个百分点；高价值用户占 20%，设定效应为 −14 个百分点。总体真实效应恰好为零。运行下面的命令可以复现从分流检查到独立样本验证的完整分析。

## Browser workspace and reproducible CLI

Open the standalone `web/offline.html` in a browser, or run `python -m http.server 8000 --directory web` and open `http://localhost:8000`. Choose **Upload CSV → Load example data → Run diagnostics** to explore the seeded case. All uploaded rows are processed on the device.

The browser workspace supports ratio-of-sums metrics with delta-method inference, P99 capping for per-user means, uptake and Wald complier estimates, cohort trends, multiplicity-adjusted guardrails, and holdout-validated T/X-learner segments. Export significant segment rules with ANSI SQL predicates and matching holdout IDs. Directional warnings support follow-up experiments.

Download `experiment.yaml` from the completed report. Replay it with Node.js:

```bash
node web/exp-review.cjs run web/example.csv --config experiment.yaml
```

The browser and Node CLI share their statistical implementation. The Python library below provides a separate API for two-arm mean outcomes with random-forest T/X-learners. Browser learners use shallow regression trees. To rebuild the standalone HTML and CLI and run their regression checks:

```bash
python scripts/build-local.py
node tests/review.cjs
```

## Run the case study

From the extracted repository, with Python 3.10 or later:

```bash
python -m pip install .
causalguard demo --output report.json
python -m unittest discover -s tests -v
```

| Question | Default simulation, seed 42 |
|---|---|
| Did the 50/50 split hold? | 11,970 control and 12,030 treatment; SRM p = 0.699. |
| What happened on average? | Raw retention difference −0.80 percentage points, 95% interval [−2.07, +0.47]. |
| Did historical activity help? | CUPED difference −0.87 points, interval [−1.92, +0.18]. Estimated effect variance fell by 31.1%. |
| Who lost retention? | The T-learner partition identified premium users. Their held-out difference was −18.66 points, simultaneous interval [−23.43, −13.88]. |
| Was this Simpson’s paradox? | No strict reversal. Premium and standard users had effects of opposite signs. |

To plan for a two-percentage-point absolute effect at 80% power and generate a portable report:

```bash
causalguard demo --mde .02 --power .8 --daily-users 1000 --html report.html --output report.json
```

Using the observed arm variances and 50/50 planned allocation yields 19,623 users for the raw contrast and 13,522 for CUPED. At 1,000 new users per day these correspond to 20 and 14 recruitment days. Add the outcome follow-up window separately. For a different discovery model, pass `--learner x` or use `diagnose(..., learner="x")`.

[中文技术栈、功能与架构设计](docs/design.zh-CN.md) · [Example JSON](examples/retention-report.json) · [Offline report](examples/retention-report.html)

## Audit a CSV

Each row must represent one independent randomized unit. Include all assigned units and apply the experiment's prespecified outcome window. A zero outcome is meaningful only when tracking establishes it. Supply the planned allocation, even for an intentionally uneven split.

```bash
causalguard audit experiment.csv --unit user_id --treatment treatment \
  --outcome retained --baseline prior_active --strata tier \
  --expected-treatment 0.5 --output report.json
```

| Example column | Meaning |
|---|---|
| user_id | Unique user identifier |
| treatment | 0 for control, 1 for treatment |
| retained | Numeric per-user outcome, here 0 or 1 |
| prior_active | Numeric measurement taken before randomization |
| tier | Pre-assignment segment used for the reversal check and CATE model |

Pass additional pre-treatment columns with `--features tenure_days country`. String features receive indicator columns. Use strings for nominal codes. Use a low-cardinality categorical column for `--strata`. Missing values, duplicate units, nonfinite metrics and direct outcome/assignment reuse as features raise input errors. Feature timing and assignment completeness require upstream verification.

```python
from causalguard import diagnose
from causalguard.demo import simulate

report = diagnose(simulate(), unit="user_id", treatment="treatment",
                  outcome="retained", baseline="prior_active", strata="tier")
if report["status"] == "analyzed":
    print(report["cuped"]["adjusted"]["ci"])
    for segment in report["cate"]["segments"]:
        print(segment["rule"], segment["direction"], segment.get("ci"))
```

## How to read the report

- **Health.** Pearson chi-square tests the observed counts against the planned split. Expected counts must reach five per arm. An SRM p-value below 0.001 suppresses CUPED and CATE results. Investigate assignment, exposure logging and filters. Absolute standardized mean difference of at least 0.1 flags a baseline covariate for review. Each categorical level gets its own check. The balance threshold is descriptive.
- **CUPED.** The common slope is the cross-product of within-arm-centered baseline and outcome divided by the baseline sum of squares within arms. Subtract the slope times the grand-mean-centered baseline from each outcome. The raw treatment contrast uses Welch inference. The adjusted treatment coefficient uses a heteroskedasticity-robust HC2 variance and a t interval with N−3 degrees of freedom. The sample-size ratio is adjusted contrast variance divided by raw contrast variance. A constant baseline gives zero adjustment. A zero raw variance leaves the ratio undefined. Unit leverage also triggers a raw-estimator fallback because HC2 is undefined there. Sample planning uses separate arm variances at the target allocation.
- **CATE discovery.** A stratified 50/50 split isolates discovery from validation. Two random forests fit separate response surfaces on discovery units. The T-learner subtracts the two response surfaces. The optional X-learner fits two further forests to imputed treatment effects and combines their predictions with the known assignment probability. A depth-two tree approximates the resulting predictions to yield readable rules. Reported leaf effects come from treatment and control means on untouched validation units. Bonferroni-adjusted Welch intervals target 95% family-wise coverage across the discovered leaves. At least 20 discovery observations per arm and 10 validation observations per arm per reported contrast are required. Positive and negative describe the direction of the supplied metric. Small or imprecise leaves remain unresolved. Do not repeatedly tune rules against the validation sample.
- **Simpson check.** For a supplied categorical stratifier, the report compares the crude contrast, within-level contrasts and their pooled-population-weighted average. A strict reversal requires every level to have the opposite sign from the crude contrast. Missing arm overlap produces a null result. This descriptive sign check can reflect sampling noise. The regression test includes a constructed reversal from −32 points crude to +10 points within each level.
- **Scope.** Fixed-horizon, independent-unit, two-arm randomized designs with a common planned treatment probability. Treatment effects are on the original outcome scale. Repeated events should be aggregated to the randomization unit. Clustered assignments, sequential monitoring, time-varying allocation, observational confounding and ratio-of-sums metrics require different inference.

## Simulation validation

Run `python examples/calibrate.py` after installation. Across 1,000 independent simulations of 4,000 users with zero population effect, CUPED reduced empirical estimator variance by 27.7%. Coverage of nominal 95% intervals was 94.3% raw and 94.9% adjusted. These are Monte Carlo results for this generator. [Calibration output](examples/calibration.json)

## Method references

- Deng et al. (2013), [Improving the Sensitivity of Online Controlled Experiments by Utilizing Pre-Experiment Data](https://doi.org/10.1145/2433396.2433413).
- Künzel et al. (2019), [Metalearners for estimating heterogeneous treatment effects using machine learning](https://doi.org/10.1073/pnas.1804597116).
- Fabijan et al. (2019), [Diagnosing Sample Ratio Mismatch in Online Controlled Experiments](https://doi.org/10.1145/3292500.3330722).

## License

Apache License 2.0. See [LICENSE](LICENSE).
