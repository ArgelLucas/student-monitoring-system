# SMS identity security monitoring — phase 1

This migration emits fixed server-side Postgres LOG markers when existing roster lookup and profile claim guards reject requests. No application input or identity is interpolated. No frontend logging endpoint or new student permissions are introduced. The existing GitHub OAuth, instructor approval, and RPC response contract are unchanged.

| SQLSTATE | Signal |
| --- | --- |
| SM101 | Unavailable student record (includes already linked records at lookup) |
| SM102 | Invalid-format or rate-limit lookup rejection |
| SM103 | Profile claim rejected (missing roster or conflicting link) |
| SM104 | GitHub identity mismatch at profile submission |

These are rejected operations, not evidence of impersonation or a breach. The marker is distinct from the normal exception. Only the fixed code and log message are needed by NEXUS; never export raw database logs to the AI.

## Deployment gate

1. Back up database schema and verify the current deployed definitions of both RPCs match migration 004 (check `pg_get_functiondef` privately). If they differ, rebase this migration on the actual definitions before proceeding.
2. Apply migration 008 to an isolated staging Supabase project using synthetic roster data, after migrations 001–007. Verify normal registration, instructor approval, rejected lookup, duplicate claim, and permissions for authenticated vs anon accounts. Confirm the existing UI still displays the same error. Check that Postgres LOG messages are captured and the SQLSTATE fields are present. Do not broaden logging settings or expose raw log data.
3. Only after review and backup, apply to the authorized deployed SMS database through the usual migration workflow. A GitHub merge alone does not apply SQL to Supabase.
4. Enable the matching NEXUS collector after confirming the markers appear in the hosted logs. Zero events before that validation do not establish coverage.

## Known pre-existing issue (not addressed here)

The earlier lookup function inserts an attempt then raises on unavailable numbers. PostgreSQL rolls back the insert when the RPC transaction fails, so the intended five-attempt limit may not count failed lookups. This needs a separate reviewed change to the RPC/client response contract or an independent rate limiter. Do not treat the current limit as validated. Monitoring does not fix initial student-number knowledge being insufficient proof of ownership; instructor approval remains important.

Rollback: restore the two original RPC definitions from migration 004 (not the entire migration). Preserve unrelated schema and student data.
