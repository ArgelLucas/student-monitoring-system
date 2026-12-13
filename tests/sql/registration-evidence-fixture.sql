-- Isolated PostgreSQL fixture: emulate only the Supabase objects used by
-- migrations 009/010/011. No school data, real Auth tokens or live services.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
CREATE SCHEMA realtime;
CREATE TABLE realtime.messages(extension text);
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'nexus-security-events'::text $$;
CREATE PUBLICATION supabase_realtime;
CREATE TABLE public.student_roster (
 student_number text PRIMARY KEY, surname text, first_name text, middle_initial text,
 section_id bigint,name_needs_review boolean,active boolean,linked_user_id uuid
);
CREATE TABLE public.roster_lookup_attempts(user_id uuid NOT NULL REFERENCES auth.users(id),attempted_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.portal_session_active() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE FUNCTION public.current_github_username() RETURNS text LANGUAGE sql STABLE AS $$ SELECT CASE WHEN auth.uid() IS NOT NULL THEN 'synthetic-user' END $$;
INSERT INTO auth.users VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','student-a@example.invalid',now()),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','student-b@example.invalid',NULL),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','operator@example.invalid',now());
INSERT INTO public.student_roster VALUES ('12345678','Demo','Student','N/A',1,false,true,NULL);
