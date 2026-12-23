-- Close public (logged-out) access. The publishable "anon" key ships in the website,
-- so anything anon can do, anyone on the internet can do. Before this migration anon
-- could read every profile (names, emails), read all cases, and INSERT cases.
--
-- After: anon has no table access at all. Logged-in users can READ cases, profiles
-- and transfers (pages need them for rankings). Only the backend (service role,
-- which bypasses RLS) writes cases, profiles and transfers. Finer per-agent limits
-- come in Phase 6.

-- 1. No table privileges for anon in the public schema (sign-up uses the
--    check_agent_signup function, which keeps its own grant).
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- 2. cases: read for logged-in users only; no inserts from the browser.
drop policy if exists "Enable read access for all users" on public.cases;
drop policy if exists "Enable insert for authenticated users only" on public.cases;
drop policy if exists "cases_select_authenticated" on public.cases;
create policy "cases_select_authenticated" on public.cases
  for select to authenticated using (true);

-- 3. profiles: read for logged-in users only.
drop policy if exists "Enable read access for all users" on public.profiles;
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated using (true);

-- 4. agent_transfers had row level security OFF. Turn it on; logged-in users can read.
alter table public.agent_transfers enable row level security;
drop policy if exists "agent_transfers_select_authenticated" on public.agent_transfers;
create policy "agent_transfers_select_authenticated" on public.agent_transfers
  for select to authenticated using (true);

-- 5. current_transfers is a view over agent_transfers: make it respect the
--    caller's permissions (Postgres 15+), so anon can't read through it.
alter view public.current_transfers set (security_invoker = true);
