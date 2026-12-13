# SMS API authorization assessment

## Scope
This test suite exercises the actual PostgreSQL migrations behind the SMS REST and RPC APIs using fictional identities and records in a disposable PostgreSQL 16 database. It does not call the hosted SMS, import real student data, or modify a deployed database.

| API operation | Authorized access | Expected denial |
| --- | --- | --- |
| student_profiles | Own profile or active administrator | Other student's row filtered; direct write denied |
| attendance_records | Approved student, own rows; active administrator | Other student's rows filtered |
| student_roster | Active administrator for direct read | Student's direct read filtered; linked other roster lookup rejected |
| class_record_scores | Active administrator | Student and monitoring reader cannot read or write |
| set_student_approval | Active administrator | Student/monitor denied |
| admin_update_student_assignment | Active administrator | Student denied |
| force_open_class_attendance | Active administrator | Student denied |
| save_class_record_scores | Active administrator, valid section and score | Student/monitor denied; invalid batch rolls back |
| audit_logs | Active administrator | Student rows filtered |
| nexus_security_events | Explicit monitoring reader | Ordinary student cannot read |
| nexus_read_registration_sources | Explicit monitoring reader | Ordinary student denied |

## Run and interpret
Open the SMS API authorization checks workflow on this branch. The fixture creates only synthetic accounts and uses actual database roles with simulated verified JWT claims. The workflow applies the repository's authorization migrations and executes the test SQL as anon/authenticated roles; it fails on any unexpected result. SQLSTATE 42501 means insufficient privilege; 28000 indicates an authorization/authentication error in the checked RPC; P0001 is a validation exception for the tested input. These codes are database outcomes, not observed HTTP status codes. RLS filtering may produce an empty response instead of a forbidden error.

The fixture transaction is rolled back. Do not paste the fixture or test into the production Supabase SQL Editor. No secrets are required.

## Coverage limitations and next steps
This is the database authorization milestone, not a comprehensive penetration test. Hosted JWT validation, PostgREST HTTP mappings, CORS, gateway rate limits, network availability, and deployed policy drift require separate controlled verification. The existing exact-number lookup intentionally allows an authenticated account to retrieve an unlinked roster record; instructor approval is still necessary, and number knowledge alone is not identity proof. This suite checks linked-record isolation, not confidentiality of unlinked records. NEXUS monitoring remains read-only. Future monitoring should distinguish explicit denial, RLS filtering, validation rejection and successful operations without exposing student data.
