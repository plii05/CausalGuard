'use strict';
const caseRoot=document.getElementById('case');
const num=n=>n.toLocaleString('en-US');
const pct=n=>(100*n).toFixed(2)+'%';
const pp=n=>(100*n).toFixed(2);
const span=(ci,scale=1)=>ci.map(v=>(v*scale).toFixed(2)).join(' … ');
const table=(cols,rows)=>'<div class="scroll"><table><thead><tr>'+
 cols.map(col=>'<th scope="col">'+col+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
let report,day=7,volume=10000;

function updateProjection(){
 const field=document.getElementById('volume'),output=document.getElementById('projection');
 if(!field.validity.valid||!field.value){
  output.textContent=L('请输入 1 至 1 亿之间的整数。','Enter an integer from 1 to 100 million.');
  return;
 }
 volume=field.valueAsNumber;
 const m=report.retention['retention_'+day];
 const delta=v=>num(Math.round(volume*v));
 output.textContent=L('第 '+day+' 天回访人数变化约为 ','Estimated change in day '+day+' returns: ')+
  delta(m.effect)+L(' 人，区间为 ',' players, interval ')+m.ci.map(delta).join(' … ')+L(' 人。','.');
}

function drawOutcome(){
 const m=report.retention['retention_'+day];
 document.querySelectorAll('[data-day]').forEach(btn=>btn.setAttribute('aria-pressed',+btn.dataset.day===day));
 document.getElementById('outcome').innerHTML=
  '<div class="chart">'+m.rates.map((v,i)=>'<div class="line"><span>Gate '+(i?40:30)+'</span>'+
  '<div class="trackbar"><i style="width:'+pct(v*2)+'"></i></div><b>'+pct(v)+'</b></div>').join('')+'</div>'+
  '<p class="minor">'+L('留存率刻度 0–50%，两天共用同一刻度。','Retention scale 0–50% for both days.')+'</p>'+
  '<p class="focus">'+pp(m.effect)+L(' 个百分点',' pp')+'</p><p>'+
  (day===7?L('校正区间全部低于零，支持保留第 30 关。','The adjusted interval is entirely below zero. Keep level 30.'):
  L('校正区间跨零，尚不能确定次日留存变化的方向。','The interval spans zero. The direction of the day 1 effect is uncertain.'))+'</p>';
 updateProjection();
}
function drawCase(){
 if(!report)return;
 const r=report,d7=r.retention.retention_7;
 const days=[7,1].map(d=>{
  const m=r.retention['retention_'+d];
  return ['D'+d,...m.returned.map((n,i)=>num(n)+' / '+num(r.health.counts[i])),pp(m.effect),
          span(m.ci,100),m.p_value.toFixed(5),m.holm_p.toFixed(5)];
 });
 const rounds=Object.entries(r.rounds).map(([key,v])=>[
  key==='all'?L('全部记录','All players'):'P99 · '+r.p99,...v.means.map(x=>x.toFixed(2)),v.effect.toFixed(2),span(v.ci)]);
 caseRoot.innerHTML=`
 <div class="over">COOKIE CATS &nbsp; / &nbsp; ${L('公开实验复盘','PUBLIC EXPERIMENT')} &nbsp; / &nbsp; ${num(r.players)} ${L('名玩家','PLAYERS')}</div>
 <h1>${L('首次等待从第 30 关推迟到第 40 关，留存会更好吗？','Does moving the first wait from level 30 to 40 improve retention?')}</h1>
 <article class="summary">
 <div><h2>${L('建议保留第 30 关，暂缓全量调整','Keep the first wait at level 30')}</h2>
 <p>${L('玩家到达限制点后需要等待或付费才能继续。推迟首次等待后，第 7 天留存下降，次日留存也未显示明确改善。','Players must wait or pay to progress. Moving the first wait later reduced day 7 retention, with no clear day 1 improvement.')}</p></div>
 <div><strong>${pp(d7.effect)} ${L('个百分点','pp')}</strong>
 <p>${L('第 7 天留存差 · 第 40 关减第 30 关','Day 7 retention · level 40 minus level 30')}</p></div></article>
 <div class="grid">
 <section class="card"><div class="cardhead"><h2>${L('留存对比','Retention')}</h2><div class="controls">
 <button class="secondary" data-day="7">${L('第 7 天','Day 7')}</button><button class="secondary" data-day="1">${L('次日','Day 1')}</button></div></div>
 <div id="outcome" aria-live="polite"></div>
 <div class="impact"><label>${L('假设新增玩家数','Hypothetical new players')}<input id="volume" type="number" min="1" max="100000000" step="1" required value="${volume}"></label>
 <p id="projection" aria-live="polite"></p>
 <p class="minor">${L('按所选留存差和区间等比例换算，假定新玩家与实验人群可比。','Scaled from the selected difference and interval, assuming a comparable population.')}</p></div></section>
 <section class="card check"><h2>${L('先核查分流','Check allocation')}</h2>
 <p>Gate 30 · ${num(r.health.counts[0])} &nbsp; / &nbsp; Gate 40 · ${num(r.health.counts[1])}</p>
 <p>${L('按 1∶1 计划分流假设，样本比例失衡检验','Under an assumed 50/50 split, the sample ratio mismatch test gives')} p = ${r.health.p_value.toFixed(5)}${L("。",".")}</p>
 <p>${L('未触发项目的 0.001 暂停阈值，但在 0.01 下会报警。公开文件缺少原始分流计划和日志，推广前应复核分配比例、漏记和排除规则。','This clears the 0.001 pause threshold but would trigger a 0.01 warning. Verify the allocation plan, missing logs and exclusions before rollout.')}</p>
 <p class="minor">${L('按安装时分组，保留全部玩家，包括零局玩家。玩家编号唯一，五个字段均无缺失。','All players are analyzed as assigned at install, including zero-round players. IDs are unique and all five fields are complete.')}</p></section></div>
 <section class="card"><h2>${L('两项留存检验','Two retention tests')}</h2>
 ${table([L('时间','Day'),'Gate 30','Gate 40',L('差值（百分点）','Effect (pp)'),L('97.5% 区间（百分点）','97.5% CI (pp)'),'p','Holm p'],days)}
 <p class="minor">${L('分子为当天回访人数，分母为该组全部玩家。本次复盘以第 7 天为主、次日为辅。两项双侧 Welch 检验用 Bonferroni 区间控制整体错误率，另列 Holm 校正 p 值。','Counts show returns over assigned players. Day 7 is primary for this reanalysis, day 1 secondary. Two-sided Welch tests use Bonferroni intervals for 95% family coverage. Holm p-values are also shown.')}</p></section>
 <section class="card"><h2>${L('前 14 天游戏局数是否增加？','Did players play more rounds in 14 days?')}</h2>
 ${table([L('口径','Method'),'Gate 30','Gate 40',L('人均局数差','Mean difference'),L('95% 区间','95% CI')],rounds)}
 <p>${L('最高记录为 '+num(r.maximum)+' 局。将超过第 99 百分位的局数按 '+r.p99+' 局计入后，均值差明显缩小。两种区间都跨零，无法确认推迟等待能提升参与度。','The maximum was '+num(r.maximum)+' rounds. Capping at the pooled 99th percentile shrinks the difference. Both intervals span zero. There is no clear evidence of higher engagement.')}</p>
 <p class="minor">${L('局数是分组后的探索指标，未用于 CUPED 调整或人群发现。缩尾区间将样本分位点视为固定值。','Rounds are an exploratory post-assignment outcome. They are excluded from CUPED and segment discovery. The capped interval treats the sample cutoff as fixed.')}</p></section>
 <section class="card"><h2>${L('上线前还要回答什么？','Before rollout')}</h2>
 <p>${L('数据没有付费、广告收入或实际到达限制点的记录，无法判断收入影响或流失原因。复验时应记录到达、等待、付费、退出与回访，按全部分配玩家比较留存及人均收入。','No purchase, ad revenue or gate exposure data are available. Log gate arrival, waits, payments, exits and returns. Compare retention and revenue per assigned player in a replication.')}</p>
 <p>${L('若复验只以第 7 天留存为主指标，希望检出 0.5 个百分点的差异，按对照组留存、等比分流、双侧 5% 和 80% 功效估算，约需 ','For a replication with day 7 retention as the sole primary endpoint, a 0.5 pp detectable effect, equal allocation, two-sided 5% significance and 80% power at the control rate require about ')}${num(r.replication.raw.total_units)}${L(' 名玩家。最后一批玩家需完成第 7 天观察。',' players. Allow full day 7 follow-up for the last cohort.')}</p>
 <div class="buttons"><a class="action" id="saveReport" download="cookie-cats.json" href="cookie-cats.json">${L('下载汇总 JSON','Download aggregate JSON')}</a>
 <a class="secondary" href="https://github.com/plii05/CausalGuard/blob/main/docs/cookie-cats.zh-CN.md">${L('分析报告与复现步骤','Report and reproduction')}</a>
 <a class="secondary" href="${r.source.url}">${L('原始数据镜像','Source CSV mirror')}</a></div>
 <details><summary>${L('直接查看汇总 JSON','Inspect aggregate JSON')}</summary><pre id="json"></pre></details></section>`;
 const payload=JSON.stringify(r,null,2)+'\n';
 document.getElementById('json').textContent=payload;
 const link=document.getElementById('saveReport');
 link.href='data:application/json;charset=utf-8,'+encodeURIComponent(payload);
 document.querySelectorAll('[data-day]').forEach(button=>button.onclick=()=>{day=+button.dataset.day;drawOutcome()});
 document.getElementById('volume').oninput=updateProjection;
 drawOutcome();
}
window.addEventListener('cg-language',drawCase);
fetch('cookie-cats.json').then(response=>{
 if(!response.ok)throw Error('Missing case');
 return response.json();
}).then(data=>{report=data;drawCase()}).catch(()=>{
 caseRoot.textContent=L('案例数据未能加载，请刷新重试。','Could not load the case. Please refresh.');
});
