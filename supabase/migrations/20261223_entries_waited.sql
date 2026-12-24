-- "How long had this been waiting?" — one optional tap after a kept move.
-- Saved as rough days (Days = 3, Weeks = 14, Months or more = 60) so the bot can say
-- how much waiting someone has cleared, e.g. at the end of the trial.
-- Run once in Supabase > SQL Editor. Safe to re-run. Without it the bot simply doesn't ask.
alter table public.entries add column if not exists waited_days integer;
