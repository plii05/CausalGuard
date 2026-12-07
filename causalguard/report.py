"""Offline, aggregate-only HTML rendering for audit results."""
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


def render_html(report):
    meta, health = report["metadata"], report["health"]
    n0, n1 = health["counts"]
    status = {"analyzed": "已完成分析", "investigate_srm": "请核查分流，已暂停效应估计",
              "insufficient_arm_data": "组内样本不足"}[report["status"]]
    blocks = [f"<header><b>CausalGuard · 实验诊断</b><h1>{_cell(meta['outcome'])}</h1>"
              f"<p>{status}　·　{n0+n1:,} 个随机化单元　·　种子 {_cell(meta['seed'])}</p></header>"]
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
