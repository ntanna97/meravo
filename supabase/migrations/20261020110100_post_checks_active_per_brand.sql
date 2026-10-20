-- The "one check at a time" rule now compares within a brand only, so a cross-brand attempt is always
-- refused by the ownership check (foreign key) rather than by this rule.
drop index public.post_checks_one_active;
create unique index post_checks_one_active on public.post_checks (org_id, post_id) where status in ('pending', 'running');
