(()=>{
const root=document.getElementById('riskLab')
const $=s=>root.querySelector(s)
const price=v=>v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const pct=v=>(v>0?'+':'')+v.toFixed(2)+'%'
const rate=s=>s?(100*s.wins/s.n).toFixed(2)+'%':'—'
const names=['标普 500','纳斯达克综合','美元指数 DXY'], assets=['QQQ','SPY','BTC']
const flags=k=>[!!(k&4),!!(k&2),!!(k&1)]
const desc=k=>k===8?'全部周次':flags(k).map((v,j)=>['标普','纳指','美元'][j]+(v!==(j===2)?'强':'弱')).join(' · ')
const score=k=>flags(k).filter(Boolean).length
const table=(heads,body)=>'<div class="rx-scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>'
function spark(h,m){
 const min=Math.min(...h,m),range=Math.max(...h,m)-min||1,y=x=>42-(x-min)/range*38
 return `<svg aria-hidden="true" width="100%" height="46" viewBox="0 0 250 46" preserveAspectRatio="none"><path d="M0 ${y(m)}H250" stroke="#fdd087" opacity=".72" stroke-dasharray="4 4"/><polyline points="${h.map((x,i)=>i*10+','+y(x)).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`
}
function draw(a){
 const stale=Date.now()-Date.parse(a.asof)>5*864e5||Date.now()-Date.parse(a.friday)>9*864e5
 let mode=0,period=0,k=a.state,vals=a.latest.slice(),dip=a.assets[0].dip
 const title=stale?'数据过期 · 暂停判断':k===7?'三项共振':'未完全共振'
 const mark=flags(k)
 const stats=(label,t)=>{const s=t.stats[0];return `<tr><td>${label}</td><td>${s.wins}/${s.n}</td><td>${rate(s)}</td><td>${rate(t.stats[1])}</td><td>${rate(t.stats[2])}</td><td>${pct(s.avg)}</td><td>${s.pf??'—'}</td><td>${t.dd}%</td></tr>`}
 const cols=['规则','盈利 / 笔数','全期胜率','2000–15','2016 至今','单笔净均值','盈利因子','最大回撤']
 const options=['双股指 60 周 ＋ 美元低于 60 周','双股指 60 周，不限美元','双股指 40 周 ＋ 美元低于 20 周','双股指 60 周 ＋ 美元 26 周跌幅 > 0','仅 QQQ 回调']
 root.innerHTML=`<style>
 #riskLab{font-size:14px;line-height:1.65;font-variant-numeric:tabular-nums;min-width:0;overflow-wrap:anywhere}
 #riskLab .rx-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
 #riskLab .rx-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:12px 0}
 #riskLab article,#riskLab .rx-tint{border:1px solid var(--line);border-radius:12px;padding:14px;background:#08091f66}
 #riskLab .rx-tint{background:linear-gradient(105deg,#5835a32b,#26496221);margin:12px 0}
 #riskLab small{display:block;color:var(--dim);font-size:12px}
 #riskLab .rx-num{font-weight:700;font-size:22px;letter-spacing:-.5px}
 #riskLab .ok{color:#67e2bf}#riskLab .wait{color:var(--gold)}
 #riskLab button{background:#1a1936;border:1px solid var(--line);color:#deddf4;padding:6px 11px;border-radius:8px;cursor:pointer;font-size:13px}
 #riskLab button[aria-pressed=true],#riskLab button:hover{color:#91f3ff;background:#1c3850;border-color:#74dafe77}
 #riskLab .rx-btns{display:flex;flex-wrap:wrap;gap:6px;margin:9px 0}
 #riskLab input[type=range]{width:100%;accent-color:var(--b);padding:0;height:23px;margin:6px 0;cursor:pointer}
 #riskLab input[type=number]{background:#100f28;width:108px;padding:4px 6px;border-radius:6px;color:white;border:1px solid var(--line);font:inherit}
 #riskLab .rx-scroll{overflow:auto;margin:9px 0}
 #riskLab table{width:100%;min-width:530px;border-collapse:collapse}
 #riskLab td,#riskLab th{text-align:right;padding:8px;font-size:12px;white-space:nowrap}
 #riskLab td:first-child,#riskLab th:first-child{text-align:left}
 #riskLab .chosen{background:#60deff14;color:var(--b)}
 #riskLab details{border-top:1px solid var(--line);margin-top:14px;padding-top:12px}
 #riskLab summary{cursor:pointer;color:var(--b);font-weight:600}
 #riskLab .rx-bars{background:#ffffff16;height:5px;border-radius:5px;margin:8px 0;overflow:hidden}
 #riskLab .rx-bars i{display:block;height:100%;background:currentColor}
 #riskLab .rx-two{grid-template-columns:repeat(2,minmax(0,1fr))}
 @media(max-width:760px){#riskLab .rx-grid{grid-template-columns:1fr;gap:7px}#riskLab article{padding:10px}#riskLab .rx-num{font-size:19px}#riskLab .rx-grid svg{height:32px}#riskLab .rx-tint{padding:10px}}
 </style>
 <div class="rx-head"><strong style="font-size:19px">三指数共振 · 风险资产</strong><strong class="${!stale&&k===7?'ok':'wait'}">${title}　${score(k)} / 3</strong></div>
 <small>已确认周收盘 ${a.week} · 美元取 ${a.usd} · 最新美股日收盘 ${a.asof} · 每张图为近 26 周，虚线为当前 60 周均线</small>
 <div class="rx-grid">${names.map((n,i)=>`<article><div class="rx-head"><b>${n}</b><b class="${mark[i]?'ok':'wait'}">${mark[i]?'✓ 达标':'未达标'}</b></div>
 <div class="rx-num">${price(a.confirmed[i])}</div><small>周收需${i===2?'低于':'高于'} ${price(a.ma[i])}　·　偏离 ${pct(100*(a.confirmed[i]/a.ma[i]-1))}</small>
 <div style="color:${['#76deff','#bca4ff','#ffbb72'][i]}">${spark(a.history.map(h=>h[i]),a.ma[i])}</div>
 <small>日收 ${price(a.latest[i])}　${i===2?a.usdDate:a.asof}</small></article>`).join('')}</div>
 <div class="rx-head"><b>${desc(k)}</b><span>${stale?'待更新':k===7?'环境达标，再检查入场条件':'尚缺 '+names.filter((_,i)=>!mark[i]).join('、')}</span></div>
 <div class="rx-tint"><div class="rx-head"><strong>场景推演</strong><b id="rxMode" class="wait"></b></div>
 <small>模拟下次周收盘，三条均线随输入滚动。推演只改变下方统计与模拟结果，不改变上方确认值和交易记录。</small>
 <div class="rx-btns" id="rxPresets">${['已确认','最新日收试算','美元转弱','三项共振','全面逆风','共振＋QQQ 回调'].map((v,i)=>`<button type="button" data-p="${i}">${v}</button>`).join('')}</div>
 <div class="rx-grid rx-two">${[...names,'QQQ 三日涨跌幅 %'].map((n,i)=>`<div><div class="rx-head"><label for="rxV${i}">${n}</label><input type="number" step="0.01" id="rxV${i}" min="${i===3?-99:0.01}" max="${i===3?100:999999}"></div>
 <input aria-label="${n}滑块" type="range" step="0.01" min="${i===3?-10:a.next[i]*.75}" max="${i===3?10:a.next[i]*1.25}" id="rxS${i}"><small id="rxHint${i}"></small></div>`).join('')}</div>
 <strong id="rxMessage" aria-live="polite"></strong><small id="rxGap"></small>
 </div>
 <div class="rx-head"><strong id="rxCondition"></strong><div class="rx-btns" id="rxPeriods"><button data-i="0">全期</button><button data-i="1">2000–15</button><button data-i="2">2016 至今</button></div></div>
 <div class="rx-grid" id="rxOutcome"></div>
 <small>每周观察一次。QQQ、SPY 从下个美股交易日开盘至第 20 个交易日收盘，BTC 自 2016 年起从周六 UTC 开盘持有 28 天。扣除双边成本后统计正收益占比。相邻窗口重叠，样本数为观察周数，不是独立交易笔数。</small>
 <details><summary>八种强弱组合 · 查看所有历史结果</summary><div id="rxMatrix"></div><small>强指周收高于 60 周均线，美元弱要求严格低于均线。低于 30 个样本只作参考。</small></details>
 <div id="qqqHistory" style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px"><strong style="font-size:17px">实际规则回测 · 仅用已确认数据</strong>
 <div class="rx-grid rx-two">${a.assets.map((x,i)=>`<article><div class="rx-head"><b>${['纳指 100 · QQQ','标普 500 · SPY'][i]} 回调</b><b class="wait">${stale?'暂停判断':x.trade.status}</b></div>
 <div class="rx-head"><span class="rx-num" style="color:var(--b)">${rate(x.trade.stats[0])}</span><span>盈利 ${x.trade.stats[0].wins} / ${x.trade.stats[0].n} 笔</span></div>
 <div>收盘 ${price(x.price)} · 三日 ${pct(x.dip)} ${x.dip<=-2?'✓ 达标':'未达标'}</div>
 <small>本次回调线 ≤ ${price(x.ref*.98)} 美元，随交易日变化</small>
 <small>年化 ${x.trade.annual}% · 最大回撤 ${x.trade.dd}% · 盈利因子 ${x.trade.stats[0].pf}</small></article>`).join('')}</div>
 <b>回调入场</b>　标普、纳综周收均在 60 周简单均线上，美元周收低于其 60 周均线。空仓时，目标 ETF 较 3 个交易日前累计跌幅 ≥ 2%，下一交易日开盘买入。<br>
 <b>退出</b>　收盘高于 5 日均线、收盘较买入价下跌至少 4%、或持有满 10 个交易日（含买入日），任一触发后下一交易日开盘全部卖出。跳空可能扩大亏损。
 </div>
 <details open><summary>三项共振就买，还是等回调？</summary>
 <small>直接入场版在每个三项共振的周末检查，空仓则下个交易日开盘买入，第 20 个交易日收盘卖出。两版持有期与退出规则不同。各自不重复开仓。</small>
 ${table(cols,a.cycles.map((x,i)=>stats(assets[i]+' · 直接入场',x)).join('')+a.assets.map((x,i)=>stats(assets[i]+' · 等回调',x.trade)).join(''))}</details>
 <details><summary>五套 QQQ 过滤规则对照 · 分段胜率与回撤</summary><small>买卖都用上述回调规则。双股指须高于对应周均线。美元 26 周下跌指本周收盘低于 26 周前。</small>${table(cols,options.map((s,i)=>stats(s,a.tests[i])).join(''))}</details>
 <details><summary>最近已平仓交易与数据口径</summary>${table(['回调模型','开仓','平仓','净收益','原因'],a.assets.map((x,i)=>x.trade.recent.map(v=>`<tr><td>${assets[i]}</td><td>${v[0]}</td><td>${v[1]}</td><td>${pct(v[2])}</td><td>${v[3]}</td></tr>`).join('')).join(''))}
 <small>Yahoo Finance 日线 · 2000-01-03 至 ${a.asof}，周末以美股最后交易日对齐，美元缺失时沿用最近已知值。ETF 用复权价，买卖各计 0.05%，BTC 现货各计 0.10%。单品种全仓、不加杠杆、空仓零利息、不计税，回撤按日收盘净值。分段按入场年，未平仓不计胜率。对照属历史探索，未做独立前瞻验证。面板不会触发 OF1。</small></details>`
 function update(){
  const ref=mode===0?a.ma:a.next
  const mask=vals.map((x,i)=>i===2?x<ref[i]:x>ref[i])
  const key=mask.reduce((r,x)=>r*2+Number(x),0)
  $('#rxMode').textContent=mode===0?'已确认快照':'假设场景 · 不影响实盘'
  root.querySelectorAll('[data-p]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.p)===mode))
  root.querySelectorAll('[data-i]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.i)===period))
  vals.forEach((v,i)=>{
    const h=$('#rxHint'+i),m=mode===0?ref[i]:(ref[i]*59+v)/60
    h.textContent=(mask[i]?'✓ ':'未达标 · ')+(i===2?'低于 ':'高于 ')+price(m)+(mode===0?' · 已收周线':' · 滚动均线')
    h.style.color=mask[i]?'#67e2bf':'#ffd083'
  })
  $('#rxHint3').textContent=(dip<=-2?'✓ 已达到':'未达到')+'三日累计跌幅 2% · 仅用于回调入场'
  $('#rxMessage').textContent=(mode===0?'确认':'模拟')+' '+score(key)+'/3 · '+(key===7?(dip<=-2?'环境与 QQQ 回调均达标':'环境达标，QQQ 回调未达标'):'环境未达标，缺少'+names.filter((_,i)=>!mask[i]).join('、'))
  $('#rxGap').textContent='下次周收临界值约为标普 > '+price(a.next[0])+'、纳综 > '+price(a.next[1])+'、美元 < '+price(a.next[2])+'。由前 59 周均值推算，按未舍入值判断。'
  $('#rxCondition').textContent=desc(key)+' · 历史后续上涨率'
  $('#rxOutcome').innerHTML=a.fwd.map((rows,i)=>{
    const s=rows[key][period],base=rows[8][period]
    if(!s)return '<article>'+assets[i]+' · 此区间无样本</article>'
    const diff=100*(s.wins/s.n-base.wins/base.n)
    return `<article><div class="rx-head"><b>${assets[i]} · ${i===2?'28 天':'20 交易日'}</b><small>${s.wins} / ${s.n} 周${s.n<30?' · 小样本':''}</small></div>
    <div class="rx-num">${rate(s)}</div><div class="rx-bars" style="color:${diff>=0?'#68dec0':'#ffb27c'}"><i style="width:${rate(s)}"></i></div>
    <small>全环境 ${rate(base)} · 相差 ${diff>0?'+':''}${diff.toFixed(2)} 个百分点</small>
    <small>平均净收益 ${pct(s.avg)}</small></article>`
  }).join('')
  $('#rxMatrix').innerHTML=table(['周线状态','QQQ','SPY','BTC'],[7,6,5,4,3,2,1,0,8].map(i=>`<tr class="${key===i?'chosen':''}"><td>${desc(i)}</td>${a.fwd.map(r=>{const v=r[i][period];return '<td>'+rate(v)+(v?' · '+v.n+' 周':'')+'</td>'}).join('')}</tr>`).join(''))
 }
 function preset(i){
  mode=i;vals=(i===0?a.confirmed:a.latest).slice();dip=a.assets[0].dip
  if(i===2)vals[2]=a.next[2]*.98
  if(i>=3)vals=a.next.map((x,j)=>x*((j===2)===(i===4)?1.04:.96))
  if(i===5)dip=-3
  ;[...vals,dip].forEach((v,j)=>{$('#rxV'+j).value=v.toFixed(2);$('#rxS'+j).value=v})
  update()
 }
 root.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>preset(+b.dataset.p))
 root.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>{period=+b.dataset.i;update()})
 for(let i=0;i<4;i++){
  const range=$('#rxS'+i),box=$('#rxV'+i)
  function enter(v){
   mode=-1
   if(i===3)dip=v;else vals[i]=v
   update()
  }
  range.oninput=()=>{box.value=(+range.value).toFixed(2);enter(+range.value)}
  box.oninput=()=>{if(box.value&&box.validity.valid){range.value=box.value;enter(+box.value)}}
  box.onchange=()=>{if(!box.value||!box.validity.valid)box.value=(i===3?dip:vals[i]).toFixed(2)}
 }
 preset(0)
}
let last=''
async function refresh(){
 try{
  const r=await fetch('./risk.json',{cache:'no-store',signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  const a=await r.json(),key=a.asof+a.week+Math.floor(Date.now()/86400000)
  if(last!==key){draw(a);last=key}
 }catch{last='';root.textContent='三指数共振 · 数据加载失败，暂停判断。请稍后刷新。'}
}
refresh();setInterval(refresh,900000)
})()
