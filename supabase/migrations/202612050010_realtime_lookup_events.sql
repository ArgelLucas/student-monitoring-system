-- Additive, operator-only event stream; apply after 009, staging first.
-- Only normally returning unavailable/rate-limited lookups are streamed.
-- Other exception-based rejection signals remain in Postgres logs.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.lookup_roster_student(text)')
    AND p.prosecdef AND p.prorettype='jsonb'::regtype
    AND btrim(p.prosrc, E' \t\n\r') = btrim($expected$
DECLARE
  v_uid uuid := auth.uid();
  v_roster public.student_roster%ROWTYPE;
  v_attempts integer;
BEGIN
  IF v_uid IS NULL OR NOT public.portal_session_active()
     OR public.current_github_username() IS NULL THEN
    RAISE EXCEPTION 'Sign in with GitHub to look up your school record' USING ERRCODE = '28000';
  END IF;
  IF coalesce(trim(p_student_number),'') !~ '^[0-9]{8,15}$' THEN
    RAISE LOG USING ERRCODE = 'SM102', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_REJECTED';
    RAISE EXCEPTION 'Enter a valid student number (8–15 digits)';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text, 0));
  SELECT count(*) INTO v_attempts
    FROM public.roster_lookup_attempts
    WHERE user_id = v_uid AND attempted_at > now() - interval '15 minutes';
  IF v_attempts >= 5 THEN
    RAISE LOG USING ERRCODE = 'SM102', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_REJECTED';
    RETURN NULL;
  END IF;
  INSERT INTO public.roster_lookup_attempts(user_id) VALUES (v_uid);
  SELECT * INTO v_roster FROM public.student_roster
    WHERE student_number = trim(p_student_number) AND active
      AND (linked_user_id IS NULL OR linked_user_id = v_uid);
  IF NOT FOUND THEN
    RAISE LOG USING ERRCODE = 'SM101', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_UNAVAILABLE';
    RETURN NULL;
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'student_number',v_roster.student_number,
    'surname',v_roster.surname,'first_name',v_roster.first_name,
    'middle_initial',v_roster.middle_initial,
    'section_id',v_roster.section_id,
    'name_needs_review',v_roster.name_needs_review
  );
END;
$expected$, E' \t\n\r')
 ) THEN RAISE EXCEPTION 'Lookup RPC differs from migration 009; review before replacing'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
  RAISE EXCEPTION 'Supabase Realtime publication unavailable';
 END IF;
END
$guard$;
CREATE TABLE public.nexus_security_readers (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
ALTER TABLE public.nexus_security_readers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nexus_security_readers FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.nexus_can_read_security_events()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS (SELECT 1 FROM public.nexus_security_readers WHERE user_id=auth.uid())
$fn$;
REVOKE ALL ON FUNCTION public.nexus_can_read_security_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexus_can_read_security_events() TO authenticated;
CREATE TABLE public.nexus_security_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 code text NOT NULL CHECK (code IN ('SM101','SM102'))
);
CREATE INDEX nexus_security_events_occurred_idx ON public.nexus_security_events(occurred_at DESC,id DESC);
ALTER TABLE public.nexus_security_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nexus_security_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.nexus_security_events TO authenticated;
CREATE POLICY nexus_security_reader_select ON public.nexus_security_events
 FOR SELECT TO authenticated USING ((SELECT public.nexus_can_read_security_events()));
-- No client insert, update or delete permissions or public writer RPC.
CREATE FUNCTION public.nexus_record_lookup_rejection(p_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF p_code NOT IN ('SM101','SM102') OR p_code IS NULL THEN RETURN; END IF;
 INSERT INTO public.nexus_security_events(code) VALUES (p_code);
EXCEPTION WHEN OTHERS THEN
 -- Keep original rejection behavior and original SQLSTATE log even when optional event storage fails.
 RAISE LOG 'NEXUS_SECURITY_EVENT_STORE_UNAVAILABLE';
END
$fn$;
REVOKE ALL ON FUNCTION public.nexus_record_lookup_rejection(text) FROM PUBLIC, anon, authenticated;
-- Private channel join permission in addition to table-level RLS.
CREATE POLICY nexus_security_topic_read ON realtime.messages
 FOR SELECT TO authenticated
 USING ((SELECT realtime.topic())='nexus-security-events' AND extension='broadcast' AND (SELECT public.nexus_can_read_security_events()));
CREATE POLICY nexus_security_topic_restrict ON realtime.messages AS RESTRICTIVE
 FOR SELECT TO authenticated
 USING ((SELECT realtime.topic()) IS DISTINCT FROM 'nexus-security-events' OR (SELECT public.nexus_can_read_security_events()));
ALTER PUBLICATION supabase_realtime ADD TABLE public.nexus_security_events;
CREATE OR REPLACE FUNCTION public.lookup_roster_student(p_student_number text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_roster public.student_roster%ROWTYPE;
  v_attempts integer;
BEGIN
  IF v_uid IS NULL OR NOT public.portal_session_active()
     OR public.current_github_username() IS NULL THEN
    RAISE EXCEPTION 'Sign in with GitHub to look up your school record' USING ERRCODE = '28000';
  END IF;
  IF coalesce(trim(p_student_number),'') !~ '^[0-9]{8,15}$' THEN
    RAISE LOG USING ERRCODE = 'SM102', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_REJECTED';
    RAISE EXCEPTION 'Enter a valid student number (8–15 digits)';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text, 0));
  SELECT count(*) INTO v_attempts
    FROM public.roster_lookup_attempts
    WHERE user_id = v_uid AND attempted_at > now() - interval '15 minutes';
  IF v_attempts >= 5 THEN
    RAISE LOG USING ERRCODE = 'SM102', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_REJECTED';
    PERFORM public.nexus_record_lookup_rejection('SM102');
    RETURN NULL;
  END IF;
  INSERT INTO public.roster_lookup_attempts(user_id) VALUES (v_uid);
  SELECT * INTO v_roster FROM public.student_roster
    WHERE student_number = trim(p_student_number) AND active
      AND (linked_user_id IS NULL OR linked_user_id = v_uid);
  IF NOT FOUND THEN
    RAISE LOG USING ERRCODE = 'SM101', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_UNAVAILABLE';
    PERFORM public.nexus_record_lookup_rejection('SM101');
    RETURN NULL;
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'student_number',v_roster.student_number,
    'surname',v_roster.surname,'first_name',v_roster.first_name,
    'middle_initial',v_roster.middle_initial,
    'section_id',v_roster.section_id,
    'name_needs_review',v_roster.name_needs_review
  );
END;
$$;
REVOKE ALL ON FUNCTION public.lookup_roster_student(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_roster_student(text) TO authenticated;
COMMIT;
