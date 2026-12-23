-- Account linking: an agent's login is linked to their master-listing profile by
-- setting profiles.id = auth.users.id (that is how every page finds "my profile").
--
-- Rules (agreed with the owner):
--   * The agent types their agent code at sign-up.
--   * Linking only succeeds when the login's CONFIRMED email equals the email on
--     that agent's master listing row (case-insensitive).
--   * A profile can belong to one login, and a login to one profile.
--   * Admins can link/unlink by hand (agents without an email in the listing).
-- All checks run inside the database (security definer), so they can't be
-- bypassed from the browser.

-- One login per profile (ids are all distinct today; this keeps it that way).
create unique index if not exists profiles_id_key on public.profiles (id);

-- Admin check used by these functions (and later by RLS policies, Phase 6).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'admin'
  );
$$;

-- Make the existing admin account a real admin in user_roles (it was recognised by
-- email in the browser only). No-op if that account doesn't exist.
insert into public.user_roles (user_id, role)
select u.id, 'admin'
from auth.users u
where lower(u.email) = 'admin@superachiever.com'
  and not exists (select 1 from public.user_roles ur where ur.user_id = u.id);

-- Pre-check on the sign-up form: does this agent code + email pair exist and is the
-- profile still free? Returns only true/false (no names or other data).
create or replace function public.check_agent_signup(p_agent_code text, p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.profiles p
    where upper(trim(p.agent_code)) = upper(trim(p_agent_code))
      and p.email is not null
      and lower(trim(p.email)) = lower(trim(p_email))
      and not exists (select 1 from auth.users u where u.id = p.id)
  );
$$;

-- Link the signed-in user to their profile.
create or replace function public.link_my_agent_profile(p_agent_code text)
returns table (agent_code text, full_name text)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select lower(trim(u.email)) into v_email
  from auth.users u
  where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'email_not_confirmed' using errcode = '28000';
  end if;

  select * into v_profile
  from public.profiles p
  where upper(trim(p.agent_code)) = upper(trim(p_agent_code))
  for update;
  if not found then
    raise exception 'agent_code_not_found' using errcode = 'P0002';
  end if;

  if v_profile.id = v_uid then  -- already linked to this login
    return query select v_profile.agent_code, v_profile.full_name;
    return;
  end if;

  if v_profile.email is null or lower(trim(v_profile.email)) <> v_email then
    raise exception 'email_mismatch' using errcode = '42501';
  end if;

  if exists (select 1 from auth.users u where u.id = v_profile.id) then
    raise exception 'profile_already_linked' using errcode = '42501';
  end if;

  if exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'login_already_linked' using errcode = '42501';
  end if;

  update public.profiles p set id = v_uid where p.agent_code = v_profile.agent_code;
  return query select v_profile.agent_code, v_profile.full_name;
end;
$$;

-- Admin: link an agent code to the login with this email (for agents whose listing
-- row has no email, or a different one).
create or replace function public.admin_link_agent(p_agent_code text, p_user_email text)
returns table (agent_code text, full_name text)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid;
  v_code text;
  v_name text;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;

  select u.id into v_uid from auth.users u where lower(trim(u.email)) = lower(trim(p_user_email));
  if v_uid is null then
    raise exception 'login_not_found' using errcode = 'P0002';
  end if;

  select p.agent_code, p.full_name into v_code, v_name
  from public.profiles p
  where upper(trim(p.agent_code)) = upper(trim(p_agent_code))
  for update;
  if v_code is null then
    raise exception 'agent_code_not_found' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.profiles p where p.id = v_uid and p.agent_code <> v_code) then
    raise exception 'login_already_linked' using errcode = '42501';
  end if;

  update public.profiles p set id = v_uid where p.agent_code = v_code;
  return query select v_code, v_name;
end;
$$;

-- Admin: unlink (gives the profile a fresh random id, as before linking).
create or replace function public.admin_unlink_agent(p_agent_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  update public.profiles p set id = gen_random_uuid()
  where upper(trim(p.agent_code)) = upper(trim(p_agent_code));
  if not found then
    raise exception 'agent_code_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.is_admin() from public;
revoke all on function public.check_agent_signup(text, text) from public;
revoke all on function public.link_my_agent_profile(text) from public;
revoke all on function public.admin_link_agent(text, text) from public;
revoke all on function public.admin_unlink_agent(text) from public;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.check_agent_signup(text, text) to anon, authenticated;
grant execute on function public.link_my_agent_profile(text) to authenticated;
grant execute on function public.admin_link_agent(text, text) to authenticated;
grant execute on function public.admin_unlink_agent(text) to authenticated;
