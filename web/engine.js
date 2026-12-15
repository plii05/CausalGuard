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
