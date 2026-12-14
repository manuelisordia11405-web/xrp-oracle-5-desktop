// Compliance check only. No market data, account, network or workflow calls.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const iso=/^\d{4}-\d{2}-\d{2}$/;
function validDate(s){
 if(typeof s!=='string'||!iso.test(s))return false;
 const m=Date.parse(s);return Number.isFinite(m)&&new Date(m).toISOString().slice(0,10)===s;
}
const actions=new Set(['collect','cache','backtest','model','validate','publish-derived','publish-raw','serve-private','serve-public']);
const audiences=new Set(['owner-internal','licensed-team','public']);
const text=x=>typeof x==='string'&&x.trim().length>0;
const fail=reason=>({allowed:false,reason});

export function checkDataRights({policy,catalog,request,expectedSources=[],expectedActions=[],today=new Date().toISOString().slice(0,10)}={}){
 if(policy?.schemaVersion!==1||policy?.marketResearchFrozen!==false)return fail('Research freeze is on or the policy is invalid.');
 if(!Array.isArray(policy.approvedUses)||!Array.isArray(catalog)||!validDate(today))return fail('Missing verified policy or source catalog.');
 if(!request||!Array.isArray(request.uses)||!request.uses.length||!audiences.has(request.audience)||!text(request.ownerApprovalRef))return fail('Missing documented project scope or owner approval reference.');
 if(!Array.isArray(request.actions)||!request.actions.length||!request.actions.every(a=>actions.has(a)))return fail('Unrecognized or missing declared use.');
 if(!expectedActions.every(a=>request.actions.includes(a))||!expectedSources.every(s=>request.uses.some(u=>u.sourceId===s)))return fail('This entry point requires more sources or permissions than declared.');
 if(request.actions.some(a=>a==='serve-public'||a.startsWith('publish-'))&&request.audience!=='public')return fail('Publication needs a matching public audience declaration.');
 for(const u of request.uses){
  if(!catalog.some(s=>s.source_id===u.sourceId))return fail('Unreviewed source.');
  if(!text(u.datasetId)||!text(u.accessMethod)||!text(u.region)||!text(u.licensedAccountScope)||!Array.isArray(u.dataFields)||!u.dataFields.length||!u.dataFields.every(text))return fail('Missing exact dataset, fields, endpoint/access, region or account scope.');
  if(!validDate(u.dataStart)||!validDate(u.dataEnd)||u.dataStart>u.dataEnd)return fail('A bounded data window is required.');
  if(!Number.isSafeInteger(u.retentionDays)||u.retentionDays<0)return fail('Retention was not declared.');
  const candidate=policy.approvedUses.find(p=>p.status==='explicit_grant_verified'&&p.sourceId===u.sourceId&&
    p.datasetId===u.datasetId&&p.accessMethod===u.accessMethod&&p.region===u.region&&p.licensedAccountScope===u.licensedAccountScope&&
    p.audience===request.audience&&p.ownerApprovalRef===request.ownerApprovalRef&&
    validDate(p.validFrom)&&validDate(p.validThrough)&&p.validFrom<=today&&p.validThrough>=today&&
    validDate(p.reviewedOn)&&p.reviewedOn<=today&&validDate(p.dataFrom)&&validDate(p.dataThrough)&&p.dataFrom<=u.dataStart&&p.dataThrough>=u.dataEnd&&
    text(p.permissionEvidenceRef)&&text(p.upstreamClearanceRef)&&text(p.attributionOrConditions)&&
    p.maxRetentionDays>=u.retentionDays&&u.dataFields.every(f=>p.dataFields?.includes(f))&&request.actions.every(a=>p.allowedActions?.includes(a)));
  if(!candidate)return fail(`No explicit in-scope, current permission for ${u.sourceId} and its upstream rights.`);
 }
 return {allowed:true,reason:'Declared uses match documented approved scopes.'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const read=(p)=>JSON.parse(readFileSync(p,'utf8'));
  const policy=read(new URL('./data-rights-policy.json',import.meta.url));
  const catalog=read(new URL('./data-permissions.json',import.meta.url));
  const requestPath=process.argv[2];
  const request=requestPath&&requestPath!=='-'?read(requestPath):null;
  const expectedSources=process.argv[3]?.split(',').filter(Boolean)??[];
  const expectedActions=process.argv[4]?.split(',').filter(Boolean)??[];
  const result=checkDataRights({policy,catalog,request,expectedSources,expectedActions});
  process.stdout.write(result.reason+'\n');process.exitCode=result.allowed?0:3;
 }catch{process.stderr.write('Data-rights gate failed closed.\n');process.exitCode=3;}
}
