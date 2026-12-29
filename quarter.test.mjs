import assert from 'node:assert/strict';
import fs from 'node:fs';
import {configure,boundary,processScan,catchUp,entryMinute} from './bot_gha.mjs';
const M=60000,F=5*M,Q=3*F;
const fresh=()=>({config:{source:'BTCUSDT SPOT',auto:true,enabled:{OF1:true,HT1:true,OF5:true,OFC:true}},positions:{},history:[],funding:[],cooldown:{},wallets:{OF1:100000,HT1:98985.44,OF5:100000,OFC:100000},scanCount:0});
const bars=(t,dir)=>Array.from({length:289},(_,i)=>{
 const c=50000+dir*i*16;
 return {t:t-(289-i)*F,o:c,h:c,l:c,c,v:100,tb:dir>0?70:30};
});
for(const dir of [-1,1])for(const offset of [0,15,30,45]){
 const t=Date.UTC(2026,11,29,5,offset),s=fresh(),a=bars(t,dir),price=a.at(-1).c;
 configure(s,false,t);
 assert.equal(boundary(t+Q-1),t);
 const notes=processScan(s,a,[],t,price);
 assert.equal(notes.length,1);assert.equal(notes[0].account,'OF5');
 assert.equal(Object.keys(s.positions).length,4);
 assert.throws(()=>configure(structuredClone(s),true,t));
 configure(s,false,t);
 assert.equal(s.positions.HT1.targetRiskUsd,989.8544);
 const old=s.positions.OFC.stop,D=s.positions.OFC.slD;
 const minute=i=>({t:t+i*M,h:price+dir*(dir>0?2.1:1.5)*D,l:price+dir*(dir>0?1.5:2.1)*D,o:price+dir*2*D,c:price+dir*2*D});
 for(const i of [5,10,15]){
   processScan(s,i===15?bars(t+Q,dir):a,Array.from({length:5},(_,j)=>minute(i-5+j)),t+i*M,price+dir*2*D);
   assert.equal(s.positions.OFC.stop,price+dir*D);
 }
 assert.equal(s.positions.OFC.stop,price+dir*D);
 const late=fresh();processScan(late,a,[],t+F,price);
 assert.equal(Object.keys(late.positions).length,0);
 const dup=fresh();dup.lastScan={barT:t-F};processScan(dup,a,[],t+M,price);
 assert.equal(Object.keys(dup.positions).length,0);
 const z=fresh();z.cache=a;configure(z,true,t);assert.equal(z.cache,undefined);
 assert.equal(z.config.source,'BTCUSDT PERPETUAL');configure(z,false,t);
 assert.equal(z.config.source,'BTCUSDT PERPETUAL');
}
console.log('PASS 4 accounts × long/short × 4 quarter boundaries, C lock, no duplicates, late entry, feed isolation');
const fbBar={t:Date.UTC(2026,11,29,5,0),o:50000,h:50200,l:49800,c:50100,v:10};
const fb=await entryMinute(fbBar.t+15000,fbBar,50050,async()=>{throw Error('HTTP 429')});
assert.deepEqual(fb,{o:50050,h:50200,l:49800,c:50100});
console.log('PASS entryMinute fallback');
