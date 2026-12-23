-- Phase 4 QA hardening.

-- 1. Product files (storage bucket product-assets): only admins may upload, replace
--    or delete; only logged-in users may list/read (it was open to everyone, and any
--    logged-in agent could upload a file that then showed for all users).
drop policy if exists "Users can upload product assets" on storage.objects;
drop policy if exists "Users can update their own product assets" on storage.objects;
drop policy if exists "Users can delete their own product assets" on storage.objects;
drop policy if exists "Users can view product assets" on storage.objects;

create policy "product_assets_select_authenticated" on storage.objects
  for select to authenticated
  using (bucket_id = 'product-assets');
create policy "product_assets_insert_admin" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-assets' and public.is_admin());
create policy "product_assets_update_admin" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-assets' and public.is_admin())
  with check (bucket_id = 'product-assets' and public.is_admin());
create policy "product_assets_delete_admin" on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-assets' and public.is_admin());

update storage.buckets
set file_size_limit = 52428800,  -- 50 MB
    allowed_mime_types = array[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ]
where id = 'product-assets';

-- 2. Functions: logged-out users may only call the sign-up pre-check.
revoke execute on function public.is_admin() from anon;
revoke execute on function public.link_my_agent_profile(text) from anon;
revoke execute on function public.admin_link_agent(text, text) from anon;
revoke execute on function public.admin_unlink_agent(text) from anon;
revoke execute on function public.get_credited_agent(text, date) from anon, authenticated;
-- New functions created later are not callable by anon unless granted explicitly.
alter default privileges in schema public revoke execute on functions from anon;

-- 3. Admin linking no longer silently moves a profile that is already linked to
--    another login: that needs p_force = true (the card asks first).
drop function if exists public.admin_link_agent(text, text);
create or replace function public.admin_link_agent(p_agent_code text, p_user_email text, p_force boolean default false)
returns table (agent_code text, full_name text)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid;
  v_code text;
  v_name text;
  v_current uuid;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;

  select u.id into v_uid from auth.users u where lower(trim(u.email)) = lower(trim(p_user_email));
  if v_uid is null then
    raise exception 'login_not_found' using errcode = 'P0002';
  end if;

  select p.agent_code, p.full_name, p.id into v_code, v_name, v_current
  from public.profiles p
  where upper(trim(p.agent_code)) = upper(trim(p_agent_code))
  for update;
  if v_code is null then
    raise exception 'agent_code_not_found' using errcode = 'P0002';
  end if;

  if v_current = v_uid then
    return query select v_code, v_name;
    return;
  end if;

  if not p_force and exists (select 1 from auth.users u where u.id = v_current) then
    raise exception 'profile_already_linked' using errcode = '42501';
  end if;

  if exists (select 1 from public.profiles p where p.id = v_uid and p.agent_code <> v_code) then
    raise exception 'login_already_linked' using errcode = '42501';
  end if;

  update public.profiles p set id = v_uid where p.agent_code = v_code;
  return query select v_code, v_name;
end;
$$;
revoke all on function public.admin_link_agent(text, text, boolean) from public, anon;
grant execute on function public.admin_link_agent(text, text, boolean) to authenticated;

-- 4. Logged-in users: no table writes except what the website really does
--    (alerts: insert/update/delete under RLS; contest_uploads: insert under RLS).
--    The backend uses the service role and is unaffected.
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant insert, update, delete on public.alerts to authenticated;
grant insert on public.contest_uploads to authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from authenticated;
