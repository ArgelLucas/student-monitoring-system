import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../supabase/migrations/'+p,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const old=read('202612050009_roster_lookup_rate_limit.sql'),sql=read('202612050010_realtime_lookup_events.sql');
const fn=s=>s.match(/CREATE OR REPLACE FUNCTION public\.lookup_roster_student\([\s\S]*?\n\$\$;/)[0];
test('only normally returning rejections add trusted events; lookup auth and success contract unchanged',()=>{
 assert.equal(fn(sql).replace(/    PERFORM public\.nexus_record_lookup_rejection\('SM10[12]'\);\n/g,''),fn(old));
 assert.equal((fn(sql).match(/PERFORM public\.nexus_record_lookup_rejection/g)||[]).length,2);
 assert.match(sql,/Lookup RPC differs from migration 009/);
});
test('event table contains only fixed code, random ID and timestamp; reader access is explicit',()=>{
 const table=sql.match(/CREATE TABLE public\.nexus_security_events \([\s\S]*?\n\);/)[0];
 assert.doesNotMatch(table,/student_number|user_id|email|name|ip_address/i);
 assert.match(sql,/ALTER TABLE public\.nexus_security_events ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/REVOKE ALL ON public\.nexus_security_events FROM PUBLIC, anon, authenticated/);
 assert.match(sql,/GRANT SELECT ON public\.nexus_security_events TO authenticated/);
 assert.match(sql,/USING \(\(SELECT public\.nexus_can_read_security_events\(\)\)\)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.nexus_record_lookup_rejection\(text\) FROM PUBLIC, anon, authenticated/);
 assert.doesNotMatch(sql,/GRANT (INSERT|UPDATE|DELETE|ALL|EXECUTE ON FUNCTION public\.nexus_record)/);
});
