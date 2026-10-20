-- Step 25: teardown "public mode". A brand with no TikTok Shop sales export yet can still get teardowns:
-- the kitchen picks from the brand's Content library (public videos it collected) and ranks them by
-- reach and engagement instead of sales. Each run records which basis it used.
alter table public.teardown_runs add column basis text not null default 'sales' check (basis in ('sales', 'engagement'));
alter table public.creative_teardowns add column engagement_rate numeric(6, 4) check (engagement_rate is null or engagement_rate >= 0);
grant update (basis) on public.teardown_runs to meravo_worker;
