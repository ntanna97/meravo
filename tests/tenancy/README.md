# Tenancy tests (the lock tests)

Each `.sql` file pretends to be two different brands and proves neither can see or change the other's data. Each file runs inside a transaction and rolls back, so it leaves nothing behind.

**Rule:** every new table gets checks added here (see CLAUDE.md, security rule 2). File `001` also fails if *any* table in `public` has Row-Level Security turned off.

**How to run:** paste a file into Supabase → SQL Editor → Run, or have Claude run it through the Supabase connector. It must end with `ALL TENANCY TESTS PASSED`. Any `FAIL:` message means a lock is broken. Stop and fix it before merging.

`016_tiktok_connections.sql` also checks encrypted TikTok credentials, single-use approvals, owner-only controls, cancellation, stale jobs and disconnect. It ends with `ALL TIKTOK TENANCY TESTS PASSED`.
