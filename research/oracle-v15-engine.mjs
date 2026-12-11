// Paper research only. Exact v15Engine function from main index.html blob 6f6d8795c8f68d485fa0d73f012827af29dd3520.
// This ports the formula, not the browser input pipeline or authenticated settlement index.
export const LIVE_REFERENCE_BLOB = "6f6d8795c8f68d485fa0d73f012827af29dd3520";
export const ENGINE_VERSION = "15.3-v15Engine/"+LIVE_REFERENCE_BLOB.slice(0,12);

export function v15Engine(x){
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

const SCALED = Object.freeze(["m30","m120","rsi","vwap","flow","book","btc"]);
export function v15Attribution(x) {
  const reference=v15Engine(x);
  if(!Number.isFinite(reference.p))return {reference,effects:[]};
  const effects=SCALED.map(name=>{
    // Set one valid input to neutral zero. This is sensitivity, not an additive decomposition.
    if(!Number.isFinite(x[name]))return {name,missing:true,neutralProbability:null,deltaUp:null,guard:null};
    const neutral=v15Engine({...x,[name]:0});
    return {name,missing:false,neutralProbability:neutral.p,deltaUp:reference.p-neutral.p,guard:neutral.guard};
  });
  const neutral=v15Engine({...x,target:x.price});
  effects.unshift({name:"distanceToTarget",missing:false,neutralProbability:neutral.p,deltaUp:reference.p-neutral.p,guard:neutral.guard});
  return {reference,effects};
}
