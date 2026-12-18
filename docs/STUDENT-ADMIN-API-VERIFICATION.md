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
