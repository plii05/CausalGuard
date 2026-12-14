function optionalColumn(id,label,index,options){
 return selectField(id,label,choice(-1,L('不使用','None'),index)+options.map(c=>choice(c.i,c.name,index)).join(''));
}
function advancedSettings(){
 if(!el('metricKind'))return {};
 return {lookText:el('looks').value,secondary:[...document.querySelectorAll('#secondary input:checked')].map(i=>+i.value),kind:el('metricKind').value,den:el('metricKind').value==='ratio'?+el('den').value:-1,winsor:el('cap99').checked,
 exposure:+el('exposure').value,day:+el('day').value,more:[...document.querySelectorAll('.guard-row')].map(row=>({
 column:+row.querySelector('select').value,direction:row.querySelector('.guard-dir').value,tolerance:row.querySelector('input').value}))};
}
function advancedForm(s,options,guardOptions){
 const metric=selectField('metricKind',L('指标类型','Metric type'),choice('mean',L('用户均值','Per-user mean'),s.kind||'mean')+choice('ratio',L('比率 · 分子总和 / 分母总和','Ratio of sums'),s.kind));
 const ratio=s.kind==='ratio';
 const denominator=selectField('den',L('分母列（结果指标作为分子）','Denominator (outcome column = numerator)'),choice(-1,L('请选择','Choose a column'),s.den)+guardOptions.map(c=>choice(c.i,c.name,s.den)).join(''));
 return '<fieldset><legend>'+L('指标口径与诊断','Metric definition and diagnostics')+'</legend><div class="fields">'+metric+(ratio?denominator:'<input id="den" type="hidden" value="-1">')+
 optionalColumn('exposure',L('实际触达（0/1）','Actual exposure (0/1)'),s.exposure??data.head.indexOf('is_exposed'),options)+optionalColumn('day',L('入组日期 / 观察天','Cohort date / day'),s.day??(data.head.includes('exposure_day')?data.head.indexOf('exposure_day'):data.head.indexOf('date')),options)+'</div><label '+(ratio?'hidden':'')+'><span><input id="cap99" type="checkbox" '+(!ratio&&s.winsor?'checked':'')+'> '+L('对用户结果应用合并样本 P99 上尾缩尾','Cap per-user outcomes at the pooled 99th percentile')+'</span></label><p class="minor">'+L('每个用户一行；时间趋势比较独立入组队列，需使用相同、已成熟的指标窗口。','One row per user. Compare independent cohorts with the same completed outcome window.')+'</p></fieldset>';
}
function guardRows(s,opts){
 const rows=(s.more||[]).map((g,j)=>'<div class="fields guard-row">'+selectField('guardExtra'+j,L('保护指标','Guardrail'),opts.map(c=>choice(c.i,c.name,g.column)).join(''))+'<label>'+L('期望方向','Direction')+'<select class="guard-dir">'+choice('down',L('越低越好','Lower is better'),g.direction)+choice('up',L('越高越好','Higher is better'),g.direction)+'</select></label><label>'+L('最大恶化','Max deterioration')+'<input type="number" min="0" step="any" value="'+esc(g.tolerance)+'"></label><button type="button" class="secondary" data-remove="'+j+'">'+L('移除','Remove')+'</button></div>').join('');
 return '<div>'+rows+'<button type="button" class="secondary" id="addGuard">'+L('添加保护指标','Add guardrail')+'</button></div>';
}
function wireExtras(options){
 function redraw(s){clear();setupForm(s)}
 el('exposure').onchange=el('day').onchange=()=>redraw(readSetup());
 el('metricKind').onchange=()=>{
  const s=readSetup();
  if(s.kind==='ratio'){
   const available=options.filter(o=>![s.guard,s.day,s.exposure,...s.more.map(g=>g.column),...s.secondary].includes(o.i));
   s.den=(available.find(o=>o.name==='impressions')||available[0])?.i??-1;
  }
  redraw(s);
 };
 el('den').onchange=()=>redraw(readSetup());
 el('secondary').onchange=()=>redraw(readSetup());
 document.querySelectorAll('.guard-row select').forEach(x=>x.onchange=()=>redraw(readSetup()));
 const unused=()=>{const s=readSetup();return options.find(c=>![...(s.secondary||[]),s.guard,s.den,s.day,s.exposure,...s.more.map(g=>g.column)].includes(c.i))};
 el('addGuard').disabled=!unused();
 el('addGuard').onclick=()=>{const s=readSetup(),next=unused();if(next){s.more.push({column:next.i,direction:'down',tolerance:''});redraw(s)}};
 document.querySelectorAll('[data-remove]').forEach(btn=>btn.onclick=()=>{const s=readSetup();s.more.splice(+btn.dataset.remove,1);redraw(s)});
}
function saveBlob(name,body,type){const link=document.createElement('a'),url=URL.createObjectURL(new Blob([body],{type}));link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function chartBox(label,w,h,content){return '<svg class="audit-chart" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(label)+'">'+content+'</svg>'}
function axisScale(values,a,b){
 let lo=0,hi=0;for(const x of values){if(Number.isFinite(x)){lo=Math.min(lo,x);hi=Math.max(hi,x)}}const pad=(hi-lo||1)*.12;lo-=pad;hi+=pad;return v=>a+(b-a)*(v-lo)/(hi-lo);
}
const lineSVG=(x,y,u,v,style='axisline')=>'<line class="'+style+'" x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'"/>';
const textSVG=(x,y,s,anchor='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+esc(s)+'</text>';
function forestView(r,s){
 const e=r.effects;if(!e)return '';
 const target=s.min===''?null:+s.min*(s.direction==='down'?-1:1),arr=[e.raw,e.adjusted],x=axisScale([...arr.flatMap(a=>a.ci),target],110,680);
 let svg=lineSVG(x(0),20,x(0),112,'zero')+textSVG(x(0),15,'0');
 if(target!==null)svg+=lineSVG(x(target),21,x(target),112,'target')+textSVG(x(target),131,L('目标 ','Target ')+fmt(target));
 arr.forEach((a,i)=>{const y=48+i*39;svg+=textSVG(6,y+4,i?'CUPED':L('原始','Raw'),'start')+lineSVG(x(a.ci[0]),y,x(a.ci[1]),y,'ci-line')+'<circle class="estimate-dot" cx="'+x(a.effect)+'" cy="'+y+'" r="5"><title>'+esc(fmt(a.effect))+'</title></circle>'});
 return chartBox(L('效应与业务阈值','Effect intervals and business threshold'),720,140,svg);
}
function bubbleView(c,dir){
 if(c.status!=='estimated')return '';
 const leaves=c.leaves.filter(v=>Number.isFinite(v.effect));if(!leaves.length)return '';
 const x=axisScale(leaves.map(v=>v.effect),82,672),max=Math.max(...leaves.map(v=>v.share)),y=v=>170-v/max*123;
 let svg=lineSVG(65,170,690,170)+lineSVG(65,30,65,170)+lineSVG(x(0),30,x(0),170,'zero')+textSVG(x(0),191,'0')+textSVG(64,19,L('总体占比','Population share'),'start')+textSVG(690,211,L('效应（原始单位）','Effect (outcome units)'),'end');
 [0,.5,1].forEach(f=>svg+=textSVG(55,y(max*f)+4,Math.round(100*max*f)+'%','end'));
 leaves.forEach(v=>{const significant=['up','down'].includes(v.status),harm=v.status===(dir==='down'?'up':'down'),color=significant?(harm?'harm':'benefit'):'neutral';
 svg+='<circle class="'+color+'" cx="'+x(v.effect)+'" cy="'+y(v.share)+'" r="'+(5+9*Math.sqrt(v.share))+'"><title>'+esc(v.rule.join(' ∧ ')+' · '+fmt(v.effect)+' · '+fmt(100*v.share)+'%')+'</title></circle>'+textSVG(x(v.effect),y(v.share)-15,fmt(v.effect));});
 return chartBox(L('细分人群效应与占比','Subgroup effects and population share'),720,220,svg)+'<p class="minor">'+L('蓝色：显著改善 · 橙色：显著恶化 · 灰色：未确定。悬停气泡查看规则。','Blue: beneficial · Orange: harmful · Gray: unresolved. Hover for rules.')+'</p>';
}
function trendView(t){
 const pts=t.points.filter(v=>v.cumulative);
 let svg='';if(pts.length){const y=axisScale(pts.map(v=>v.cumulative.effect),158,28);
 const number=k=>/^\d+$/.test(k)?Number(k):Date.parse(k),start=number(pts[0].day),end=number(pts.at(-1).day),x=v=>60+590*(number(v.day)-start)/(end-start||1);
 const coord=pts.map(v=>x(v)+','+y(v.cumulative.effect)).join(' ');
 svg=lineSVG(45,y(0),675,y(0),'zero')+textSVG(35,y(0)+4,'0','end')+'<polyline class="trendline" points="'+coord+'"/>'+textSVG(60,181,pts[0].day,'start')+textSVG(675,181,pts.at(-1).day,'end')+textSVG(64,18,L('累计分组效应','Cumulative ITT'),'start');}
 const status=t.attenuation===null?L('时间段或样本不足，无法比较。','Insufficient periods or observations.'):t.attenuation?L('后半段显著衰减，建议复核新奇效应与队列构成。','Significant attenuation. Investigate novelty and changes in cohort composition.'):L('前后半段比较未触发衰减预警。','The early/late comparison did not flag attenuation.');
 return card(L('时间趋势','Time trend'),'<p>'+status+'</p>'+chartBox(status,720,190,svg)+tbl([L('早期效应','Early effect'),L('后期效应','Late effect'),L('后减前（改善方向）95% 区间','Late minus early benefit: 95% interval')],[[fmt(t.early?.effect),fmt(t.late?.effect),t.late_minus_early_benefit?.ci.map(fmt).join(' … ')||'—']])+'<p class="minor">'+L('依时间点平分为两个不重叠队列（至少四个时间点）。累计曲线仅作描述；队列差异不能单独证实新奇效应。','Split ordered time points into two disjoint cohorts (at least four dates). Cumulative estimates are descriptive. Cohort differences alone do not establish novelty.')+'</p>');
}
function methodsView(r){
 let html='';
 if(r.metric_type==='ratio')html+=card(L('比率指标 · Delta Method','Ratio of sums · Delta method'),'<p>'+esc(r.metric)+' · '+L('按组汇总分子和分母。基于用户级分子与分母协方差线性化估计一阶方差；CUPED 调整线性化后的用户贡献。','Ratios use arm totals. User-level numerator–denominator covariance enters the first-order variance; CUPED adjusts linearized user contributions.')+'</p>');
 if(r.winsor){const w=r.winsor;html+=card(L('缩尾敏感性检查','Winsorization sensitivity'),tbl([L('合并 P99','Pooled P99'),L('被缩尾人数','Capped users'),L('原始效应方差','Original variance'),L('缩尾效应方差','Capped variance'),L('方差减少','Reduction')],[[fmt(w.cutoff),w.changed,fmt(w.before?.variance),fmt(w.after?.variance),w.reduction==null?'—':fmt(w.reduction*100)+'%']])+'<p class="minor">'+L('后续分析针对缩尾结果。区间以当前截断点为给定值，缩尾会改变目标量。','Subsequent estimates target the capped outcome and condition on the observed cutoff.')+'</p>')}
 if(r.exposure){const e=r.exposure;html+=card(L('实际触达 · ITT 与 CACE','Exposure · ITT and CACE'),tbl([L('对照触达率','Control exposure'),L('实验触达率','Treatment exposure'),'ITT','CACE',L('CACE 95% 区间','CACE 95% interval')],[[...e.rates.map(x=>fmt(100*x)+'%'),fmt(e.itt.effect),fmt(e.cace?.effect),e.cace?.ci.map(fmt).join(' … ')||'—']])+'<p>'+({weak:L('第一阶段差异弱或方向非正，已暂停 Wald 估计。','Weak or nonpositive first stage; Wald estimate suppressed.'),ratio_itt:L('比率指标展示 ITT 和触达率；总量比值不能直接解释为个体 CACE。','Ratio outcomes report ITT and uptake; the ratio contrast does not identify a unit-level CACE.'),estimated:L('Wald = ITT / 两组触达率差。解释为依从者效应需要随机分配、有效第一阶段、排除限制、单调性和无干扰。区间包含估计触达率差的不确定性。','Wald = ITT / uptake difference. A complier interpretation requires random assignment, relevance, exclusion, monotonicity and no interference. The interval accounts for uncertainty in uptake.')})[e.status]+'</p>')}
 if(r.trend)html+=trendView(r.trend);
 return html;
}
function ruleActions(r){
 return r.discovery.leaves.map((v,i)=>{
  if(!v.audit_ids)return '';
  const files=[['bundle',L('完整排查材料','Review bundle')],['sql','WHERE.sql'],['ids',L('验证集 ID','Holdout IDs')]];
  return '<section><b>'+esc(v.rule.join(' ∧ '))+'</b><div class="buttons">'+files.map(([format,label])=>'<button type="button" class="secondary" data-format="'+format+'" data-rule="'+i+'">'+label+'</button>').join('')+'</div></section>';
 }).join('');
}
function downloadRule(v,index,format){
 const bundle=segmentFile(v),prefix='segment-'+(index+1);
 if(format==='sql')saveBlob(prefix+'-where.sql',bundle.sql_where+'\n','text/plain');
 else if(format==='ids')saveBlob(prefix+'-holdout-ids.json',JSON.stringify(bundle.validation_user_ids,null,2),'application/json');
 else saveBlob(prefix+'.json',JSON.stringify(bundle,null,2),'application/json');
}

function testingForm(s,options){
 const excluded=[s.den,s.guard,s.day,s.exposure,...(s.more||[]).map(g=>g.column)];
 const checks=options.filter(o=>!excluded.includes(o.i)).map(o=>
  '<label><input type="checkbox" value="'+o.i+'" '+(s.secondary?.includes(o.i)?'checked':'')+'>'+esc(o.name)+'</label>').join('');
 return '<fieldset><legend>'+L('分次检验与多指标校正','Planned looks and multiple testing')+'</legend>'+
  '<label>'+L('预设累计人数（留空仅检验一次）','Cumulative sample sizes (blank for one look)')+
  '<input id="looks" placeholder="1000, 2000, 4000" value="'+esc(s.lookText||'')+'"></label>'+
  '<p class="minor">'+L('实验前确定全部节点。每次导入当前累计样本，保留同一计划。当前人数须在列表中。','Prespecify all looks. Upload the complete cumulative sample at each look and reuse the same schedule.')+'</p>'+
  '<p>'+L('次要指标（用户均值）','Secondary outcomes (user means)')+'</p><div id="secondary">'+
  (checks||L('没有可用的空闲列','No unused columns'))+'</div><p class="minor">'+
  L('次要指标参与多重校正，不单独决定是否上线。需限制恶化幅度时，请改用保护指标。','Secondary outcomes enter the correction. Use a guardrail to enforce a deterioration limit.')+'</p></fieldset>';
}

function testingView(r){
 const t=r.testing;
 const names={early:L('复核提前停止条件','Review early stop'),continue:L('继续采样至下一节点','Continue to the next look'),
  blocked:L('暂停估计','Estimation paused'),benefit:L('达到改善标准，可考虑上线','Improvement supported · consider rollout'),
  insufficient:L('证据不足','Insufficient evidence'),harm:L('指标恶化，不建议上线','Harm detected · do not ship'),
  review:L('需核查数据','Review the data'),breach:L('保护指标超出容忍范围','Guardrail limit exceeded'),
  missed:L('未达到最小改善','Below minimum improvement'),isolate:L('暂缓全量上线，复验受损人群','Hold rollout and replicate segment harm')};
 const title=t.sizes.length===1?L('单次检验','Single look'):L('分次检验','Planned looks')+' · '+t.current+' / '+t.sizes.length;
 let body='<p class="result-note">'+names[r.recommendation]+'</p>';
 if(ctrActive)body+='<div class="look-switch">'+[1000,2000,4000].map(n=>'<button class="secondary" data-look="'+n+'" aria-pressed="'+(r.n===n)+'">'+fmt(n)+L(' 人',' units')+'</button>').join('')+
  '<button class="secondary" id="subset">'+L('下载本次样例','Download this sample')+'</button></div><p class="minor">'+
  L('切换节点会按样例行序重新运行预设方案。','Switching looks reruns the preset in file order.')+'</p>';
 else body+='<p>'+L('计划累计人数 · ','Planned units · ')+t.sizes.map(n=>n.toLocaleString()).join(' → ')+'</p>';
 if(!r.effects)return card(title,body);
 const conf=fmt(100*(1-t.interval_alpha))+'%';
 body+='<p>'+L('主指标区间','Primary interval')+' · '+(t.boundary_crossed?L('不含零，已越界','Excludes zero · crossed'):L('包含零或无法估计，未越界','Includes zero or unavailable · not crossed'))+'</p>';
 if(r.ratio)body+=tbl([L('组别','Arm'),L('分子合计','Numerator'),L('分母合计','Denominator'),L('比率','Ratio')],
  r.ratio.map((g,i)=>[i?L('实验组','Treatment'):L('对照组','Control'),fmt(g.numerator),fmt(g.denominator),fmt(g.value)]));
 const role={primary:L('主指标','Primary'),secondary:L('次要','Secondary'),guard:L('保护','Guardrail')};
 const metrics=tbl([L('指标','Metric'),L('角色','Role'),L('效应','Effect'),conf+L(' 校正区间',' interval'),'p',L('校正后 p','Adjusted p')],
  r.metrics.map(m=>[m.metric,role[m.role],fmt(m.effect),m.ci.map(fmt).join(' … '),fmt(m.p_value),fmt(m.holm_looks_p)]));
 const note=L('区间按指标数与查看次数作 Bonferroni 校正。p 值按节点内 Holm 校正后乘以节点数。主指标和次要指标使用 CUPED，保护指标使用原始均差。','Bonferroni intervals cover all metrics and looks. Adjusted p-values use Holm within each look multiplied by the number of looks. Guardrails use raw differences. Other outcomes use CUPED.');
 const a=r.sensitivity,yes=v=>v==null?'—':v?L('是','Yes'):L('否','No');
 const sensitivity=tbl([L('检查项','Check'),L('结果','Value'),L('方向改变','Sign changed')],[
  [L('CUPED 减原始效应','CUPED minus raw'),fmt(a.adjustment_shift),yes(a.adjustment_sign_change)],
  [L('逐个删除用户后的原始效应范围','Leave-one-out raw range'),a.raw_deletion_range?.map(fmt).join(' … ')||'—',yes(a.deletion_sign_change)]]);
 return card(title,body)+card(L('多指标检验','Multiple testing'),metrics+'<p class="minor">'+note+'</p>')+
  card(L('敏感性分析','Sensitivity analysis'),sensitivity+'<p class="minor">'+L('逐一移除一个随机化单元，检查单个用户是否影响结论。删除后分母为零的次数为 ','Remove each unit in turn to check influence. Undefined deletions due to zero denominators: ')+a.undefined_deletions+'</p>');
}
