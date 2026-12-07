const el=id=>document.getElementById(id);
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=x=>x==null?'—':x.toLocaleString('zh-CN',{maximumSignificantDigits:5});
const tbl=(head,rows)=>'<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const card=(t,body)=>'<section class="card"><h3>'+t+'</h3>'+body+'</section>';
const getRoles=()=>[['unit',L("随机化单元","Randomized units"),'user_id'],['arm',L("实验分组","Treatment assignment"),'treatment'],['y',L("结果指标","Outcome metric"),'retained'],['base',L("实验前基线","Pre-experiment baseline"),'prior_active'],['seg',L("分层字段（可选）","Segment column (optional)"),'tier']];
let changingLanguage=false;
const errorMessages={"引号结束后应为分隔符或换行。": "A closing quote must be followed by a separator or newline.", "CSV 引号位置有误。": "Invalid quote in CSV field.", "CSV 存在未闭合的引号。": "Unclosed quote in CSV.", "请提供非空数据和唯一的列名。": "Provide at least one record and unique, nonempty column names.", "存在列数与表头不符的记录。": "A record has a different number of fields from the header.", "各字段角色需使用不同列。": "Select a different column for each role.", "分流比例应大于 0 且小于 100%。": "Allocation must be greater than 0 and less than 100%.", "卡方检验要求每组计划人数至少为 5。": "The chi-square test requires at least five expected units per arm.", "所选字段含空值。": "A selected field is empty.", "随机化单元重复。": "Duplicate randomization unit.", "请核对 0/1 分组、数值指标与基线。": "Check the 0/1 assignment, numeric outcome and baseline.", "文件超过 5 MB。": "The file exceeds 5 MB.", "样例读取失败。": "Could not load the sample file."};
function errorText(message){
 const record=/^数据记录 (\d+)：(.*)$/.exec(message);
 if(record)return L(message,'Record '+record[1]+': '+(errorMessages[record[2]]||record[2]));
 return L(message,errorMessages[message]||message);
}
function showError(node,message){node.dataset.error=message;node.textContent=errorText(message)}
let data,ticket=0,loadedName="",sampleLoaded=false;
function clear(){el('result').replaceChildren();el('err').textContent='';delete el('err').dataset.error;steps()}
async function load(source,name,sample=false){
 const id=++ticket;planInputs={difference:'',traffic:''};clear();delete el('msg').dataset.error;el('config').hidden=true;steps();el('msg').textContent=L("正在读取…","Reading…");
 try{
 const d=readCSV(await source());if(id!==ticket)return;data=d;loadedName=name;sampleLoaded=sample;
 el('fields').innerHTML=getRoles().map(([k,label,h],pos)=>'<label>'+label+'<select id="'+k+'">'+(k==='seg'?L("<option value=\"-1\">不分层</option>","<option value=\"-1\">No stratification</option>"):'')+d.head.map((v,i)=>'<option value="'+i+'">'+esc(v)+'</option>').join('')+'</select></label>').join('');
 getRoles().forEach(([k,l,h],i)=>{let j=d.head.indexOf(h);el(k).value=j>=0?j:(k==='seg'?-1:Math.min(i,d.head.length-1));el(k).onchange=()=>{const previous=readSetup();clear();setupForm(previous)}});
 el('msg').textContent=name+' · '+d.rows.length.toLocaleString()+L(" 条记录 · "," rows · ")+d.head.length+L(" 列"," columns");el('config').hidden=false;setupForm();previewRows();steps();
 }catch(e){if(id===ticket)showError(el('msg'),e.message)}
}
el('file').onchange=e=>{const f=e.target.files[0];if(f)load(()=>{if(f.size>5*1024*1024)throw Error("文件超过 5 MB。");return f.text()},f.name)};
el('example').onclick=()=>{el('file').value='';load(async()=>{const res=await fetch('example.csv');if(!res.ok)throw Error("样例读取失败。");return res.text()},L("留存实验样例","Retention experiment sample"),true)};
el('prob').oninput=clear;
el('run').onclick=()=>{
 clear();
 try{
 const cols=Object.fromEntries(getRoles().map(([k])=>[k,Number(el(k).value)]));
 const setup=readSetup(),p=el('prob').valueAsNumber/100;
 if(setup.kind==='ratio'&&(!el('den').value||setup.den<0))throw Error(L('请选择分母列。','Choose a denominator column.'));
 setup.guards=[...(setup.guard<0?[]:[{column:setup.guard,direction:setup.guardDirection,tolerance:setup.tolerance}]),...setup.more];
 const r=review(data,cols,p,setup);
 const verdict=r.srm?L("分流存在异常，暂停整体效应推断。","Allocation mismatch detected. Overall effect estimation is paused."):r.effects?L("分流检验通过，结合效应区间和基线平衡解释结果。","Allocation check passed. Interpret the effect interval alongside baseline balance."):L("组内样本不足，无法估计效应。","Insufficient observations per arm to estimate an effect.");
 let html=card(L("诊断结论","Diagnostic summary"),'<p class="result-note">'+verdict+'</p><p class="next-step">'+evidence(r)+'</p>'+tbl([L("组别","Arm"),L("计划人数","Expected units"),L("实际人数","Observed units"),L("组内指标","Arm metric")],r.sizes.map((n,i)=>[i?L("实验组","Treatment"):L("对照组","Control"),fmt(r.n*(i?r.planned:1-r.planned)),fmt(n),fmt(r.groups?.[i])]))+L("<p>SRM p 值 ","<p>SRM p-value ")+fmt(r.p_value)+L(" · 核查阈值 0.001</p>"," · Review threshold 0.001</p>"));
 html+=decisionView(r.business)+methodsView(r);
 if(r.baseline)html+=card(L("基线平衡","Baseline balance"),tbl([L("实验前指标","Baseline metric"),L("对照均值","Control mean"),L("实验均值","Treatment mean"),L("标准化均差","Standardized difference"),L("结论","Assessment")],[[data.head[cols.base],...r.baseline.means.map(fmt),fmt(r.baseline.smd),r.baseline.flagged?L("需要核查","Review"):L("阈值内","Within threshold")]]));
 if(r.effects){
 const e=r.effects;html+=card(L('效应区间与达标线','Effect intervals and decision threshold'),forestView(r,setup)+'<p class="minor">'+L('图中为单指标 95% 区间；联合裁决使用多重比较校正区间。','Chart: marginal 95% intervals. Joint decisions use multiplicity-adjusted intervals.')+'</p>');
 html+='<details class="card"><summary>'+L('查看效应数值与估计方法','Inspect effect estimates and methods')+'</summary>'+card(L("整体效应与 CUPED","Overall effect and CUPED"),L("<p class=\"sub\">指标 ","<p class=\"sub\">Metric ")+esc(r.metric)+L(" · 均差和区间沿用原始指标单位</p>"," · Differences and intervals use the original outcome units</p>")+tbl([L("方法","Method"),L("均差","Difference"),L("95% 区间","95% interval")],[[L("原始","Raw"),e.raw],['CUPED',e.adjusted]].map(([k,v])=>[k,fmt(v.effect),v.ci.map(fmt).join(L(" 至 "," to "))]))+L("<p>方差缩减 ","<p>Variance reduction ")+(e.saving===null?L("无法计算","Unavailable"):fmt(e.saving*100)+'%')+L("。",". ")+(e.hc2?L("调整估计使用 HC2 稳健标准误。","The adjusted estimate uses HC2 robust errors. "):L("基线无法用于稳健调整，保留原始均差。","Baseline adjustment is unavailable; the raw difference is retained. "))+L("区间使用大样本正态近似。</p>","Intervals use a large-sample normal approximation.</p>"))+'</details>';
 }
 if(r.strata){const s=r.strata;html+=card(L("分层对照与反转检查","Segment comparison and reversal check"),'<p>'+({true:L("各层方向均与汇总相反。","All segments have the opposite sign from the pooled estimate. "),false:L("未发现严格反转。","No strict reversal detected. "),null:L("部分人群缺少组间重叠。","Some segments lack observations in both arms. ")})[s.reversal]+L("共同权重下的描述性均差为 ","Descriptive difference using common weights: ")+fmt(s.standardized)+L("。</p>",". </p>")+tbl([L("分层","Segment"),L("对照人数","Control units"),L("实验人数","Treatment units"),L("观察均差","Observed difference")],s.levels.slice(0,100).map(l=>[l.label,...l.n.map(fmt),fmt(l.effect)]))+(s.levels.length>100?L("<p>显示前 100 层，完整结果见 JSON。</p>","<p>Showing the first 100 segments. Download JSON for the complete results.</p>"):'')+L("<p class=\"minor\">这里比较预先指定的人群；模型发现的规则单列在下方。</p>","<p class=\"minor\">These segments are prespecified. Model-discovered rules appear below.</p>"))}
 if(r.discovery.status!=='estimated')html+=discoveryView(r.discovery);
 if(r.discovery.status==='estimated')html+=card(L('人群效应与覆盖占比','Segment effect and coverage'),bubbleView(r.discovery,setup.direction)+'<details><summary>'+L('查看规则、人数与校正区间','Inspect rules, counts and adjusted intervals')+'</summary>'+discoveryView(r.discovery)+'</details><div class="buttons">'+ruleActions(r)+'</div><p class="minor">'+L('名单仅包括验证集中符合规则的用户；不表示个人因果效应。','IDs are holdout members matching the rule; individual causal harm is not identified.')+'</p>');
 if(r.effects)html+=plannerCard();
 el('result').innerHTML=html+'<section id="delivery" class="card"><h3>'+L('导出实验报告','Export experiment report')+'</h3><div class="buttons"><button class="action" id="print">'+L('打印 / 保存 PDF','Print / save PDF')+'</button><button class="secondary" id="export">'+L('下载 JSON','Download JSON')+'</button></div></section>';
 el('delivery').querySelector('.buttons').insertAdjacentHTML('beforeend','<button class="secondary" id="yaml">experiment.yaml</button><a class="secondary" download="exp-review" href="exp-review.cjs">'+L('下载本地 CLI','Download local CLI')+'</a>');
 el('delivery').insertAdjacentHTML('beforeend','<p class="minor"><code>node exp-review run data.csv --config experiment.yaml</code></p>');
 el('yaml').onclick=()=>saveBlob('experiment.yaml',yamlText(exportConfig(data.head,cols,p,setup,r.planning)),'text/yaml');
 document.querySelectorAll('[data-rule]').forEach(btn=>btn.onclick=()=>downloadRule(r.discovery.leaves[+btn.dataset.rule],+btn.dataset.rule,btn.dataset.format));
 el('print').onclick=()=>window.print();
 attachPlanner(r);steps();
 el('export').onclick=()=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify({...r,next_step:evidence(r),fields:Object.fromEntries(getRoles().filter(([k])=>cols[k]>=0).map(([k])=>[k,data.head[cols[k]]])),interval_method:'asymptotic normal'},null,2)],{type:'application/json'}));a.href=url;a.download='causalguard-audit.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
 if(!changingLanguage)el('result').scrollIntoView({block:'start'});
 }catch(e){showError(el('err'),e.message)}
};

window.addEventListener('cg-language',()=>{
 const message=el('msg'), err=el('err');
 if(message.dataset.error)showError(message,message.dataset.error);
 else if(!el('config').hidden){
   const name=sampleLoaded?L('留存实验样例','Retention experiment sample'):loadedName;
   message.textContent=name+' · '+data.rows.length.toLocaleString()+' '+L('条记录','rows')+' · '+data.head.length+' '+L('列','columns');
   for(const [k,label] of getRoles())el(k).parentNode.firstChild.data=label;
   el('seg').options[0].textContent=L('不分层','No stratification');
 }else if(message.textContent)message.textContent=L('正在读取…','Reading…');
 if(err.dataset.error)showError(err,err.dataset.error);
 if(!el('config').hidden)setupForm(readSetup());
 previewRows();steps();
 if(el('export')){changingLanguage=true;try{el('run').onclick()}finally{changingLanguage=false}}
});

steps();
