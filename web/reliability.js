'use strict';
const page=document.getElementById('case');
const pct=x=>(100*x).toFixed(2)+'%';
const num=x=>x.toLocaleString('en-US');
const range=v=>v.mc95.map(pct).join(' – ');
let results,large=false;
function table(head,rows){
 return '<div class="scroll"><table><thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+
 '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function plot(labels,entries){
 return '<div class="chart">'+entries.map((v,i)=>'<div class="line"><span>'+labels[i]+'</span>'+
  '<div class="trackbar"><i style="width:'+pct(v.rate)+'"></i></div><b>'+pct(v.rate)+'</b></div>').join('')+'</div>';
}
function segments(){
 const data=large?results.large_segments:results.segments;
 document.querySelectorAll('[data-n]').forEach(btn=>btn.setAttribute('aria-pressed',+btn.dataset.n===(large?results.large_users:results.users)));
 const rows=[['detected',L('至少命中一类受损玩家','Detected any harmed cell')],
  ['exact',L('完整找对受损人群','Exact recovery')],['spill',L('误将普通玩家标为受损','Flagged any standard cell')],
  ['false_alarm',L('全无效应时出现显著人群','Any significant leaf under the null')]];
 const display=v=>num(v.hits)+' / '+v.trials+' · '+pct(v.rate);
 document.getElementById('segments').innerHTML=table([L('每次实验的判定','Trial event'),'T-Learner','X-Learner'],
  rows.map(([key,name])=>[name,display(data['t_'+key]),display(data['x_'+key])]))+
  '<p>'+L('完整识别率的 95% 模拟区间为 ','95% simulation interval for exact recovery: ')+range(data.t_exact)+
  L('。两种学习器在此场景的汇总结果相同。',' for both learners in this setting.')+'</p><p class="minor">'+
  (large?L('本次 200 次都成功，仍不能保证新数据上每次成功。','Success in all 200 trials does not guarantee perfect recovery on new data.'):
  L('找到部分玩家比完整找对更容易。未标记的人群仍可能受损。','Partial detection is easier than exact recovery. Unflagged players may still be harmed.'))+'</p>';
}
let benchmark, scenario='reference';
function comparison(){
 const box=document.getElementById('benchmark');
 if(!box)return;
 if(benchmark===false){
  box.textContent=L('无法读取人群对照实验，请刷新。','Could not load the comparison. Please refresh.');
  return;
 }
 if(!benchmark)return;
 const labels={
  reference:L('基准','Reference'),
  imbalanced:L('实验组仅占 10%','10% treated'),
  noise:L('加入 20 个无关特征','20 irrelevant features'),
  nonlinear:L('连续非线性效应','Nonlinear effects'),
  rare:L('仅 5% 的用户受损','5% harmed'),
  weak:L('损失减至 4 个百分点','4 pp loss'),
  small:L('仅 1,000 人','1,000 users'),
  null:L('所有人均无效应','No effect for anyone')
 };
 box.innerHTML='<div class="cardhead"><h2>'+L('哪些情况下容易漏掉受损用户？','When does harm go undetected?')+'</h2>'+
  '<label>'+L('模拟场景','Scenario')+' <select id="scenario">'+Object.entries(labels).map(([key,label])=>
  '<option value="'+key+'">'+label+'</option>').join('')+'</select></label></div>'+
  '<p>'+L('基准场景有 4,000 人，等比分流。高价值用户占 20%，留存降低 14 个百分点，其他人提高 3.5 个百分点。每个场景运行 ',
          'The reference splits 4,000 users equally. Premium users (20%) lose 14 pp and others gain 3.5 pp. Each scenario has ')+
  benchmark.trials+L(' 次，四种方法使用相同的发现集和验证集。',' paired trials with a shared discovery and validation split.')+'</p>'+
  '<div id="comparison" aria-live="polite"></div>'+
  '<p class="minor">'+L('识别率是验证集中受损用户被标记的比例，误标率是其余用户被标记的比例。先按实验计算，再取平均，未发出告警的实验也计入。区间仅反映告警频率的模拟误差。',
  'Recall and spill are the fractions of harmed and other validation users flagged, averaged over trials including silent runs. Intervals describe simulation uncertainty in alarm frequency only.')+'</p>'+
  '<p>'+L('预设分层在多数场景中已知正确的分组变量。模型寻找的是平均效应为负的人群，无法据此认定某个真实用户受损。',
          'The fixed rule knows the relevant tier in most scenarios. Negative group averages cannot identify harm to an individual in real data.')+'</p>'+
  '<div class="buttons"><a class="secondary" href="segment-benchmark.json" download="segment-benchmark.json">'+L('下载对照结果','Download comparison')+'</a>'+
  '<a class="secondary" href="https://github.com/plii05/CausalGuard/blob/main/examples/segment_benchmark.py">'+L('查看模拟代码','Simulation code')+'</a></div>';
 const select=document.getElementById('scenario');
 select.value=scenario;
 select.onchange=()=>{scenario=select.value;renderComparison()};
 renderComparison();
}
function renderComparison(){
 const data=benchmark.cases[scenario], noEffect=scenario==='null';
 const names={tier:L('预设分层','Fixed tier'),linear:L('线性交互回归','Linear interactions'),t:'T-Learner',x:'X-Learner'};
 const notes={
  reference:L('如果事前知道风险人群，直接验证该分层能避免进一步切分样本。','A known risk tier can be tested directly without subdividing it.'),
  imbalanced:L('实验组与对照组为 1∶9，验证集里可用的实验组用户更少。','A 1:9 treatment to control split leaves fewer treated users for validation.'),
  noise:L('新增特征独立于分组和结果，不影响预设分层。','The extra features are independent of assignment and outcome. The fixed rule ignores them.'),
  nonlinear:L('效应随实验前使用强度呈倒 U 形，两端受损，会员等级不再提供线索。','The effect follows an inverted U. Both tails are harmed and tier is uninformative.'),
  rare:L('高价值用户仅占 5%，接近模型的最小分组限制。其他人提高约 0.74 个百分点。','The 5% tier is near the minimum leaf size. Other users gain about 0.74 pp.'),
  weak:L('高价值用户降低 4 个百分点，其他人提高 1 个百分点。','Premium users lose 4 pp and others gain 1 pp.'),
  small:L('仅改变总人数。缺乏告警仍可能是验证样本不足。','Only sample size changes. A small validation set can mask harm.'),
  null:L('任何负向告警都是误报。没有受损用户，识别率无定义。','Every negative alert is false. With no harmed users, recall is undefined.')
 };
 const rows=Object.entries(names).map(([key,label])=>{
  const v=data[key],event=v.any_negative;
  return [label,v.recall==null?'—':pct(v.recall),pct(v.spill),event.hits+' / '+event.trials+' · '+pct(event.rate),range(event)];
 });
 const headers=[L('方法','Method'),L('受损用户识别率','Recall'),L('其他用户误标率','Spill'),
  noEffect?L('误报实验','False alarms'):L('出现负向告警的实验','Any negative alert'),L('告警频率的 95% 区间','95% interval for alerts')];
 const target=document.getElementById('comparison');
 target.innerHTML='<p class="focus">'+notes[scenario]+'</p>'+table(headers,rows);
 target.querySelectorAll('td').forEach(cell=>cell.dataset.label=headers[cell.cellIndex]);
}
function draw(){
 if(!results)return;
 const r=results,a=r.overall;
 const methods=[L('原始均差','Raw'),'CUPED'];
 const show=v=>pct(v.rate)+' · '+v.hits+'/'+v.trials;
 page.innerHTML=`
 <div class="over">MONTE CARLO &nbsp; / &nbsp; ${L('模拟验证','SIMULATION')} &nbsp; / &nbsp; SEED ${r.seed}</div>
 <h1>${L('实验结果有多可靠？','How reliable are the results?')}</h1>
 <article class="summary"><div><h2>${L('相同数据，比较两种估计方法','Two estimators on the same trials')}</h2>
 <p>${L('每次模拟 4,000 人，重复 2,000 次。实验前活跃度能预测留存时，CUPED 提高了检出真实改善的概率。','Across 2,000 trials of 4,000 users, CUPED detected more true improvements when prior activity predicted retention.')}</p></div>
 <div><strong>+${((a.lift_adjusted_reject.rate-a.lift_raw_reject.rate)*100).toFixed(2)} ${L('个百分点','pp')}</strong>
 <p>${L('真实留存提升 4 个百分点时的检出率差','Power difference at a true 4 pp lift')}</p></div></article>
 <div class="grid"><section class="card"><h2>${L('有改善时能否检出？','Power under a real improvement')}</h2>
 ${plot(methods,[a.lift_raw_reject,a.lift_adjusted_reject])}
 <p>${L('双侧检验的区间排除零即计为检出。真实效应为 +4 个百分点。','A two-sided interval excluding zero counts as a detection. The true effect is +4 pp.')}</p></section>
 <section class="card"><h2>${L('没有效果时会误报吗？','False alarms under no effect')}</h2>
 ${plot(methods,[a.null_raw_reject,a.null_adjusted_reject])}
 <p>${L('单次检验的目标误报率为 5%。条形图均使用 0–100% 刻度。','The single-test target is 5%. All bars use the same 0–100% scale.')}</p></section></div>
 <section class="card"><h2>${L('区间能否覆盖真实效应？','Coverage of the true effect')}</h2>
 ${table([L('真实效应','True effect'),...methods],['null','lift'].map((k,i)=>[i?'+4 pp':'0 pp',show(a[k+'_raw_cover']),show(a[k+'_adjusted_cover'])]))}
 <p>${L('目标覆盖率为 95%。零效应场景下，CUPED 的跨实验方差比原始均差低 ','The coverage target is 95%. Under the null, CUPED reduced empirical variance by ')}${pct(r.null_variance_reduction)}${L('。该收益取决于基线预测能力。','. Gains depend on baseline predictiveness.')}</p></section>
 <section class="card check"><h2>${L('两个指标看三次，误报风险有多大？','Two metrics checked three times')}</h2>
 <p>${L('两项指标都没有真实效应。在 1,000、2,000 和 4,000 人时查看同一批累计数据，统计至少一次误报的实验比例。','Both outcomes have zero true effect. At 1,000, 2,000 and 4,000 cumulative users, count trials with at least one false alarm.')}</p>
 ${table([L('检验方式','Method'),L('至少一次误报','Any false alarm'),L('95% 模拟区间','95% simulation interval')],
 [[L('每次直接用 5%','Uncorrected 5%'),a.naive],['Bonferroni',a.bonferroni],[L('Holm 与查看次数校正','Holm with look correction'),a.holm_looks]].map(([label,v])=>[label,show(v),range(v)]))}
 <p class="minor">${L('两种校正的首次拒绝门槛相同，所以这里的误报次数相同。','Both corrections use the same threshold for the first rejection, so these counts agree.')}</p></section>
 <section class="card"><div class="cardhead"><h2>${L('能否找全受损人群？','Recovering harmed segments')}</h2>
 <div class="controls">${[r.users,r.large_users].map(n=>'<button class="secondary" data-n="'+n+'">'+num(n)+L(' 人',' users')+'</button>').join('')}</div></div>
 <p>${L('普通玩家占 80%，留存提升 3.5 个百分点。高价值玩家占 20%，留存下降 14 个百分点。总体效应为零。每种规模运行 200 次，另做全无效应对照。','Standard players (80%) gain 3.5 pp and premium players (20%) lose 14 pp. Average effect is zero. Each size uses 200 trials and a matched null scenario.')}</p>
 <div id="segments" aria-live="polite"></div>
 <p class="minor">${L('完整识别要求两类高价值玩家均被标记为受损，且两类普通玩家均未被误标。类别由实验前是否活跃区分。','Exact recovery requires flagging both premium activity groups and neither standard group.')}</p></section>
 <section class="card" id="benchmark"><p role="status">${L('正在加载人群对照实验…','Loading segment comparison…')}</p></section>
 <section class="card"><h2>${L('如何解读','Interpretation')}</h2>
 <p>${L('模拟数据的真实效应已知。这里衡量统计方法本身，未加入分流告警或业务上线规则。模拟区间使用 Wilson 方法，表示有限重复次数带来的不确定性。真实项目应重新核查样本与特征。','These simulations isolate the statistical methods with known effects. Allocation warnings and business rules are excluded. Wilson intervals express finite simulation uncertainty. Reassess assumptions for real experiments.')}</p>
 <div class="buttons"><a class="action" href="reliability.json" download="reliability.json">${L('下载验证结果','Download results')}</a>
 <a class="secondary" href="https://github.com/plii05/CausalGuard/blob/main/examples/reliability.py">${L('查看复现代码','View source')}</a>
 <a class="secondary" href="cookie-cats.html">${L('对照真实案例','Compare real case')}</a></div></section>`;
 document.querySelectorAll('[data-n]').forEach(btn=>btn.onclick=()=>{large=+btn.dataset.n===r.large_users;segments()});
 segments();
 comparison();
}
window.addEventListener('cg-language',draw);
async function getResults(file){
 const response=await fetch(file);
 if(!response.ok)throw Error(file);
 return response.json();
}
getResults('reliability.json').then(data=>{
 results=data;
 draw();
 return getResults('segment-benchmark.json').then(data=>{
  benchmark=data;
  comparison();
  if(location.hash==='#benchmark')document.getElementById('benchmark').scrollIntoView();
 }).catch(()=>{
  benchmark=false;
  comparison();
 });
})
 .catch(()=>{page.textContent=L('无法读取验证结果，请刷新。','Could not load results. Please refresh.')});
