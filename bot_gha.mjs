import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const M=60000,F=5*M,Q=15*M,DAY=1440*M;
const PERP='BTCUSDT PERPETUAL',SPOT='BTCUSDT SPOT';
let futures=false;
const spotRoot='https://data-api.binance.vision/api/v3/';
const ids=['OF1','HT1','OF5','OFC'],iso=t=>new Date(t).toISOString();
const risk={OF1:.01,HT1:.01,OF5:.05,OFC:.05}, fee=.0005, slip=.0001;
const positive=x=>Number.isFinite(x)&&x>0;
export function migrate(s,now){
  assert(s.config?.enabled && typeof s.config.auto==='boolean' && Array.isArray(s.history) &&
    s.positions && !Array.isArray(s.positions) && Number.isInteger(s.scanCount),'账本不完整，停止');
  for(const k of ids.slice(0,2))assert(Number.isFinite(s.wallets[k]) && typeof s.config.enabled[k]==='boolean');
  if(s.schema!==3){
    assert(!('schema' in s)&&!('OF5' in s.wallets)&&!s.positions.OF5&&!s.history.some(h=>h.strat==='OF5'),'拒绝重复注资');
    assert(!Object.keys(s.positions).length,'旧版尚有持仓，请保留原程序，等空仓再升级');
    const original=structuredClone(s.config);
    s.funding=[];s.schema=3;s.wallets.OF5=100000;s.config.enabled.OF5=true;
    s.migration={at:iso(now),priorCount:s.history.length,oldConfig:original,added:100000};
    s.cooldown={OF1:0,HT1:0,OF5:0};
    for(const h of s.history)if(ids.includes(h.strat)){
      assert(Number.isFinite(Date.parse(h.time)));
      s.cooldown[h.strat]=Math.max(s.cooldown[h.strat],Date.parse(h.time)+120*M);
    }
    Object.assign(s.config,{riskByAccount:risk,riskPct:.01,leverage:5,marginMode:'ISOLATED',feeSide:fee,slipSide:slip,source:'BTCUSDT SPOT',notifyOnly:'OF5'});
    s.lastScan=null;s.lastRunAt=null;
  }
  if(!Object.hasOwn(s,'comparisonC')){
    assert(!('OFC' in s.wallets)&&!('OFC' in s.config.enabled)&&!('OFC' in s.cooldown)&&!s.positions.OFC&&
      !s.history.some(h=>h.strat==='OFC')&&!s.funding.some(x=>x.account==='OFC'||x.id?.startsWith('OFC-')),'拒绝重复注资 C');
    s.comparisonC={at:iso(now),added:100000};
    s.wallets.OFC=100000;s.config.enabled.OFC=true;s.cooldown.OFC=0;
  }
  assert(s.comparisonC?.added===100000&&Number.isFinite(Date.parse(s.comparisonC.at)));
  delete s.config.riskBaseUsd;
  Object.assign(s.config,{riskBasis:'current_equity',riskByAccount:risk});
  assert(Array.isArray(s.funding)&&s.migration?.added===100000&&s.history.length>=s.migration.priorCount);
  for(const k of ids)assert(Number.isFinite(s.wallets[k])&&Number.isFinite(s.cooldown[k])&&typeof s.config.enabled[k]==='boolean');
  for(const [k,p] of Object.entries(s.positions))assert(ids.includes(k)&&[1,-1].includes(p.dir)&&[p.entry,p.qty,p.slD,p.stop,p.best,p.openFee,p.riskUsd,p.margin,p.liqPrice].every(positive)&&Number.isFinite(Date.parse(p.entryTime))&&s.cursor&&Number.isFinite(p.openSlip)&&p.id);
  // Reconcile all settled P&L and open charges, never reset or repair a mismatch.
  assert(Object.keys(s.wallets).length===ids.length && Number.isInteger(s.migration.priorCount));
  const expected={OF1:100000,HT1:100000,OF5:100000,OFC:100000}, seen=new Set(), funds=new Map(),times=new Set();
  for(const x of s.funding){
    accountOf(x);
    const key=x.id+'@'+x.ts;
    assert(!times.has(key)&&Number.isFinite(x.cost)&&Math.abs(x.cost-x.qty*x.dir*x.mark*x.rate)<1e-6);
    times.add(key);funds.set(x.id,(funds.get(x.id)||0)+x.cost);
  }
  function checkTrade(p,k){
    assert(p.id?.startsWith(k+'-')&&!seen.has(p.id),'交易编号缺失或重复');
    seen.add(p.id);
    assert(Math.abs((funds.get(p.id)??0)-(p.funding??0))<1e-6,'资金费不平');
    funds.delete(p.id);
  }
  s.history.forEach((h,i)=>{
    assert(ids.includes(h.strat)&&Number.isFinite(h.pnlUsd)&&Number.isFinite(Date.parse(h.time)));
    if(i>=s.migration.priorCount)checkTrade(h,h.strat);
    expected[h.strat]+=h.pnlUsd;
  });
  for(const [k,p] of Object.entries(s.positions)){
    checkTrade(p,k);expected[k]-=p.openFee+p.openSlip+(p.funding??0);
  }
  assert(!funds.size,'资金费找不到对应交易');
  for(const k of ids)assert(Math.abs(expected[k]-s.wallets[k])<.005,'账户对账失败 '+k+'，保留原账本');
  if(s.cache){
    assert(s.cache.length===289 && positive(s.cache[0].e1440)&&positive(s.cache[0].e5760));
    assert(s.cache.at(-1).t===s.lastScan?.barT && s.cache.every((b,i)=>b.t===s.lastScan.barT-(288-i)*F&&[b.o,b.c,b.l,b.h].every(positive)&&b.v>=b.tb&&b.tb>=0),'缓存异常');
  }
  return s;
}
async function get(route){
  const root=futures?'https://fapi.binance.com/fapi/'+(route.startsWith('ticker/')?'v2/':'v1/'):spotRoot;
  const r=await fetch(root+route,{signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error((futures?'USD-M':'Spot')+' HTTP '+r.status);
  return r.json();
}
async function bars(step,start,end){
  const arr=[];
  while(start<end){
    const n=Math.min(1000,(end-start)/step);
    const a=await get('klines?symbol=BTCUSDT&interval='+step/M+'m&startTime='+start+'&endTime='+(end-1)+'&limit='+n);
    assert(a.length===n,'行情K线缺口，暂停');
    for(const x of a){
      assert([0,1,2,3,4,5,6,9].every(i=>x[i]!=null&&x[i]!==''&&Number.isFinite(+x[i])));
      const b={t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5],tb:+x[9]};
      assert(b.t===start&&+x[6]===start+step-1&&[b.o,b.h,b.l,b.c].every(positive)&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c)&&b.tb>=0&&b.v>=b.tb,'K线校验失败');
      arr.push(b);start+=step;
    }
  }
  return arr;
}
export function signal(a){
  const last=a.at(-1),prev=a.slice(-289,-1),recent=a.slice(-48);
  assert(prev.length===288);
  const ema=n=>a.slice(1).reduce((e,x)=>e+2*(x.c-e)/(n+1),a[0]['e'+n]??a[0].c);
  const ema5=ema(1440),ema20=ema(5760),bull=ema5>ema20,bear=ema5<ema20;
  // BTCUSDT: compare integer price cents and BTC units at strict thresholds.
  const units=k=>recent.reduce((v,x)=>v+Math.round(x[k]*1e8),0);
  const volume=units('v'),buy=units('tb'),price=Math.round(last.c*100),base=Math.round(a.at(-49).c*100);
  assert(Number.isSafeInteger(volume*25)&&buy>=0&&buy<=volume&&base>0);
  const tbr4=volume?buy/volume:null,ret4=(price-base)/base;
  const hh24=Math.max(...prev.map(x=>x.h)),ll24=Math.min(...prev.map(x=>x.l));
  const seq=a.slice(-289),lr=prev.map((b,i)=>Math.log(seq[i+1].c/b.c));
  const avg=lr.reduce((a,b)=>a+b)/288;
  const volSlPct=Math.max(.008,Math.sqrt(lr.reduce((s,x)=>s+(x-avg)**2,0)));
  const of=bull&&25*buy>14*volume&&100*price>101*base?1:bear&&25*buy<11*volume&&100*price<99*base?-1:0;
  const ht=bull&&last.c>hh24?1:bear&&last.c<ll24?-1:0;
  return {barT:last.t,price:last.c,ema5,ema20,bull,ret4,tbr4,hh24,ll24,volSlPct,signals:{OF1:of,HT1:ht,OF5:of,OFC:of}};
}
// Costs are signed: positive = debit, negative = credit. Do not reopen or resize past trades.
function accountOf(x){
  const k=x.id.split('-')[0];
  assert(ids.includes(k)&&(!('account' in x)||x.account===k),'资金费账户不匹配');
  return k;
}
export function settle(s,p,ts,mark,rate=.0001,estimated=true){
  if(ts<=Date.parse(p.entryTime)||s.funding.some(x=>x.ts===ts&&x.id===p.id))return;
  const cost=p.dir*p.qty*mark*rate;
  const account=accountOf(p);
  assert(s.positions[account]?.id===p.id);
  s.funding.push({account,ts,month:iso(ts).slice(0,7),id:p.id,dir:p.dir,qty:p.qty,mark,rate,cost,estimated});
  s.wallets[account]-=cost;
  p.funding=(p.funding||0)+cost;
}
export function reconcile(s,rates){
  for(const x of s.funding){
    if(!x.estimated||!Object.hasOwn(rates,x.ts))continue;
    const [rate,mark]=rates[x.ts];
    assert(positive(mark)&&Math.abs(rate)<.1);
    const cost=x.dir*x.qty*mark*rate,delta=cost-x.cost;
    const account=accountOf(x);
    const h=s.history.find(h=>h.strat===account&&h.id===x.id);
    if(h){h.funding+=delta;h.pnlUsd-=delta;h.netR=h.pnlUsd/h.riskUsd}
    else{assert(s.positions[account]?.id===x.id);s.positions[account].funding+=delta}
    s.wallets[account]-=delta;
    Object.assign(x,{estimated:false,originalCost:x.cost,rate,mark,cost,delta});
  }
}
export const boundary=t=>Math.floor(t/Q)*Q;
export function configure(s,requested,now){
  assert([PERP,SPOT].includes(s.config.source),'未知行情源');
  futures=s.config.source===PERP||requested;
  if(futures&&s.config.source!==PERP){
    assert(!Object.keys(s.positions).length,'等待旧持仓平仓后再切换');
    s.feedChange={at:iso(now),previous:s.config.source,previousBar:s.lastScan?.barT};
    s.config.source=PERP;
    delete s.cache;s.lastScan=null;s.cursor=null;
  }
  s.config.decisionMinutes=15;
}
const scanGap=(s,edge)=>s.lastScan?(edge-boundary(s.lastScan.barT+F))/Q-1:0;
export function processScan(s,a,minutes,now,price){
  const end=Math.floor(now/M)*M,edge=boundary(end),events=[];
  assert(positive(price)&&a.at(-1).t===edge-F&&(!s.cursor||end>=s.cursor));
  if(Object.keys(s.positions).length)assert(minutes.length===(end-s.cursor)/M&&minutes.every((b,i)=>b.t===s.cursor+i*M),'分钟序列不完整');
  s.skippedWindows=(s.skippedWindows??0)+Math.max(0,(scanGap(s,edge)));
  const scan=signal(a);
  const fresh=!s.lastScan||scan.barT>s.lastScan.barT;
  const late=now-edge>=F;
  if(fresh&&late)s.skippedWindows++;
  const tell=(k,msg)=>{if(k==='OF5')events.push({account:k,msg})};
  for(const k of ids){
    let p=s.positions[k];
    const close=(at,x,reason)=>{
      const charge=x*p.qty*fee,slippage=x*p.qty*slip;
      const gain=(x-p.entry)*p.dir*p.qty-charge-slippage;
      const net=gain-p.openFee-p.openSlip-(p.funding||0);
      s.wallets[k]+=gain;
      s.history.push({time:iso(at),observed:iso(now),strat:k,version:3,dir:p.dir===1?'LONG':'SHORT',modeLev:'模拟逐仓5x',entry:p.entry,exit:x,qty:p.qty,totalFee:p.openFee+charge,slippage:p.openSlip+slippage,reason,funding:p.funding||0,riskUsd:p.riskUsd,netR:net/p.riskUsd,pnlUsd:net,entryTime:p.entryTime,id:p.id});
      s.cooldown[k]=at+120*M;
      tell(k,'平'+(p.dir>0?'多':'空')+' '+reason+' · '+iso(at)+' · $'+x.toFixed(2)+' · 净额 $'+net.toFixed(2)+' · 余额 $'+s.wallets[k].toFixed(2));
      delete s.positions[k];p=null;
    };
    const check=(b,at,trail)=>{
      const d=p.dir,adverse=d>0?b.l:b.h;
      if(d*(adverse-p.stop)<=0){
        const x=d*(b.o-p.stop)<=0?b.o:p.stop;
        return close(at,x,d*(p.stop-p.entry)>0?'TRAIL':'SL');
      }
      if(at-Date.parse(p.entryTime)>=(k==='HT1'?14:10)*DAY)return close(at,b.c,'MAX_HOLD');
      p.best=d>0?Math.max(p.best,b.h):Math.min(p.best,b.l);
      if(trail){
        let next=p.best-d*(k==='HT1'?2.5:2.2)*p.slD;
        // C checks the running extreme only after the old stop survived the minute.
        if(k==='OFC' && d*(p.best-(p.entry+d*2*p.slD))>=0){
          const floor=p.entry+d*p.slD;
          if(d*(floor-next)>0)next=floor;
          p.lockAt??=iso(at);
        }
        if(d*(next-p.stop)>0)p.stop=next;
        if(d*(b.c-p.stop)<=0)close(at,b.c,'TRAIL');
      }
    };
    const fund=(at,mark)=>{
      if(p&&at%(8*60*M)===0)settle(s,p,at,mark);
    };
    for(const b of minutes){
      if(!p)break;
      if(b.t<Date.parse(p.entryTime)){
        if(b.t+M>Date.parse(p.entryTime)){
          assert(b.partial?.[p.id],'开仓分钟缺数据');
          check(b.partial[p.id],b.t+M,(b.t+M)%F===0);
        }
        continue;
      }
      fund(b.t,b.o);
      check(b,b.t+M,(b.t+M)%F===0);
    }
    fund(end,price);
    if(p)check({o:price,h:price,l:price,c:price},now,false);
    const dir=scan.signals[k];
    if(!fresh||late||p||!dir||!s.config.auto||!s.config.enabled[k]||s.wallets[k]<=0||edge<s.cooldown[k])continue;
    const w=s.wallets[k],D=scan.price*scan.volSlPct,targetRiskUsd=w*risk[k],qty=Math.min(targetRiskUsd/D,4.95*w/price);
    const stop=price-dir*D,liqPrice=price*(1-dir*.196);
    if(dir*(stop-liqPrice)<=0)continue;
    const notional=qty*price,openFee=notional*fee,openSlip=notional*slip;
    s.wallets[k]-=openFee+openSlip;
    s.positions[k]={id:k+'-'+edge,dir,entry:price,entryTime:iso(now),signalTime:iso(edge),delaySec:(now-edge)/1000,qty,stop,slD:D,best:price,marginMode:'ISOLATED',lev:5,margin:notional/5,notional,liqPrice,openFee,openSlip,targetRiskUsd,riskUsd:qty*D};
    tell(k,'开'+(dir>0?'多':'空')+' · '+iso(now)+' · $'+price.toFixed(2)+' · 止损 $'+stop.toFixed(2)+' · '+qty.toFixed(5)+' BTC · 价差风险 $'+(qty*D).toFixed(2));
  }
  if(fresh)s.lastDecision={edge,observed:now,status:late?'missed':'checked'};
  s.lastScan=scan;s.lastRunAt=iso(now);s.cursor=end;s.scanCount++;s.quote=price;
  return events;
}
export async function entryMinute(ts,bar,entry,request=get,whole=false){
  const fallback=()=>{console.warn('::warning::开仓分钟逐笔回放降级为1m K线保守高低点',iso(ts));return {o:entry,h:Math.max(entry,bar.h),l:Math.min(entry,bar.l),c:bar.c};};try{
    const start=whole?bar.t:ts;
  const end=bar.t+M;
  let query='startTime='+start+'&endTime='+(end-1),next=null,hi=entry,lo=entry,close=entry,last=start;
  for(let page=0;page<100;page++){
    const ticks=await request('aggTrades?symbol=BTCUSDT&'+query+'&limit=1000');
    assert(Array.isArray(ticks)&&ticks.length<=1000,'开仓分钟数据异常');
    let done=false;
    for(const x of ticks){
      assert(Number.isSafeInteger(x.a)&&(next===null||x.a===next)&&Number.isSafeInteger(x.T)&&x.T>=last&&positive(+x.p),'成交序列不完整');
      if(x.T>=end){done=true;break}
      next=x.a+1;last=x.T;close=+x.p;
      if(x.T<ts)continue;
      hi=Math.max(hi,close);lo=Math.min(lo,close);
    }
    if(done||ticks.length<1000){
      if(!whole&&(next===null||close!==bar.c))return entryMinute(ts,bar,entry,request,true);
      assert((next!==null||bar.v===0)&&close===bar.c&&hi<=Math.max(entry,bar.h??hi)&&lo>=Math.min(entry,bar.l??lo),'开仓分钟成交不匹配');
      return {o:entry,h:hi,l:lo,c:close};
    }
    query='fromId='+next;
  }
  return fallback();}catch(e){if(!whole)return entryMinute(ts,bar,entry,request,true);console.warn('::warning::开仓分钟逐笔异常已降级:',e?.message||e);return fallback();}
}
async function run(){
  const raw=JSON.parse(fs.readFileSync('state.json','utf8'));
  const mode=process.argv[2]||'check';
  assert(['check','activate','scheduled'].includes(mode));
  if(mode==='scheduled'&&raw.cloudActive!==true){console.log('等待手动 activate，未写入账本');return}
  const s=migrate(raw,Date.now());
  const requested=process.env.BTC_MARKET==='perpetual'||process.argv[3]==='perpetual';
  const waiting=requested&&s.config.source===SPOT&&Object.keys(s.positions).length>0;
  if(waiting)console.warn('::warning::持仓期间继续维护现货止损，暂不切换');
  configure(s,requested&&!waiting,Date.now());
  if(s.lastRunAt)assert(Date.parse(s.lastRunAt)<=Date.now(),'时钟倒退');
  s.revision=(s.revision||0)+1;
  if(fs.existsSync('.rates'))reconcile(s,JSON.parse(fs.readFileSync('.rates','utf8')));
  const rates={};
  if(futures){
    const records=await get('fundingRate?symbol=BTCUSDT&limit=100');
    assert(Array.isArray(records)&&records.length>0);
    for(const row of records){
      const at=Math.round(row.fundingTime/M)*M;
      if(row.symbol==='BTCUSDT'&&positive(+row.markPrice)&&row.fundingRate!=null&&Math.abs(+row.fundingRate)<.1)
        rates[at]=[+row.fundingRate,+row.markPrice];
    }
    reconcile(s,rates);
  }
  // Finish the old feed's positions before switching. A verified perpetual
  // snapshot is mandatory before any new feed state is committed.
  const shared=futures ? await (await import('./perp-cloud.cjs')).default.snapshot(s.perpBook) : null;
  const begin=boundary(Date.now());
  let a;
  if(s.cache?.length===289 && s.cache.at(-1).t<begin){
    a=s.cache.concat(await bars(F,s.cache.at(-1).t+F,begin));
  }
  else if(s.cache?.length&&s.cache.at(-1).t>=begin){
    assert(!Object.keys(s.positions).length,'旧持仓等下一个整刻');
    console.log('等待下一刻钟');return;
  }
  else a=await bars(F,begin-28800*F,begin);
  const {now,edge,minutes,ticker}=await catchUp(s,a,begin);
  assert(a.slice(-289).every((b,i)=>b.t===edge-(289-i)*F&&positive(b.c)),'缓存K线不连续');
  if(mode==='check'){
    assert(positive(+ticker.price));
    console.log(s.config.source,iso(edge));
    const sig=signal(a);
    console.log('CHECK PASS | read only | balances',s.wallets,'| history',s.history.length,'| signals',sig.signals,'| price',ticker.price);
    return;
  }
  s.cloudActive=true;
  const legacyNotes=processScan(s,a,minutes,now,Number(ticker.price));
  let notes=legacyNotes;
  if(shared){
    assert(shared.book.edge===Math.floor(now/F)*F,'永续快照跨线，保留原账本');
    s.perpBook=shared.book;
    notes=shared.notes;
  }
  reconcile(s,rates);
  const first=a.length-289;
  s.cache=a.slice(first);
  for(const n of [1440,5760]){
    s.cache[0]['e'+n]=a.slice(1,first+1).reduce((e,x)=>e+2*(x.c-e)/(n+1),a[0]['e'+n]??a[0].c);
  }
  if(!futures&&(!s.perpCheck||now-s.perpCheck.at>=DAY)){
    // Bounded diagnostic only. Never choose a feed from a connectivity check.
    let result='暂不可用';
    try{
      const r=await fetch('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=5m&limit=2',
        {redirect:'error',signal:AbortSignal.timeout(4000)});
      if(!r.ok)result='HTTP '+r.status;
      else{
        const a=await r.json();
        if(a.length===2&&+a[0][4]>0&&Math.abs(now-a[1][0])<F)result='5m 可达，待全量核验';
      }
    }catch{}
    s.perpCheck={at:now,result};
    console.log('USD-M diagnostic',result);
  }
  migrate(s,now);
  fs.writeFileSync('state.json.tmp',JSON.stringify(s,null,2)+'\n');
  fs.renameSync('state.json.tmp','state.json');
  fs.writeFileSync('.of5-events',JSON.stringify(notes),{mode:0o600});
  console.log(s.config.source,iso(edge),s.lastDecision?.status??'heartbeat',s.lastRunAt,'| 1m replay',minutes.length,'| accounts',s.wallets);
}
async function notify(){
  const env=process.env,ch=env.WECHAT_CHANNEL||'serverchan';
  for(const ev of JSON.parse(fs.readFileSync('.of5-events','utf8'))){
    if(ev.account!=='OF5')continue;
    const title='【BTCUSDT 模拟】OF1 5% · '+(JSON.parse(fs.readFileSync('state.json')).config.source===PERP?'永续':'现货')+' · 15m · 逐仓5倍',content=ev.msg+(ev.msg.startsWith('网页成立以来 A')?'（UTC · 永续网页重放 · 资金费按历史标记价）':'（UTC · 旧云端账本 · 与永续网页独立，资金费先估后校）');
    let url,body;
    if(ch==='serverchan'&&env.SERVERCHAN_SENDKEY){
      url='https://sctapi.ftqq.com/'+encodeURIComponent(env.SERVERCHAN_SENDKEY)+'.send';body={title,desp:content};
    }else if(ch==='pushplus'&&env.PUSHPLUS_TOKEN){
      url='https://www.pushplus.plus/send';body={title,content,token:env.PUSHPLUS_TOKEN,template:'markdown'};
    }else if(ch==='wecom'&&env.WECOM_WEBHOOK){
      url=env.WECOM_WEBHOOK;body={msgtype:'markdown',markdown:{content:'**'+title+'**\n'+content}};
    }else{console.warn('::warning::未配置微信，跳过OF5通知');continue}
    try{
      const r=await fetch(url,{method:'POST',signal:AbortSignal.timeout(12000),headers:{'Content-Type':ch==='serverchan'?'application/x-www-form-urlencoded':'application/json'},body:ch==='serverchan'?new URLSearchParams(body):JSON.stringify(body)});
      const ack=await r.json();
      assert(r.ok&&(ch==='wecom'?ack.errcode===0:ack.code===(ch==='pushplus'?200:0)));
    }catch{throw Error('账本已保存，微信发送未确认。请查看账本，避免重复发送')}
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await(process.argv[2]==='notify'?notify():run());

export async function catchUp(s,a,begin,clock=Date.now,read=bars,request=get){
  let edge=begin,prev=s.cursor,minutes=[],nextMinute=prev;
  const positions=Object.values(s.positions),partials=new Map();
  for(let attempt=0;attempt<4;attempt++){
    const end=Math.floor(clock()/M)*M,target=boundary(end);
    assert(target>=edge&&(!positions.length||(Number.isSafeInteger(nextMinute)&&nextMinute<=end&&nextMinute%M===0)));
    if(target>edge)a.push(...await read(F,edge,target));
    edge=target;
    if(positions.length&&nextMinute<end){
      const fresh=await read(M,nextMinute,end);
      for(const p of positions){
        const ts=Date.parse(p.entryTime),b=fresh.find(x=>x.t<ts&&ts<x.t+M);
        if(!b)continue;
        const key=ts+'-'+p.entry;
        if(!partials.has(key))partials.set(key,await entryMinute(ts,b,p.entry,request));
        b.partial??={};
        b.partial[p.id]=partials.get(key);
      }
      minutes.push(...fresh);
      nextMinute=end;
    }
    const ticker=await request('ticker/price?symbol=BTCUSDT');
    const now=clock();
    if(futures)assert(ticker.symbol==='BTCUSDT'&&Math.abs(now-Number(ticker.time))<60000,'永续报价过期');
    if(Math.floor(now/M)*M===end)return {now,edge,minutes,ticker};
  }
  throw Error('连续跨分钟未能同步，保留原账本');
}
