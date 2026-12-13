-- Actual PostgreSQL permission and transaction tests, no live Supabase calls.
\set ON_ERROR_STOP on
DO $$
BEGIN
 IF (SELECT count(*) FROM public.nexus_security_events) <> 1 THEN RAISE EXCEPTION 'Missing pre-upgrade event'; END IF;
 IF EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='nexus_registration_attribution') THEN RAISE EXCEPTION 'Private metadata is published'; END IF;
 IF has_table_privilege('authenticated','public.nexus_registration_attribution','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('anon','public.nexus_registration_attribution','SELECT') OR has_function_privilege('authenticated','public.nexus_record_lookup_rejection(text)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected client privileges'; END IF;
 IF has_function_privilege('anon','public.nexus_read_registration_sources(timestamptz,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'Anonymous RPC access'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $$
BEGIN
 IF public.lookup_roster_student('12345678')->>'student_number' <> '12345678' THEN RAISE EXCEPTION 'Normal lookup broken'; END IF;
 FOR i IN 1..3 LOOP
  IF public.lookup_roster_student('00000000') IS NOT NULL THEN RAISE EXCEPTION 'Rejected lookup returned data'; END IF;
 END LOOP;
 IF public.lookup_roster_student('12345678') IS NOT NULL THEN RAISE EXCEPTION 'Rate limit did not reject sixth lookup'; END IF;
 BEGIN
  PERFORM public.nexus_read_registration_sources(now()-interval '5 minutes',now());
  RAISE EXCEPTION 'Student could read evidence';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.nexus_record_lookup_rejection('SM101');
  RAISE EXCEPTION 'Student could forge an event';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.nexus_security_events) THEN RAISE EXCEPTION 'Student could read event stream'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM public.roster_lookup_attempts WHERE user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>5 THEN RAISE EXCEPTION 'Attempt persistence changed'; END IF;
 IF (SELECT count(*) FROM public.nexus_registration_attribution)<>4 THEN RAISE EXCEPTION 'Incorrect committed attribution count'; END IF;
 IF (SELECT count(*) FROM public.nexus_security_events WHERE code='SM102')<>1 THEN RAISE EXCEPTION 'Missing rate-limit event'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);
DO $$ BEGIN
 IF public.lookup_roster_student('12345678')->>'student_number' <> '12345678' THEN RAISE EXCEPTION 'Independent account affected'; END IF;
 IF public.lookup_roster_student('00000000') IS NOT NULL THEN RAISE EXCEPTION 'Invalid lookup returned data'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.nexus_read_registration_sources(now()-interval '5 minutes',now()+interval '1 second') WHERE account_email='student-a@example.invalid';
 -- Window above is deliberately too wide; it must fail, not disclose data.
 RAISE EXCEPTION 'Overlong window accepted';
EXCEPTION WHEN invalid_parameter_value THEN NULL;
END $$;
DO $$
BEGIN
 IF (SELECT count(*) FROM public.nexus_read_registration_sources(now()-interval '4 minutes',now()+interval '1 second') WHERE account_email='student-a@example.invalid' AND identity_status='verified_email')<>4 THEN RAISE EXCEPTION 'Verified email association incorrect'; END IF;
 IF (SELECT count(*) FROM public.nexus_read_registration_sources(now()-interval '4 minutes',now()+interval '1 second') WHERE account_email IS NULL AND identity_status='authenticated_account')<>1 THEN RAISE EXCEPTION 'Unconfirmed email exposed'; END IF;
 IF (SELECT count(*) FROM public.nexus_read_registration_sources(now()-interval '4 minutes',now()+interval '1 second') WHERE account_email IS NULL AND identity_status='not_recorded')<>1 THEN RAISE EXCEPTION 'Historical event falsely attributed'; END IF;
 BEGIN
  PERFORM public.nexus_read_registration_sources(now()-interval '8 days',now()-interval '8 days'+interval '1 minute');
  RAISE EXCEPTION 'Expired evidence accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM * FROM public.nexus_registration_attribution;
  RAISE EXCEPTION 'Reader can select private mapping directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Failed optional attribution must not change the lookup response or suppress the event.
CREATE FUNCTION public.test_attribution_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$;
CREATE TRIGGER test_attribution_failure BEFORE INSERT ON public.nexus_registration_attribution FOR EACH ROW EXECUTE FUNCTION public.test_attribution_failure();
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);
SELECT public.lookup_roster_student('00000000');
RESET ROLE;
DROP TRIGGER test_attribution_failure ON public.nexus_registration_attribution;
DROP FUNCTION public.test_attribution_failure();
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nexus_security_events)<>7 THEN RAISE EXCEPTION 'Base event lost after optional attribution failure'; END IF;
 IF (SELECT count(*) FROM public.nexus_registration_attribution)<>5 THEN RAISE EXCEPTION 'Unexpected mapping after failure'; END IF;
END $$;
DELETE FROM public.nexus_security_readers WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
DO $$ BEGIN
 BEGIN
  PERFORM public.nexus_read_registration_sources(now()-interval '4 minutes',now());
  RAISE EXCEPTION 'Revoked reader retained access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'PASS: real PostgreSQL registration, committed evidence, isolation, rate limit, access, expiry and failure handling' AS result;
