import assert from 'node:assert/strict';
import fs from 'node:fs';
import {migrate,processScan,settle,reconcile,signal} from './bot_gha.mjs';
const T=Date.UTC(2026,11,30,0),M=60000;
const fixture=JSON.parse(fs.readFileSync(process.argv[2]||'state.json','utf8'));
const setup=()=>migrate(structuredClone(fixture),T);
const s=setup();
assert.equal(s.wallets.OF5,100000);assert.deepEqual(s.history,fixture.history);
assert.equal(s.wallets.HT1,fixture.wallets.HT1);
assert.throws(()=>migrate({},T));
assert.throws(()=>migrate({...fixture,positions:{HT1:{}}},T));
function data(end,d=1){
 return Array.from({length:300},(_,i)=>{
  const c=50000+(i===299?1200*d:0);
  return {t:end-(300-i)*5*M,c,o:c,h:c+1,l:c-1,v:10,tb:d>0?8:2}
 });
}
for(const d of [1,-1]){
 const a=setup(),ev=processScan(a,data(T-5*M,d),[],T-M,50000);
 assert.equal(ev.length,1);assert.equal(ev[0].account,'OF5');
 assert.equal(Object.keys(a.positions).length,3);
 const p=a.positions.OF5;
 assert.equal(p.dir,d);assert.equal(p.riskUsd,5000);assert(Math.abs(p.qty/a.positions.OF1.qty-5)<1e-8);
 const before=a.wallets.OF5;
 settle(a,p,T,50000);settle(a,p,T,50000);assert.equal(a.funding.length,1);
 assert(Math.abs(a.wallets.OF5-before+d*p.qty*5)<1e-6);
 const stop={t:T,o:50000,h:54000,l:46000,c:50000};
 const ex=processScan(a,data(T,d),[{t:T-M,o:50000,h:50000,l:50000,c:50000},stop],T+M,50000);
 assert.equal(ex.length,1);assert.equal(a.history.length,fixture.history.length+3);
 assert.equal(Object.keys(a.positions).length,0);
 const rates={[T]:[-.0002,50100]};
 reconcile(a,rates);const balance=a.wallets.OF5;reconcile(a,rates);assert.equal(balance,a.wallets.OF5);
 assert(Math.abs(balance-100000-a.history.at(-1).pnlUsd)<1e-6);
 assert.deepEqual(a.history.slice(0,fixture.history.length),fixture.history);
 assert.equal(migrate(a,T).wallets.OF5,balance);
 assert.equal(processScan(a,data(T+5*M,d),[],T+5*M,50000).length,0);
 assert.equal(processScan(a,data(T+125*M,d),[],T+125*M,50000).length,1);
 assert(Math.abs(a.positions.OF5.riskUsd-balance*.05)<1e-6);
}
const x=setup();x.config.enabled.OF5=false;
assert.equal(processScan(x,data(T),[],T,50000).length,0);
const quiet=data(T);quiet.at(-1).c=50000;
processScan(s,quiet,[],T,50000);
fs.writeFileSync('demo.json',JSON.stringify(s));
const bad=setup();bad.wallets.HT1+=1;assert.throws(()=>migrate(bad,T));
const {entryMinute}=await import('./bot_gha.mjs');
const ticks=Array.from({length:1001},(_,a)=>({a,T:T+100+a,p:a===998?48000:50000}));
const b=await entryMinute(T+100,{t:T,c:50000},50000,async q=>q.includes('fromId=1000')?ticks.slice(1000):ticks.slice(0,1000));
assert.equal(b.l,48000);
await assert.rejects(entryMinute(T+100,{t:T,c:50000},50000,async()=>[ticks[0],ticks[2]]));
await assert.rejects(entryMinute(T+100,{t:T,c:50000},50000,async()=>{throw Error('offline')}));
console.log('PASS');
