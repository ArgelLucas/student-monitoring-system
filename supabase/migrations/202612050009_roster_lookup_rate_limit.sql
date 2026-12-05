-- Apply after 008. Existing function privileges and successful result shape are unchanged.
-- Rejected valid-format lookups must return normally so the attempt row commits.
-- NULL intentionally hides the difference between an unavailable and rate-limited record.
-- Authentication/invalid-format failures still raise before lookup.
BEGIN;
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
$$;
REVOKE ALL ON FUNCTION public.lookup_roster_student(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_roster_student(text) TO authenticated;
COMMIT;
