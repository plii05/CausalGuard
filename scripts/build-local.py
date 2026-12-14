"""Emit the dependency-free CLI and portable browser from the same audited sources."""
from pathlib import Path
import re
root=Path(__file__).resolve().parent.parent/'web'
def read(name):return (root/name).read_text()
def section(name,start,end):return read(name).split(start,1)[1].split(end,1)[0]
decision='function decision('+section('decision.js','function decision(','function decisionView')
discovery=read('discovery.js').split('function discoveryView')[0]
planning='function calculatePlan('+section('workflow.js','function calculatePlan(','function attachPlanner')
cli='#!/usr/bin/env node\nconst L=(zh,en)=>en;\n'+'\n'.join([read('engine.js'),read('inference.js'),decision,discovery,read('methods.js'),read('config.js'),planning])+'''
const fs=require('node:fs');
try{
 const [command,file,option,configPath]=process.argv.slice(2);
 if(command!=='run'||option!=='--config'||!configPath)throw Error('Usage: exp-review run data.csv --config experiment.yaml');
 const data=readCSV(fs.readFileSync(file,'utf8')),config=parseConfig(fs.readFileSync(configPath,'utf8'));
 const {c,s,p}=fromConfig(data,config),r=review(data,c,p,s);
 r.planning=config.planning&&r.effects?calculatePlan(r,config.planning.daily_users,config.planning.mde):null;
 console.log(JSON.stringify(r,null,2));
}catch(e){console.error(e.message);process.exitCode=2}
'''
(root/'exp-review.cjs').write_text(cli)
html=read('import.html').replace('<link rel="stylesheet" href="style.css">','<style>'+read('style.css')+'</style>')
html=re.sub(r'<a class="secondary" href="./">.*?</a>','',html).replace('href="./"','href="#"')
def inline(m):
 text=read(m[1])
 if m[1]=='import.js':
  text=text.replace("const res=await fetch('example.csv');if(!res.ok)throw Error(\"样例读取失败。\");return res.text()","return embeddedExample")
  text=text.replace('href="exp-review.cjs"', 'href="data:application/octet-stream;base64,'+b64(cli)+'"')
 return '<script>'+text.replace('</script','<\\/script')+'</script>'
from base64 import b64encode
import json
def b64(s):return b64encode(s.encode()).decode()
html=html.replace('href="example.csv" download','href="data:text/csv;base64,'+b64(read('example.csv'))+'" download="example.csv"')
html=html.replace('<script>bindPreferences()', '<script>const embeddedExample='+json.dumps(read('example.csv'))+';bindPreferences()')
html=re.sub(r'<script src="([^"]+)"></script>',inline,html)
html=re.sub('<a[^>]*href="offline.html"[^>]*>.*?</a>','',html)
(root/'offline.html').write_text(html)
