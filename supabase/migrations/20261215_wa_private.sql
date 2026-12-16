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
