# Production SMS administrator-access denial: one-shot read-only verification

**Operator-requested scope:** Test the existing deployed SMS GitHub Pages website against its existing production Supabase project. This feature does not change database tables, permissions, user accounts, or student records. No staging or extra hosting is required.

## Production application

- SMS deployment: https://argellucas.github.io/student-monitoring-system/
- Test page (after this PR merges and GitHub Pages deploys): https://argellucas.github.io/student-monitoring-system/#/student/security-check
- NEXUS local operations dashboard: http://127.0.0.1:4310/#scan
- Use the existing NEXUS production-scoped **Analytics logs read-only** token; the user should run NEXUS with `.\Start-NEXUS.ps1 -RememberToken -IdentityLogs`. Tokens never go in browser URLs or commits.

## Safety controls

1. **Manual action only**: the test is only initiated by a confirmation dialog and one user click. Navigating to the page alone does nothing.
2. **Eligible student only**: `StudentGate` requires an approved, signed-in non-administrator student; the helper also checks `auth.getUser`, `portal_session_active = true`, and `is_admin = false` before attempting the restricted table.
3. **Read-only**: the test uses **one HEAD** request to the `admin_users` table (`select('user_id',{head:true}).limit(1)`); it does not retrieve a response body, grant access, approve a student, reset a password, or change data.
4. **Soft once-per-tab guard**: a sessionStorage flag prevents accidentally repeating the test in that browser tab. This is not a server-side security control.
5. **Production site restriction**: the button is enabled only when GitHub Pages explicitly sets `VITE_SECURITY_CHECK_ENABLED=true`, the page is loaded from `https://argellucas.github.io/student-monitoring-system/`, and the configured Supabase URL has the expected project-host format. This frontend gating is for operator convenience and does **not** replace server-side RLS, role checks or HTTP enforcement.
6. **No simulated attack**: do not intentionally provoke five failures, automate requests, use invalid passwords, or run against accounts other than a disposable authorized student test account. The existing NEXUS Node tests already verify thresholds with synthetic fixtures.
7. **Temporary diagnostic**: once the operator has completed and documented the test, set `VITE_SECURITY_CHECK_ENABLED: 'false'` in `.github/workflows/deploy.yml` and redeploy to turn off the control. Keeping the route present with a disabled button will not generate requests.

## How to perform and record the live test

1. Confirm the PR checks passed and the GitHub Pages deployment from `main` completed successfully. Do not assume green PR CI alone means the live page is updated.
2. Sign into the deployed SMS website using your **approved non-admin test student** account. Do not use a student with sensitive live records.
3. Visit https://argellucas.github.io/student-monitoring-system/#/student/security-check .
4. Open browser Developer Tools `F12` → **Network** → **Fetch/XHR**, and preserve its log if you need to capture evidence.
5. Click **Run one read-only verification**, read and accept the **PRODUCTION** confirmation.
6. If the test reaches the table request, expect `HEAD /rest/v1/admin_users?select=user_id` to return an HTTP **403** (or 401). Confirm the exact status and request in Network; **do not** share request headers or bearer tokens.
7. If the page says **not tested**, investigate whether the student is approved and has a valid current portal session. A 200 result is **not denied** and requires permission review. A network error, 404, or missing project configuration is **inconclusive**.
8. In NEXUS → **API Security → Live endpoint activity**, inspect **Administrator role table**. If Supabase analytics captured the request, a fresh five-minute window should show an **unmatched access rejection** (not a NEXUS probe), possibly after the collector and provider ingestion delay. Check the production Supabase Gateway Logs independently.
9. **Do not** mistake the 2xx response of an `is_admin` RPC that returns `false` for an API access rejection. Nor should one denied request automatically create an incident: the current NEXUS endpoint threshold is **five** in its monitored sample.
10. For your MSIT defense, record the date, whether the student was denied, the actual HTTP status, the NEXUS sample window, the endpoint's unmatched 401/403 count (if collected), and screenshots with private identifiers hidden.

## Important limitations

- An HTTP 403/401 on the protected `admin_users` table confirms **one database authorization check**, not that all administrative functions are protected.
- SMS/Supabase enforce authorization. NEXUS only monitors and investigates evidence; it does **not** block the request or change production permissions.
- The code does not send user identifiers, full request paths, emails, IPs or bearer tokens to the NEXUS incident aggregation. Supabase's own gateway logs may contain request metadata under its normal provider logging policy.
- A student who reopens the test in another browser session could issue another request; this is not a security rate limiter.
- Hosted Supabase Analytics log ingestion can be delayed, and a missed/expired sample is **unknown**, not zero.
- No live database access or hosted 403 has been confirmed by GitHub Actions CI. CI checks only test code with synthetic inputs.

## Automated verification

Run `npm ci`, `npm test`, and `npm run check` on this PR before merging. After merge, verify the production Pages build and deploy job. The production database requires no new SQL migration for the test route.

## Rollback

Change `VITE_SECURITY_CHECK_ENABLED` to `'false'` in the `main` deployment workflow and push a reviewed commit. This disables the control on the next GitHub Pages deployment. Revert the PR merge if full route removal is required. Neither action needs changes to Supabase or student accounts.
