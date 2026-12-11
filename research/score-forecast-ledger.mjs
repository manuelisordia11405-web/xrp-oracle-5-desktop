import {readFileSync} from 'node:fs';
import {scoreLedger} from './forecast-ledger.mjs';
try {
  const input=JSON.parse(readFileSync(process.argv[2]??0,'utf8'));
  for(const k of ['rows','outcomes','reversalEvents','receipts']) if(!Array.isArray(input[k])) throw new TypeError(k+' must be an array');
  console.log(JSON.stringify({paperResearchOnly:true,...scoreLedger(input.rows,input.outcomes,input.reversalEvents,input.receipts)},null,2));
} catch(error) {
  console.error('Cannot score ledger: '+error.message);
  process.exitCode=1;
}
