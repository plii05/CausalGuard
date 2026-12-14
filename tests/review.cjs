const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),cp=require('child_process');
process.chdir(require('node:path').join(__dirname,'../web'));
const temp=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'exp-review-'));
const configFile=require('node:path').join(temp,'experiment.yaml');
const src=['engine','inference','config','methods','decision','discovery','workflow'].map(n=>fs.readFileSync(n+'.js','utf8')).join('\n');
vm.runInNewContext(src+`
const d=readCSV(csv), c={unit:0,arm:1,y:4,base:2,seg:3},s={den:-1,winsor:false,exposure:9,day:10,direction:'up',min:'0.02',guards:[{column:5,direction:'down',tolerance:.01}],model:'t',features:[2,3]};
const k=exportConfig(d.head,c,.5,s,{mde:.02,daily_users:1000});const cfg=parseConfig(yamlText(k)),map=fromConfig(d,cfg),r=review(d,c,.5,s);
assert.equal(r.business.status,'isolate');assert.equal(r.business.family_size,2);
assert.equal(r.exposure.status,'estimated');assert(r.trend.points.length===14);
const v=r.discovery.leaves.find(v=>v.audit_ids);assert(v);const f=segmentFile(v);assert(f.sql_where.startsWith('WHERE '));assert.equal(f.validation_user_ids.length,v.counts[0]+v.counts[1]);assert(!JSON.stringify(r).includes('audit_ids'));
const risk=review(d,{...c,y:8},.5,{...s,winsor:true});
assert(risk.winsor.reduction>0&&risk.discovery.p99_discovery_cutoff>0);
const weak={...d,rows:d.rows.map(row=>{const a=row.slice();a[9]='0';return a})};assert.equal(review(weak,c,.5,s).exposure.status,'weak');
const same=review(d,c,.05,s);assert(same.srm&&!same.exposure&&same.business.status==='blocked');
assert(!same.strata&&!same.effects);
const missing={...d,rows:d.rows.map(row=>{const a=row.slice();a[3]=a[1];return a})};
assert.equal(review(missing,c,.5,{...s,guards:[],model:"off"}).business.status,"review");
const trend={...d,rows:d.rows.map((row,i)=>{const a=row.slice();a[4]=String((+a[10]<=7?+a[1]*3:0)+(i%3));return a})};assert.equal(review(trend,c,.5,s).trend.attenuation,true);
fs.writeFileSync(configFile,yamlText(k));const cli=JSON.parse(cp.execFileSync(process.execPath,['exp-review.cjs','run','example.csv','--config',configFile],{encoding:'utf8'}));assert.equal(JSON.stringify(cli.effects),JSON.stringify(r.effects));assert.equal(JSON.stringify(cli.business),JSON.stringify(r.business));assert.equal(JSON.stringify(cli.discovery),JSON.stringify(r.discovery));
console.log({status:r.business.status,cap:risk.winsor.reduction,ids:f.validation_user_ids.length,cli:'matched'});
`,{csv:fs.readFileSync('example.csv','utf8'),L:(z,e)=>e,console,fs,assert,cp,process,configFile})

// Compare the static demo against the same decision cases as the Python API.
const ui = fs.readFileSync('ui.js', 'utf8').split("$('scene').onchange")[0];
const fixtures = require('./recommendations.json');
vm.runInNewContext(fs.readFileSync('data.js','utf8') + '\n' + ui + `
for (const [direction, ci, segment, expected] of fixtures) {
  const r = {metadata:{direction}, cuped:{adjusted:{ci}}, cate:{segments:[{direction:segment}]}};
  assert.equal(recommendLabel(r)[0], expected);
}
for (const key of ['t','x']) {
  const labels = cases.map(scene => recommendLabel(scene[key])[0]);
  assert.equal(labels.join(), 'Hold rollout,Investigate,Investigate');
}
`, {assert, fixtures, L:(zh,en)=>en});

// Frozen Python diagnose() outputs for examples/planned_looks.py.
const reference = require('./ctr-reference.json');
vm.runInNewContext(src+`
const data=readCSV(csv), c={unit:0,arm:1,y:6,base:2,seg:3};
const s={den:7,winsor:false,exposure:-1,day:-1,direction:'up',min:'0',guards:[],
         model:'t',features:[2,3],secondary:[4,5],looks:[1000,2000,4000]};
function compare(actual,expected,key=''){
 if(typeof expected==='number'){
  const limit=Math.max(1e-32,Math.abs(expected)*1e-7);
  assert(Math.abs(actual-expected)<=limit,key+' '+actual+' vs '+expected);
 }else if(expected && typeof expected==='object'){
  for(const [k,v] of Object.entries(expected))compare(actual[k],v,key+'.'+k);
 }else assert.equal(actual,expected,key);
}
for(const [i,n] of s.looks.entries()){
 const d={head:data.head,rows:data.rows.slice(0,n)};
 const result=review(d,c,.5,s);
 compare(result,reference[i]);
 assert.equal(result.recommendation,i===2?'benefit':'early');
 const config=exportConfig(d.head,c,.5,s,null);
 const parsed=fromConfig(d,parseConfig(yamlText(config)));
 assert.equal(JSON.stringify(review(d,parsed.c,parsed.p,parsed.s)),JSON.stringify(result));
 if(i===2){
  fs.writeFileSync(configFile,yamlText(config));
  const cli=JSON.parse(cp.execFileSync(process.execPath,['exp-review.cjs','run','example.csv','--config',configFile],{encoding:'utf8'}));
  compare(cli,reference[i]);
 }
}
assert.throws(()=>review(data,c,.5,{...s,looks:[500,2000]}));
assert.throws(()=>review(data,c,.5,{...s,looks:[4000,4000]}));
assert.throws(()=>review(data,c,.5,{...s,secondary:[7]}));
const blocked=review(data,c,.1,s);
assert(blocked.srm&&!blocked.sensitivity&&!blocked.metrics&&!blocked.ratio);
const tiny={head:data.head,rows:data.rows.map(row=>{const a=row.slice();if(a[1]==='1')a[7]='0';return a})};
assert.throws(()=>review(tiny,c,.5,s));
tiny.rows.find(row=>row[1]==='1')[7]='1';
const unstable=review(tiny,c,.5,s);
assert.equal(unstable.sensitivity.undefined_deletions,1);
assert.equal(unstable.recommendation,'review');
const neutral={head:data.head,rows:data.rows.map((row,i)=>{const a=row.slice();a[1]=String(i%2);a[2]='0';a[6]=String((i>>1)%3);a[7]='1';return a})};
const interim=review(neutral,{...c,seg:-1},.5,{...s,model:'off',looks:[4000,8000]});
assert.equal(interim.recommendation,'continue');
assert.equal(interim.metrics[0].holm_looks_p,1);
console.log('Three looks matched Python estimates, intervals, p-values, ratios and deletion ranges.');
`,{csv:fs.readFileSync('example.csv','utf8'),L:(z,e)=>e,console,fs,assert,cp,process,configFile,reference});
fs.rmSync(temp,{recursive:true});
