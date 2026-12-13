import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const previous=read('202611260004_student_roster_lookup.sql');
const next=read('202612050008_identity_security_signals.sql');
const fn=(sql,name)=>sql.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.'+name+'\\([\\s\\S]*?\\n\\$\\$;'))?.[0];
test('identity instrumentation preserves roster RPCs except fixed server log markers',()=>{
 for(const name of ['lookup_roster_student','submit_roster_student_profile']){
  const actual=fn(next,name);
  assert.ok(actual);
  assert.equal(actual.replace(/RAISE LOG USING ERRCODE = 'SM10[1-4]', MESSAGE = 'SMS_SECURITY_V1_[A-Z_]+';\n    /g,''),fn(previous,name));
 }
});
test('all security markers use fixed literal values, not student identifiers',()=>{
 const markers=[...next.matchAll(/RAISE LOG USING ERRCODE = '(SM10[1-4])', MESSAGE = '(SMS_SECURITY_V1_[A-Z_]+)';/g)];
 assert.equal(markers.length,7);
 assert.deepEqual(new Set(markers.map(m=>m[1])),new Set(['SM101','SM102','SM103','SM104']));
 assert.equal((next.match(/RAISE LOG USING/g)||[]).length,7);
 assert.match(next,/FROM PUBLIC, anon, authenticated;/);
 assert.match(next,/TO authenticated;/);
});
