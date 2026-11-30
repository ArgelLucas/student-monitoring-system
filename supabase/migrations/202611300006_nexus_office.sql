-- NEXUS trial telemetry only. Does not modify school records or authorization.
BEGIN;
CREATE TABLE IF NOT EXISTS public.nexus_missions (
  run_id bigint NOT NULL CHECK (run_id > 0),
  run_attempt integer NOT NULL CHECK (run_attempt > 0),
  artifact_id bigint NOT NULL CHECK (artifact_id > 0),
  mission_state text NOT NULL CHECK (mission_state IN ('blocked','awaiting_human_review','error')),
  events jsonb NOT NULL CHECK (jsonb_typeof(events) = 'array' AND jsonb_array_length(events) BETWEEN 1 AND 100),
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(run_id, run_attempt)
);
CREATE TABLE IF NOT EXISTS public.nexus_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id bigint NOT NULL,
  run_attempt integer NOT NULL,
  reviewer_id uuid NOT NULL,
  decision text NOT NULL CHECK(decision IN ('acknowledge','reject')),
  note text NOT NULL CHECK(char_length(note) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(run_id,run_attempt) REFERENCES public.nexus_missions(run_id,run_attempt),
  UNIQUE(run_id,run_attempt,reviewer_id)
);
CREATE TABLE IF NOT EXISTS public.nexus_dispatch_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nexus_dispatch_recent ON public.nexus_dispatch_log(created_at DESC);
ALTER TABLE public.nexus_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexus_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexus_dispatch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nexus_missions, public.nexus_reviews, public.nexus_dispatch_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.nexus_missions, public.nexus_reviews TO service_role;
GRANT SELECT, INSERT ON public.nexus_dispatch_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.nexus_reviews_id_seq, public.nexus_dispatch_log_id_seq TO service_role;
-- Service-only reservation prevents concurrent button clicks from dispatching repeatedly.
CREATE OR REPLACE FUNCTION public.nexus_reserve_dispatch(p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(202611300006);
  IF p_actor IS NULL OR EXISTS(SELECT 1 FROM public.nexus_dispatch_log WHERE created_at > now()-interval '90 seconds') THEN
    RETURN false;
  END IF;
  INSERT INTO public.nexus_dispatch_log(actor_id) VALUES(p_actor);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.nexus_reserve_dispatch(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexus_reserve_dispatch(uuid) TO service_role;
COMMIT;
