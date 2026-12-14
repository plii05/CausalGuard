// Shallow CART response/effect models. Candidate splits and rules use discovery rows only.
function seededShuffle(array,seed){
 let state=seed>>>0;
 for(let i=array.length-1;i>0;i--){state=(Math.imul(1664525,state)+1013904223)>>>0;const j=Math.floor((state/4294967296)*(i+1));[array[i],array[j]]=[array[j],array[i]]}
}
function fitTree(ids,target,candidates,depth,minLeaf){
 const mean=ids.reduce((s,i)=>s+target(i),0)/ids.length;
 if(!depth||ids.length<2*minLeaf)return {mean};
 let best=null,gain=0;
 for(const split of candidates){
   let n=0,sum=0;
   for(const i of ids)if(split.test(i)){n++;sum+=target(i)}
   if(n<minLeaf||ids.length-n<minLeaf)continue;
   const score=(sum-n*mean)**2*ids.length/(n*(ids.length-n));
   if(score>gain+1e-12*Math.max(1,gain)){gain=score;best=split}
 }
 if(!best)return {mean};
 const left=[],right=[];for(const i of ids)(best.test(i)?left:right).push(i);
 return {split:best,left:fitTree(left,target,candidates,depth-1,minLeaf),right:fitTree(right,target,candidates,depth-1,minLeaf)};
}
function predict(tree,i){while(tree.split)tree=tree.split.test(i)?tree.left:tree.right;return tree.mean}
// bagged-cart-v1: use exactly the same bootstrap stream as causalguard/segments.py.
function baggedSurface(ids,target,splits,all,seed){
 // Row indices are absolute, including rows assigned to the validation set.
 const values=new Map(all.map(i=>[i,0]));
 const size=Math.min(ids.length,2000),minLeaf=Math.max(10,Math.floor(size/30));
 let state=seed>>>0;
 for(let k=0;k<60;k++){
  const sample=[];
  for(let j=0;j<size;j++){
   state=(Math.imul(1664525,state)+1013904223)>>>0;
   sample.push(ids[Math.floor((state/4294967296)*ids.length)]);
  }
  const tree=fitTree(sample,target,splits,3,minLeaf);
  for(const i of all)values.set(i,values.get(i)+predict(tree,i));
 }
 return i=>values.get(i)/60;
}
function discoverUploaded(d,cols,s,r){
 const seed=s.seed??42;
 if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw Error(L('随机种子须为 0 到 4294967295 的整数。','Seed must be an unsigned 32-bit integer.'));
 const order=(a,b)=>a<b?-1:a>b?1:0;
 const features=[...s.features].sort((a,b)=>order(d.head[a],d.head[b]));
 const out={model:'bagged-cart-v1',learner:s.model,features:features.map(j=>d.head[j]),seed,leaves:[]};
 if(s.model==='off'||!s.features.length)return {...out,status:'off'};
 if(!r.effects)return {...out,status:'blocked'};
 if(s.features.length>8)throw Error(L('请选择最多 8 个实验前特征。','Select up to eight pre-assignment features.'));
 if(Math.min(...r.sizes)<80)return {...out,status:'small'};
 const rows=d.rows,arms=[[],[]],hold=[];
 rows.forEach((row,i)=>arms[Number(row[cols.arm])].push(i));
 const train=arms.map((ids,a)=>{seededShuffle(ids,seed+a);const cut=Math.floor(ids.length/2);for(let k=cut;k<ids.length;k++)hold.push(ids[k]);return ids.slice(0,cut)});
 const all=train.flat(),splits=[];
 for(const col of features){
   if(rows.some(row=>row[col]===''))throw Error(L('人群特征含空值：','Missing segment feature: ')+d.head[col]);
   const values=all.map(i=>rows[i][col]);
   const numeric=col!==cols.seg&&values.every(v=>Number.isFinite(Number(v)));
   if(numeric){
     if(rows.some(row=>!Number.isFinite(Number(row[col]))))throw Error(L('数值特征含非数值：','Non-numeric feature value: ')+d.head[col]);
     const v=values.map(Number).sort((a,b)=>a-b);
     const cuts=new Set([.1,.25,.5,.75,.9].map(q=>v[Math.floor((v.length-1)*q)]));
     for(const cut of cuts)if(cut<v[v.length-1])splits.push({col:d.head[col],op:"<=",value:cut,test:i=>+rows[i][col]<=cut,yes:d.head[col]+'<='+cut,no:d.head[col]+'>'+cut});
   }else{
     const freq=new Map();values.forEach(v=>freq.set(v,(freq.get(v)||0)+1));
     for(const [v,n] of [...freq].sort((a,b)=>b[1]-a[1]).slice(0,8).sort((a,b)=>order(a[0],b[0])))if(n>=10&&n<all.length)splits.push({col:d.head[col],op:"=",value:v,test:i=>rows[i][col]===v,yes:d.head[col]+'='+v,no:d.head[col]+'<>'+v});
   }
 }
 let discoveryCap=Infinity;
 if(s.winsor){const sorted=all.map(i=>+rows[i][cols.y]).sort((a,b)=>a-b),j=.99*(sorted.length-1);
 discoveryCap=sorted[Math.floor(j)]+(j%1)*(sorted[Math.ceil(j)]-sorted[Math.floor(j)]);out.p99_discovery_cutoff=discoveryCap}
 const outcome=i=>Math.min(+rows[i][cols.y],discoveryCap);
 const armStats=train.map(ids=>{const m=moments();for(const i of ids)observe(m,outcome(i),s.den>=0?+rows[i][s.den]:1);return m});
 out.discovery_n=all.length;out.validation_n=hold.length;
 if(armStats.some(m=>m.d<=0))return {...out,status:'zero discovery denominator'};
 if(!splits.length)return {...out,status:'no_split'};
 for(const split of splits){
  const mask=Uint8Array.from(rows,(_,i)=>split.test(i));
  split.test=i=>mask[i];
 }
 const y=i=>{const m=armStats[+rows[i][cols.arm]],rate=m.y/m.d;
   return s.den>=0?rate+(+rows[i][cols.y]-rate*(+rows[i][s.den]))/m.d:outcome(i)};
 const surface=train.map((ids,a)=>baggedSurface(ids,y,splits,all,seed+a));
 let effects=i=>surface[1](i)-surface[0](i);
 if(s.model==='x'){
   const tau=train.map((ids,a)=>baggedSurface(ids,i=>a?y(i)-surface[0](i):surface[1](i)-y(i),splits,all,seed+2+a));
   effects=i=>r.planned*tau[0](i)+(1-r.planned)*tau[1](i);
 }
 const partition=fitTree(all,effects,splits,2,Math.max(30,Math.ceil(all.length/20)));
 if(!partition.split)return {...out,status:'no_split'};
 const leaves=[];
 function visit(node,path,conditions){
   if(!node.split){node.index=leaves.length;leaves.push({rule:path,conditions,count:0,groups:[[],[]]});return}
   const {col,op,value}=node.split;
   visit(node.left,[...path,node.split.yes],[...conditions,{column:col,op,value}]);
   visit(node.right,[...path,node.split.no],[...conditions,{column:col,op:op==="="?"<>":">",value}]);
 }
 visit(partition,[],[]);
 for(let i=0;i<rows.length;i++){let node=partition;while(node.split)node=node.split.test(i)?node.left:node.right;leaves[node.index].count++}
 if(leaves.some(l=>l.count<Math.ceil(rows.length/20)))return {...out,status:'no_split'};
 for(const i of hold){let node=partition;while(node.split)node=node.split.test(i)?node.left:node.right;leaves[node.index].groups[+rows[i][cols.arm]].push(i)}
 const alpha=.05/(s.looks?.length||1)/leaves.length;
 for(const leaf of leaves){
   const ns=leaf.groups.map(g=>g.length),v={rule:leaf.rule,conditions:leaf.conditions,share:leaf.count/rows.length,counts:ns,status:'small'};
   if(Math.min(...ns)>=20){
     const ms=leaf.groups.map(ids=>{const m=moments();for(const i of ids)observe(m,outcome(i),s.den>=0?+rows[i][s.den]:1);return m});
     const contrast=contrastMom(ms);if(!contrast){v.status='zero denominator';out.leaves.push(v);continue}
     const df=welchDF(ms.map(m=>ratioStat(m).variance*m.n),ns);
     const {effect:delta,variance,ci,p_value}=testEstimate(contrast,df,alpha);
     Object.assign(v,{effect:delta,interval:ci,variance,p_value,status:variance===0?'degenerate':ci[0]>0?'up':ci[1]<0?'down':'uncertain'});
   }if(v.status==='up'||v.status==='down')Object.defineProperty(v,'audit_ids',{value:leaf.groups.flat().map(i=>rows[i][cols.unit])});
   out.leaves.push(v);
 }
 return {...out,status:'estimated'};
}
function discoveryView(c){
 const labels={'zero discovery denominator':L('发现集中有一组分母为零。','Zero denominator in a discovery arm.'),'zero denominator':L('分母为零','Zero denominator'),off:L('未启用或未选择特征。','Disabled or no features selected.'),blocked:L('实验健康检查阻止效应推断。','Experiment health blocks effect estimation.'),small:L('样本不足：每组至少 80 条记录，验证叶内每组至少 20 条。','Requires 80 records per arm and 20 per arm within a validation leaf.'),no_split:L('当前特征未能形成可验证的人群划分。','Selected features produced no usable partition.'),up:L('指标上升','Increase'),down:L('指标下降','Decrease'),uncertain:L('未确定','Uncertain'),degenerate:L('组内方差为零，请复核','Zero within-arm variance; review')};
 const body=c.status!=='estimated'?'<p>'+labels[c.status]+'</p>':'<p>'+c.learner.toUpperCase()+'-Learner · '+L('种子 ','Seed ')+c.seed+' · '+L('发现集','Discovery')+' '+c.discovery_n+' · '+L('独立验证集','Holdout')+' '+c.validation_n+'</p>'+tbl([L('发现的规则','Discovered rule'),L('验证人数（对照 / 实验）','Holdout (control / treatment)'),L('原始均差','Raw difference'),L('校正区间','Adjusted interval'),L('方向','Direction')],c.leaves.map(v=>[v.rule.join(' ∧ '),v.counts.join(' / '),fmt(v.effect),v.interval?.map(fmt).join(' … ')||'—',labels[v.status]]))+'<p class="minor">'+L('先由 T/X-Learner 预测条件效应，再用深度 ≤ 2 的替代树提取规则，每个叶节点至少覆盖总体的 5%。按组随机留出一半验证，每个回归模型使用 60 棵自助采样树。叶节点采用 Welch t 区间，按节点数和计划查看次数校正。结果用于提出复验假设。','T/X-learners predict conditional effects; a depth ≤ 2 surrogate tree extracts rules covering at least 5% of all units per leaf. Half of each arm is held out. Each regression uses 60 bootstrap trees. Welch t intervals are adjusted for leaves and planned looks. Use findings as replication hypotheses.')+'</p>';
 return card(L('自动人群发现','Automatic segment discovery'),body);
}
