-- Alerts had row level security switched on but NO policies, so the browser could
-- neither read nor create any alert. Contest uploads only allowed admins whose
-- profiles row had role = 'admin' (the admin login has no profile), so uploads failed.
-- Both now use public.is_admin() (user_roles), defined in the account-linking migration.

-- alerts -----------------------------------------------------------------------
revoke all on table public.alerts from anon;

drop policy if exists "alerts_select_own_or_admin" on public.alerts;
create policy "alerts_select_own_or_admin" on public.alerts
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "alerts_update_own_or_admin" on public.alerts;
create policy "alerts_update_own_or_admin" on public.alerts
  for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "alerts_insert_admin" on public.alerts;
create policy "alerts_insert_admin" on public.alerts
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "alerts_delete_own_or_admin" on public.alerts;
create policy "alerts_delete_own_or_admin" on public.alerts
  for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- contest_uploads ----------------------------------------------------------------
drop policy if exists "Admins can insert contest_uploads" on public.contest_uploads;
create policy "Admins can insert contest_uploads" on public.contest_uploads
  for insert to authenticated
  with check (public.is_admin());
