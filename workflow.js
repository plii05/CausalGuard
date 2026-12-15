let planInputs={difference:'',traffic:''};

function evidence(r){
 if(r.srm)return L('先核对两组的分流日志和数据缺失情况，修正数据后重新运行诊断。','Check assignment logs and missing records in each arm, then rerun the audit on corrected data.');
 if(!r.effects)return L('至少一组缺少估计所需的观测。先核对观察窗口和样本数。','An arm lacks observations. Check follow-up windows and sample counts.');
 if(imbalanceFlagged(r)||r.strata?.reversal)return L('先核查人群构成和分配机制。即使总体样本比例正常，基线失衡或分层反转也会影响解释。','Review population composition and assignment. Baseline imbalance or a subgroup reversal needs attention even when the allocation test passes.');
 if(r.sensitivity.undefined_deletions)return L('单个用户贡献了整组分母，请核查。','One unit supplies an entire denominator. Review concentration.');
 if(r.strata?.reversal===null)return L('部分分层缺少可比较数据。','Some strata lack comparable observations.');
 const [lo,hi]=r.effects.adjusted.ci;
 if(lo<=0&&hi>=0)return L('校正区间跨过或接触零，目前无法判断整体效应方向。可按业务上值得检出的最小差异规划复验。','The adjusted interval includes zero. The direction is unresolved. Plan a replication around the smallest effect that matters.');
 return (lo>0?L('校正区间完全高于零。','The adjusted interval is above zero. '):L('校正区间完全低于零。','The adjusted interval is below zero. '))+L('结合指标的业务方向、效应大小和各人群表现判断是否值得复验。','Interpret the metric direction, magnitude and segment results before deciding on replication.');
}
function previewRows(){
 if(!data||el('config').hidden)return;
 el('preview').innerHTML='<details><summary>'+L('预览前 5 条数据','Preview first 5 records')+'</summary>'+tbl(data.head.slice(0,12),data.rows.slice(0,5).map(row=>row.slice(0,12)))+(data.head.length>12?L('预览显示前 12 列，字段选择包含全部列。','Preview shows the first 12 columns. All columns are available for mapping.'):'')+'</details>';
}
function steps(){
 const hasData=!el('config').hidden, hasResult=!!el('export');
 const links=[['input-card',L('导入数据','Import data'),true],['config',L('配置实验','Map columns'),hasData],['result',L('查看诊断','Review results'),hasResult],['delivery',L('导出报告','Export report'),hasResult]];
 el('steps').innerHTML=links.map(([id,label,available])=>available?'<a href="#'+id+'">'+label+'</a>':'<span>'+label+'</span>').join('<i aria-hidden="true">›</i>');
}
function plannerCard(){
 return card(L('规划下一轮实验','Plan the next experiment'),'<p class="sub">'+L('使用本次两组样本方差和计划分流。沿用校正后的显著性水平，目标功效 80%。','Uses the observed arm variances and planned allocation, with the corrected significance level and 80% power.')+'</p><div class="controls"><label>'+L('最小可检测差异（指标原始单位）','Minimum detectable difference (outcome units)')+'<input type="number" id="difference" min="0" step="any"></label><label>'+L('每日招募人数（可选）','Daily recruitment (optional)')+'<input type="number" id="traffic" min="1" step="1"></label></div><div id="planOutput" aria-live="polite"></div>');
}
function calculatePlan(r,daily,diff){
 if(!(diff>0&&Number.isFinite(diff))||(daily!==null&&!(Number.isSafeInteger(daily)&&daily>0)))return null;
 const results={};
 for(const [key,[v0,v1]] of Object.entries(r.arm_variances)){
   const total=Math.ceil((v0/(1-r.planned)+v1/r.planned)*((critical(r.testing.family_size*r.testing.sizes.length)+.84162123357)/diff)**2);
   if(!Number.isSafeInteger(total)||total<1)return null;
   results[key]={total,days:daily?Math.ceil(total/daily):null};
 }
 return {mde:diff,daily_users:daily,power:.8,alpha:r.testing.interval_alpha,results};
}
function attachPlanner(r){
 if(!el('difference'))return;
 for(const key of ['traffic','difference'])el(key).value=planInputs[key];
 function update(){
  planInputs={difference:el('difference').value,traffic:el('traffic').value};
  const p=calculatePlan(r,planInputs.traffic===''?null:Number(planInputs.traffic),Number(planInputs.difference));
  r.planning=p;
  const empty=L('输入希望检出的绝对差异。留存指标中，0.02 代表 2 个百分点。','Enter an absolute effect. For retention, 0.02 means two percentage points.');
  el('planOutput').innerHTML=p?tbl([L('估计方法','Estimator'),L('所需总人数','Required users'),L('招募天数','Recruitment days')],Object.entries(p.results).map(([k,v])=>[k==='raw'?L('原始','Raw'):'CUPED',v.total.toLocaleString(),v.days??'—']))+'<p class="minor">'+L('按未来方差与分流相近估算；指标随访时间另计。','Assumes similar future variance and allocation. Add outcome follow-up separately.')+'</p>':planInputs.difference===''?empty:L('无法估算。请核对目标差异、样本方差和每日人数。','Estimate unavailable. Check the target effect, sample variance and daily traffic.');
 }
 el('traffic').oninput=el('difference').oninput=update;update();
}
