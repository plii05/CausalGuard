# Changelog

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
