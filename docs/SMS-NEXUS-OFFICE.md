# SMS NEXUS — StudentMonitor admin integration

## Scope
This branch adds an administrator-only /admin/nexus route to the React application and an authenticated Supabase Edge Function. The workflow stays in ArgelLucas/gh-aw-trial and uses the existing fixed synthetic attendance mission; it cannot accept arbitrary commands, source edits, student records, or deployments. GitHub run status polls every 15 seconds; detailed role events are imported from completed-run artifacts and persisted on first successful access. There is no live per-token/per-agent stream from GitHub, and no autonomous merge. Review decisions acknowledge or reject the candidate, not permission to deploy.

## Staging setup (do not apply to production without review)
1. Use a separate test Supabase project that already has the StudentMonitor schema and admin/session RPCs (is_admin, portal_session_active).
2. Apply supabase/migrations/202611300006_nexus_office.sql using the SQL editor or your existing migration process. This creates three isolated tables and a service-only dispatch reservation function; it does not change academic tables.
3. In GitHub create a fine-grained personal access token scoped ONLY to the private gh-aw-trial repo, with Actions read/write and default Metadata read. Use an expiration and revoke when no longer required. Never paste it into chat or a VITE_ variable. For read-only monitoring use Actions read and leave dispatch unavailable.
4. In the test Supabase dashboard, set Edge Function secret NEXUS_GITHUB_TOKEN. Alternatively run supabase secrets set NEXUS_GITHUB_TOKEN=... --project-ref TEST_PROJECT_REF using a safe local secret-management method; avoid putting actual tokens in shell history. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are platform-provided.
5. Deploy only nexus-api to the test project: supabase functions deploy nexus-api --project-ref TEST_PROJECT_REF. Keep JWT verification enabled; the handler additionally checks getUser and both existing authorization RPCs. If deployment requires a gateway JWT compatibility change, review that separately; never remove handler authentication.
6. Set the existing VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the test project in .env.local, run npm ci and npm run dev. Sign in as a staging administrator and click SMS NEXUS. Use the existing admin authorization model; non-admin users must receive 403 from the endpoint even with direct requests.

## API
POST /functions/v1/nexus-api, authenticated bearer token.
- {action:"list"} returns recent main-branch office runs.
- {action:"detail",run_id:NUMBER} returns GitHub status and persisted artifact evidence/reviews when available.
- {action:"dispatch"} requests the fixed workflow on main. Rejects active missions, reserves a global 90-second cooldown before contacting GitHub, and never retries automatically. GitHub acceptance does not prove a run has started.
- {action:"review",run_id:NUMBER,run_attempt:NUMBER,decision:"acknowledge"|"reject",note:"..."} records one review per admin and attempt. A blocked or failed mission cannot be acknowledged as a candidate. No review applies code.

## Checks
npm run check; npm test; npm run build. PR CI runs these with placeholder configuration. Test Edge Function auth with an admin, a student, revoked/expired sessions, missing secret, active mission, blocked verdict, duplicate reviews, and expired artifact. Confirm private GitHub artifacts download successfully, including allowed signed storage host, and that old rerun artifacts cannot be mistaken for a new attempt. Verify responsive layout in the browser. This integration requires staging validation; it has not been deployed or production-tested.

## Safety and operating limits
The endpoint is restricted to one repository and workflow; it does not expose credentials or forward the GitHub token to signed artifact storage. Tables are service-only with RLS enabled; admin/session checks precede operations. Free runner minutes still apply. Artifact retention is seven days upstream; only imported event evidence is stored long-term. The current dashboard does not download candidate patches; use the authenticated GitHub run link for inspection. Keep review notes free of student data, credentials or other secrets. The current review is an immutable acknowledgement/rejection, not a production approval mechanism. Manual GitHub reruns and direct dispatches are outside the app cooldown. Only the newest 15 runs are listed; older stored evidence is not yet browsable independently. No public deployment or migration has been performed.

## Phase 4 mission catalog and office replay
The backend dispatch accepts an allowlisted mission field: overnight, hardened, or audit. Old callers default to overnight. The private workflow now gathers baseline test evidence and records candidate diffs in its existing event stream. The audit runs read-only and ends blocked by design (no release candidate). The UI automatically looks for a newly dispatched run and includes historical event replay, role filters, and a candidate diff panel. Replay is based on recorded events, not a live stream; run status is still polled. Deploy the updated nexus-api before using the new selector. No additional migration or secret is required. No arbitrary task text, automatic production edits, or persistent live per-agent stream is implemented.