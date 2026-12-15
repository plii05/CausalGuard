# Changelog

## Fixes on main

- The web workspace, offline page and Node replay now check standardized differences for the baseline, strata and selected pre-experiment features. An imbalance triggers review even when every stratum shows the same direction of effect.
- Python reports, the wheel and the bundled examples now use the same package version.

## 0.7.0 — 2026-12-14

- Compare four segment strategies on eight paired scenarios with 400 trials each. Show alert rates, Wilson intervals, recall and spill on the bilingual dashboard.
- Add three executable notebooks, a SQLite check of Cookie Cats and a synthetic seven-day conversion funnel.
- Exercise CSV upload, metric changes, report downloads and mobile comparisons in Chromium. Run notebooks from clean kernels in CI.
- Add bilingual product screenshots and mark generated bundles and reports for GitHub Linguist.

### Reliability dashboard

- Add paired operating-characteristic simulations, repeated-look error checks, two segment sample sizes, Wilson intervals and a bilingual web comparison.
- Generate the Cookie Cats JSON download from the displayed aggregate report.

### Cookie Cats case study

- Add a reproducible public-data analysis, bilingual interactive retention comparison, allocation caveat, round-count sensitivity and replication plan.

## 0.6.0 — 2026-12-14

- Align T/X learners, bootstrap sampling, tree rules and Welch holdout intervals across Python, web and offline replay. Historical segment results may change.
- Persist the seed and model in YAML and add direct cross-runtime regression tests.

## Web update — 2026-12-14

- Add three-look click-through replay, secondary outcomes, corrected intervals, Holm p-values and influence diagnostics in the browser, offline workspace and Node runner.
- Check all three looks against Python reference values.

## 0.5.0 — 2026-12-14

- Add preplanned cumulative looks, simultaneous metric intervals and Holm-adjusted p-values to Python and the CLI.
- Support ratio-of-sums outcomes, including independent holdout validation and stratified comparisons.
- Report adjustment shifts and exact raw leave-one-out ranges in JSON, Markdown and HTML.
- Add a reproducible three-look click-through example.

## 0.4.0 — 2026-12-14

- Support lower-is-better outcomes and include the recommendation in Python JSON reports.
- Pause broad rollout for validated segment harm and flag imbalances or missing overlap for review.
- Suppress stratified estimates on SRM and handle missing values in Markdown exports.

## 0.3.2 — 2026-12-07

- Browser workspace summary now displays an explicit recommendation label and reason that matches the Python `recommend()` rules.
- Visible across the three demo scenarios.

## 0.3.1 — 2026-12-07

- Added explicit decision recommendation labels (`Investigate`, `Need more data`, `Ship`, `Ship with caution`, `Do not ship`) via a new `recommend()` helper.
- Decision brief now opens with the recommendation and reason.
- HTML report header displays the recommendation.
- README updated to describe the recommendation rules.

## 0.3.0 — 2026-12-07

- Added `render_brief()` and CLI `--brief` option for a concise Markdown decision summary.
- Expanded README with clearer Limitations, decision outputs, and workflow guidance.
- Minor browser workspace guidance improvements.
- Version bump and documentation polish.

## 0.2.0

- Initial public release with CUPED, T/X-learner CATE discovery, SRM checks, Simpson reversal test, sample planning, browser workspace, and CLI.
