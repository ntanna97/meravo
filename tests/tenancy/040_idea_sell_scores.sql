-- Lock test: Step 49, stored "Will this sell?" scores on ideas and briefs (creative_hypotheses.sell_*).
-- People can read ideas of their own brands only (unchanged), and can never write or change a score:
-- only the kitchen writes ideas. Scores must stay within 0.25–4 and confidence must be a known word.
-- Run AFTER supabase/migrations/20261021050000_idea_sell_scores.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
begin
  begin
    assert not has_table_privilege('authenticated', 'public.creative_hypotheses', 'INSERT'), 'FAIL: people can add ideas';
    assert not has_table_privilege('authenticated', 'public.creative_hypotheses', 'UPDATE'), 'FAIL: people can change ideas (and their scores)';
    assert not has_column_privilege('authenticated', 'public.creative_hypotheses', 'sell_multiplier', 'UPDATE'), 'FAIL: people can change a sell score';
    assert not has_table_privilege('anon', 'public.creative_hypotheses', 'SELECT'), 'FAIL: anon can read ideas';
    assert not has_table_privilege('meravo_worker', 'public.creative_hypotheses', 'UPDATE'), 'FAIL: the kitchen can rewrite ideas after saving them';
    assert has_column_privilege('meravo_worker', 'public.creative_hypotheses', 'sell_multiplier', 'INSERT'), 'FAIL: the kitchen cannot save scores';
    assert (select relrowsecurity from pg_class where oid = 'public.creative_hypotheses'::regclass), 'FAIL: RLS is off on ideas';

    assert exists (select 1 from pg_constraint where conrelid = 'public.creative_hypotheses'::regclass and contype = 'c'
                   and pg_get_constraintdef(oid) like '%sell_multiplier%0.25%4%'), 'FAIL: scores outside 0.25–4 are allowed';
    assert exists (select 1 from pg_constraint where conrelid = 'public.creative_hypotheses'::regclass and contype = 'c'
                   and pg_get_constraintdef(oid) like '%sell_confidence%'), 'FAIL: any confidence word is allowed';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
