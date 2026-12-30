(()=>{
const el=document.getElementById('macroPanel')
const fmt=x=>x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const pct=x=>(x>0?'+':'')+x.toFixed(2)+'%'
function graph(a,color){
 const lo=Math.min(...a),range=Math.max(...a)-lo||1
 const path=a.map((x,i)=>(i?'L':'M')+(i*240/(a.length-1)).toFixed(1)+' '+(47-43*(x-lo)/range).toFixed(1)).join(' ')
 return '<svg style="width:100%;height:50px;display:block;margin:6px 0" viewBox="0 0 240 52" preserveAspectRatio="none" aria-hidden="true"><path fill="'+color+'" opacity=".09" d="'+path+' L240 52 H0 Z"/><path fill="none" stroke="'+color+'" stroke-width="2" vector-effect="non-scaling-stroke" d="'+path+'"/></svg>'
}
async function render(){
 try{
 const res=await fetch('./macro.json',{cache:'no-store',signal:AbortSignal.timeout(12000)})
 if(!res.ok)throw Error()
 const a=await res.json(),x=a.model,b=a.base
 const age=Date.now()-Date.parse(a.date+'T00:00:00Z')
 const stale=!(age>=86400000&&age<2.5*86400000)||a.asof.some(d=>Date.now()-Date.parse(d)>6*86400000)
 const pass=a.confirmed.map((v,i)=>i===2?v<a.ma[i]:v>a.ma[i]).concat(a.dip<=-2)
 const labels=['标普 500','纳斯达克综合','美元指数','比特币']
 const colors=['#76e2ff','#bea6ff','#f9cc80','#ffac65']
 const row=(s,k)=>`<tr><td>${s}</td><td>${k.wins}/${k.count}</td><td>${pct(k.wins*100/k.count).slice(1)}</td><td>${k.avg}%</td><td>${k.pf}</td><td>${k.dd}%</td></tr>`
 const opened=el.querySelector('details')?.open
 el.innerHTML=`<style>
 #macroPanel{font-size:13px;line-height:1.6;font-variant-numeric:tabular-nums}
 #macroPanel .mxhead{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap}
 #macroPanel .mxgrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:12px 0}
 #macroPanel .mxcard{border:1px solid var(--line);border-radius:12px;background:#07092244;padding:12px}
 #macroPanel small{font-size:12px;color:var(--dim)}
 #macroPanel summary{cursor:pointer;color:var(--b);padding-top:8px}
 #macroPanel table{width:100%;min-width:490px}#macroPanel td,#macroPanel th{padding:6px;text-align:right;white-space:nowrap}#macroPanel td:first-child,#macroPanel th:first-child{text-align:left}
 @media(max-width:780px){#macroPanel .mxgrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}#macroPanel .mxcard{padding:8px}}
 </style>
 <div class="mxhead"><strong style="font-size:17px">四市场趋势 <small>／ 60 周 MA</small></strong>
 <b style="color:var(--gold)">${stale?'数据过期 · 暂停判断':x.state+' · '+pass.filter(Boolean).length+'/4 项满足'}</b></div>
 <small>截至 ${a.date} UTC 日收盘 · 周线按美股周末前最后交易日 ${a.week} 确认 · 下图为各自近 60 根日线</small>
 <div class="mxgrid">${labels.map((name,i)=>`<div class="mxcard">
 <div class="mxhead"><span>${name}</span><b style="color:${pass[i]?'#68e3bb':'#ffbd85'}">${pass[i]?'✓ 达标':'未达标'}</b></div>
 <strong style="font-size:19px;color:${colors[i]}">${fmt(a.latest[i])}</strong> <small>${a.asof[i].slice(5)}</small>
 ${graph(a.lines[i],colors[i])}
 <small>${i===3?'BTC-USD · 三日涨跌<br> '+pct(a.dip)+' / 要求 ≤ −2%':'周收 '+fmt(a.confirmed[i])+'<br>要求 '+(i===2?'低于':'高于')+' '+fmt(a.ma[i])}</small></div>`).join('')}</div>
 <div class="mxhead"><span style="color:var(--gold)">仅观察 · ${x.pf<=1?'扣费后未显示盈利优势':'历史表现不保证未来收益'}</span>
 <span>BTC 历史胜率 <b>${(x.wins*100/x.count).toFixed(2)}%</b> · ${x.count} 笔 · 盈利因子 ${x.pf}</span></div>
 <details ${opened?'open':''}><summary>回测对照、最近 5 笔及规则</summary>
 <div style="overflow:auto"><table><thead><tr><th>2016 年起</th><th>盈利 / 笔数</th><th>胜率</th><th>单笔均值</th><th>盈利因子</th><th>最大回撤</th></tr></thead><tbody>${row('四项联合',x)+row('仅 BTC 回调',b)}</tbody></table></div>
 <p>四项同时满足，下一 UTC 日开盘按 BTC-USD 现货全仓做多。收盘高于 5 日均线、较入场跌幅达 4% 或持有满 10 天，次日开盘退出。单边成本 0.10%，按日收盘计算回撤。周五结束后更新趋势，美元周值取 ${a.usdWeek}。数据源为 Yahoo Finance，和上方币安永续报价可有差异。该模块不下单，不影响 OF1。</p>
 ${x.recent.map(([d,e,r,k])=>`<div class="mxhead"><small>${d} → ${e}</small><span>${k}　${pct(r)}</span></div>`).join('')}</details>`
 }catch{el.textContent='四市场趋势 · 行情读取失败，暂停判断'}
}
render();setInterval(render,900000)
})()
