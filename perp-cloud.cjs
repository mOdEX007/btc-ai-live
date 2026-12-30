// Read-only USD-M market data. Called only by the explicitly configured perpetual runner.
'use strict';
const P=require('./perp-core.js');
const assert=require('node:assert/strict');
const minute=60000, F=5*minute;
async function http(route){
  const r=await fetch('https://fapi.binance.com/fapi/'+route,{signal:AbortSignal.timeout(15000),redirect:'error'});
  if(!r.ok)throw Error('USD-M HTTP '+r.status);
  return r.json();
}
function events(prev,book,edge,now){
  const a=book.OF5, list=[];
  const last=prev?.edge??edge;
  assert(last<=edge,'永续账本时间倒退');
  const iso=t=>new Date(t).toISOString();
  const add=(at,msg)=>list.push({account:'OF5',msg:'网页成立以来 A · '+iso(at)+' · '+msg});
  // Closed candles only. Never send a historical entry as a fresh order.
  for(const x of a.trades){
    if(x.partial||x.time<=last||!prev)continue;
    add(x.time,'模拟平仓 '+x.dir+' '+x.reason+' · $'+x.exit.toFixed(2)+' · 含费净额 $'+x.pnlUsd.toFixed(2));
  }
  const p=a.pos;
  if(p&&p.entryT>(prev?.edge??edge-1)){
    const stale=now-p.entryT>=F;
    add(p.entryT,(stale?'补检 · 仅持仓状态':'模拟开仓')+' '+(p.dir>0?'LONG':'SHORT')+
      ' · $'+p.entry.toFixed(2)+' · 止损 $'+p.stop.toFixed(2)+' · '+p.qty.toFixed(6)+' BTC');
  }
  return list;
}
async function snapshot(prev,get=http,clock=Date.now){
  let data;
  for(let i=0;i<3;i++){
    data=await P.sync(get,data,clock());
    const book=await P.resolve(get,data,P.epoch);
    const now=clock(),edge=data.forming.t;
    if(Math.floor(now/F)*F!==edge||now-data.now>45000)continue;
    if(!prev&&(book.OF5.pos?.entryT<edge||book.OF5.trades.at(-1)?.partial))
      throw Error('等待永续 A 空仓后再启用，避免接入历史仓位');
    const accounts={};
    for(const [k,{curve,...a}] of Object.entries(book))accounts[k]=a;
    return {book:{model:'perp-v3',edge,at:now,accounts},notes:events(prev,book,edge,now)};
  }
  throw Error('永续快照过期，拒绝通知');
}
module.exports={events,snapshot};
