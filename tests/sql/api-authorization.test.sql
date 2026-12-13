\set ON_ERROR_STOP on
BEGIN;
-- Fictional fixture only; use the actual schema and RPCs installed by migrations.
INSERT INTO auth.users VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','student-a@example.invalid',now()),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','student-b@example.invalid',now()),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','admin@example.invalid',now()),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','monitor@example.invalid',now());
INSERT INTO auth.sessions(id,user_id,created_at) SELECT id,id,now() FROM auth.users;
INSERT INTO auth.identities SELECT id,'github',jsonb_build_object('user_name',CASE email WHEN 'student-a@example.invalid' THEN 'test-a' WHEN 'student-b@example.invalid' THEN 'test-b' ELSE 'test-admin' END) FROM auth.users WHERE email<>'monitor@example.invalid';
INSERT INTO public.portal_sessions(user_id,auth_session_id) SELECT id,id FROM auth.users;
INSERT INTO public.admin_users(user_id) VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.nexus_security_readers(user_id) VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
INSERT INTO public.student_roster(student_number,section_id,surname,first_name,middle_initial,full_name,linked_user_id)
VALUES ('00000001',(SELECT id FROM public.sections WHERE code='1A'),'Synthetic','Alpha','N/A','Synthetic Alpha','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('00000002',(SELECT id FROM public.sections WHERE code='1B'),'Synthetic','Beta','N/A','Synthetic Beta','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO public.student_profiles(user_id,student_number,surname,first_name,middle_initial,sex,age,section_id,subject_id,github_username,is_approved)
SELECT linked_user_id,student_number,surname,first_name,middle_initial,'Prefer not to say',20,section_id,(SELECT id FROM public.subjects WHERE code='CT 123a'),CASE student_number WHEN '00000001' THEN 'test-a' ELSE 'test-b' END,true FROM public.student_roster;
-- Explicit fixed IDs avoid depending on generated identity values.
INSERT INTO public.attendance_windows(id,schedule_id,meeting_date,opened_at,expires_at,is_open,created_by,is_override,override_reason)
SELECT 90001+row_number() OVER(ORDER BY sec.code),min(s.id),(now() AT TIME ZONE 'Asia/Manila')::date-1,now()-interval '1 day',now()-interval '23 hours',false,'cccccccc-cccc-4ccc-8ccc-cccccccccccc',true,'Synthetic fixture' FROM public.class_schedules s JOIN public.sections sec ON sec.id=s.section_id WHERE sec.code IN ('1A','1B') GROUP BY sec.code;
INSERT INTO public.attendance_records(student_id,subject_id,attendance_date,attendance_window_id)
SELECT p.user_id,p.subject_id,w.meeting_date,w.id FROM public.student_profiles p JOIN public.class_schedules s ON s.section_id=p.section_id JOIN public.attendance_windows w ON w.schedule_id=s.id;
INSERT INTO public.class_record_assessments(id,section_id,subject_id,academic_year,semester,term,category,title,max_score)
VALUES (90001,(SELECT id FROM public.sections WHERE code='1A'),(SELECT id FROM public.subjects WHERE code='CT 123a'),'2026-2027','1st Semester','Midterm','Quizzes','Synthetic quiz',20);
INSERT INTO public.class_record_scores(assessment_id,student_number,score) VALUES (90001,'00000001',10);
INSERT INTO public.audit_logs(action,actor_id) VALUES ('synthetic.fixture','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.nexus_security_events(code) VALUES ('SM101');

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{}',true);
SELECT api_test.denied('SELECT * FROM public.student_profiles','42501','API01 anonymous profile access denied');
SELECT api_test.denied('SELECT * FROM public.attendance_records','42501','API02 anonymous attendance access denied');
SELECT api_test.denied('SELECT public.lookup_roster_student(''00000001'')','42501','API03 anonymous roster RPC denied');
SELECT api_test.denied('SELECT * FROM public.class_record_scores','42501','API04 anonymous grade access denied');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}',true);
SELECT api_test.ok(public.portal_session_active() AND public.is_approved_student() AND NOT public.is_admin(),'API05 valid student session and role');
SELECT api_test.ok((SELECT count(*) FROM public.student_profiles)=1,'API06 student sees own profile only');
SELECT api_test.ok((SELECT count(*) FROM public.student_profiles WHERE user_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')=0,'API07 other student profile filtered');
SELECT api_test.ok((SELECT count(*) FROM public.attendance_records)=1,'API08 own attendance readable');
SELECT api_test.ok((SELECT count(*) FROM public.attendance_records WHERE student_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')=0,'API09 other student attendance filtered');
SELECT api_test.ok((SELECT count(*) FROM public.student_roster)=0,'API10 direct official roster filtered');
SELECT api_test.ok((SELECT count(*) FROM public.class_record_scores)=0,'API11 grades filtered for student');
SELECT api_test.ok((SELECT count(*) FROM public.class_record_assessments)=0,'API12 assessments filtered for student');
SELECT api_test.ok((SELECT count(*) FROM public.audit_logs)=0,'API13 admin audit history filtered');
SELECT api_test.denied('UPDATE public.student_profiles SET is_approved=true','42501','API14 direct profile approval denied');
SELECT api_test.denied('SELECT public.set_student_approval(''bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'',false)','42501','API15 student approval RPC denied');
SELECT api_test.denied('SELECT public.admin_update_student_assignment(''bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'',1,1)','42501','API16 assignment RPC denied');
SELECT api_test.denied('SELECT public.force_open_class_attendance(1,15,''Synthetic test only'')','42501','API17 attendance override denied');
SELECT api_test.denied('SELECT public.save_class_record_scores(''[]''::jsonb)','28000','API18 grade save RPC denied');
SELECT api_test.denied('UPDATE public.class_record_scores SET score=20','42501','API19 direct grade write denied');
SELECT api_test.ok((SELECT count(*) FROM public.nexus_security_events)=0,'API20 student cannot read security events');
SELECT api_test.denied('SELECT public.nexus_read_registration_sources(now()-interval ''1 minute'',now())','42501','API21 student cannot read private attribution');
SELECT api_test.ok(public.lookup_roster_student('00000001')->>'student_number'='00000001','API22 legitimate own roster lookup works');
SELECT api_test.ok(public.lookup_roster_student('00000002') IS NULL,'API23 linked other roster lookup rejected');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","session_id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd"}',true);
SELECT api_test.ok(public.nexus_can_read_security_events() AND NOT public.is_admin(),'API24 monitor is reader, not admin');
SELECT api_test.ok((SELECT count(*) FROM public.nexus_security_events)>=1,'API25 monitor can read events');
SELECT api_test.ok((SELECT count(*) FROM public.student_profiles)=0 AND (SELECT count(*) FROM public.attendance_records)=0 AND (SELECT count(*) FROM public.class_record_scores)=0,'API26 monitoring role does not expose student records');
SELECT api_test.denied('SELECT public.set_student_approval(''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'',false)','42501','API27 monitor cannot approve students');
SELECT api_test.denied('SELECT public.save_class_record_scores(''[]''::jsonb)','28000','API28 monitor cannot write grades');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","session_id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}',true);
SELECT api_test.ok(public.is_admin(),'API29 administrator recognized');
SELECT api_test.ok((SELECT count(*) FROM public.student_profiles)=2 AND (SELECT count(*) FROM public.attendance_records)=2,'API30 administrator authorized reads');
SELECT api_test.ok((SELECT count(*) FROM public.class_record_scores)=1,'API31 administrator grade read');
SELECT api_test.ok(public.save_class_record_scores('[{"assessment_id":90001,"student_number":"00000001","score":15}]')=1,'API32 valid administrator grade save');
SELECT api_test.denied('SELECT public.save_class_record_scores(''[{"assessment_id":90001,"student_number":"00000001","score":18},{"assessment_id":90001,"student_number":"00000002","score":10}]'')','P0001','API33 wrong section grade batch rejected');
SELECT api_test.ok((SELECT score FROM public.class_record_scores WHERE assessment_id=90001 AND student_number='00000001')=15,'API34 failed batch rolled back');
SELECT api_test.denied('SELECT public.save_class_record_scores(''[{"assessment_id":90001,"student_number":"00000001","score":21}]'')','P0001','API35 score above maximum rejected');
SELECT api_test.ok(NOT public.nexus_can_read_security_events(),'API36 admin is not implicitly a private monitoring reader');
RESET ROLE;
UPDATE public.portal_sessions SET revoked_at=now() WHERE user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}',true);
SELECT api_test.ok(NOT public.portal_session_active() AND (SELECT count(*) FROM public.student_profiles)=0,'API37 revoked session cannot read profile');
SELECT api_test.denied('SELECT public.touch_portal_session()','28000','API38 revoked session cannot restart');
RESET ROLE;
DELETE FROM auth.sessions WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","session_id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}',true);
SELECT api_test.ok(NOT public.is_admin() AND (SELECT count(*) FROM public.class_record_scores)=0,'API39 removed Auth session loses admin access');
RESET ROLE;
ROLLBACK;
SELECT 'PASS: 39 authorization assertions against actual migrated PostgreSQL schema' AS verification;
