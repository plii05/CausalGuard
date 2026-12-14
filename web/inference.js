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
