-- Step 49: every new idea and weekly brief stores its "Will this sell?" score as written (kitchen only), so the
-- Today feed can put the strongest ideas first. The live badge on the pages still recalculates from fresh data.
alter table public.creative_hypotheses
  add column sell_multiplier numeric(5, 2) check (sell_multiplier is null or sell_multiplier between 0.25 and 4),
  add column sell_confidence text check (sell_confidence is null or sell_confidence in ('high', 'medium', 'low', 'none')),
  add column sell_parts jsonb not null default '[]'::jsonb check (jsonb_typeof(sell_parts) = 'array'),
  add column score_version integer;
