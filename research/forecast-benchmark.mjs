// Offline paper research only. No network, trading, or claims about expected returns.
// Input: {scope, round, close, horizon, published, inputsThrough, receivedThrough,
//         settled, label, features}; times are UTC Unix milliseconds, features numeric.
// Use a fixed versioned feature list upstream. Never supply post-cutoff features.
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const sigmoid=z=>1/(1+Math.exp(-Math.max(-35,Math.min(35,z))));
function fit(X,y,{steps=1200,rate=.06,l2=.02}={}){
  const w=Array(X[0].length).fill(0);
  for(let j=0;j<steps;j++){
    const g=w.map((v,i)=>i?l2*v:0);
    X.forEach((x,i)=>{const e=sigmoid(dot(w,x))-y[i];x.forEach((v,k)=>g[k]+=v*e/X.length)});
    g.forEach((v,i)=>w[i]-=rate*v);
  }
  return w;
}
function score(probs,rows){
  const bins=Array.from({length:10},(_,i)=>({lo:i/10,hi:(i+1)/10,n:0,p:0,y:0}));
  let hits=0,brier=0;
  probs.forEach((p,i)=>{const y=rows[i].label;hits+=Number((p>=.5)===Boolean(y));brier+=(p-y)**2;const b=bins[Math.min(9,Math.floor(p*10))];b.n++;b.p+=p;b.y+=y});
  return {n:rows.length,accuracy:hits/rows.length,brier:brier/rows.length,calibration:bins.filter(b=>b.n).map(b=>({lo:b.lo,hi:b.hi,n:b.n,meanProbability:b.p/b.n,observedRate:b.y/b.n}))};
}
export function benchmark(rows,{scope,horizon,calibrationStart,testStart,testEnd,purgeMs=900000,minRows=20}={}){
  if(!['exchange','official'].includes(scope)||![5,3,1].includes(horizon)||![calibrationStart,testStart,testEnd,purgeMs].every(Number.isSafeInteger)||!(calibrationStart<testStart&&testStart<testEnd)||purgeMs<0||!Number.isSafeInteger(minRows)||minRows<2)throw Error('invalid benchmark configuration');
  const groups={train:[],calibrate:[],test:[]},used=new Set(),summary={invalid:0,purged:0,notEligible:0};
  let featureCount;
  for(const r of rows){
    if(r.scope!==scope||r.horizon!==horizon)continue;
    if(r.status==='NO SIGNAL'){summary.notEligible++;continue;}
    const cut=r.close-r.horizon*60000;
    if(![r.close,r.published,r.inputsThrough,r.receivedThrough,r.settled].every(Number.isSafeInteger)||r.inputsThrough>r.receivedThrough||r.receivedThrough>cut||r.published<r.receivedThrough||r.published>cut||cut-r.published>15000||r.settled<r.close||![0,1].includes(r.label)||typeof r.round!=='string'||!r.round||!Array.isArray(r.features)||!r.features.length||!r.features.every(Number.isFinite)){summary.invalid++;continue;}
    const key=r.round;
    if(used.has(key))throw Error('duplicate round in selected scope/horizon');
    used.add(key);
    if(r.close>=testEnd)continue;
    const set=r.close<calibrationStart?'train':r.close<testStart?'calibrate':'test';
    const next=set==='train'?calibrationStart:set==='calibrate'?testStart:testEnd;
    const begin=set==='train'?-Infinity:set==='calibrate'?calibrationStart:testStart;
    if(r.settled>=next-purgeMs||cut<begin+purgeMs){summary.purged++;continue;}
    featureCount??=r.features.length;
    if(featureCount!==r.features.length)throw Error('inconsistent feature width');
    groups[set].push(r);
  }
  const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));
  if(Object.values(counts).some(n=>n<minRows)||['train','calibrate'].some(k=>new Set(groups[k].map(r=>r.label)).size<2))return {status:'insufficient_data',scope,horizon,counts,summary};
  const {train,calibrate,test}=groups;
  const mean=train[0].features.map((_,j)=>train.reduce((a,r)=>a+r.features[j],0)/train.length);
  const scale=mean.map((m,j)=>Math.sqrt(train.reduce((a,r)=>a+(r.features[j]-m)**2,0)/train.length)||1);
  const x=r=>[1,...r.features.map((v,j)=>(v-mean[j])/scale[j])];
  const w=fit(train.map(x),train.map(r=>r.label));
  const raw=r=>dot(w,x(r));
  const cw=fit(calibrate.map(r=>[1,raw(r)]),calibrate.map(r=>r.label));
  const base=(train.reduce((a,r)=>a+r.label,0)+1)/(train.length+2);
  return {status:'paper_research',scope,horizon,counts,summary,
    model:score(test.map(r=>sigmoid(dot(cw,[1,raw(r)]))),test),
    empiricalBaseline:score(test.map(()=>base),test),
    uncalibratedModel:score(test.map(r=>sigmoid(raw(r))),test)};
}
