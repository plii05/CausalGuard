const choice=(value,label,selected)=>'<option value="'+esc(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+esc(label)+'</option>';
const selectField=(id,title,options)=>'<label>'+title+'<select id="'+id+'">'+options+'</select></label>';
function readSetup(){
 return {...advancedSettings(),seed:el('segmentSeed').valueAsNumber,direction:el('direction').value,min:el('minimum').value,guard:Number(el('guard').value),
 guardDirection:el('guardDirection').value,tolerance:el('tolerance').value,model:el('model').value,
 features:Array.from(document.querySelectorAll('#featureChecks input:checked'),i=>Number(i.value))};
}
function setupForm(previous){
 const cols=Object.fromEntries(getRoles().map(([k])=>[k,Number(el(k).value)]));
 const options=data.head.map((name,i)=>({name,i})).filter(c=>![cols.unit,cols.arm,cols.y].includes(c.i));
 const guardOptions=options.filter(c=>![cols.base,cols.seg].includes(c.i));
 const defaults={direction:'up',min:sampleLoaded?'0.02':'',guard:sampleLoaded?data.head.indexOf('refund'):-1,guardDirection:'down',tolerance:sampleLoaded?'0.01':'',model:'t',features:[cols.base,cols.seg].filter(i=>i>=0)};
 const s=previous||defaults;
 s.day??=data.head.indexOf('exposure_day')>=0?data.head.indexOf('exposure_day'):data.head.indexOf('date');s.exposure??=data.head.indexOf('is_exposed');
 if(!guardOptions.some(c=>c.i===s.guard))s.guard=-1;
 const direction=(id,label,value)=>selectField(id,label,choice('up',L('越高越好','Higher is better'),value)+choice('down',L('越低越好','Lower is better'),value));
 const number=(id,label,v)=>'<label>'+label+'<input id="'+id+'" type="number" min="0" step="any" value="'+esc(v)+'"></label>';
 const features=options.filter(c=>![...(s.secondary||[]),s.guard,s.den,s.day,s.exposure,...(s.more||[]).map(g=>g.column)].includes(c.i));
 el('extra').innerHTML=advancedForm(s,options,guardOptions)+testingForm(s,guardOptions)+'<fieldset><legend>'+L('业务判断标准','Decision criteria')+'</legend><p class="sub">'+L('在查看结果前设定。差异使用指标原始单位，比例指标的 0.02 表示 2 个百分点。','Set criteria before viewing results. Use absolute outcome units; 0.02 means two percentage points for a proportion.')+'</p><div class="fields">'+direction('direction',L('主要指标方向','Primary metric direction'),s.direction)+number('minimum',L('最小业务改善（可选）','Minimum meaningful improvement (optional)'),s.min)+selectField('guard',L('保护指标','Guardrail metric'),choice(-1,L('不设置','None'),s.guard)+guardOptions.map(c=>choice(c.i,c.name,s.guard)).join(''))+'</div><div class="fields" '+(s.guard<0?'hidden':'')+'>'+direction('guardDirection',L('保护指标方向','Guardrail direction'),s.guardDirection)+number('tolerance',L('可接受的最大恶化幅度','Maximum acceptable deterioration'),s.tolerance)+'</div>'+guardRows(s,guardOptions)+'</fieldset><fieldset><legend>'+L('自动人群发现','Automatic segment discovery')+'</legend><p class="sub">'+L('只勾选分流前已知的特征。两组分别抽取一半样本发现规则，其余样本独立验证。','Select only pre-assignment features. Half of each arm is used for discovery and the other half for independent validation.')+'</p>'+selectField('model',L('学习器','Learner'),choice('t','T-Learner',s.model)+choice('x','X-Learner',s.model)+choice('off',L('关闭','Off'),s.model))+'<label>'+L('随机种子','Random seed')+'<input type="number" id="segmentSeed" min="0" max="4294967295" step="1" value="'+esc(s.seed??42)+'"></label><div id="featureChecks" '+(s.model==='off'?'hidden':'')+'>'+features.map(c=>'<label><input type="checkbox" value="'+c.i+'" '+(s.features.includes(c.i)?'checked':'')+'>'+esc(c.name)+'</label>').join('')+'</div></fieldset>';
 wireExtras(guardOptions);
 el('extra').oninput=clear;
 el('guard').onchange=el('model').onchange=()=>{const state=readSetup();clear();setupForm(state)};
}
function decision(r,data,cols,s){
 const threshold=(v,title)=>{if(v===''||!Number.isFinite(+v)||+v<0)throw Error(title);return +v};
 const min=s.min===''?null:threshold(s.min,L('最小业务改善应为非负数。','Minimum improvement must be nonnegative.'));
 const tol=s.guard<0?null:threshold(s.tolerance,L('请填写保护指标可接受的最大恶化幅度（非负数）。','Enter a nonnegative guardrail deterioration limit.'));
 const result={primary:{metric:r.metric,direction:s.direction,minimum:min},guardrail:null,status:'unassessed'};
 if(s.guard>=0)result.guardrail={metric:data.head[s.guard],direction:s.guardDirection,tolerance:tol};
 if(!r.effects){result.status='blocked';return result}
 const orient=(ci,dir)=>dir==='up'?ci:[-ci[1],-ci[0]];
 const ci=orient(r.effects.adjusted.ci,s.direction);
 Object.assign(result.primary,{benefit_interval:ci,status:min===null?'unset':ci[0]>=min?'met':ci[1]<min?'missed':'uncertain'});
 if(result.guardrail){
   const g=analyzeCSV(data,{...cols,y:s.guard},r.planned).effects.raw;
   const guardCI=orient(g.ci,s.guardDirection);
   Object.assign(result.guardrail,{effect:g.effect,interval:g.ci,benefit_interval:guardCI,status:guardCI[1]<-tol?'breach':guardCI[0]>=-tol?'within':'uncertain'});
 }
 const primary=result.primary.status,guard=result.guardrail?.status;
 result.status=guard==='breach'?'breach':(r.baseline?.flagged||r.strata?.reversal===null||r.strata?.reversal)?'review':primary==='missed'?'missed':primary==='met'&&guard!=='uncertain'?'met':primary==='unset'&&!guard?'unset':'uncertain';
 return result;
}
function decisionView(b){
 const names={isolate:L('暂缓全量 · 建议针对负向人群复验','Hold rollout · replicate in adversely affected segments'),met:L('达到指标阈值','Metric threshold met'),missed:L('未达到最小改善','Below minimum improvement'),uncertain:L('证据不足','Inconclusive'),blocked:L('暂停判断','Assessment paused'),unset:L('未设置阈值','Threshold not set'),within:L('恶化幅度在容忍范围内','Within deterioration limit'),breach:L('超出保护指标容忍范围','Guardrail limit exceeded'),review:L('先核查人群构成与分母','Check balance and denominators')};
 const row=(item,limit)=>[item.metric,item.direction==='up'?L('越高越好','Higher is better'):L('越低越好','Lower is better'),limit,item.benefit_interval?.map(fmt).join(' … ')||'—',names[item.status||'blocked']];
 const rows=[row(b.primary,fmt(b.primary.minimum))];
 for(const g of b.guards||[])rows.push(row(g,fmt(-g.tolerance)));
 return card(L('联合裁决矩阵','Joint decision matrix'),'<p class="result-note">'+names[b.status]+'</p>'+tbl([L('指标','Metric'),L('期望方向','Desired direction'),L('改善下限','Benefit floor'),L('校正后改善区间','Adjusted benefit interval'),L('判断','Assessment')],rows)+'<p>'+L('已验证的负向人群：','Validated adverse segment: ')+(b.segment_warning?L('有','yes'):b.status==='blocked'?'—':L('未标记','not flagged'))+'</p><p class="minor">'+L('区间按查看次数和全部指标数作 Bonferroni 校正。正值表示改善。主指标使用 CUPED；保护指标使用原始均差。分别将区间与阈值比较。','Bonferroni intervals account for all outcomes and planned looks. Positive values indicate improvement. The primary interval uses CUPED; the guardrail uses the raw difference. Each interval is compared with its own floor.')+'</p>');
}
