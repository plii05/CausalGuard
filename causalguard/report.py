"""Offline, aggregate-only HTML and Markdown rendering for audit results."""
from html import escape


def _cell(value):
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value:.5g}"
    return escape(str(value))


def _table(headers, rows):
    head = "".join(f'<th scope="col">{_cell(h)}</th>' for h in headers)
    body = "".join("<tr>" + "".join(f"<td>{_cell(v)}</td>" for v in row) + "</tr>"
                   for row in rows)
    return f'<div class="scroll"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def recommend(report):
    """Interpret treatment minus control without changing reported estimates."""
    if report["status"] == "investigate_srm":
        return "Investigate", "Check assignment and missing records before estimating effects."
    if not report.get("cuped"):
        return "Need more data", "Insufficient observations for an effect estimate."

    strata = report.get("simpson")
    if strata and strata["strict_reversal"] is None:
        return "Investigate", "Some strata lack an arm. Check overlap before interpreting effects."
    if strata and strata["strict_reversal"]:
        return "Investigate", "Pooled and within-stratum effects disagree. Check population composition."
    if any(row["flagged"] for row in report.get("health", {}).get("balance", [])):
        return "Investigate", "Check flagged baseline imbalances before deciding on rollout."

    adjusted = report["cuped"]["adjusted"]
    lo, hi = adjusted["ci"]
    if hi <= lo or adjusted.get("variance") == 0:
        return "Need more data", "No measurable variation. Verify the metric and collect more data."

    lower_is_better = report.get("metadata", {}).get("direction") == "down"
    if lower_is_better:
        lo, hi = -hi, -lo
    if hi < 0:
        return "Do not ship", "The entire CUPED 95% interval indicates deterioration."
    adverse = "positive" if lower_is_better else "negative"
    if any(s["direction"] == adverse for s in report.get("cate", {}).get("segments", [])):
        return "Hold rollout", "A holdout segment shows harm. Replicate the finding before broad rollout."
    if lo <= 0:
        return "Need more data", "The CUPED 95% interval includes zero."
    return "Ship", "The CUPED 95% interval indicates improvement with no flagged segment harm."


def _recruitment(row):
    if row["total_units"] is None:
        return "not estimable (zero variance)"
    days = row["recruitment_days"]
    timing = "" if days is None else f" ({days} days)"
    return f"~{row['total_units']:,} units{timing}"


def render_html(report):
    meta, health = report["metadata"], report["health"]
    n0, n1 = health["counts"]
    status_text = {"analyzed": "已完成分析", "investigate_srm": "请核查分流，已暂停效应估计",
                   "insufficient_arm_data": "组内样本不足"}[report["status"]]
    label, reason = recommend(report)
    preference = "越低越好" if meta.get("direction") == "down" else "越高越好"
    blocks = [f"<header><b>CausalGuard · 实验诊断</b><h1>{_cell(meta['outcome'])}</h1>"
              f"<p><strong>Recommendation: {escape(label)}</strong> — {escape(reason)}</p>"
              f"<p>{status_text}　·　{preference}　·　{n0+n1:,} 个随机化单元　·　种子 {_cell(meta['seed'])}</p></header>"]
    blocks += ["<section><h2>分流与协变量平衡</h2>",
               _table(["分组", "计划人数", "实际人数"], [
                   ("对照", health["expected"][0], n0), ("实验", health["expected"][1], n1)]),
               f"<p>SRM p 值 {_cell(health['p_value'])}，核查阈值 0.001。</p>",
               _table(["实验前特征", "标准化均差", "核查提示"],
                      [(r["feature"], r["smd"], {True:"核查", False:"阈值内", None:"无法计算"}[r["flagged"]])
                       for r in health["balance"]]), "</section>"]
    if "cuped" in report:
        c = report["cuped"]
        saving = c["estimated_saving"]
        blocks += ["<section><h2>平均处理效应</h2><p>实验组减对照组，数值沿用原指标单位。</p>",
                   _table(["估计方式", "均差", "95% 下界", "95% 上界"],
                          [(label, c[k]["effect"], *c[k]["ci"]) for k, label in
                           [("raw", "原始均差"), ("adjusted", "CUPED")]]),
                   f"<p>调整方法 {_cell(c['method'])} · 方差变动（减少为正） "
                   + ("无法计算" if saving is None else f"{saving:.1%}") + "</p></section>"]
    if "planning" in report:
        p = report["planning"]
        blocks += [f"<section><h2>后续实验招募计划</h2><p>目标绝对效应 {_cell(p['mde'])}，"
                   f"功效 {p['power']:.0%}，双侧 α = 0.05。天数仅计算招募时间。</p>",
                   _table(["估计方式", "所需总样本", "招募天数"], [
                       (label, p[k]["total_units"], p[k]["recruitment_days"])
                       for k, label in [("raw", "原始"), ("adjusted", "调整后")]]), "</section>"]
    if "cate" in report:
        c = report["cate"]
        blocks += [f"<section><h2>{_cell(c['learner'].upper())}-Learner 人群验证</h2>"]
        if c["segments"]:
            blocks += [f"<p>发现集 {c['discovery_n']:,} 人，验证集 {c['validation_n']:,} 人。"
                       "区间对本次发现的全部叶节点作 Bonferroni 校正。</p>",
                       _table(["人群规则","对照 / 实验","均差","区间下界","区间上界","方向"], [
                           (" 且 ".join(s["rule"]), " / ".join(map(str,s["n"])), s.get("effect"),
                            *s.get("ci",[None,None]), {"positive":"上升","negative":"下降",
                            "uncertain":"未确定","insufficient data":"样本不足"}[s["direction"]])
                           for s in c["segments"]])]
        else:
            blocks.append("<p>发现集样本不足。</p>")
        blocks.append("</section>")
    s = report["simpson"]
    if s:
        label = {True:"存在严格反转", False:"未发现严格反转", None:"组间缺少重叠"}[s["strict_reversal"]]
        blocks += [f"<section><h2>分层与辛普森悖论</h2><p>{label}。汇总均差 {_cell(s['crude'])}，"
                   f"使用共同人群权重后的均差 {_cell(s['standardized'])}。</p>",
                   _table(["分层","对照","实验","观察均差"], [
                       (r["level"], *r["n"], r["effect"]) for r in s["levels"]]), "</section>"]
    style = """body{font:16px/1.55 system-ui,sans-serif;background:#f0f5f4;color:#183330;
margin:0}main{max-width:940px;margin:auto;padding:24px}header,section{padding:22px 26px;
margin:16px 0;background:white;border:1px solid #c7d5d0;border-radius:10px}
header{background:#103f3c;color:white}h1{margin:.25em 0;overflow-wrap:anywhere}h2{font-size:1.2rem;margin-top:0}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left;font-variant-numeric:tabular-nums}
td,th{padding:8px;border-bottom:1px solid #dbe5e0}th{color:#315f56}p{margin:.6em 0}
@media print{body{background:white}main{max-width:none;padding:0}section{break-inside:avoid}}"""
    return ('<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>CausalGuard 实验诊断</title><style>'+style+'</style><main>'
            + "".join(blocks) + '</main></html>')


def render_brief(report):
    """Return a concise Markdown decision brief from an analysis report."""
    meta = report["metadata"]
    status = report["status"]
    label, reason = recommend(report)
    lines = [
        f"# CausalGuard Decision Brief",
        f"",
        f"## Recommendation: **{label}**",
        f"",
        f"{reason}",
        f"",
        f"- **Outcome:** `{meta['outcome']}`  ",
        "- **Preferred direction:** " + ("Lower" if meta.get("direction") == "down" else "Higher")
        + " is better. Effects are treatment minus control.  ",
        f"- **Units:** {meta['n']:,}  ",
        f"- **Status:** `{status}`  ",
        f"- **Learner:** {meta['learner'].upper()}-learner  ",
        f"- **Seed:** {meta['seed']}",
        "",
        "## Health",
    ]
    h = report["health"]
    lines.append(f"- SRM p-value: {h['p_value']:.4g} (threshold 0.001)")
    lines.append(f"- Counts: control {h['counts'][0]:,}, treatment {h['counts'][1]:,}")
    flagged = [r for r in h["balance"] if r.get("flagged")]
    if flagged:
        lines.append("- Covariates to review: " + ", ".join(f"{r['feature']} (SMD {_cell(r['smd'])})" for r in flagged))
    else:
        lines.append("- No covariates flagged for balance review.")

    if "cuped" in report:
        c = report["cuped"]
        lines += [
            "",
            "## Average treatment effect",
            f"- Raw: {c['raw']['effect']:.5g}  (95% CI {c['raw']['ci'][0]:.5g} to {c['raw']['ci'][1]:.5g})",
            f"- CUPED: {c['adjusted']['effect']:.5g}  (95% CI {c['adjusted']['ci'][0]:.5g} to {c['adjusted']['ci'][1]:.5g})",
        ]
        if c.get("estimated_saving") is not None:
            lines.append(f"- Variance reduction: {c['estimated_saving']:.1%}")

    if "cate" in report and report["cate"].get("segments"):
        lines += ["", "## Notable segments (holdout-validated)"]
        for s in report["cate"]["segments"]:
            rule = " and ".join(s["rule"])
            direction = s["direction"]
            effect = s.get("effect")
            ci = s.get("ci")
            lines.append(f"- **{rule}**: {direction}, effect {effect:.5g} CI [{ci[0]:.5g}, {ci[1]:.5g}]" if effect is not None else f"- **{rule}**: {direction}")

    if "planning" in report:
        p = report["planning"]
        lines += [
            "",
            "## Sample planning",
            f"- Target MDE: {p['mde']}, power {p['power']:.0%}",
            f"- Raw needs {_recruitment(p['raw'])}",
            f"- CUPED needs {_recruitment(p['adjusted'])}",
        ]

    if report.get("simpson"):
        s = report["simpson"]
        lines += [
            "",
            "## Simpson check",
            f"- Strict reversal: {s['strict_reversal']}",
            f"- Crude effect: {s['crude']:.5g}, standardized: {_cell(s['standardized'])}",
        ]

    lines += [
        "",
        "## Recommended next steps",
        "- If the recommendation is Investigate, check assignment, missing records and baseline composition before interpreting effects.",
        "- Review any segments with clear directional effects on the holdout sample.",
        "- Use the planning numbers only after confirming the current experiment is healthy.",
        "- Do not re-tune segment rules against the validation sample.",
        "",
        f"*Generated by CausalGuard {meta.get('version', '0.3.1')}.*",
    ]
    return "\n".join(line.rstrip() for line in lines) + "\n"
