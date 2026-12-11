import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {v15Engine,v15Attribution,LIVE_REFERENCE_BLOB} from './oracle-v15-engine.mjs';

// Verbatim pinned index.html reference, independent of the port under test.
function pinnedLiveEngine(x){
 const lim=(v,l,h)=>Math.max(l,Math.min(h,v)),ok=Number.isFinite;
 const phi=z=>{let a=Math.abs(z),t=1/(1+.2316419*a),p=1-Math.exp(-a*a/2)/Math.sqrt(2*Math.PI)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return z>=0?p:1-p};
 if(!x.fresh||![x.price,x.target,x.sigma,x.left].every(ok)||x.price<=0||x.target<=0||x.sigma<=0||x.left<=0||x.left>900)return {p:null,guard:'WAIT',reason:'Stale or incomplete inputs'};
 const T=x.left, sd=x.price*x.sigma*Math.sqrt(Math.max(1,T-40)/60),floor=x.price*(x.index ? .00008 : .00030),d=Math.hypot(sd,floor),z=(x.price-x.target)/d;
 const signals=[lim(z,-1,1),x.m30,x.m120,x.rsi,x.vwap,x.flow,x.book],weights=[.32,.14,.15,.08,.09,.12,.10];
 const features=signals.map(v=>ok(v)?lim(v,-1,1):0), present=signals.filter(ok).length;
 const drift=features.slice(1).reduce((s,v,i)=>s+v*weights[i+1],0)/.68;
 const trend=lim(drift+.10*(ok(x.btc)?lim(x.btc,-1,1):0),-1,1);
 const move=x.price*x.sigma*.28*trend*Math.sqrt(T/60),primary=phi((x.price-x.target+move)/d),verify=phi((x.price-x.target)/Math.hypot(d*1.35,floor));
 const p=lim(.65*primary+.35*verify,.01,.99),side=p>=.5?1:-1,agree=signals.filter(v=>ok(v)&&side*v>.10).length;
 const spread=Math.abs(primary-verify),flip=1-Math.max(p,1-p);let reason='Consensus met (research only)';
 if(T>300)reason='Early horizon failed synthetic reversal test';else if(T<60)reason='Final-minute settlement samples not integrated';else if(present<7)reason='Missing one or more indicators';else if(x.volatile)reason='Volatility stress';else if(x.reversal)reason='Reversal warning';else if(!x.index)reason='Exchange proxy only; official index not verified';else if(agree<4||spread>.15||(primary>=.5)!==(verify>=.5))reason='Independent engines disagree / weak consensus';else if(Math.max(p,1-p)<.90)reason='Below research confidence threshold';
 return {p,primary,verify,agree,present,spread,flip,features,guard:reason==='Consensus met (research only)'?(side===1?'UP':'DOWN'):'WAIT',reason};
}

const fixture={fresh:true,index:true,price:1.003,target:1,sigma:.0007,left:180,m30:.5,m120:.6,rsi:.7,vwap:.5,flow:.8,book:.7,btc:.3,volatile:false,reversal:false};
test('exact v15Engine source parity against pinned browser function',()=>{
 assert.match(LIVE_REFERENCE_BLOB,/^[a-f0-9]{40}$/);
 const digest=f=>createHash("sha256").update(f.toString().replace("pinnedLiveEngine","v15Engine")).digest("hex");
 assert.equal(digest(v15Engine),digest(pinnedLiveEngine));
});
test('numerical parity across boundaries, guards, missing indicators and randomized fixtures',()=>{
 const edge=[fixture,{...fixture,left:300},{...fixture,left:300.01},{...fixture,left:60},{...fixture,left:59.999},{...fixture,index:false},{...fixture,flow:NaN},{...fixture,reversal:true},{...fixture,volatile:true},{...fixture,fresh:false},{...fixture,left:0},{...fixture,price:NaN}];
 let seed=345829265;
 function next(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32}
 for(let i=0;i<512;i++){
   const u=()=>4*next()-2;
   edge.push({...fixture,price:1+u()/300,left:900*next(),sigma:.0001+.003*next(),
     m30:u(),m120:u(),rsi:u(),vwap:u(),flow:u(),book:u(),btc:u(),index:next()>.3,
     fresh:next()>.1,volatile:next()>.85,reversal:next()>.7});
 }
 for(const x of edge)assert.deepEqual(v15Engine(x),pinnedLiveEngine(x));
 assert.equal(v15Engine({...fixture,index:false}).guard,'WAIT');
 assert.match(v15Engine({...fixture,left:59.999}).reason,/Final-minute/);
 assert.equal(v15Engine({...fixture,fresh:false}).p,null);
});
test('neutral-input attribution does not change the reference or impute missing indicators',()=>{
 const r=v15Attribution({...fixture,book:NaN});
 assert.deepEqual(r.reference,v15Engine({...fixture,book:NaN}));
 const book=r.effects.find(x=>x.name==='book');
 assert.equal(book.missing,true);
 assert.equal(book.deltaUp,null);
 const flow=r.effects.find(x=>x.name==='flow');
 assert.equal(flow.deltaUp,r.reference.p-v15Engine({...fixture,book:NaN,flow:0}).p);
 assert.equal(v15Attribution({...fixture,fresh:false}).effects.length,0);
});
