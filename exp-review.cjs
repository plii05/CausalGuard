#!/usr/bin/env node
const L=(zh,en)=>en;
'use strict';
function readCSV(text){
  text=text.replace(/^\uFEFF/,'');
  const rows=[]; let row=[],field='',quoted=false,closed=false;
  function finish(){row.push(field.trim());field='';closed=false}
  function newline(){finish();if(row.length>1||row[0]!=='')rows.push(row);row=[]}
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++}else if(c==='"'){quoted=false;closed=true}else field+=c;continue}
    if(c===','){finish();continue}
    if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;newline();continue}
    if(closed)throw Error('引号结束后应为分隔符或换行。');
    if(c==='"'){if(field)throw Error('CSV 引号位置有误。');quoted=true}else field+=c;
  }
  if(quoted)throw Error('CSV 存在未闭合的引号。');
  newline();
  const head=rows.shift();
  if(!head||!rows.length||head.some(k=>!k)||new Set(head).size!==head.length)throw Error('请提供非空数据和唯一的列名。');
  if(rows.some(r=>r.length!==head.length))throw Error('存在列数与表头不符的记录。');
  return {head,rows};
}
function erfc(x){
  // Numerical Recipes approximation of the chi-square(1) upper tail.
  const t=1/(1+0.5*x);
  return Math.min(1,t*Math.exp(-x*x-1.26551223+t*(1.00002368+t*(.37409196+t*(.09678418+t*(-.18628806+t*(.27886807+t*(-1.13520398+t*(1.48851587+t*(-.82215223+t*.17087277))))))))));
}
// Match Python health(): sample variances for numeric covariates, one indicator
// per level for strata and other categorical features, even without a sign reversal.
function covariateBalance(data,c,features,sizes){
 const rows=[],names=new Set();
 function append(feature,means,variances){
  if(names.has(feature))throw Error(L('实验前特征名称重复：','Ambiguous covariate: ')+feature);
  names.add(feature);
  if(Math.min(...sizes)<2){
   rows.push({feature,means,smd:null,flagged:null});return;
  }
  const diff=means[1]-means[0],scale=Math.sqrt((variances[0]+variances[1])/2);
  const smd=scale?diff/scale:diff===0?0:null;
  rows.push({feature,means,smd,flagged:smd===null||Math.abs(smd)>=.1});
 }
 for(const j of new Set([c.base,...features,c.seg])){
  if(!(j>=0))continue;
  const name=data.head[j];
  if(data.rows.some(row=>row[j]===''))throw Error(L('实验前特征含空值：','Missing covariate: ')+name);
  if(j!==c.seg && data.rows.every(row=>Number.isFinite(Number(row[j])))){
   const stats=[{n:0,mean:0,m2:0},{n:0,mean:0,m2:0}];
   for(const row of data.rows){
    const g=stats[+row[c.arm]],value=+row[j],delta=value-g.mean;
    g.n++;g.mean+=delta/g.n;g.m2+=delta*(value-g.mean);
   }
   append(name,stats.map(g=>g.n?g.mean:null),stats.map(g=>g.n>1?g.m2/(g.n-1):null));
  }else{
   // No dense one-hot matrix: one pair of counts per category.
   const levels=new Map();
   for(const row of data.rows){
    const key=row[j];
    if(!levels.has(key))levels.set(key,[0,0]);
    levels.get(key)[+row[c.arm]]++;
   }
   for(const k of [...levels.keys()].sort()){
    const counts=levels.get(k),p=counts.map((n,a)=>sizes[a]?n/sizes[a]:null);
    append(name+'='+k,p,p.map((v,a)=>sizes[a]>1?v*(1-v)*sizes[a]/(sizes[a]-1):null));
   }
  }
 }
 return rows;
}
function imbalanceFlagged(report){
 return report.balance?.some(x=>x.flagged)??report.baseline?.flagged??false;
}
function analyzeCSV(data,cols,p){
  const keys=Object.values(cols).filter(i=>i>=0);
  if(new Set(keys).size!==keys.length)throw Error('各字段角色需使用不同列。');
  if(!(p>0&&p<1))throw Error('分流比例应大于 0 且小于 100%。');
  const n=data.rows.length;
  if(n*Math.min(p,1-p)<5)throw Error('卡方检验要求每组计划人数至少为 5。');
  const groups=[[],[]],ids=new Set(),strata=new Map();
  for(const [i,r] of data.rows.entries()){
    const fail=m=>{throw Error('数据记录 '+(i+1)+'：'+m)};
    const id=r[cols.unit],t=r[cols.arm],x=Number(r[cols.base]),y=Number(r[cols.y]);
    if(keys.some(j=>!r[j]))fail('所选字段含空值。');
    if(ids.has(id))fail('随机化单元重复。');ids.add(id);
    if(!['0','1'].includes(t)||!Number.isFinite(x)||!Number.isFinite(y))fail('请核对 0/1 分组、数值指标与基线。');
    const a=Number(t);groups[a].push({x,y});
    if(cols.seg>=0){const k=r[cols.seg];if(!strata.has(k))strata.set(k,[{n:0,sum:0},{n:0,sum:0}]);let g=strata.get(k)[a];g.n++;g.sum+=y}
  }
  const sizes=groups.map(g=>g.length),chi=(sizes[1]-n*p)**2/(n*p*(1-p)),pv=erfc(Math.sqrt(chi/2));
  const result={metric:data.head[cols.y],n,sizes,planned:p,chi2:chi,p_value:pv,srm:pv<.001};
  if(Math.min(...sizes)<2)return result;
  const means=groups.map(g=>({x:g.reduce((v,r)=>v+r.x,0)/g.length,y:g.reduce((v,r)=>v+r.y,0)/g.length}));
  let xx=0,xy=0;const vx=[0,0],vy=[0,0];
  groups.forEach((g,a)=>g.forEach(r=>{const x=r.x-means[a].x,y=r.y-means[a].y;xx+=x*x;xy+=x*y;vx[a]+=x*x/(g.length-1);vy[a]+=y*y/(g.length-1)}));
  const dx=means[1].x-means[0].x,dy=means[1].y-means[0].y,scale=Math.sqrt((vx[0]+vx[1])/2);
  result.baseline={means:means.map(v=>v.x),smd:scale?dx/scale:null,flagged:scale?Math.abs(dx/scale)>=.1:dx!==0};
  result.groups=means.map(v=>v.y);
  if(result.srm)return result;
  if(strata.size){
    const levels=Array.from(strata,([label,gs])=>({label,n:gs.map(g=>g.n),effect:gs.every(g=>g.n)?gs[1].sum/gs[1].n-gs[0].sum/gs[0].n:null}));
    const overlap=levels.every(l=>l.effect!==null);
    result.strata={levels,standardized:overlap?levels.reduce((s,l)=>s+l.effect*(l.n[0]+l.n[1])/n,0):null,reversal:overlap?(levels.length>1&&levels.every(l=>dy*l.effect<0)):null};
  }
  const vr=vy[0]/sizes[0]+vy[1]/sizes[1];let theta=xx?xy/xx:0,va=0,valid=xx>0;
  if(valid)groups.forEach((g,a)=>g.forEach(r=>{
    const x=r.x-means[a].x,h=1/g.length+x*x/xx;
    if(h>=1-1e-12){valid=false;return}
    const w=(2*a-1)/g.length-dx*x/xx;
    va+=w*w*(r.y-means[a].y-theta*x)**2/(1-h);
  }));
  if(!valid){theta=0;va=vr}
  const estimate=(effect,variance)=>({effect,variance,ci:[effect-1.959964*Math.sqrt(variance),effect+1.959964*Math.sqrt(variance)]});
  const residualVars=groups.map((g,a)=>g.reduce((sum,r)=>sum+((r.y-means[a].y)-theta*(r.x-means[a].x))**2,0)/(g.length-1));
  result.arm_variances={raw:vy,adjusted:residualVars};
  result.effects={raw:estimate(dy,vr),adjusted:estimate(dy-theta*dx,va),theta,hc2:valid,saving:vr?1-va/vr:null};
  return result;
}

// Student t two-sided tail via the regularized incomplete beta continued fraction.
function logGamma(x){
 const coeff=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,
  12.507343278686905,-.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];
 let sum=.9999999999998099;
 coeff.forEach((v,i)=>sum+=v/(x+i));
 return .5*Math.log(2*Math.PI)+(x-.5)*Math.log(x+6.5)-(x+6.5)+Math.log(sum);
}
function betaFraction(a,b,x){
 const safe=v=>Math.abs(v)<1e-290?1e-290:v;
 let c=1,d=1/safe(1-(a+b)*x/(a+1)),h=d;
 for(let m=1;m<=500;m++){
  const u=a+2*m;
  for(const v of [m*(b-m)*x/((u-1)*u),-(a+m)*(a+b+m)*x/(u*(u+1))]){
   d=1/safe(1+v*d);c=safe(1+v/c);h*=c*d;
  }
  if(Math.abs(c*d-1)<1e-13)return h;
 }
 throw Error(L('区间计算未收敛。','Interval calculation did not converge.'));
}
function studentP(t,df){
 const a=df/2,b=.5,x=df/(df+t*t);
 if(x===0||x===1)return x;
 const scale=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log1p(-x));
 return x<(a+1)/(a+b+2)?scale*betaFraction(a,b,x)/a:1-scale*betaFraction(b,a,1-x)/b;
}
function tCritical(alpha,df){
 let lo=0,hi=2;
 while(studentP(hi,df)>alpha)hi*=2;
 for(let i=0;i<48;i++){
  const m=(lo+hi)/2;
  if(studentP(m,df)>alpha)lo=m;else hi=m;
 }
 return hi;
}
function welchDF(variances,sizes){
 const parts=variances.map((v,i)=>v/sizes[i]),sum=parts[0]+parts[1];
 return sum?1/parts.reduce((v,p,i)=>v+(p/sum)**2/(sizes[i]-1),0):null;
}
function testEstimate(est,df,alpha){
 const se=Math.sqrt(est.variance);
 const radius=se?tCritical(alpha,df)*se:0;
 return {...est,ci:[est.effect-radius,est.effect+radius],p_value:se?studentP(est.effect/se,df):null};
}
function testPlan(n,p,s){
 const sizes=s.looks??[n],family_size=1+(s.secondary||[]).length+s.guards.length;
 if(!Array.isArray(sizes)||!sizes.includes(n)||sizes.some((v,i)=>!Number.isSafeInteger(v)||
    Math.min(v*p,v-v*p)<5||(i>0&&v<=sizes[i-1])))
  throw Error(L('节点须为递增的累计人数，包含当前行数，每组计划人数至少为 5。','Use increasing cumulative sizes including the current row count, with at least five expected units per arm.'));
 return {sizes,current:sizes.indexOf(n)+1,family_size,alpha:.05,interval_alpha:.05/(family_size*sizes.length)};
}
function holmLooks(rows,looks){
 let floor=0;
 const sorted=rows.filter(r=>r.p_value!==null).sort((a,b)=>a.p_value-b.p_value);
 rows.forEach(r=>r.holm_looks_p=null);
 sorted.forEach((r,i)=>{
  floor=Math.max(floor,(rows.length-i)*r.p_value);
  r.holm_looks_p=Math.min(1,floor*looks);
 });
}
function influence(data,c,s,r){
 const totals=[{y:0,d:0},{y:0,d:0}];
 const weight=row=>s.den<0?1:+row[s.den];
 for(const row of data.rows){
  const g=totals[+row[c.arm]];g.y+=+row[c.y];g.d+=weight(row);
 }
 if(s.den>=0)r.ratio=totals.map(g=>({numerator:g.y,denominator:g.d,value:g.y/g.d}));
 const raw=r.effects.raw.effect,adj=r.effects.adjusted.effect;
 let min=Infinity,max=-Infinity,missing=0;
 for(const row of data.rows){
  const a=+row[c.arm],g=totals[a],d=g.d-weight(row);
  if(d<=0){missing++;continue}
  const value=raw+(2*a-1)*((g.y-row[c.y])/d-g.y/g.d);
  min=Math.min(min,value);max=Math.max(max,value);
 }
 const signChanged=v=>Math.sign(v)!==Math.sign(raw);
 return {adjustment_shift:adj-raw,adjustment_sign_change:signChanged(adj),
  raw_deletion_range:min===Infinity?null:[min,max],undefined_deletions:missing,
  deletion_sign_change:min===Infinity?null:signChanged(min)||signChanged(max)};
}
function infer(r,data,primaryData,c,s){
 if(!r.effects)return;
 const t=r.testing,alpha=t.interval_alpha;
 const estimate=(report,key)=>{
  const df=key==='adjusted'&&report.effects.hc2?report.n-3:welchDF(report.arm_variances.raw,report.sizes);
  return testEstimate(report.effects[key],df,alpha);
 };
 for(const key of ['raw','adjusted'])r.effects[key]=estimate(r,key);
 r.metrics=[{metric:r.metric,role:'primary',...r.effects.adjusted}];
 for(const [role,cols] of [['secondary',s.secondary||[]],['guard',s.guards.map(g=>g.column)]]){
  for(const y of cols){
   const report=analyzeCSV(data,{...c,y},r.planned);
   r.metrics.push({metric:report.metric,role,...estimate(report,role==='guard'?'raw':'adjusted')});
  }
 }
 holmLooks(r.metrics,t.sizes.length);
 for(const m of r.metrics)m.excludes_zero=m.p_value!==null&&(m.ci[0]>0||m.ci[1]<0);
 t.stage=t.current===t.sizes.length?'final':'interim';
 t.boundary_crossed=r.metrics[0].excludes_zero;
 r.sensitivity=influence(primaryData,c,s,r);
}
function nextDecision(r,s){
 if(!r.effects)return 'blocked';
 const b=r.business.status;
 if(['review','breach'].includes(b))return b;
 const est=r.metrics[0];
 if(est.variance<=0)return 'insufficient';
 if(est.excludes_zero&&(s.direction==='down'?est.effect>0:est.effect<0))return 'harm';
 if(b==='isolate'||b==='missed')return b;
 if(r.testing.stage==='interim')return est.excludes_zero&&['met','unset'].includes(b)?'early':'continue';
 return est.excludes_zero&&['met','unset'].includes(b)?'benefit':'insufficient';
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
 result.status=guard==='breach'?'breach':(imbalanceFlagged(r)||r.strata?.reversal===null||r.strata?.reversal)?'review':primary==='missed'?'missed':primary==='met'&&guard!=='uncertain'?'met':primary==='unset'&&!guard?'unset':'uncertain';
 return result;
}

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

// Bivariate online moments for a user-level numerator and denominator.
function moments(){return {n:0,y:0,d:0,yy:0,dd:0,yd:0}}
function observe(m,y,d){
 const dy=y-m.y,dd=d-m.d;
 m.n++;m.y+=dy/m.n;m.d+=dd/m.n;m.yy+=dy*(y-m.y);m.dd+=dd*(d-m.d);m.yd+=dy*(d-m.d);
}
function ratioStat(m){
 if(m.n<2||m.d<=0)return null;
 const value=m.y/m.d;
 const variance=Math.max(0,m.yy-2*value*m.yd+value*value*m.dd)/((m.n-1)*m.n*m.d*m.d);
 return {value,variance};
}
function interval(value,v,z=1.95996398454){const width=z*Math.sqrt(v);return {effect:value,variance:v,ci:[value-width,value+width]}}
function contrastMom(ms){
 const a=ratioStat(ms[0]),b=ratioStat(ms[1]);
 return a&&b?interval(b.value-a.value,a.variance+b.variance):null;
}
function critical(k){let lo=0,hi=9;for(let i=0;i<45;i++){const m=(lo+hi)/2;if(erfc(m/Math.SQRT2)>.05/k)lo=m;else hi=m}return hi}
function measure(data,c,den){
 const m=[moments(),moments()],levels=new Map();
 for(const row of data.rows){
   const a=+row[c.arm],y=+row[c.y],d=den<0?1:+row[den];
   if(den>=0&&(row[den]===''||!Number.isFinite(d)||d<0))throw Error(L('分母必须为非负有限数值。','Denominators must be finite and nonnegative.'));
   observe(m[a],y,d);
   if(c.seg>=0){const k=row[c.seg];if(!levels.has(k))levels.set(k,[moments(),moments()]);observe(levels.get(k)[a],y,d)}
 }return {m,levels};
}
function capped(data,c){
 const v=data.rows.map(r=>+r[c.y]).sort((a,b)=>a-b),pos=.99*(v.length-1),i=Math.floor(pos),cap=v[i]+(pos-i)*(v[Math.ceil(pos)]-v[i]);
 const rows=data.rows.map(row=>{if(+row[c.y]<=cap)return row;const copy=row.slice();copy[c.y]=String(cap);return copy});
 return {data:{head:data.head,rows},cap,changed:rows.filter((r,i)=>r!==data.rows[i]).length};
}
function exposureReport(data,c,col,itt,den){
 const m=[moments(),moments()];
 for(const row of data.rows){
   if(!['0','1'].includes(row[col]))throw Error(L('实际触达列必须为 0/1。','Exposure must be coded 0/1.'));
   observe(m[+row[c.arm]],+row[c.y],+row[col]);
 }
 const gap=m[1].d-m[0].d,v=m.reduce((t,g)=>t+g.dd/(g.n*(g.n-1)),0);
 const out={rates:m.map(g=>g.d),first_stage:interval(gap,v),itt,status:'estimated'};
 if(den>=0)return {...out,status:'ratio_itt'};
 if(gap<=0||gap*gap<10*v)return {...out,status:'weak'};
 const beta=itt.effect/gap;
 const vb=m.reduce((sum,g)=>sum+Math.max(0,g.yy-2*beta*g.yd+beta*beta*g.dd)/((g.n-1)*g.n*gap*gap),0);
 return {...out,cace:interval(beta,vb)};
}
function trendReport(data,c,col,den,dir){
 const values=data.rows.map(r=>r[col]),numeric=values.every(v=>/^\d+$/.test(v));
 const stamp=v=>numeric?+v:Date.parse(v+'T00:00:00Z');
 if(!numeric&&values.some(v=>!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(stamp(v))||new Date(stamp(v)).toISOString().slice(0,10)!==v))throw Error(L('时间列需要统一的 YYYY-MM-DD 或整数天。','Use YYYY-MM-DD dates or integer day indices.'));
 const groups=new Map();
 data.rows.forEach((row,i)=>{const k=String(numeric?+values[i]:values[i]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row)});
 const keys=[...groups.keys()].sort((a,b)=>stamp(a)-stamp(b));
 const cumulative=[moments(),moments()],halves=[[moments(),moments()],[moments(),moments()]],points=[];
 keys.forEach((k,j)=>{const daily=[moments(),moments()],half=halves[+(j>=Math.floor(keys.length/2))];
  for(const row of groups.get(k)){const arm=+row[c.arm],d=den<0?1:+row[den];for(const g of [daily,cumulative,half])observe(g[arm],+row[c.y],d)}
  points.push({day:k,n:groups.get(k).length,daily:contrastMom(daily),cumulative:contrastMom(cumulative)});
 });
 const [early,late]=halves.map(contrastMom);
 const test=keys.length>=4&&early&&late?interval((dir==='down'?-1:1)*(late.effect-early.effect),late.variance+early.variance):null;
 return {points,early,late,late_minus_early_benefit:test,attenuation:test?test.ci[1]<0&&test.variance>0&&early.effect*(dir==='down'?-1:1)>0:null};
}
function jointDecision(r,data,c,s){
 const guards=s.guards;
 const b=decision(r,data,c,{...s,guard:-1});
 b.guards=[];b.family_size=r.testing.family_size;
 if(!r.effects){b.guards=guards.map(g=>({metric:data.head[g.column],direction:g.direction,tolerance:g.tolerance,status:'blocked'}));return b}

 function assess(est,dir,floor,isGuard){
   const x={ci:dir==='down'?[-est.ci[1],-est.ci[0]]:est.ci};
   return {benefit_interval:x.ci,status:floor===null?'unset':est.variance<=0?'uncertain':x.ci[0]>=floor?(isGuard?'within':'met'):x.ci[1]<floor?(isGuard?'breach':'missed'):'uncertain'};
 }
 Object.assign(b.primary,assess(r.effects.adjusted,s.direction,b.primary.minimum,false));
 for(const g of guards){
   if(g.tolerance===''||!Number.isFinite(+g.tolerance)||+g.tolerance<0)throw Error(L('每个保护指标都需要非负容忍值。','Every guardrail needs a nonnegative tolerance.'));
   const est=r.metrics.find(m=>m.role==='guard'&&m.metric===data.head[g.column]);
   b.guards.push({metric:data.head[g.column],direction:g.direction,tolerance:+g.tolerance,effect:est.effect,...assess(est,g.direction,-g.tolerance,true)});
 }
 const bad=r.discovery.leaves.some(v=>v.status===(s.direction==='down'?'up':'down'));
 b.segment_warning=bad;
 b.status=b.guards.some(g=>g.status==='breach')?'breach':r.sensitivity.undefined_deletions||imbalanceFlagged(r)||r.strata?.reversal===null||r.strata?.reversal?'review':bad?'isolate':b.primary.status==='missed'?'missed':b.primary.status==='met'&&b.guards.every(g=>g.status==='within')?'met':b.primary.status==='unset'&&b.guards.every(g=>g.status==='within')?'unset':'uncertain';
 return b;
}
function review(data,c,p,s){
 const deny=[c.arm,c.unit,c.y,s.den,s.exposure,s.day,...(s.secondary||[]),...s.guards.map(g=>g.column)].filter(j=>j>=0);
 if(new Set(deny).size!==deny.length||deny.includes(c.base)||deny.includes(c.seg)||s.features.some(j=>deny.includes(j)))throw Error(L('列角色冲突：结果、触达、时间和保护指标不能兼作实验前特征。','Conflicting roles: outcomes, exposure, time and guardrails cannot be baseline features.'));
 let d=data,r=analyzeCSV(data,c,p);
 if(s.winsor){
   if(s.den>=0)throw Error(L('P99 缩尾只用于用户均值指标。','P99 capping applies to per-user mean outcomes.'));
   const cap=capped(data,c),before=r.effects?.raw;d=cap.data;r=analyzeCSV(d,c,p);
   r.winsor={cutoff:cap.cap,changed:cap.changed,before,after:r.effects?.raw,reduction:before?.variance?1-r.effects.raw.variance/before.variance:null};
 }
 if(s.den>=0){
   const {m,levels}=measure(d,c,s.den);
   if(m.some(g=>g.n&&g.d<=0))throw Error(L('至少一组分母总和为零。','An arm has a zero total denominator.'));
   r.metric=d.head[c.y]+' / '+d.head[s.den];r.groups=m.map(g=>g.n&&g.d?g.y/g.d:null);
   if(r.effects){
     const lin={head:d.head,rows:d.rows.map(row=>{const a=+row[c.arm],ratio=r.groups[a],copy=row.slice();copy[c.y]=String(ratio+(+row[c.y]-ratio*(+row[s.den]))/m[a].d);return copy})};
     const adj=analyzeCSV(lin,c,p);
     r.effects=adj.effects;r.effects.raw=contrastMom(m);r.arm_variances=adj.arm_variances;
   }
   if(r.strata){const crude=r.groups[1]-r.groups[0];for(const l of r.strata.levels){const arms=levels.get(l.label);l.effect=arms.every(g=>g.n&&g.d>0)?arms[1].y/arms[1].d-arms[0].y/arms[0].d:null}
     const ls=r.strata.levels,ok=ls.every(l=>l.effect!==null);r.strata.standardized=ok?ls.reduce((n,l)=>n+l.effect*(l.n[0]+l.n[1])/r.n,0):null;r.strata.reversal=ok?ls.length>1&&ls.every(l=>l.effect*crude<0):null}
 }
 r.balance=covariateBalance(data,c,s.features,r.sizes);
 r.metric_type=s.den>=0?'ratio':'mean';
 r.testing=testPlan(r.n,p,s);
 infer(r,data,d,c,s);
 r.discovery=discoverUploaded(data,c,s,r);
 r.business=jointDecision(r,data,c,s);
 r.recommendation=nextDecision(r,s);
 if(r.effects&&s.exposure>=0)r.exposure=exposureReport(d,c,s.exposure,r.effects.raw,s.den);
 if(r.effects&&s.day>=0)r.trend=trendReport(d,c,s.day,s.den,s.direction);
 return r;
}

function exportConfig(head,c,p,s,planning){
 return {version:1,looks:s.looks??null,secondary:(s.secondary||[]).map(i=>head[i]),columns:Object.fromEntries(Object.entries(c).map(([k,i])=>[k,head[i]??null])),allocation:p,
 metric:{type:s.den<0?'mean':'ratio',denominator:head[s.den]??null,p99:s.winsor},exposure:head[s.exposure]??null,day:head[s.day]??null,
 primary:{direction:s.direction,minimum:s.min===''?null:+s.min},guardrails:s.guards.map(g=>({column:head[g.column],direction:g.direction,tolerance:+g.tolerance})),
 segments:{model:"bagged-cart-v1",seed:s.seed??42,learner:s.model,features:s.features.map(i=>head[i])},planning:planning?{mde:planning.mde,daily_users:planning.daily_users}:null};
}
function fromConfig(d,k){
 function col(name,optional=false){if(name===null&&optional)return -1;const j=d.head.indexOf(name);if(j<0)throw Error('Unknown column: '+name);return j}
 if(k.version!==1||!['mean','ratio'].includes(k.metric.type)||!['off','t','x'].includes(k.segments.learner))throw Error('Unsupported configuration');
 const c=Object.fromEntries(['unit','arm','y','base','seg'].map(key=>[key,col(k.columns[key],key==='seg')]));
 if(k.segments.model&&k.segments.model!=='bagged-cart-v1')throw Error('Unsupported discovery model');
 const s={seed:k.segments.seed??42,looks:k.looks??null,secondary:(k.secondary||[]).map(name=>col(name)),direction:k.primary.direction,min:k.primary.minimum??'',den:k.metric.type==='ratio'?col(k.metric.denominator):-1,winsor:k.metric.p99,
 exposure:col(k.exposure,true),day:col(k.day,true),model:k.segments.learner,features:k.segments.features.map(f=>col(f)),
 guards:k.guardrails.map(g=>({...g,column:col(g.column)}))};
 if(![s.direction,...s.guards.map(g=>g.direction)].every(v=>['up','down'].includes(v)))throw Error('Invalid metric direction');
 return {c,s,p:k.allocation};
}
// YAML 1.2 block mapping with JSON flow values. The standalone runner parses this exported dialect.
function yamlText(config){return Object.entries(config).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n'}
function parseConfig(text){
 const config=Object.create(null);
 for(const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
   if(!line.trim()||line.trim().startsWith('#'))continue;
   const m=/^([a-z_]+):\s*(.+)$/.exec(line);if(!m||Object.hasOwn(config,m[1]))throw Error('Invalid exported YAML mapping');
   config[m[1]]=JSON.parse(m[2]);
 }return config;
}
function segmentFile(leaf){
 const conditions=leaf.conditions;
 const where=conditions.map(q=>'"'+q.column.replaceAll('"','""')+'" '+q.op+' '+(typeof q.value==='number'?String(q.value):"'"+q.value.replaceAll("'","''")+"'")).join(' AND ');
 return {logic:'AND',conditions,sql_dialect:'ANSI SQL; numeric predicates assume numeric warehouse columns',sql_where:'WHERE '+where,
 validation_user_ids:leaf.audit_ids,group_effect:leaf.effect,interval:leaf.interval,counts:leaf.counts,population_share:leaf.share};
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

const fs=require('node:fs');
try{
 const [command,file,option,configPath]=process.argv.slice(2);
 if(command!=='run'||option!=='--config'||!configPath)throw Error('Usage: exp-review run data.csv --config experiment.yaml');
 const data=readCSV(fs.readFileSync(file,'utf8')),config=parseConfig(fs.readFileSync(configPath,'utf8'));
 const {c,s,p}=fromConfig(data,config),r=review(data,c,p,s);
 r.planning=config.planning&&r.effects?calculatePlan(r,config.planning.daily_users,config.planning.mde):null;
 console.log(JSON.stringify(r,null,2));
}catch(e){console.error(e.message);process.exitCode=2}
