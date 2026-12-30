'use strict';
// Shared deterministic BTCUSDT paper model. No order endpoint or account credentials.
const Perp = (() => {
const M=60000,F=5*M,Q=3*F,DAY=1440*M,H8=480*M;
const epoch=Date.UTC(2026,11,29,16), anchor=epoch-60*DAY-28800*F;
const cost=.0006;
function requireData(ok,msg){if(!ok)throw Error(msg)}
const positive=x=>Number.isFinite(x)&&x>0;
const dayStart=t=>Math.floor((t+H8)/DAY)*DAY-H8;
function computeSignal(a) {
  if (!a || a.length < 289) return null;
  const last = a[a.length - 1];
  const prev = a.slice(-289, -1);
  const recent = a.slice(-48);
  const ema = n => {
    let e = a[0].c;
    const k = 2 / (n + 1);
    for (let i = 1; i < a.length; i++) e += k * (a[i].c - e);
    return e;
  };
  const ema5 = ema(1440), ema20 = ema(5760);
  const bull = ema5 > ema20, bear = ema5 < ema20;
  let volume = 0, buy = 0;
  for (const x of recent) {
    volume += Math.round(x.v * 1e8);
    buy += Math.round(x.tb * 1e8);
  }
  const price = Math.round(last.c * 100);
  const base = Math.round(a[a.length - 49].c * 100);
  const tbr4 = volume > 0 ? buy / volume : null;
  const ret4 = base > 0 ? (price - base) / base : 0;
  let hh24 = -Infinity, ll24 = Infinity;
  for (const x of prev) {
    if (x.h > hh24) hh24 = x.h;
    if (x.l < ll24) ll24 = x.l;
  }
  const seq = a.slice(-289);
  const lr = new Array(288);
  let sum = 0;
  for (let i = 0; i < 288; i++) {
    lr[i] = Math.log(seq[i + 1].c / seq[i].c);
    sum += lr[i];
  }
  const avg = sum / 288;
  let sq = 0;
  for (let i = 0; i < 288; i++) sq += (lr[i] - avg) ** 2;
  const volSlPct = Math.max(0.008, Math.sqrt(sq));
  const of = bull && 25 * buy > 14 * volume && 100 * price > 101 * base ? 1
    : bear && 25 * buy < 11 * volume && 100 * price < 99 * base ? -1 : 0;
  const ht = bull && last.c > hh24 ? 1 : bear && last.c < ll24 ? -1 : 0;
  return { barT: last.t, price: last.c, ema5, ema20, bull, bear, ret4, tbr4, hh24, ll24, volSlPct, of, breakSig: ht };
}

function precomputeSeries(bars) {
  const n = bars.length;
  const sigArr = new Int8Array(n);
  const volArr = new Float64Array(n);
  if (n < 289) return { sigArr, volArr };

  let e1440 = bars[0].c, e5760 = bars[0].c;
  const k1 = 2 / 1441, k2 = 2 / 5761;
  const vInt = new Float64Array(n + 1);
  const tbInt = new Float64Array(n + 1);
  const lr = new Float64Array(n);
  const lrSum = new Float64Array(n + 1);
  const lrSqSum = new Float64Array(n + 1);

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (i > 0) {
      e1440 += k1 * (b.c - e1440);
      e5760 += k2 * (b.c - e5760);
      lr[i] = Math.log(b.c / bars[i - 1].c);
    }
    vInt[i + 1] = vInt[i] + Math.round(b.v * 1e8);
    tbInt[i + 1] = tbInt[i] + Math.round(b.tb * 1e8);
    lrSum[i + 1] = lrSum[i] + lr[i];
    lrSqSum[i + 1] = lrSqSum[i] + lr[i] * lr[i];

    if (i >= 288) {
      const s1 = lrSum[i + 1] - lrSum[i - 287];
      const s2 = lrSqSum[i + 1] - lrSqSum[i - 287];
      const ss = Math.max(0, s2 - (s1 * s1) / 288);
      volArr[i] = Math.max(0.008, Math.sqrt(ss));

      const vol = vInt[i + 1] - vInt[i - 47];
      const buy = tbInt[i + 1] - tbInt[i - 47];
      const price = Math.round(b.c * 100);
      const base = Math.round(bars[i - 48].c * 100);
      const bull = e1440 > e5760, bear = e1440 < e5760;
      if (bull && 25 * buy > 14 * vol && 100 * price > 101 * base) sigArr[i] = 1;
      else if (bear && 25 * buy < 11 * vol && 100 * price < 99 * base) sigArr[i] = -1;
    }
  }
  return { sigArr, volArr };
}
// Illustrative maintenance tiers, continuous at each threshold. Not user-specific exchange brackets.
const tiers=[[50000,.004,0],[250000,.005,50],[1000000,.01,1300],[Infinity,.025,16300]];
function liq(p) {
  const collateral=p.margin-Math.max(0,p.funding||0);
  for(const [top,mm,deduction] of tiers){
    const price=(p.entry-p.dir*(collateral+deduction)/p.qty)/(1-p.dir*mm);
    if(price*p.qty<=top)return price;
  }
}
function order(eq,risk,price,D,dir){
  if(![eq,risk,price,D].every(positive)||risk>.10||![1,-1].includes(dir))return null;
  const stop=price-dir*D;
  const raw=eq*risk/D;
  const qty=Math.min(raw,4.95*eq/price);
  const notional=qty*price,margin=notional/5;
  const liquidation=liq({entry:price,qty,margin,dir});
  if(!positive(stop)||!positive(qty)||!positive(liquidation)||dir*(stop-liquidation)<=0)return null;
  return {dir,entry:price,qty,margin,notional,lev:notional/eq,liq:liquidation,stop,slD:D,
    capped:qty<raw,riskUsd:qty*D,loss:qty*(D+(price+stop)*cost),lockTrigger:price+dir*2*D,lockFloor:price+dir*D};
}
function trail(p,lockC,adjust=true){
  const d=p.dir;
  if(adjust && d*(p.best-d*2.2*p.slD-p.stop)>0)p.stop=p.best-d*2.2*p.slD;
  if(lockC && d*(p.best-p.lockTrigger)>=0){
    p.locked=true;
    if(d*(p.lockFloor-p.stop)>0)p.stop=p.lockFloor;
  }
}
function validate(b,t,step){
  requireData(b&&b.t===t&&b.closeT===t+step-1&&[b.o,b.h,b.l,b.c,b.mo,b.mh,b.ml,b.mc].every(positive)
    &&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c)&&b.ml<=Math.min(b.mo,b.mc)&&b.mh>=Math.max(b.mo,b.mc)
    &&Number.isFinite(b.v)&&b.v>=b.tb&&b.tb>=0,'行情缺口或异常 '+new Date(t).toISOString());
}
function parse(x,m,t,step){
  requireData(x&&m&&x[0]===m[0]&&x[6]===m[6]&&x[5]!=null&&x[9]!=null&&x[5]!==''&&x[9]!=='','成交与标记 K 线不匹配');
  const b={t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5],tb:+x[9],closeT:+x[6],mo:+m[1],mh:+m[2],ml:+m[3],mc:+m[4]};
  validate(b,t,step);return b;
}
const defs=[
  {code:'OF1',name:'OF1 永续 · 1%',risk:.01,accent:'#bca4ff'},
  {code:'OF5',name:'OF1-A 永续 · 5% 原版',risk:.05,accent:'#ffd083'},
  {code:'OFC',name:'OF1-C 永续 · 5% 锁盈',risk:.05,accent:'#34d399',lockC:true}
];
function replay(data,start,mark,forming,need=new Set()){
  const {bars,fees,minutes}=data,n=bars.length;
  requireData(n>=289&&start>=bars[288].t+F&&positive(mark),'历史预热不足或标记价异常');
  bars.forEach((b,i)=>validate(b,bars[0].t+i*F,F));
  const edge=bars[n-1].t+F;
  if(forming)validate(forming,edge,F);
  const {sigArr,volArr}=precomputeSeries(bars);
  const out={};
  for(const def of defs){
    let wallet=100000,peak=wallet,maxDd=0,closedPeak=wallet,closedDd=0,streak=0,worst=0;
    let pos=null,cooldown=0,blocked=0;
    const trades=[],curve=[wallet],funds=[];
    function observe(value){
      peak=Math.max(peak,value);maxDd=Math.min(maxDd,value/peak-1);
    }
    function value(x){return wallet+(pos?(x-pos.entry)*pos.qty*pos.dir:0)}
    function exit(x,reason,time,partial){
      const p=pos,charges=(x+p.entry)*p.qty*cost;
      const net=(x-p.entry)*p.dir*p.qty-charges-p.funding;
      wallet+=(x-p.entry)*p.dir*p.qty-x*p.qty*cost;
      trades.push({time,entryT:p.entryT,dir:p.dir>0?'LONG':'SHORT',entry:p.entry,exit:x,qty:p.qty,
        cost:charges,funding:p.funding,reason,netR:net/p.riskUsd,pnlUsd:net,partial});
      closedPeak=Math.max(closedPeak,wallet);closedDd=Math.min(closedDd,wallet/closedPeak-1);
      streak=net<0?streak+1:0;worst=Math.max(worst,streak);
      cooldown=time+120*M;pos=null;observe(wallet);
    }
    function step(b,end,closing,partial){
      const p=pos,d=p.dir,bad=d>0?b.l:b.h,good=d>0?b.h:b.l,adverse=d>0?b.ml:b.mh;
      const stopHit=d*(bad-p.stop)<=0,liqHit=d*(adverse-p.liq)<=0;
      observe(value(b.mo));
      // If both barriers occur in a minute and ordering is unknown, use liquidation first.
      if(liqHit)return exit(d*(b.mo-p.liq)<0?b.mo:p.liq,'LIQ_EST',end,partial);
      if(stopHit)return exit(d*(b.o-p.stop)<=0?b.o:p.stop,d*(p.stop-p.entry)>0?'TRAIL':'SL',end,partial);
      observe(value(adverse));
      p.best=d>0?Math.max(p.best,good):Math.min(p.best,good);
      // C ratchets at a completed minute, A and normal trailing at completed 5m only.
      if(!partial){
        trail(p,def.lockC,closing);
        if(d*(b.c-p.stop)<=0)return exit(b.c,'TRAIL',end,false);
        if(end-p.entryT>=10*DAY)return exit(b.c,'MAX_HOLD',end,false);
      }
      observe(value(d>0?b.mh:b.ml));observe(value(b.mc));
    }
    for(let i=Math.max(289,Math.ceil((start-bars[0].t)/F));i<=n;i++){
      const b=i===n?forming:bars[i];if(!b)break;
      const t=b.t,partial=i===n;
      if(pos&&t>pos.entryT){
        const row=fees.get(t);
        requireData(t%H8!==0||row,'持仓资金费待校正');
        if(row){
          requireData(positive(row.mark)&&Number.isFinite(row.rate)&&Math.abs(row.rate)<.1,'资金费异常');
          const amount=pos.dir*pos.qty*row.mark*row.rate;
          wallet-=amount;pos.funding+=amount;pos.liq=liq(pos);
          funds.push({t,amount,...row});
        }
      }
      if(!pos&&t%Q===0&&sigArr[i-1]&&t>=cooldown&&wallet>0){
        const o=order(wallet,def.risk,b.o,bars[i-1].c*volArr[i-1],sigArr[i-1]);
        if(o){
          wallet-=o.notional*cost;
          pos={...o,entryT:t,funding:0,best:b.o,locked:false};
        }else blocked=t;
      }
      if(pos){
        const p=pos,d=p.dir;
        const refine=(def.lockC&&!p.locked&&d*((d>0?b.h:b.l)-p.lockTrigger)>=0)
          ||d*((d>0?b.ml:b.mh)-p.liq)<=0;
        const sub=minutes.get(t);
        if(refine&&!sub&&!partial)need.add(t);
        if(refine&&sub&&!partial){
          requireData(sub.length===5,'缺少分钟行情');
          for(let j=0;j<5&&pos;j++){
            validate(sub[j],t+j*M,M);
            step(sub[j],t+(j+1)*M,j===4,false);
          }
        }else if(partial&&refine&&data.liveMinutes?.[0]?.t===t){
          for(const m of data.liveMinutes){
            if(!pos)break;
            step(m,m.t+M,false,m.closeT>=data.now);
          }
        }else step(b,t+F,true,partial);
      }
      if(!partial)curve.push(value(b.mc));
    }
    const equity=value(mark),unNet=pos?equity-wallet-pos.notional*cost-pos.funding:0;
    observe(equity);curve.push(equity);
    const wins=trades.filter(x=>x.pnlUsd>0).length;
    out[def.code]={def,wallet,equity,pnl:equity-100000,retPct:equity/100000-1,trades,wr:trades.length?wins/trades.length:0,
      maxDd,closedDd,peak,drawdown:equity/peak-1,worst,curve,pos,cooldown,blocked,unNet,unR:pos?unNet/pos.riskUsd:0,funds};
  }
  return out;
}
async function candles(get,start,end,step=F){
  const n=(end-start)/step;
  const suffix='?symbol=BTCUSDT&interval='+step/M+'m&startTime='+start+'&endTime='+(end-1)+'&limit='+n;
  const [rows,marks]=await Promise.all(['klines','markPriceKlines'].map(route=>get('v1/'+route+suffix)));
  requireData(rows.length===n&&marks.length===n,'K 线不完整，暂停计算');
  return rows.map((x,i)=>parse(x,marks[i],start+i*step,step));
}
function rates(rows,first,until){
  const fees=new Map();
  for(const r of rows){
    const t=Math.round(+r.fundingTime/F)*F;
    requireData(r.symbol==='BTCUSDT'&&Number.isSafeInteger(t)&&Math.abs(t-r.fundingTime)<M&&positive(+r.markPrice)&&
      r.fundingRate!=null&&r.fundingRate!==''&&Math.abs(+r.fundingRate)<.1&&!fees.has(t),'结算标记价或费率缺失');
    fees.set(t,{mark:+r.markPrice,rate:+r.fundingRate});
  }
  for(let t=Math.ceil(first/H8)*H8;t<=until;t+=H8)requireData(fees.has(t),'资金费待校正 · '+new Date(t).toISOString());
  return fees;
}
async function funding(get,first,until){
  let cursor=first;const rows=[];
  while(cursor<=until){
    const a=await get('v1/fundingRate?symbol=BTCUSDT&startTime='+cursor+'&endTime='+until+'&limit=1000');
    requireData(Array.isArray(a),'资金费格式异常');
    rows.push(...a);
    if(a.length<1000)break;
    requireData(+a.at(-1).fundingTime>=cursor,'资金费分页异常');cursor=+a.at(-1).fundingTime+1;
  }
  return rates(rows,first,until);
}
async function sync(get,prev,now,progress=()=>{}){
  const edge=Math.floor(now/F)*F;
  const bars=[],minutes=new Map(prev?.minutes||[]);
  for(const b of prev?.bars||[]){
    const expected=anchor+bars.length*F;
    if(expected>=edge)break;
    try{validate(b,expected,F)}catch{break}
    bars.push(b);
  }
  const from=anchor+bars.length*F;
  for(let t=from;t<edge;t+=2000*F){
    const pages=[candles(get,t,Math.min(t+1000*F,edge))];
    if(t+1000*F<edge)pages.push(candles(get,t+1000*F,Math.min(t+2000*F,edge)));
    for(const page of await Promise.all(pages))bars.push(...page);
    progress((bars.length*F)/(edge-anchor));
  }
  const fees=prev?.fees?.size&&prev.until>=Math.floor(edge/H8)*H8&&now-prev.until<15*M?
    prev.fees:await funding(get,epoch-60*DAY,now);
  const until=fees===prev?.fees?prev.until:now;
  const [forming]=await candles(get,edge,edge+F);
  const minute=Math.floor(now/M)*M;
  const liveMinutes=await candles(get,edge,minute+M,M);
  // Use the more recent minute snapshot for intrabar barriers.
  for(const b of liveMinutes){
    forming.h=Math.max(forming.h,b.h);forming.l=Math.min(forming.l,b.l);
    forming.mh=Math.max(forming.mh,b.mh);forming.ml=Math.min(forming.ml,b.ml);
  }
  return {bars,minutes,fees,until,forming,liveMinutes,now};
}
async function resolve(get,data,start){
  for(let pass=0;pass<100;pass++){
    const need=new Set(),res=replay(data,start,data.forming.mc,data.forming,need);
    if(!need.size)return res;
    for(const t of need){
      const sub=await candles(get,t,t+F,M);
      const b=data.bars[(t-anchor)/F];
      requireData(sub[0].o===b.o&&sub[4].c===b.c&&Math.max(...sub.map(x=>x.h))===b.h&&Math.min(...sub.map(x=>x.l))===b.l,'分钟与五分钟行情不符');
      data.minutes.set(t,sub);
    }
  }
  throw Error('分钟核验未完成');
}
return {epoch,anchor,dayStart,order,trail,liq,replay,sync,resolve,rates,computeSignal,validate};
})();
if(typeof module!=='undefined')module.exports=Perp;
