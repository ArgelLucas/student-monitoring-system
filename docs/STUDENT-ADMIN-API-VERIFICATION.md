# Staging deployment prerequisite — do this before testing a live 403

The repository currently deploys only `main` to **production GitHub Pages**. The authorization-check route is in a draft PR and **is not on the deployed site**. Do **not** merge PR #16 or deploy it to the production origin just to generate a 403.

### Use a separate staging host and Supabase project

1. Create a **separate Supabase staging project or isolated development branch**. Do not reuse the production database, student records, real students or live service-role credentials. Provision the necessary reviewed SMS schema migrations and only disposable test data. Validate the staging `admin_users` table's permission grants and RLS; the initial schema explicitly does not grant table SELECT to browser users.
2. Configure GitHub OAuth on this staging Supabase project (a dedicated GitHub OAuth application is recommended), and allow the **exact staging preview URL** in Supabase Auth URL Configuration → Redirect URLs. The GitHub OAuth callback URL must point to the **staging Supabase Auth** callback. Do not reuse production OAuth secrets in a public file.
3. Create a **Vercel Preview deployment** from GitHub repo `ArgelLucas/student-monitoring-system`, branch `feature/sms-admin-denial-verification`. Vercel preview uses a different origin from the existing GitHub Pages production site. Use root directory `./`, Vite build command `npm run build`, output `dist`. No `vercel.json` rewrite is needed for SMS's hash routes.
4. Configure these **public browser environment variables only** in the Vercel Preview environment (prefer scope to this specific Git branch):

   | Variable | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://<STAGING_REF>.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Staging `sb_publishable_...` key (or accepted public anon key) |
   | `VITE_SECURITY_CHECK_ENABLED` | `true` |
   | `VITE_SECURITY_CHECK_STAGING_REF` | The 20-character staging project reference |
   | `VITE_SECURITY_CHECK_PRODUCTION_REF` | The **different** 20-character production project reference |

   **Never** put Supabase service-role/secret keys or account passwords into any `VITE_...` variable. These are embedded in the browser bundle. If these configuration values are absent, malformed, the target host doesn't match staging, or staging and production refs are equal, the verification button is **disabled**.
5. Redeploy the preview after setting variables. Sign in using a disposable, approved **non-administrator staging student account** and open `https://<ACTUAL_PREVIEW_URL>/#/student/security-check`.
6. Click **Run one read-only verification** exactly once. Confirm `HEAD /rest/v1/admin_users?select=user_id` is rejected by the staging project; inspect its actual HTTP status in browser DevTools Network. Do not use a write RPC or bulk request generator.

### NEXUS staging analytics scope

**Critical:** The NEXUS scoped Analytics Logs token and project ref must target **the same staging Supabase project**. If NEXUS is still monitoring the production project, it **cannot** show this staging test. Stop NEXUS with Ctrl+C before switching its project, and use a staging-scoped, read-only Analytics token. Run `.\Start-NEXUS.ps1 -IdentityLogs` from `office` and enter the staging project reference and staging token in PowerShell; omit `-RememberToken` when swapping projects unless you intentionally want to replace the locally cached token. Do not share the token in chat, issues, repo or browser. After testing, restart with your original production reference/token to restore production monitoring.

Open NEXUS **API Security → Live endpoint activity → Administrator role table**. If Supabase logs include the event, one unmatched 401/403 should appear within a fresh five-minute sample after the provider's ingestion/polling delay. Confirm in Supabase **Gateway Logs** independently. One rejection is below the five-response incident threshold and does **not** trigger an AI investigation by itself.

### Interpretation

- `403` / `401` = request denied. Check that the student session passed the preflight `is_admin=false` and active portal-session checks.
- `200` = the table-level request was **not denied**; investigate schema/grants separately. It is not proof of data exposure because `HEAD` carries no body.
- `404` or network error = inconclusive; check exposed schema, permissions, network, and authentication.
- This verifies **one administrator-table authorization boundary only**, not all admin functions or confirmed attacker identity.

### Safety and verification

Run `npm ci`, `npm test`, `npm run check`, and `npm run build` against the PR branch. All tests/CI use synthetic fixtures; a green run never proves the remote staging database behavior. The UI cannot override real Supabase permissions. Make no production migration or GitHub Pages deployment while configuring the staging preview.

---

# Student-to-administrator API access verification (staging)

This is a **single, operator-initiated read-only HTTP HEAD request**, not an intrusion attempt and not a production authorization audit. It demonstrates whether an authenticated student can read the protected `public.admin_users` table. It **does not** verify every administrator function.

## Before you test

- Deploy this SMS feature branch to an **authorized staging deployment** and use a disposable **approved non-administrator student** account.
- Verify the deployed Supabase project includes the existing database authorization design. In the baseline migration, `admin_users` has RLS and is **not granted SELECT** to the authenticated role.
- The student session must be valid; the helper verifies `portal_session_active` and `is_admin = false` before the test.
- No service-role, database password, analytics token, or administrator session is used by the diagnostic.

## Run the diagnostic

1. Sign in as a **student** in SMS staging.
2. Open the staging SMS base URL followed by `#/student/security-check` (e.g. `https://example.invalid/student-monitoring-system/#/student/security-check`; replace the example host with your own).
3. Click **Run one read-only verification** once. Each page load permits one test request.
4. Expect **HTTP 403** (or **401**) from a `HEAD /rest/v1/admin_users?select=user_id` request. The request cannot return administrator records because it uses HEAD.
5. If the result is **2xx**, treat the check as **not denied** and investigate permissions. A 404, network failure, or stale session is inconclusive rather than a security verdict.
6. In NEXUS's latest API Security branch, open **API Security → Live endpoint activity** and find **Administrator role table**. A 401/403 response should count as an **unmatched access rejection**, not a NEXUS probe, once it enters the Supabase Analytics logs.
7. Verify the actual status in the browser's Network tab and Supabase gateway log samples. NEXUS pulls aggregated five-minute windows every **120 seconds**, subject to provider ingestion delay and source coverage. It cannot attribute this count to a specific student.
8. One denial is below NEXUS's five-response endpoint incident threshold. Do **not** automatically generate five requests or flood production just to raise a report.

## Boundaries

- The existing student frontend redirect for `#/admin/students` is **not** proof of a server-side 401/403 denial. That fragment does not produce an HTTP request to the admin page.
- The diagnostic does **not** call a write-capable admin RPC and changes no student or administrator data.
- No identity, IP address, student records, or credentials are sent to NEXUS by this test.
- An HTTP 401/403 confirms a rejected **table request**; it is not proof that all administrator functions are protected, or that a suspicious actor attempted access.
- A 2xx means this specific request was not denied; it does not itself prove that administrator records were exposed.
- Until reviewed, merged, built and deployed to staging, this route will not exist on the currently hosted SMS site.

## Automated evidence

`npm test` includes `tests/security-check.test.js`: no request for unsigned, expired or admin users; 401/403 recognition; non-denied 2xx; network failure stays inconclusive; read-only HEAD query; router gate. Run `npm run check` and `npm run build` before review. End-to-end hosted Supabase validation is a **separate operator acceptance gate**.
