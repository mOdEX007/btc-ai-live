// Isolated Worker for public market-data diagnostics. No account, dispatch or storage access.
const paths = {
  five:'v1/klines?symbol=BTCUSDT&interval=5m&limit=50',
  minute:'v1/klines?symbol=BTCUSDT&interval=1m&limit=3',
  ticker:'v2/ticker/price?symbol=BTCUSDT',
  funding:'v1/fundingRate?symbol=BTCUSDT&limit=2',
  trades:'v1/aggTrades?symbol=BTCUSDT&limit=2'
};
async function check(id,path){
  try{
    const r=await fetch('https://fapi.binance.com/fapi/'+path,{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!r.ok)return {http:r.status,valid:false};
    const a=await r.json(),now=Date.now();
    const recent=(ts,age)=>Number.isFinite(ts)&&now-ts>=-5000&&now-ts<=age;
    let valid=false;
    if(id==='five'||id==='minute'){
      const step=id==='five'?300000:60000;
      const closed=a.filter(b=>b[6]<now);
      valid=closed.length>=(id==='five'?49:2)&&recent(closed.at(-1)[6],step+5000)
        &&closed.every((b,i)=>b[0]%step===0&&b[6]===b[0]+step-1&&(!i||b[0]===closed[i-1][0]+step)
          &&+b[4]>0&&+b[5]>0&&b[9]!=null&&+b[9]>=0&&+b[9]<=+b[5]);
    }else if(id==='ticker')valid=a.symbol==='BTCUSDT'&&+a.price>0&&recent(a.time,60000);
    else if(id==='funding')valid=a.length===2&&a.every(x=>x.symbol==='BTCUSDT'&&x.fundingRate!=null&&Math.abs(+x.fundingRate)<.1&&+x.markPrice>0)&&recent(a.at(-1).fundingTime,9*3600000);
    else valid=a.length===2&&a[0].a+1===a[1].a&&recent(a[1].T,60000)&&+a[1].p>0;
    return {http:r.status,valid};
  }catch(e){return {valid:false,error:e.name}}
}
async function probe(){
  const results=Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([id,path])=>[id,await check(id,path)])));
  return {time:new Date().toISOString(),ok:Object.values(results).every(x=>x.valid),results};
}
export default {
  async scheduled(){console.log(JSON.stringify(await probe()))},
  async fetch(req){
    if(req.method!=='GET'||new URL(req.url).pathname!=='/check')return new Response('Not found',{status:404});
    return Response.json(await probe(),{headers:{'cache-control':'no-store'}});
  }
};
