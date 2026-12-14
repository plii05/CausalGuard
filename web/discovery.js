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
   if(score>gain+1e-12){gain=score;best=split}
 }
 if(!best)return {mean};
 const left=[],right=[];for(const i of ids)(best.test(i)?left:right).push(i);
 return {split:best,left:fitTree(left,target,candidates,depth-1,minLeaf),right:fitTree(right,target,candidates,depth-1,minLeaf)};
}
function predict(tree,i){while(tree.split)tree=tree.split.test(i)?tree.left:tree.right;return tree.mean}
function discoverUploaded(d,cols,s,r){
 const out={learner:s.model,features:s.features.map(j=>d.head[j]),seed:42,leaves:[]};
 if(s.model==='off'||!s.features.length)return {...out,status:'off'};
 if(!r.effects)return {...out,status:'blocked'};
 if(s.features.length>8)throw Error(L('请选择最多 8 个实验前特征。','Select up to eight pre-assignment features.'));
 if(Math.min(...r.sizes)<80)return {...out,status:'small'};
 const rows=d.rows,arms=[[],[]],hold=[];
 rows.forEach((row,i)=>arms[Number(row[cols.arm])].push(i));
 const train=arms.map((ids,a)=>{seededShuffle(ids,42+a);const cut=Math.floor(ids.length/2);for(let k=cut;k<ids.length;k++)hold.push(ids[k]);return ids.slice(0,Math.min(2000,cut))});
 const all=train.flat(),splits=[];
 for(const col of s.features){
   if(rows.some(row=>row[col]===''))throw Error(L('人群特征含空值：','Missing segment feature: ')+d.head[col]);
   const values=all.map(i=>rows[i][col]);
   const numeric=values.every(v=>Number.isFinite(Number(v)));
   if(numeric){
     if(rows.some(row=>!Number.isFinite(Number(row[col]))))throw Error(L('数值特征含非数值：','Non-numeric feature value: ')+d.head[col]);
     const v=values.map(Number).sort((a,b)=>a-b);
     const cuts=new Set([.1,.25,.5,.75,.9].map(q=>v[Math.floor((v.length-1)*q)]));
     for(const cut of cuts)if(cut<v[v.length-1])splits.push({col:d.head[col],op:"<=",value:cut,test:i=>+rows[i][col]<=cut,yes:d.head[col]+' ≤ '+cut,no:d.head[col]+' > '+cut});
   }else{
     const freq=new Map();values.forEach(v=>freq.set(v,(freq.get(v)||0)+1));
     for(const [v,n] of [...freq].sort((a,b)=>b[1]-a[1]).slice(0,8))if(n>=10&&n<all.length)splits.push({col:d.head[col],op:"=",value:v,test:i=>rows[i][col]===v,yes:d.head[col]+' = '+v,no:d.head[col]+' ≠ '+v});
   }
 }
 let discoveryCap=Infinity;
 if(s.winsor){const sorted=all.map(i=>+rows[i][cols.y]).sort((a,b)=>a-b),j=.99*(sorted.length-1);
 discoveryCap=sorted[Math.floor(j)]+(j%1)*(sorted[Math.ceil(j)]-sorted[Math.floor(j)]);out.p99_discovery_cutoff=discoveryCap}
 const outcome=i=>Math.min(+rows[i][cols.y],discoveryCap);
 const armStats=train.map(ids=>{const m=moments();for(const i of ids)observe(m,outcome(i),s.den>=0?+rows[i][s.den]:1);return m});
 if(armStats.some(m=>m.d<=0))return {...out,status:'no_split'};
 const y=i=>{const m=armStats[+rows[i][cols.arm]],rate=m.y/m.d;
   return s.den>=0?rate+(+rows[i][cols.y]-rate*(+rows[i][s.den]))/m.d:outcome(i)};
 const surface=train.map(ids=>fitTree(ids,y,splits,3,Math.max(12,Math.floor(ids.length/30))));
 let effects=new Map(all.map(i=>[i,predict(surface[1],i)-predict(surface[0],i)]));
 if(s.model==='x'){
   const tau=train.map((ids,a)=>fitTree(ids,i=>a?y(i)-predict(surface[0],i):predict(surface[1],i)-y(i),splits,3,Math.max(12,Math.floor(ids.length/30))));
   effects=new Map(all.map(i=>[i,r.planned*predict(tau[0],i)+(1-r.planned)*predict(tau[1],i)]));
 }
 const partition=fitTree(all,i=>effects.get(i),splits,2,Math.max(30,Math.ceil(all.length*.05)));
 out.discovery_n=all.length;out.validation_n=hold.length;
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
 if(leaves.some(l=>l.count<Math.ceil(rows.length*.05)))return {...out,status:'no_split'};
 for(const i of hold){let node=partition;while(node.split)node=node.split.test(i)?node.left:node.right;leaves[node.index].groups[+rows[i][cols.arm]].push(i)}
 let low=0,high=8;for(let k=0;k<40;k++){const z=(low+high)/2;if(erfc(z/Math.sqrt(2))>.05/leaves.length/(s.looks?.length||1))low=z;else high=z}
 for(const leaf of leaves){
   const ns=leaf.groups.map(g=>g.length),v={rule:leaf.rule,conditions:leaf.conditions,share:leaf.count/rows.length,counts:ns,status:'small'};
   if(Math.min(...ns)>=20){
     const ms=leaf.groups.map(ids=>{const m=moments();for(const i of ids)observe(m,outcome(i),s.den>=0?+rows[i][s.den]:1);return m});
     const contrast=contrastMom(ms);if(!contrast){out.leaves.push(v);continue}
     const {effect:delta,variance}=contrast,radius=high*Math.sqrt(variance);
     Object.assign(v,{effect:delta,interval:[delta-radius,delta+radius],status:variance===0?'degenerate':delta-radius>0?'up':delta+radius<0?'down':'uncertain'});
   }if(v.status==='up'||v.status==='down')Object.defineProperty(v,'audit_ids',{value:leaf.groups.flat().map(i=>rows[i][cols.unit])});
   out.leaves.push(v);
 }
 return {...out,status:'estimated'};
}
function discoveryView(c){
 const labels={off:L('未启用或未选择特征。','Disabled or no features selected.'),blocked:L('实验健康检查阻止效应推断。','Experiment health blocks effect estimation.'),small:L('样本不足：每组至少 80 条记录，验证叶内每组至少 20 条。','Requires 80 records per arm and 20 per arm within a validation leaf.'),no_split:L('当前特征未能形成可验证的人群划分。','Selected features produced no usable partition.'),up:L('指标上升','Increase'),down:L('指标下降','Decrease'),uncertain:L('未确定','Uncertain'),degenerate:L('组内方差为零，请复核','Zero within-arm variance; review')};
 const body=c.status!=='estimated'?'<p>'+labels[c.status]+'</p>':'<p>'+c.learner.toUpperCase()+'-Learner · '+L('发现集','Discovery')+' '+c.discovery_n+' · '+L('独立验证集','Holdout')+' '+c.validation_n+'</p>'+tbl([L('发现的规则','Discovered rule'),L('验证人数（对照 / 实验）','Holdout (control / treatment)'),L('原始均差','Raw difference'),L('校正区间','Adjusted interval'),L('方向','Direction')],c.leaves.map(v=>[v.rule.join(' ∧ '),v.counts.join(' / '),fmt(v.effect),v.interval?.map(fmt).join(' … ')||'—',labels[v.status]]))+'<p class="minor">'+L('先由 T/X-Learner 预测条件效应，再用深度 ≤ 2 的替代树提取规则，每个叶节点至少覆盖总体的 5%。按组随机留出一半验证，发现集每组最多 2,000 人。叶节点区间采用 Bonferroni 校正的大样本正态近似。结果用于提出复验假设。','T/X-learners predict conditional effects; a depth ≤ 2 surrogate tree extracts rules covering at least 5% of all units per leaf. Half of each arm is held out, with at most 2,000 discovery units per arm. Leaf intervals use a Bonferroni-adjusted normal approximation. Use findings as replication hypotheses.')+'</p>';
 return card(L('自动人群发现','Automatic segment discovery'),body);
}
