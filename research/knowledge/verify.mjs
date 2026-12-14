import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const base=new URL('./',import.meta.url);
const file=p=>new URL(p,base);
const read=p=>JSON.parse(readFileSync(file(p),'utf8'));
const sources=read('sources.json'), experiments=read('experiments.json'),heads=read('file-inventory.json');
for(const [name,rows] of [['sources',sources],['experiments',experiments]]){
 assert.ok(rows.length>=20,name);
 const ids=rows.map(r=>r.id);
 assert.equal(new Set(ids).size,ids.length,name);
 for(const id of ids)assert.match(id,/^[\w-]+$/u);
}
for(const s of sources){
 assert.equal(new URL(s.url).protocol,'https:');
 for(const key of ['name','role','independence','access','provides','investigated_or_used','limitations'])
  assert.ok(typeof s[key]==='string'&&s[key].trim(),`${s.id}/${key}`);
}
for(const e of experiments){
 for(const key of ['topic','evidence','status','result','limitations'])
  assert.ok(typeof e[key]==='string'&&e[key].trim(),`${e.id}/${key}`);
 for(const link of e.evidenceLinks)assert.ok(/^https:\/\//.test(link)||existsSync(file(link)),link);
}
assert.equal(heads.length,new Set(heads.map(h=>h.repository+'/'+h.branch)).size);
for(const h of heads)assert.match(h.sha,/^[a-f0-9]{40}$/);
const readme=readFileSync(file('README.md'),'utf8');
for(const ref of readme.matchAll(/\]\((?!https?:\/\/)([^)]+)\)/g))assert.ok(existsSync(file(ref[1])),ref[1]);
console.log(`Registry checked: ${sources.length} source records, ${experiments.length} experiment records, ${heads.length} visible heads.`);
