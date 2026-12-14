import test from 'node:test';
import assert from 'node:assert/strict';
import {checkDataRights} from './data-rights-gate.mjs';
const s={sourceId:'fiction',datasetId:'training-fixture',accessMethod:'fixture',region:'US-AZ',licensedAccountScope:'test owner only',
 dataFields:['price'],dataStart:'2026-10-01',dataEnd:'2026-10-02',retentionDays:2};
const request={audience:'owner-internal',ownerApprovalRef:'test approval',actions:['backtest'],uses:[s]};
const grant={...s,status:'explicit_grant_verified',audience:'owner-internal',ownerApprovalRef:'test approval',
 validFrom:'2026-12-01',validThrough:'2026-12-31',reviewedOn:'2026-12-01',
 dataFrom:'2026-10-01',dataThrough:'2026-10-03',maxRetentionDays:3,allowedActions:['backtest'],permissionEvidenceRef:'fiction terms',
 upstreamClearanceRef:'no external fixture inputs',attributionOrConditions:'test only'};
const run=(p={},r=request,overrides={})=>checkDataRights({policy:{schemaVersion:1,marketResearchFrozen:false,approvedUses:[grant],...p},
 catalog:[{source_id:'fiction'}],request:r,today:'2026-12-14',expectedSources:['fiction'],expectedActions:['backtest'],...overrides});
test('global pause and an unknown or expired scope deny with no data use',()=>{
 assert.equal(run({marketResearchFrozen:true}).allowed,false);
 assert.equal(run({approvedUses:[]}).allowed,false);
 assert.equal(run({},request,{today:'2027-01-01'}).allowed,false);
 assert.equal(run({},request,{expectedSources:['other source']}).allowed,false);
});
test('only intact matching scope passes the synthetic compliance fixture',()=>{
 assert.equal(run().allowed,true);
 assert.equal(run({}, {...request,audience:'public'}).allowed,false);
 assert.equal(run({}, {...request,uses:[{...s,retentionDays:99}]}).allowed,false);
 assert.equal(run({}, {...request,uses:[{...s,dataFields:['quote depth']}]}).allowed,false);
 assert.equal(run({}, {...request,actions:['backtest','validate']} ).allowed,false);
 assert.equal(run({}, {...request,uses:[{...s,licensedAccountScope:'different account'}]}).allowed,false);
});
