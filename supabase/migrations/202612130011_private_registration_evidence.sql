-- Apply after 010 in staging. Adds private attribution to normally committed
-- lookup rejections only. No changes to login, roster results or rate limits.
-- No email or IP is written into logs or realtime event rows.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_proc p
  WHERE p.oid=to_regprocedure('public.nexus_record_lookup_rejection(text)')
    AND p.prosecdef AND p.prorettype='void'::regtype
    AND btrim(p.prosrc,E' \t\n\r')=btrim($expected$
BEGIN
 IF p_code NOT IN ('SM101','SM102') OR p_code IS NULL THEN RETURN; END IF;
 INSERT INTO public.nexus_security_events(code) VALUES (p_code);
EXCEPTION WHEN OTHERS THEN
 -- Keep original rejection behavior and original SQLSTATE log even when optional event storage fails.
 RAISE LOG 'NEXUS_SECURITY_EVENT_STORE_UNAVAILABLE';
END
$expected$,E' \t\n\r')
 ) THEN RAISE EXCEPTION 'Security event writer differs from migration 010; review before replacing'; END IF;
 IF to_regprocedure('public.nexus_can_read_security_events()') IS NULL THEN
  RAISE EXCEPTION 'Apply and verify migration 010 first';
 END IF;
END
$guard$;

CREATE TABLE public.nexus_registration_attribution (
 event_id uuid PRIMARY KEY REFERENCES public.nexus_security_events(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX nexus_registration_attribution_expiry_idx
 ON public.nexus_registration_attribution(recorded_at);
ALTER TABLE public.nexus_registration_attribution ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nexus_registration_attribution FROM PUBLIC, anon, authenticated;
-- No policy and no publication: even an authorized monitor cannot select this table.
-- Only the bounded read RPC below may disclose the current verified account email.

CREATE OR REPLACE FUNCTION public.nexus_record_lookup_rejection(p_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 v_event uuid;
 v_actor uuid := auth.uid();
BEGIN
 IF p_code NOT IN ('SM101','SM102') OR p_code IS NULL THEN RETURN; END IF;
 INSERT INTO public.nexus_security_events(code) VALUES (p_code) RETURNING id INTO v_event;
 BEGIN
  -- Keep the underlying event if optional attribution fails.
  IF v_actor IS NOT NULL THEN
   INSERT INTO public.nexus_registration_attribution(event_id,actor_id) VALUES (v_event,v_actor);
  END IF;
  -- Bounded opportunistic cleanup. A privileged scheduled cleanup is still
  -- needed if events stop arriving or a deployment requires strict erasure.
  DELETE FROM public.nexus_registration_attribution
   WHERE event_id IN (
    SELECT event_id FROM public.nexus_registration_attribution
     WHERE recorded_at < clock_timestamp()-interval '7 days'
     ORDER BY recorded_at LIMIT 500
   );
 EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'NEXUS_REGISTRATION_ATTRIBUTION_UNAVAILABLE';
 END;
EXCEPTION WHEN OTHERS THEN
 RAISE LOG 'NEXUS_SECURITY_EVENT_STORE_UNAVAILABLE';
END
$fn$;
REVOKE ALL ON FUNCTION public.nexus_record_lookup_rejection(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.nexus_read_registration_sources(p_start timestamptz,p_end timestamptz)
RETURNS TABLE(event_id uuid,occurred_at timestamptz,code text,identity_status text,account_email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF auth.uid() IS NULL OR NOT public.nexus_can_read_security_events() THEN
  RAISE EXCEPTION 'Security reader access required' USING ERRCODE='42501';
 END IF;
 IF p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end)
   OR p_end <= p_start OR p_end-p_start > interval '5 minutes'
   OR p_start < statement_timestamp()-interval '7 days'
   OR p_end > statement_timestamp()+interval '30 seconds' THEN
  RAISE EXCEPTION 'Choose a retained five-minute evidence window' USING ERRCODE='22023';
 END IF;
 RETURN QUERY
 SELECT e.id,e.occurred_at,e.code,
   CASE WHEN a.actor_id IS NULL OR u.id IS NULL THEN 'not_recorded'
        WHEN u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
          AND length(u.email) BETWEEN 3 AND 254 AND u.email !~ '[[:cntrl:]]'
          THEN 'verified_email'
        ELSE 'authenticated_account' END,
   CASE WHEN u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
          AND length(u.email) BETWEEN 3 AND 254 AND u.email !~ '[[:cntrl:]]'
          THEN u.email::text ELSE NULL::text END
 FROM public.nexus_security_events e
 LEFT JOIN public.nexus_registration_attribution a ON a.event_id=e.id
   AND a.recorded_at >= statement_timestamp()-interval '7 days'
 LEFT JOIN auth.users u ON u.id=a.actor_id
 WHERE e.occurred_at >= p_start AND e.occurred_at < p_end
   AND e.code IN ('SM101','SM102')
 ORDER BY e.occurred_at DESC,e.id DESC LIMIT 51;
END
$fn$;
REVOKE ALL ON FUNCTION public.nexus_read_registration_sources(timestamptz,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexus_read_registration_sources(timestamptz,timestamptz) TO authenticated;
COMMIT;
