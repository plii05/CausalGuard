const staticEnglish = {"统计可靠性验证":"Statistical reliability","误报、检出与受损人群识别 →":"False alarms, power and segment recovery →","真实案例 · Cookie Cats":"Real experiment · Cookie Cats","90,189 名玩家 · 第 30 关还是第 40 关？ →":"90,189 players · Level 30 or 40? →","1. 选择场景 → 2. 查看健康 → 3. 检查效应 → 4. 验证人群 → 5. 规划下一步":"1. Choose scenario → 2. Check health → 3. Estimate effects → 4. Validate segments → 5. Plan next steps","点击率实验 · 分次检验":"Click-through experiment · Planned looks","3 个查看节点 · 3 项指标 · 敏感性分析 →":"3 looks · 3 metrics · Sensitivity analysis →","运行点击率案例":"Run click-through example","离线工作台":"Offline workspace","CausalGuard · 实验诊断工作台": "CausalGuard · Experiment diagnostics", "上传 CSV": "Upload CSV", "实验诊断工作台": "Experiment diagnostics", "模拟实验场景": "Example scenario", "留存策略 · 人群效应": "Retention strategy · Segment effects", "曝光日志 · 分流异常": "Exposure logs · Allocation mismatch", "人群构成 · 辛普森反转": "Population mix · Simpson’s paradox", "流量分配": "Traffic allocation", "效应分析": "Effect analysis", "实验健康": "Experiment health", "样本规划": "Sample planning", "模拟数据 · 固定观察窗口 · 双组随机实验诊断": "Simulated data · Fixed horizon · Two-arm experiments", "上传 CSV · CausalGuard": "Upload CSV · CausalGuard", "返回模拟实验": "Back to examples", "选择 CSV，指定指标与分组，在浏览器内完成诊断。文件仅在当前页面内处理。": "Choose a CSV and map your outcome and assignment columns. Your file is processed locally in this browser.", "实验数据": "Experiment data", "UTF-8 CSV，每个随机化单元一行。分组用 0 / 1，结果与实验前基线均为数值。上限 5 MB。": "UTF-8 CSV, one row per randomized unit. Use 0 or 1 for assignment and numeric values for the outcome and baseline. Maximum size 5 MB.", "选择本地 CSV": "Choose a local CSV", "载入示例数据": "Load example data", "下载 CSV 样例": "Download sample CSV", "字段与实验设计": "Columns and experiment design", "计划实验组占比（%）": "Planned treatment allocation (%)", "运行诊断": "Run diagnostics"};
function readPref(key){try{return localStorage.getItem('causalguard.'+key)}catch{return null}}
function savePref(key,value){try{localStorage.setItem('causalguard.'+key,value)}catch{}}
const root=document.documentElement;
root.lang=readPref('language')==='en'?'en':'zh-CN';
root.dataset.theme=readPref('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
function isEnglish(){return root.lang==='en'}
function L(zh,en){return isEnglish()?en:zh}
function bindPreferences(){
  const walker=document.createTreeWalker(document,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()){
    const node=walker.currentNode, source=node.data;
    if(Object.hasOwn(staticEnglish,source))nodes.push({node,source});
  }
  const lang=document.getElementById('lang'), theme=document.getElementById('theme');
  function refresh(){
    nodes.forEach(({node,source})=>{node.data=L(source,staticEnglish[source])});
    document.querySelectorAll('[data-en-aria]').forEach(n=>n.setAttribute('aria-label',L('诊断视图',n.dataset.enAria)));
    lang.textContent=L('English','中文');
    lang.setAttribute('lang',L('en','zh-CN'));
    theme.textContent=root.dataset.theme==='light'?L('深色','Dark'):L('浅色','Light');
    theme.setAttribute('aria-label',root.dataset.theme==='light'?L('切换为深色主题','Switch to dark theme'):L('切换为浅色主题','Switch to light theme'));
  }
  lang.onclick=()=>{root.lang=L('en','zh-CN');savePref('language',root.lang);refresh();window.dispatchEvent(new Event('cg-language'))};
  theme.onclick=()=>{root.dataset.theme=root.dataset.theme==='light'?'dark':'light';savePref('theme',root.dataset.theme);refresh()};
  refresh();
}
