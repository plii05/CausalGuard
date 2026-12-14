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
