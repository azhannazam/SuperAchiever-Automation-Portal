-- Phase 6: agents can no longer read each other's email addresses.
--
-- Signed-in users keep every profile column except `email` (names, codes, ranks and
-- leaders are still needed for rankings and contests). The admin reads emails through
-- admin_profile_emails(). The upload backend uses the service role and is unaffected,
-- and so are the SECURITY DEFINER sign-up/linking functions, which run as the owner.

revoke select on table public.profiles from authenticated;
grant select (id, agent_code, full_name, rank, role, introducer_name, leader_name, status, join_date, terminated_date)
  on table public.profiles to authenticated;

create or replace function public.admin_profile_emails()
returns table (agent_code text, email text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query select p.agent_code, p.email from public.profiles p order by p.agent_code;
end;
$$;

revoke all on function public.admin_profile_emails() from public, anon;
grant execute on function public.admin_profile_emails() to authenticated;

-- Leftover from the Phase 4 hardening: PUBLIC still held execute, so revoking from the
-- two API roles had no effect. Triggers that call it run as the table writer (service role).
revoke execute on function public.get_credited_agent(text, date) from public;
grant execute on function public.get_credited_agent(text, date) to service_role;
