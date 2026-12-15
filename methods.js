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
