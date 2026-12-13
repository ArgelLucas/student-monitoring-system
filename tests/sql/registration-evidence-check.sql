-- Run after migrations 009 and 010. Capture one pre-upgrade event.
INSERT INTO public.nexus_security_readers VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
SELECT public.lookup_roster_student('00000000');
RESET ROLE;
