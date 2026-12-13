-- Only run in a freshly created disposable PostgreSQL database.
-- Simulates the verified JWT claims normally supplied by Supabase/PostgREST.
\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE auth.identities(user_id uuid NOT NULL REFERENCES auth.users(id),provider text NOT NULL,identity_data jsonb NOT NULL);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(auth.jwt()->>'sub','')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
GRANT EXECUTE ON FUNCTION auth.jwt(),auth.uid() TO anon,authenticated;
CREATE SCHEMA realtime;
CREATE TABLE realtime.messages(extension text);
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'nexus-security-events'::text $$;
CREATE PUBLICATION supabase_realtime;
-- All checks execute as the caller, never as a privileged SECURITY DEFINER.
CREATE SCHEMA api_test;
GRANT USAGE ON SCHEMA api_test TO anon,authenticated;
CREATE FUNCTION api_test.ok(condition boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
 IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF;
 RAISE NOTICE 'PASS: %',label;
END $$;
CREATE FUNCTION api_test.denied(command text,expected_state text,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE actual text;
BEGIN
 BEGIN
  EXECUTE command;
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE;
  IF actual=expected_state THEN RAISE NOTICE 'PASS: % (SQLSTATE %)',label,actual; RETURN; END IF;
  RAISE EXCEPTION 'FAILED: %: expected %, received %',label,expected_state,actual;
 END;
 RAISE EXCEPTION 'FAILED: %: command unexpectedly succeeded',label;
END $$;
-- Test helpers are deliberately confined to this disposable database.
