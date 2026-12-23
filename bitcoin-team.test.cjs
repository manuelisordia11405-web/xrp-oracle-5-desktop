// Run with node bitcoin-team.test.cjs. Uses the Terminal's actual functions.
const assert=require('node:assert/strict'),html=require('node:fs').readFileSync(__dirname+'/bitcoin-mobile.html','utf8');
const slice=(a,b)=>{let i=html.indexOf(a),j=html.indexOf(b,i);assert(i>=0&&j>i);return html.slice(i,j)};
const {rapidScan,earlyTurn,rapidGuard,roleReview,settledTeams,teamScores}=Function(
 'const valid=Number.isFinite, grace=10000, checkpoints=[600,300];'+
 slice('const scenarioRule=', 'const roundedCents=')+slice('const roundedCents=', '\n')+
 slice('function scoredPoint(', 'function validationRoster(')+slice('function microTape(', '// Compare nonoverlapping')+
 slice('function rapidScan(', 'function rapidRead(')+slice('function settledTeams(', 'function paint(t,d)')+
 'return {rapidScan,earlyTurn,rapidGuard,roleReview,settledTeams,teamScores}')();
const t=90000000;
for(const side of [1,-1]){
 const tape=new Map();
 for(let i=0;i<=50;i++)tape.set(i,{at:t-10000+200*i,p:50000+side*(i<41?0:i<=45?25:25-2*(i-45)),v:1,aggressor:side>0?'sell':'buy'});
 const scan=()=>rapidScan(t,{received:t,at:t,id:50},50,{id:0},tape);
 const r=scan();
 assert.equal(r.fast,0);assert.equal(earlyTurn(r,side),true);
 assert.match(rapidGuard(r,side),/Fresh 1s/);
 assert.equal(rapidGuard(r,-side),'');
 for(const change of [{provisional:true},{unstable:true},{lastTurn:t-1001},{dir:side},{ready:false}])
  assert.equal(earlyTurn({...r,...change},side),false);
 tape.get(50).v=12;assert.equal(earlyTurn(scan(),side),false);
 tape.delete(48);assert.equal(scan().ready,false);
}
const team={lead:1,calls:{scout:1,sentiment:1,chart:-1,venue:0},decision:0,priorEntry:0};
const f={side:1,team,confidence:'Moderate'};
const rows=Array.from({length:20},(_,i)=>{
 const close=(i+1)*900000,due=close-600000;
 return {close,target:100,settlementPrice:101,outcome:1,outcomeSource:'Kalshi helper',resolvedAt:close+10,
 points:{600:{t:due,through:due,spot:102,forecast:f,scenario:{rule:'KXBTC15M-2dp-at-least',share:.6,baseShare:.6,low:99,high:102}}}};
});
const review=(data,h=600,spot=101)=>roleReview(data,{close:t+600000,target:100},h,t,spot,f);
assert.equal(review(rows.slice(1)).weighted,null);
assert.equal(review(rows,300).matches,0);assert.equal(review(rows,600,99).matches,0);
const result=review(rows);
assert.deepEqual(result.weights,[1.25,1.25,.75,1]);assert.equal(result.weighted,1);
assert.equal(review([...rows,rows[0]]).matches,19);
for(const change of [{resolvedAt:t+1},{outcomeSource:'Imported JSON · unverified'},{settlementPrice:98},{outcome:null}])
 assert.equal(settledTeams([{...rows[0],...change}],t).length,0);
assert.equal(team.decision,0);
team.reviewV2=result;
assert.match(teamScores(rows,t),/20 \/ 20 \/ 20 on 20 matched/);
console.log('Two-way turn, tape quality, role weights and settlement checks passed.');
const update=Function('earlyTurn',`
 let streak;
 const state={},pressureEpoch=1,reviewClock=()=>({age:15,flips:[]}),freshTrendFeed=()=>true,
 confirmedFrame=()=>true,set=()=>{},bias=String,dominated=()=>false;
 ${slice('function rejectionGuard(', 'function rapidScan(')}
 ${slice('function caution(', 'function sizeFlow(')}
 ${slice('function assessTeam(', 'function trialForecast(')}
 return updateTeam;`)(earlyTurn);
for(const side of [-1,1]){
 const rapid={observed:t,lastTurn:t,ready:true,dir:-side,fast:0,spans:[{sec:1,bp:-2*side,n:4,largest:1,buy:side>0?0:4,sell:side>0?4:0}]};
 for(const blocked of [false,true]){
  const read={side,entry:side,confidence:'Moderate',rapid,fastHold:rapidGuard(rapid,side),warning:blocked};
  update(t,{close:t+60000,target:100},{slices:[{},{},{n:0}],buy:5,total:10},{s:side},{s:side,ribbon:side},read,{side});
  assert.equal(read.entry,0);assert.equal(read.team.turnOnly,!blocked);
 }
}
console.log('Isolated veto and overlapping warnings passed.');

{
const review=Function('const valid=Number.isFinite,grace=10000,checkpoints=[600];'+
 slice('const scenarioRule=', 'const roundedCents=')+slice('const roundedCents=', '\n')+
 slice('function scoredPoint(', 'function validationMetrics(')+slice('function settledTeams(', '// Combine correlated')+
 slice('function feeUnits(', 'function lockQuote(')+slice('function reportPaper(', 'function latestPoint(')+'return reportPaper')();
function sample(i,a,side=1,outcome=1){
 const close=900000*i,t=close-600000;
 return {close,target:100,resolvedAt:close+1,settlementPrice:outcome?100:99,outcome,outcomeSource:'Kalshi helper',
 points:{600:{t,through:t,spot:99,scenario:{rule:'KXBTC15M-2dp-at-least',share:.5,baseShare:.5,low:98,high:102},
 forecast:{side,entry:side},quote:{source:'helper',at:t+5000,y:side>0?a:10000-a,n:side<0?a:10000-a}}}};
}
const batch=[sample(1,2000),sample(2,4000,-1),sample(3,6000,-1,0),sample(4,5000),sample(5,5000),sample(6,5000)];
batch[3].points[600].quote.source='manual';
batch[4].points[600].forecast.entry=0;
batch[5].points[600].quote.at++;
const output=review(batch,9e7,true);
assert.ok(output.includes('4/5 entries priced · 1 manual'));
assert.ok(output.includes('Helper asks only · 3 entries'));
assert.ok(output.includes('Under 40¢ · 1/1 won (100.0%) · break-even 21.12% · net $0.7888'));
assert.ok(output.includes('40¢ to <60¢ · 0/1 won (0.0%) · break-even 41.68% · net −$0.4168'));
assert.ok(output.includes('60¢ and up · 1/1 won (100.0%) · break-even 61.68% · net $0.3832'));
const excluded=[sample(7,2500),sample(7,2500),{...sample(8,2500),resolvedAt:1},{...sample(9,2500),resolvedAt:1e8},{...sample(10,2500),settlementPrice:99},{...sample(11,2500),outcomeSource:'Manual'}];
assert.ok(review(excluded,9e7,true).includes('No scored calls'));
assert.ok(review(excluded,9e7,false).includes('1/1 right'));
assert.ok(!review(excluded,9e7,false).includes('Under 40'));
console.log('Price groups, fees, manual separation, WAIT, stale quotes and settlement exclusions passed.');
}
