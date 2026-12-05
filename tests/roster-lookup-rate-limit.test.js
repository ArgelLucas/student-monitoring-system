import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const old=read('supabase/migrations/202612050008_identity_security_signals.sql'),next=read('supabase/migrations/202612050009_roster_lookup_rate_limit.sql');
const fn=s=>s.match(/CREATE OR REPLACE FUNCTION public\.lookup_roster_student\([\s\S]*?\n\$\$;/)?.[0];
test('normal rejection return preserves attempt inserts and avoids transaction rollback',()=>{
 const expected=fn(old).replace("RAISE EXCEPTION 'Too many lookups. Try again in 15 minutes or contact the instructor';",'RETURN NULL;').replace("RAISE EXCEPTION 'Student number unavailable. Check the number or ask your instructor';",'RETURN NULL;');
 assert.equal(fn(next),expected);
 assert.match(next,/IF v_attempts >= 5 THEN[\s\S]*?RETURN NULL;/);
 assert.match(next,/INSERT INTO public\.roster_lookup_attempts\(user_id\) VALUES \(v_uid\);[\s\S]*?IF NOT FOUND THEN[\s\S]*?RETURN NULL;/);
 assert.match(next,/pg_advisory_xact_lock/);
});
test('UI rejects null response before populating official details',()=>{const s=read('src/pages/StudentPages.jsx');assert.match(s,/const record = await rpc\('lookup_roster_student',[\s\S]*?if \(!record \|\| record\.student_number !== number \|\| !record\.section_id\) throw new Error/);});
