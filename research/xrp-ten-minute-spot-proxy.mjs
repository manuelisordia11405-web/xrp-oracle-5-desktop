// Retrospective Kraken XRP/USD spot proxy only. No networking, trading or live probabilities.
import {readFileSync} from 'node:fs';
const {bars:v,memberSHA256,member}=JSON.parse(readFileSync(0,'utf8'));
if(member!=='XRPUSD_1.csv'||memberSHA256!=='c68c49abbc565b6f6a1619913508f4194f329b4267b2af4e50d0d4b4475bc45c'||!Array.isArray(v)) throw Error('wrong pinned archive member');
const M=60000,H=15*M,D=1440*M,S=Date.UTC(2026,8,1),A=Date.UTC(2026,6,1),E=Date.UTC(2026,9,1);
const rows=[], skipped={incomplete:0,outcomeTie:0,targetSideTie:0},N={train:0,test:0};
const b=new Map();
for(const r of v){
 const [t,o,h,l,c,volume,n]=r.map(Number); if(!Number.isSafeInteger(t)||t%60||b.has(1000*t)||!(o>0&&c>0&&l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&volume>0&&n>0))throw Error('bad archived row');
 b.set(t*1000,{o,c,volume});
}
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length, clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),sig=x=>1/(1+Math.exp(-x));
for(let t=A+H;t+H<=E;t+=H) {
 const partition=t+H<=S?'train':t-16*M>=S?'test':null;
 if(!partition)continue;
 const need=Array.from({length:31},(_,j)=>t+(j-16)*M);
 if(need.some(x=>!b.has(x))){skipped.incomplete++;continue;}
 // End timestamps are one minute after the archive’s start timestamps.
 const cutoff=t+5*M,last=t+3*M;
 if(last+M+500>cutoff||last+2*M+500<=cutoff||t+M+500>cutoff)throw Error('time guard failed');
 const close=(dt)=>b.get(dt).c,spot=close(last),target=b.get(t).o,settle=close(t+14*M);
 if(settle===target){skipped.outcomeTie++;continue;}
 const sc=Number(spot>target),y=Number(settle>target);
 if(spot===target)skipped.targetSideTie++;
 const log=(a,b)=>10000*Math.log(a/b);
 const dist=log(spot,target),mom=log(spot,close(last-3*M)),mom1=log(spot,close(last-M));
 const vol=Math.sqrt(avg(Array.from({length:19},(_,i)=>log(close(last-i*M),close(last-(i+1)*M))**2)));
 const re=(n)=>clamp(n/25,-8,8), rel=clamp(dist/Math.max(vol,1),-8,8);
 const volratio=avg([0,1,2].map(i=>b.get(last-i*M).volume))/avg(Array.from({length:12},(_,i)=>b.get(last-(i+3)*M).volume));
 rows.push({partition,t,y,targetSide:spot===target?.5:sc,momentum:mom===0?.5:Number(mom>0),
    features:[rel,re(dist),re(mom),re(mom1),re(vol),clamp(Math.log(volratio),-3,3)]});
 N[partition]++;
}
const train=rows.filter(r=>r.partition==="train"),test=rows.filter(r=>r.partition==="test"),fit=(pick)=>{
 const x=train.map(r=>[1,...pick(r.features)]),w=x[0].map(()=>0);
 const score=x=>sig(x.reduce((s,v,i)=>s+v*w[i],0));
 for(let k=0;k<800;k++){
   const g=w.map((v,j)=>j?.005*v:0);
   for(let i=0;i<train.length;i++){
    const d=(score(x[i])-train[i].y)/train.length;
    for(let j=0;j<w.length;j++)g[j]+=d*x[i][j];
   }
   for(let j=0;j<w.length;j++)w[j]-=.15*g[j];
 }
 return Object.assign(r=>score([1,...pick(r.features)]),{weights:w.slice()});
};
if(!train.length||!test.length)throw Error('empty chronological partition');
const base=avg(train.map(r=>r.y));
const models={fair:()=>.5,trainRate:()=>base,targetSide:r=>r.targetSide,momentum3m:r=>r.momentum,
 conditionalStrike:fit(x=>x.slice(0,2)), momentumVolatility:fit(x=>x.slice(2)),combined:fit(x=>x)};
const truth=(p,y)=>p===.5?.5:Number(Number(p>.5)===y),bs=(p,y)=>(p-y)**2;
const metrics={};
for(const [k,f] of Object.entries(models)){
 const ps=test.map(f), ds=ps.map((p,i)=>bs(p,test[i].y));
 metrics[k]={accuracy:avg(ps.map((p,i)=>truth(p,test[i].y))),correct:ps.reduce((x,p,i)=>x+truth(p,test[i].y),0),brier:avg(ds),qualifiedDirection:ps.filter(p=>p!==.5).length};
}
const comp=(a,b,metric)=>{
 let seed=12345678;
 const by=new Map();
 for(const r of test){const d=Math.floor(r.t/D);const q=by.get(d)??[0,0];q[0]+=metric(models[a](r),r.y)-metric(models[b](r),r.y);q[1]++;by.set(d,q);}
 const ds=[...by.values()],out=[];
 for(let k=0;k<2000;k++){
  let sum=0,n=0;
  for(let m=0;m<ds.length;m++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const [s,c]=ds[Math.floor(seed/2**32*ds.length)];sum+=s;n+=c;}
  out.push(sum/n);
 }
 out.sort((x,y)=>x-y);
 return {delta:avg(test.map(r=>metric(models[a](r),r.y)-metric(models[b](r),r.y))),lo:out[50],hi:out[1949],days:ds.length};
};
const distanceBins=[0,5,10,20,40,Infinity].slice(0,-1).map((lo,i)=>{
 const hi=[5,10,20,40,Infinity][i], qualified=test.filter(x=>Math.abs(x.features[1]*25)>=lo&&Math.abs(x.features[1]*25)<hi);
 return{lo,hi:String(hi),n:qualified.length,accuracy:avg(qualified.map(r=>truth(r.targetSide,r.y)))};
});
console.log(JSON.stringify({memberSHA256,rows:b.size,counts:N,skipped,metrics,distanceBins,combinedVsTargetAccuracy:comp('combined','targetSide',truth),combinedVsStrikeBrier:comp('combined','conditionalStrike',bs),
 targetVsMomentumAccuracy:comp('targetSide','momentum3m',truth),outcomeUp:avg(test.map(r=>r.y)),coefficients:process.argv.includes('--coefficients')?Object.fromEntries(Object.entries(models).filter(([,f])=>f.weights).map(([name,f])=>[name,f.weights])):undefined,testFirst:new Date(test[0].t).toISOString(),testLast:new Date(test.at(-1).t+H).toISOString()},null,2));