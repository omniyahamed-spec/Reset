-- Everything Supabase needs for Reset on WhatsApp, in one paste.
-- Supabase > SQL Editor > New query > paste this whole file > Run. Safe to run again, whatever you ran before.
-- No user data is changed or deleted. Built from the files in supabase/migrations (same order).

-- ===== 20261120_entries_follow_up.sql =====
-- Stores the 5-minute "Still done / It slipped" answer on each reset entry.
alter table public.entries
  add column if not exists follow_up text
    check (follow_up in ('confirmed', 'slipped')),
  add column if not exists follow_up_at timestamptz;

-- The app updates follow_up via the anon key. If RLS is on and there is no
-- update policy for entries yet, the existing feedback update would already be
-- failing too; check Authentication > Policies for an UPDATE policy on entries.

-- ===== 20261121_entries_source.sql =====
-- Tags each reset with where it came from, so validation bar 2
-- ("3+ unprompted resets") is measurable.
--   organic      = user opened Reset on their own
--   reminder     = opened from the daily calendar reminder link (?src=reminder)
--   notification = within 30 min of the in-app nudge
-- Rows saved before this migration stay null (unknown).
alter table public.entries
  add column if not exists source text
    check (source in ('organic', 'reminder', 'notification'));

-- ===== 20261122_whatsapp.sql =====
-- Reset on WhatsApp (B2C). Run once in Supabase > SQL Editor.
-- One row per WhatsApp number: where they are in the reset, trial and subscription.
create table if not exists public.wa_users (
  phone                  text primary key,          -- WhatsApp number, digits only (e.g. 9715XXXXXXXX)
  profile_id             text not null unique,      -- 'wa_' + hash; links to profiles/entries
  name                   text,
  lang                   text not null default 'en' check (lang in ('en', 'ar')),
  state                  text not null default 'idle',  -- idle | ask_mind | ask_avoid | ask_move
  draft                  jsonb not null default '{}'::jsonb,
  sub_status             text not null default 'trial' check (sub_status in ('trial', 'active', 'canceled')),
  trial_ends_at          timestamptz,
  trial_reminded         boolean not null default false,
  stripe_customer_id     text,
  stripe_subscription_id text,
  paywall_sent_at        timestamptz,
  followup_due_at        timestamptz,
  followup_entry_id      text,
  last_inbound_at        timestamptz,
  nudge_hour             smallint default 9 check (nudge_hour between 0 and 23),  -- Dubai time; null = off
  last_nudge_on          date,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists wa_users_followup_due on public.wa_users (followup_due_at) where followup_due_at is not null;
create index if not exists wa_users_sub on public.wa_users (stripe_subscription_id);

-- Only the server (service role key) touches this table. RLS on, no policies = no anon access.
alter table public.wa_users enable row level security;

-- "delete my data" erases the wa_users row. A one-way hash of the number is kept
-- only so deleting and re-joining doesn't give a second free trial.
create table if not exists public.wa_trial_used (
  phone_hash text primary key,
  created_at timestamptz not null default now()
);
alter table public.wa_trial_used enable row level security;

-- Paying users per month, for the revenue view.
create or replace view public.wa_subscribers as
select sub_status, lang, count(*) as users
from public.wa_users group by sub_status, lang;

-- Resets done in WhatsApp are saved in `entries` like app resets, tagged source = 'whatsapp'.
alter table public.entries add column if not exists source text;
alter table public.entries drop constraint if exists entries_source_check;
alter table public.entries
  add constraint entries_source_check check (source in ('organic', 'reminder', 'notification', 'whatsapp'));

-- ===== 20261125_wa_ref.sql =====
-- Referral attribution for outreach links (?ref=<name> on the landing page).
-- Run once in Supabase > SQL Editor. Safe to re-run.
alter table public.wa_users add column if not exists ref text;
create index if not exists wa_users_ref on public.wa_users (ref) where ref is not null;

-- ===== 20261127_wa_smart_moments.sql =====
-- Smart moments: the daily reminder moves to the hour each user usually resets at,
-- unless they picked an hour themselves (reply "time" / "الوقت").
-- Run once in Supabase > SQL Editor. Safe to re-run.
alter table public.wa_users add column if not exists nudge_chosen boolean not null default false;

-- ===== 20261201_wa_answers.sql =====
-- Two one-tap questions the bot asks, so validation doesn't depend on chasing people:
--   pmf   = on trial day 5+, after a kept move: "If Reset disappeared tomorrow?" -> very | somewhat | not | asked (no answer yet)
--   nopay = right after the paywall: "Main reason you're not continuing?"       -> price | unused | not_useful | asked
-- Run once in Supabase > SQL Editor. Safe to re-run. Without it the bot simply doesn't ask.
alter table public.wa_users add column if not exists pmf text;
alter table public.wa_users add column if not exists nopay text;

-- ===== 20261223_entries_waited.sql =====
-- "How long had this been waiting?" — one optional tap after a kept move.
-- Saved as rough days (Days = 3, Weeks = 14, Months or more = 60) so the bot can say
-- how much waiting someone has cleared, e.g. at the end of the trial.
-- Run once in Supabase > SQL Editor. Safe to re-run. Without it the bot simply doesn't ask.
alter table public.entries add column if not exists waited_days integer;

-- ===== 20261215_wa_private.sql =====
-- Keeps WhatsApp users' resets and names private. Run once in Supabase > SQL Editor. Safe to re-run.
--
-- WhatsApp resets share the `entries` / `profiles` tables with the web app.
-- After it: rows whose profile id starts with 'wa_' can only be touched by the server (service role key).
-- The web app and the bot keep working unchanged. No data is changed or deleted.
begin;

do $$
declare
  t record;
begin
  for t in
    select * from (values ('entries', 'profile_id'), ('profiles', 'id'), ('daily_checkins', 'profile_id')) as v(tbl, col)
  loop
    continue when to_regclass('public.' || t.tbl) is null;

    -- If RLS was off, the web app relied on open access: keep that for web rows, then turn RLS on.
    if not (select relrowsecurity from pg_class where oid = to_regclass('public.' || t.tbl)) then
      execute format('drop policy if exists "web app access" on public.%I', t.tbl);
      execute format('create policy "web app access" on public.%I for all to anon, authenticated using (true) with check (true)', t.tbl);
      execute format('alter table public.%I enable row level security', t.tbl);
    end if;

    -- Restrictive = applies on top of every other policy, whatever those are called.
    execute format('drop policy if exists "whatsapp rows are server only" on public.%I', t.tbl);
    execute format(
      'create policy "whatsapp rows are server only" on public.%I as restrictive for all to anon, authenticated '
      'using (left(coalesce(%I::text, ''''), 3) <> ''wa_'') with check (left(coalesce(%I::text, ''''), 3) <> ''wa_'')',
      t.tbl, t.col, t.col);
  end loop;

  -- Subscriber counts: not for the public key either.
  if to_regclass('public.wa_subscribers') is not null then
    revoke all on public.wa_subscribers from anon, authenticated;
  end if;
end $$;

commit;

-- Result should list "whatsapp rows are server only" for entries and profiles
-- (and daily_checkins if you created that table).
select tablename, policyname from pg_policies
where schemaname = 'public' and policyname = 'whatsapp rows are server only'
order by tablename;
