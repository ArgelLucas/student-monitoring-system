-- Phase 1: server-side, fixed-code identity security signals for NEXUS.
-- Apply only after verifying migration 004 definitions on staging.
-- RAISE LOG survives a rejected transaction; INSERT into an audit table would roll back.
-- Do not interpolate any input, user ID, student number, name or credential into markers.
-- Existing RPC responses, privileges and authorization checks are intentionally unchanged.
-- This is monitoring only; it does not repair the existing failed-lookup rate-limit rollback.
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
    RAISE EXCEPTION 'Too many lookups. Try again in 15 minutes or contact the instructor';
  END IF;
  INSERT INTO public.roster_lookup_attempts(user_id) VALUES (v_uid);
  SELECT * INTO v_roster FROM public.student_roster
    WHERE student_number = trim(p_student_number) AND active
      AND (linked_user_id IS NULL OR linked_user_id = v_uid);
  IF NOT FOUND THEN
    RAISE LOG USING ERRCODE = 'SM101', MESSAGE = 'SMS_SECURITY_V1_LOOKUP_UNAVAILABLE';
    RAISE EXCEPTION 'Student number unavailable. Check the number or ask your instructor';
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

CREATE OR REPLACE FUNCTION public.submit_roster_student_profile(
  p_student_number text, p_sex text, p_age integer,
  p_subject_id bigint, p_github_username text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_github text := public.current_github_username();
  v_roster public.student_roster%ROWTYPE;
  v_existing public.student_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.portal_session_active() THEN
    RAISE EXCEPTION 'Session expired; sign in again' USING ERRCODE = '28000';
  END IF;
  IF v_github IS NULL OR lower(trim(coalesce(p_github_username,''))) <> v_github THEN
    RAISE LOG USING ERRCODE = 'SM104', MESSAGE = 'SMS_SECURITY_V1_IDENTITY_MISMATCH';
    RAISE EXCEPTION 'GitHub account verification failed' USING ERRCODE = '28000';
  END IF;
  IF p_sex NOT IN ('Male','Female','Prefer not to say') OR p_sex IS NULL
     OR p_age IS NULL OR p_age NOT BETWEEN 12 AND 99 THEN
    RAISE EXCEPTION 'Select a valid sex and age';
  END IF;
  SELECT * INTO v_roster FROM public.student_roster
    WHERE student_number = trim(coalesce(p_student_number,'')) AND active FOR UPDATE;
  IF NOT FOUND THEN RAISE LOG USING ERRCODE = 'SM103', MESSAGE = 'SMS_SECURITY_V1_CLAIM_REJECTED';
    RAISE EXCEPTION 'Student number not found in the active roster'; END IF;
  IF v_roster.linked_user_id IS NOT NULL AND v_roster.linked_user_id <> v_uid THEN
    RAISE LOG USING ERRCODE = 'SM103', MESSAGE = 'SMS_SECURITY_V1_CLAIM_REJECTED';
    RAISE EXCEPTION 'This student number is already registered; contact the instructor';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.class_schedules s JOIN public.subjects sub ON sub.id = s.subject_id AND sub.is_active
    JOIN public.sections sec ON sec.id = s.section_id AND sec.is_active
    WHERE s.section_id = v_roster.section_id AND s.subject_id = p_subject_id
  ) THEN RAISE EXCEPTION 'Select a subject offered in your official section'; END IF;
  SELECT * INTO v_existing FROM public.student_profiles WHERE user_id = v_uid FOR UPDATE;
  IF FOUND THEN
    IF v_existing.is_approved AND v_existing.student_number IS NULL THEN
      RAISE EXCEPTION 'Previously approved accounts require instructor identity linking';
    END IF;
    IF v_existing.student_number IS NOT NULL AND v_existing.student_number <> v_roster.student_number THEN
      RAISE LOG USING ERRCODE = 'SM103', MESSAGE = 'SMS_SECURITY_V1_CLAIM_REJECTED';
    RAISE EXCEPTION 'Your GitHub account is already associated with a different student number';
    END IF;
    IF v_existing.is_approved AND (
      v_existing.section_id IS DISTINCT FROM v_roster.section_id OR
      v_existing.subject_id IS DISTINCT FROM p_subject_id
    ) THEN
      RAISE EXCEPTION 'Ask your instructor to change an approved class assignment';
    END IF;
  END IF;
  INSERT INTO public.student_profiles (
    user_id,student_number,surname,first_name,middle_initial,sex,age,
    section_id,subject_id,github_username
  ) VALUES (
    v_uid,v_roster.student_number,v_roster.surname,v_roster.first_name,
    v_roster.middle_initial,p_sex,p_age,v_roster.section_id,p_subject_id,v_github
  ) ON CONFLICT (user_id) DO UPDATE SET
    student_number=excluded.student_number,surname=excluded.surname,
    first_name=excluded.first_name,middle_initial=excluded.middle_initial,
    sex=excluded.sex,age=excluded.age,section_id=excluded.section_id,
    subject_id=excluded.subject_id,github_username=excluded.github_username,
    updated_at=now();
  UPDATE public.student_roster SET linked_user_id = v_uid,updated_at=now()
    WHERE student_number = v_roster.student_number;
  INSERT INTO public.audit_logs(actor_id,action,subject_user_id)
    VALUES (v_uid,'profile.roster.claimed',v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_roster_student(text),
  public.submit_roster_student_profile(text, text, integer, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_roster_student(text),
  public.submit_roster_student_profile(text, text, integer, bigint, text)
  TO authenticated;

COMMIT;
