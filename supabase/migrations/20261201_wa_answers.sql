-- Two one-tap questions the bot asks, so validation doesn't depend on chasing people:
--   pmf   = on trial day 5+, after a kept move: "If Reset disappeared tomorrow?" -> very | somewhat | not | asked (no answer yet)
--   nopay = right after the paywall: "Main reason you're not continuing?"       -> price | unused | not_useful | asked
-- Run once in Supabase > SQL Editor. Safe to re-run. Without it the bot simply doesn't ask.
alter table public.wa_users add column if not exists pmf text;
alter table public.wa_users add column if not exists nopay text;
