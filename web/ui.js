const $=id=>document.getElementById(id);
const count=n=>n.toLocaleString('zh-CN');
const pp=n=>(n*100).toFixed(2);
const titles=()=>[L("整体留存接近持平，高价值用户下降","Overall retention is flat, but premium users decline"),L("实际分流偏离计划，暂停效应估计","Observed allocation differs from the plan"),L("各人群留存均上升，汇总后方向反转","Retention rises in each segment but falls overall")];
const details=()=>[L("原始留存差的 95% 区间跨过零。打开人群验证，可查看独立样本中的下降幅度。","The 95% interval for the raw retention difference crosses zero. See segment validation for the decline in the holdout sample."),L("实验组日志存在模拟缺失。先核对分流与曝光记录，再解释处理效应。","Some treatment records were removed in this simulation. Check assignment and exposure logs before interpreting effects."),L("构造案例中，实验组包含更多低基线用户。使用相同人群权重后，均差重新转正。","The treatment arm contains more low-baseline users. Applying common segment weights changes the difference back to positive.")];
let idx=0,tab=0,learner='t',mde=2,daily=1000;
const metric=(label,val,unit,note)=>'<div class="metric"><span>'+label+'</span><strong>'+val+'<small>'+unit+'</small></strong><em>'+note+'</em></div>';
const block=(title,subtitle,body)=>'<section class="card"><div class="cardhead"><div><h3>'+title+'</h3><p class="sub">'+subtitle+'</p></div></div>'+body+'</section>';
const table=(heads,rows)=>'<div class="scroll"><table><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const translated=x=>({"高基线":L("高基线","High baseline"),"低基线":L("低基线","Low baseline"),premium:L("高价值用户","Premium users"),standard:L("普通用户","Standard users"),prior_active:L("实验前活跃","Prior activity"),'tier=premium':L("高价值用户","Premium users"),'tier=standard':L("普通用户","Standard users")}[x]||x);
const rule=s=>s.rule.map(x=>{let [f,op]=x.split(' ');if(f==='tier=premium'||f==='tier=standard')return (f==='tier=premium')===(op==='>')?L("高价值用户","Premium users"):L("普通用户","Standard users");if(f==='prior_active')return op==='>'?L("基线活跃","Active at baseline"):L("基线不活跃","Inactive at baseline");return (isEnglish()?x.replace("高基线","High baseline").replace("低基线","Low baseline"):x).replace("<=","≤")}).join(' · ');
function forest(r){
 const items=[[L("原始均差","Raw difference"),r.cuped.raw],[L("CUPED 均差","CUPED difference"),r.cuped.adjusted]];
 const limit=Math.max(1,Math.ceil(Math.max(...items.flatMap(([,v])=>v.ci.map(t=>Math.abs(t)*100)))));
 const pos=t=>50+t*5000/limit;
 return '<div class="scroll"><div class="chart">'+items.map(([k,v])=>'<div class="plotrow"><b>'+k+'</b><div class="axis"><span class="interval" style="left:'+pos(v.ci[0])+'%;width:'+(pos(v.ci[1])-pos(v.ci[0]))+'%"></span><i class="dot" style="left:'+pos(v.effect)+'%"></i></div><span class="num">'+pp(v.effect)+' ['+pp(v.ci[0])+', '+pp(v.ci[1])+']</span></div>').join('')+'<div class="plotrow"><span></span><div class="ticks"><span>−'+limit+'</span><span>0</span><span>+'+limit+'</span></div></div></div></div>';
}
function recommendLabel(r){
 if(r.status==='investigate_srm') return [L('建议核查','Investigate'), L('分流异常，效应估计已暂停。','Sample ratio mismatch; effect estimates suppressed.')];
 if(r.status==='insufficient_arm_data') return [L('需要更多数据','Need more data'), L('组内样本不足。','Insufficient observations in one or both arms.')];
 if(!r.cuped) return [L('需要更多数据','Need more data'), L('无法估计效应。','No effect estimate available.')];
 if(r.simpson?.strict_reversal===null) return [L('建议核查','Investigate'),L('部分分层缺少对照组或实验组。','Some strata lack an arm. Check overlap before interpreting effects.')];
 if(r.simpson?.strict_reversal) return [L('建议核查','Investigate'),L('汇总结果与各层方向相反，请先核查人群构成。','Pooled and within-stratum effects disagree. Check population composition.')];
 if(r.health?.balance?.some(row=>row.flagged)) return [L('建议核查','Investigate'),L('请先核查实验前特征失衡的原因。','Check flagged baseline imbalances before deciding on rollout.')];
 const adj=r.cuped.adjusted, down=r.metadata?.direction==='down';
 const [lo,hi]=down?[-adj.ci[1],-adj.ci[0]]:adj.ci;
 if(hi<=lo||adj.variance===0) return [L('需要更多数据','Need more data'),L('未观察到变异，请核查指标并补充数据。','No measurable variation. Verify the metric and collect more data.')];
 if(hi<0) return [L('不建议上线','Do not ship'),L('CUPED 95% 区间整体指向恶化。','The entire CUPED 95% interval indicates deterioration.')];
 if(r.cate?.segments?.some(s=>s.direction===(down?'positive':'negative'))) return [L('暂缓全量上线','Hold rollout'),L('独立验证集显示部分人群受损，建议先针对该人群复验。','A holdout segment shows harm. Replicate the finding before broad rollout.')];
 if(lo<=0) return [L('需要更多数据','Need more data'),L('CUPED 95% 区间包含零。','The CUPED 95% interval includes zero.')];
 return [L('建议上线','Ship'),L('CUPED 95% 区间整体指向改善，未发现明确受损人群。','The CUPED 95% interval indicates improvement with no flagged segment harm.')];
}
function effects(r){
 if(!r.cuped)return block(L("效应估计已暂停","Effect estimation paused"),L("SRM 检验发现异常。本场景仅展示描述性统计。","The allocation check flagged a mismatch. Only descriptive statistics are available."),L("<button id=\"tohealth\">查看实验健康</button>","<button id=\"tohealth\">View experiment health</button>"));
 let html=block(L("平均处理效应","Average treatment effect"),L("实验组减对照组 · 点为均差，线段为 95% 区间 · 单位为百分点","Treatment minus control, in percentage points. Dots show estimates and lines show 95% intervals."),forest(r));
 const s=r.simpson;
 html+=block(L("分层结果","Results by segment"),s.strict_reversal?L("严格反转：每层与汇总效应方向相反。","Every segment has the opposite sign from the pooled estimate."):L("不同人群的响应方向相反，未构成严格反转。","Segments respond in opposite directions. There is no strict reversal."),table([L("人群","Segment"),L("对照 / 实验","Control / treatment"),L("观察均差","Observed difference")],s.levels.map(v=>[translated(v.level),v.n.map(count).join(' / '),pp(v.effect)+L(" 个百分点"," pp")]).concat([[L("共同权重标准化","Standardized difference"),L("全部分层","All segments"),pp(s.standardized)+L(" 个百分点"," pp")]])));
 html+=L("<section class=\"card\"><div class=\"cardhead\"><div><h3>人群验证</h3><p class=\"sub\">发现集 ","<section class=\"card\"><div class=\"cardhead\"><div><h3>Segment validation</h3><p class=\"sub\">Discovery sample ")+count(r.cate.discovery_n)+L(" 人 · 独立验证集 "," users · Holdout ")+count(r.cate.validation_n)+L(" 人</p></div><select id=\"learner\" aria-label=\"人群效应模型\"><option value=\"t\">T-Learner</option><option value=\"x\">X-Learner</option></select></div>"," users</p></div><select id=\"learner\" aria-label=\"Segment effect model\"><option value=\"t\">T-Learner</option><option value=\"x\">X-Learner</option></select></div>")+table([L("模型发现的规则","Discovered rule"),L("验证人数","Holdout users"),L("均差（百分点）","Difference (pp)"),L("校正后区间","Adjusted interval"),L("方向","Direction")],r.cate.segments.map(s=>[rule(s),count(s.n[0]+s.n[1]),pp(s.effect),s.ci.map(pp).join(L(" 至 "," to ")),({positive:L("上升","Increase"),negative:L("下降","Decrease"),uncertain:L("未确定","Uncertain")})[s.direction]]))+'</section>';return html;
}
function health(r){
 return block(L("分流检验","Allocation check"),L("卡方检验 · 计划按 1∶1 分流 · 异常阈值 p < 0.001","Chi-square test · Planned 1:1 split · Flag if p < 0.001"),table([L("分组","Arm"),L("计划人数","Expected units"),L("观测人数","Observed units"),L("偏差","Difference")],r.health.counts.map((n,i)=>[i?L("实验组","Treatment"):L("对照组","Control"),count(r.health.expected[i]),count(n),count(n-r.health.expected[i])])))+
 block(L("协变量平衡","Covariate balance"),L("绝对标准化均差 ≥ 0.10 时，建议核查分组构成。","Review arm composition when the absolute standardized difference reaches 0.10."),table([L("实验前特征","Baseline feature"),L("标准化均差","Standardized difference"),L("结果","Result")],r.health.balance.map(x=>[translated(x.feature),x.smd===null?'—':x.smd.toFixed(4),x.flagged?L("需要核查","Review"):L("阈值内","Within threshold")])));
}
function planning(r){
 if(!r.cuped)return block(L("样本规划已暂停","Sample planning paused"),L("当前实验的分流存在异常，无法可靠估算后续实验所需样本。","The allocation mismatch prevents reliable sample planning from this experiment."),'');
 return block(L("后续实验需要招募多少人？","How many users should the next experiment recruit?"),L("双侧 α = 0.05，目标功效 80%，计划等比分流。修改参数后自动更新。","Two-sided α = 0.05, 80% power and equal allocation. Estimates update as you edit."),L("<div class=\"controls\"><label>最小可检测差异（百分点）<input id=\"mde\" type=\"number\" min=\"0.01\" max=\"100\" step=\"any\" value=\"","<div class=\"controls\"><label>Minimum detectable difference (pp)<input id=\"mde\" type=\"number\" min=\"0.01\" max=\"100\" step=\"any\" value=\"")+mde+L("\"></label><label>每日新增用户数<input id=\"daily\" type=\"number\" min=\"1\" step=\"1\" value=\"","\"></label><label>New users per day<input id=\"daily\" type=\"number\" min=\"1\" step=\"1\" value=\"")+daily+L("\"></label></div><div id=\"estimate\" aria-live=\"polite\"></div><p class=\"minor note\">招募结束后，仍需等待留存指标的观察窗口结束。</p>","\"></label></div><div id=\"estimate\" aria-live=\"polite\"></div><p class=\"minor note\">Allow time for retention follow-up after recruitment ends.</p>"));
}
function estimate(r){
 const m=$('mde').valueAsNumber,d=$('daily').valueAsNumber;
 if(!(m>=.01&&m<=100&&Number.isSafeInteger(d)&&d>=1)){$('estimate').textContent=L("请输入 0.01–100 个百分点的差异和正整数日流量。","Enter a difference from 0.01 to 100 pp and a positive whole number of daily users.");return}
 mde=m;daily=d;
 const rows=Object.entries(r.cuped.arm_variances).map(([k,v])=>{const n=Math.ceil(2*(v[0]+v[1])*((1.959963984540054+.8416212335729143)/(m/100))**2);return [k==='raw'?L("原始均差","Raw difference"):'CUPED',count(n),count(Math.ceil(n/d))+L(" 天"," days")]});
 $('estimate').innerHTML=table([L("分析方法","Method"),L("所需总样本","Total units needed"),L("预计招募周期","Recruitment time")],rows);
}
function draw(){
 const r=cases[idx][learner],h=r.health,total=h.counts[0]+h.counts[1];
 $('status').textContent=[L("分流正常 · 发现人群差异","Allocation check passed · Segment differences"),L("分流异常 · 需要排查","Allocation mismatch · Review required"),L("构成失衡 · 描述性案例","Population imbalance · Descriptive example")][idx];$('headline').textContent=titles()[idx];$('desc').textContent=details()[idx];
 const [lab, reason]=recommendLabel(r);
 $('rec').textContent=L('推荐：','Recommendation: ')+lab+' — '+reason;
 $('fill').style.width=h.counts[0]/total*100+'%';$('a').textContent=L("对照 ","Control ")+(100*h.counts[0]/total).toFixed(1)+'%';$('b').textContent=L("实验 ","Treatment ")+(100*h.counts[1]/total).toFixed(1)+'%';
 $('metrics').innerHTML=metric(L("随机化单元","Randomized units"),count(total),L("人","users"),L("对照与实验组合计","Both arms combined"))+metric(L("SRM 检验","SRM test"),h.p_value<.001?L("＜0.001","<0.001"):h.p_value.toFixed(3),'',L("分流检验 p 值","Allocation test p-value"))+metric(L("CUPED 方差缩减","CUPED variance reduction"),r.cuped?(100*r.cuped.estimated_saving).toFixed(1):'—',r.cuped?'%':'',r.cuped?L("相对原始效应估计","Relative to the raw estimate"):L("因分流异常暂停估计","Paused due to allocation mismatch"));
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.tab)===tab));
 $('panel').innerHTML=[effects,health,planning][tab](r);
 const context=[
 L("24,000 个独立用户，约 20% 为高价值用户。生成器将普通用户留存效应设为 +3.5 个百分点，高价值用户设为 −14 个百分点。加权总体真实效应为零。","24,000 independent users, about 20% premium. Simulated retention effects are +3.5 pp for standard users and −14 pp for premium users. The population-weighted true effect is zero."),
 L("沿用留存模拟，删除实验组中用户编号能被 4 整除的记录。对照组完整保留，计划分流仍为 50%。这里模拟的是日志缺失。","Treatment records with user IDs divisible by four were removed from the retention simulation. All control records remain. Planned allocation is still 50%."),
 L("2,000 名用户分为高、低基线两层。两层内的留存差均为 +10 个百分点，但实验组 80% 来自低基线层，对照组只有 20%。这是人为构造的构成失衡案例。","Among 2,000 users, both baseline strata have a +10 pp retention difference. Low-baseline users make up 80% of treatment and only 20% of control.")
 ];
 $('panel').insertAdjacentHTML('beforeend',block(L("数据与方法","Data and methods"),L("当前场景的生成条件和判读依据。","Simulation assumptions and interpretation."),
 '<p>'+context[idx]+L("</p><details><summary>查看当前分析方法</summary><p>","</p><details><summary>View method details</summary><p>")+[
 L("整体均差区间使用 Welch 方法。CUPED 根据实验前基线拟合共同斜率，并使用 HC2 稳健标准误。人群规则在发现集拟合，只在独立验证集估计效应；各叶节点区间经过 Bonferroni 校正。","Raw intervals use the Welch method. CUPED fits a common baseline slope with HC2 robust errors. Segment rules are learned on discovery data and evaluated on a separate holdout with Bonferroni-adjusted intervals."),
 L("SRM 将实际人数与预期分流比较。标准化均差使用两组方差的平均值进行缩放，绝对值达到 0.10 提示检查。分流正常仍可能存在协变量失衡。","SRM compares observed and expected counts. Standardized differences use the average arm variance, with a review threshold of 0.10 in absolute value. Covariates can be imbalanced even when allocation looks normal."),
 L("以双侧 5% 显著性水平和 80% 功效作正态近似。样本需求取决于目标差异的平方、各组方差及计划分流。招募周期还取决于每天进入实验的用户数。","Planning uses a normal approximation with two-sided 5% significance and 80% power. Required sample size depends on the squared target difference, arm variances and planned split. Recruitment time also depends on daily traffic.")
 ][tab]+'</p></details>'));
 if($('learner')){$('learner').value=learner;$('learner').onchange=e=>{learner=e.target.value;draw()}}
 if($('tohealth'))$('tohealth').onclick=()=>{tab=1;draw()};
 if($('mde')){estimate(r);$('mde').oninput=$('daily').oninput=()=>estimate(r)}
}
$('scene').onchange=e=>{idx=e.target.selectedIndex;tab=idx===1?1:0;draw()};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=Number(b.dataset.tab);draw()});draw();

window.addEventListener("cg-language",draw);
