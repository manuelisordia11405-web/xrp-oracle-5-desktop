// Browser diagnostic replay: verification only, not a venue outcome or live forecast.
import {v15Engine} from "./oracle-v15-engine.mjs";

const n=v=>typeof v==="number"&&Number.isFinite(v)?v:NaN;
export function replayDiagnostic(row){
  if(row?.schema!==1||row.version!=="15.3"||!row.features||!row.research||
     typeof row.data_fresh!=="boolean"||typeof row.index_configured!=="boolean")
    return {status:"unsupported"};
  const f=row.features, r=row.research;
  const x={price:n(row.model_input_price),target:n(row.target),left:n(row.seconds_left),
    fresh:row.data_fresh,index:row.index_configured,sigma:n(f.sigma),
    m30:n(f.momentum_30s),m120:n(f.momentum_120s),rsi:n(f.rsi_scaled),vwap:n(f.vwap_scaled),
    flow:n(f.executed_flow),book:n(f.book_imbalance),btc:n(f.btc_scaled),
    volatile:!!f.volatile,reversal:!!f.reversal};
  const out=v15Engine(x);
  const expected={p:r.model_score,primary:r.primary,verify:r.verifier,guard:r.guard,reason:r.reason};
  const compared=["guard","reason"], mismatches=[];
  for(const k of ["p","primary","verify","guard","reason"]){
    // Browser withholds numerical fields on missing/stale inputs; compare only actual evidence.
    if(k!=="guard"&&k!=="reason"){
      if(!Number.isFinite(expected[k])) continue;
      compared.push(k);
    }
    if(typeof expected[k]==="number" ? !Number.isFinite(out[k])||Math.abs(out[k]-expected[k])>1e-12 : out[k]!==expected[k]) mismatches.push(k);
  }
  return {status:mismatches.length?"mismatch":compared.length>2?"numeric_match":"guard_only_match",
    compared,mismatches,rawScore:Number.isFinite(out.p)?out.p:null,guard:out.guard,
    scope:row.index_configured?"index_as_reported_unverified":"coinbase_proxy"};
}
