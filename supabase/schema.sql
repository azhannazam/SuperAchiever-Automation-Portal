-- SuperAchiever FAG: database structure for a NEW Supabase project (no data).
-- Run once in Supabase -> SQL Editor. The files in supabase/migrations/ are the
-- history of changes made to the original project; a new project needs only this.
-- Generated from the live project's catalog.

create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;

create sequence if not exists public.agent_transfers_id_seq;

create table public.profiles (
  id uuid default gen_random_uuid() not null,
  email text,
  agent_code text not null,
  full_name text,
  rank text,
  role text default 'agent'::text,
  introducer_name text,
  leader_name text,
  status text,
  join_date date,
  terminated_date date,
  constraint profiles_pkey PRIMARY KEY (agent_code),
  constraint profiles_agent_code_key UNIQUE (agent_code)
);
create table public.user_roles (
  user_id uuid not null,
  role character varying(50) default 'user'::character varying,
  constraint user_roles_pkey PRIMARY KEY (user_id)
);
create table public.cases (
  id uuid default gen_random_uuid() not null,
  client_name text not null,
  policy_number text not null,
  premium numeric,
  product_type text,
  status text,
  submission_date text,
  agent_id text,
  introducer_name text,
  leader_name text,
  enforce_date timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  submission_date_timestamp timestamp with time zone,
  credited_agent_id character varying(50),
  transfer_history jsonb default '[]'::jsonb,
  original_agent_id character varying(50),
  payment_frequency text,
  entry_month date,
  constraint cases_pkey PRIMARY KEY (policy_number),
  constraint unique_policy_number UNIQUE (policy_number)
);
create table public.agent_transfers (
  id bigint default nextval('agent_transfers_id_seq'::regclass) not null,
  agent_code character varying(50) not null,
  transferred_to character varying(50) not null,
  transfer_date date not null,
  effective_date date not null,
  reason character varying(50) not null,
  transfer_type character varying(20) not null,
  notes text,
  approved_by character varying(50),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  constraint agent_transfers_pkey PRIMARY KEY (id)
);
create table public.alerts (
  id uuid default gen_random_uuid() not null,
  user_id uuid,
  title text not null,
  message text not null,
  type text default 'info'::text,
  is_read boolean default false,
  created_at timestamp with time zone default now(),
  constraint alerts_pkey PRIMARY KEY (id)
);
create table public.contest_uploads (
  id uuid default gen_random_uuid() not null,
  contest_id character varying(50) not null,
  data jsonb not null,
  uploaded_at timestamp with time zone default now(),
  uploaded_by uuid,
  file_name character varying(255),
  constraint contest_uploads_pkey PRIMARY KEY (id)
);
create table public.upload_history (
  id text not null,
  type text not null,
  file_name text not null,
  status text not null,
  progress integer default 0 not null,
  stage text,
  records integer default 0 not null,
  file_size_mb numeric(10,2),
  error text,
  details jsonb default '{}'::jsonb not null,
  uploaded_by uuid,
  upload_date timestamp with time zone default now() not null,
  finished_at timestamp with time zone,
  constraint upload_history_status_check CHECK ((status = ANY (ARRAY['processing'::text, 'success'::text, 'error'::text]))),
  constraint upload_history_type_check CHECK ((type = ANY (ARRAY['report_316'::text, 'master_import'::text]))),
  constraint upload_history_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX profiles_id_key ON public.profiles USING btree (id);
CREATE INDEX idx_profiles_status ON public.profiles USING btree (status);
CREATE INDEX idx_profiles_leader ON public.profiles USING btree (leader_name);
alter table public.user_roles add constraint user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.cases add constraint cases_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES profiles(agent_code);
CREATE INDEX idx_cases_entry_month ON public.cases USING btree (entry_month);
CREATE INDEX idx_cases_entry_month_status ON public.cases USING btree (entry_month, status);
CREATE INDEX idx_cases_created_at ON public.cases USING btree (created_at DESC);
CREATE INDEX idx_cases_submission_date ON public.cases USING btree (submission_date_timestamp DESC);
CREATE INDEX idx_cases_agent_id ON public.cases USING btree (agent_id);
alter table public.agent_transfers add constraint agent_transfers_agent_code_fkey FOREIGN KEY (agent_code) REFERENCES profiles(agent_code) ON DELETE CASCADE;
alter table public.agent_transfers add constraint agent_transfers_transferred_to_fkey FOREIGN KEY (transferred_to) REFERENCES profiles(agent_code) ON DELETE CASCADE;
CREATE INDEX idx_agent_transfers_agent_code ON public.agent_transfers USING btree (agent_code);
CREATE INDEX idx_agent_transfers_transfer_date ON public.agent_transfers USING btree (transfer_date DESC);
CREATE INDEX idx_agent_transfers_effective_date ON public.agent_transfers USING btree (effective_date DESC);
CREATE INDEX idx_agent_transfers_type ON public.agent_transfers USING btree (transfer_type);
alter table public.alerts add constraint alerts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.contest_uploads add constraint contest_uploads_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id);
alter table public.upload_history add constraint upload_history_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX upload_history_upload_date_idx ON public.upload_history USING btree (upload_date DESC);

alter sequence public.agent_transfers_id_seq owned by public.agent_transfers.id;

CREATE OR REPLACE FUNCTION public.get_credited_agent(p_agent_code text, p_submission_date date)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_current_code TEXT := p_agent_code;
    v_next_code TEXT;
    v_rank_type TEXT;
    v_depth INTEGER := 0;
BEGIN
    -- Follow transfer chain up to 3 levels (Agent → AD → GAD)
    WHILE v_depth < 3 LOOP
        -- Find active transfer at the time of submission
        SELECT transferred_to INTO v_next_code
        FROM agent_transfers
        WHERE agent_code = v_current_code
            AND effective_date <= p_submission_date
        ORDER BY effective_date DESC
        LIMIT 1;
        
        -- If no transfer found, return current code
        IF v_next_code IS NULL THEN
            RETURN v_current_code;
        END IF;
        
        -- Move to next in chain
        v_current_code := v_next_code;
        v_depth := v_depth + 1;
    END LOOP;
    
    -- If we hit GAD level, return current code
    RETURN v_current_code;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'admin'
  );
$function$;

CREATE OR REPLACE FUNCTION public.admin_link_agent(p_agent_code text, p_user_email text, p_force boolean DEFAULT false)
 RETURNS TABLE(agent_code text, full_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_profile_emails()
 RETURNS TABLE(agent_code text, email text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query select p.agent_code, p.email from public.profiles p order by p.agent_code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_unlink_agent(p_agent_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.check_agent_signup(p_agent_code text, p_email text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1
    from public.profiles p
    where upper(trim(p.agent_code)) = upper(trim(p_agent_code))
      and p.email is not null
      and lower(trim(p.email)) = lower(trim(p_email))
      and not exists (select 1 from auth.users u where u.id = p.id)
  );
$function$;

CREATE OR REPLACE FUNCTION public.latest_report_upload()
 RETURNS TABLE(upload_date timestamp with time zone, file_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select h.upload_date, h.file_name
  from public.upload_history h
  where h.type = 'report_316' and h.status = 'success'
  order by h.upload_date desc
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.link_my_agent_profile(p_agent_code text)
 RETURNS TABLE(agent_code text, full_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.set_credited_agent()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_credited_agent TEXT;
    v_transfer_chain JSONB := '[]';
BEGIN
    -- Get credited agent based on submission date
    v_credited_agent := get_credited_agent(
        NEW.agent_id, 
        (NEW.submission_date_timestamp::DATE)
    );
    
    NEW.credited_agent_id := v_credited_agent;
    
    -- Build transfer history if different
    IF v_credited_agent != NEW.agent_id THEN
        v_transfer_chain := jsonb_build_array(
            jsonb_build_object(
                'from', NEW.agent_id,
                'to', v_credited_agent,
                'date', NEW.submission_date_timestamp::DATE,
                'reason', 'auto_transfer'
            )
        );
        NEW.transfer_history := v_transfer_chain;
        NEW.original_agent_id := NEW.agent_id;
    END IF;
    
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_case_credited_agents()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    affected_cases RECORD;
BEGIN
    -- Find all cases for this agent after the transfer date
    FOR affected_cases IN 
        SELECT id, agent_id, submission_date_timestamp 
        FROM cases 
        WHERE agent_id = NEW.agent_code 
            AND submission_date_timestamp::DATE >= NEW.effective_date
    LOOP
        -- Update credited_agent_id for each case
        UPDATE cases 
        SET credited_agent_id = get_credited_agent(
            affected_cases.agent_id, 
            affected_cases.submission_date_timestamp::DATE
        )
        WHERE id = affected_cases.id;
    END LOOP;
    
    RETURN NEW;
END;
$function$;

create view public.current_transfers with (security_invoker=true) as
WITH ranked_transfers AS (
         SELECT agent_transfers.id,
            agent_transfers.agent_code,
            agent_transfers.transferred_to,
            agent_transfers.transfer_date,
            agent_transfers.effective_date,
            agent_transfers.reason,
            agent_transfers.transfer_type,
            agent_transfers.notes,
            agent_transfers.approved_by,
            agent_transfers.created_at,
            agent_transfers.updated_at,
            row_number() OVER (PARTITION BY agent_transfers.agent_code ORDER BY agent_transfers.effective_date DESC) AS rn
           FROM agent_transfers
        )
 SELECT agent_code,
    transferred_to,
    effective_date,
    reason,
    transfer_type
   FROM ranked_transfers
  WHERE (rn = 1);

CREATE TRIGGER trigger_set_credited_agent BEFORE INSERT ON public.cases FOR EACH ROW EXECUTE FUNCTION set_credited_agent();
CREATE TRIGGER trigger_update_case_credited_agents AFTER INSERT OR UPDATE ON public.agent_transfers FOR EACH ROW EXECUTE FUNCTION update_case_credited_agents();

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.cases enable row level security;
alter table public.agent_transfers enable row level security;
alter table public.alerts enable row level security;
alter table public.contest_uploads enable row level security;
alter table public.upload_history enable row level security;

create policy "agent_transfers_select_authenticated" on public.agent_transfers as permissive for select to authenticated using (true);
create policy "alerts_delete_own_or_admin" on public.alerts as permissive for delete to authenticated using (((user_id = auth.uid()) OR is_admin()));
create policy "alerts_insert_admin" on public.alerts as permissive for insert to authenticated with check (is_admin());
create policy "alerts_select_own_or_admin" on public.alerts as permissive for select to authenticated using (((user_id = auth.uid()) OR is_admin()));
create policy "alerts_update_own_or_admin" on public.alerts as permissive for update to authenticated using (((user_id = auth.uid()) OR is_admin())) with check (((user_id = auth.uid()) OR is_admin()));
create policy "cases_select_authenticated" on public.cases as permissive for select to authenticated using (true);
create policy "Admins can insert contest_uploads" on public.contest_uploads as permissive for insert to authenticated with check (is_admin());
create policy "Anyone can view contest_uploads" on public.contest_uploads as permissive for select to authenticated using (true);
create policy "profiles_select_authenticated" on public.profiles as permissive for select to authenticated using (true);
create policy "Users can view their own role" on public.user_roles as permissive for select to authenticated using ((auth.uid() = user_id));

-- Privileges (the API roles get only what is listed here).
revoke all on table public.profiles from anon, authenticated;
grant references, trigger on table public.profiles to authenticated;
grant select (agent_code, full_name, id, introducer_name, join_date, leader_name, rank, role, status, terminated_date) on table public.profiles to authenticated;
revoke all on table public.user_roles from anon, authenticated;
grant references, select, trigger on table public.user_roles to authenticated;
revoke all on table public.cases from anon, authenticated;
grant references, select, trigger on table public.cases to authenticated;
revoke all on table public.agent_transfers from anon, authenticated;
grant references, select, trigger on table public.agent_transfers to authenticated;
revoke all on table public.alerts from anon, authenticated;
grant delete, insert, references, select, trigger, update on table public.alerts to authenticated;
revoke all on table public.contest_uploads from anon, authenticated;
grant insert, references, select, trigger on table public.contest_uploads to authenticated;
revoke all on table public.upload_history from anon, authenticated;
grant references, select, trigger on table public.upload_history to authenticated;
revoke all on table public.current_transfers from anon, authenticated;
grant references, select, trigger on table public.current_transfers to authenticated;
revoke all on function public.admin_link_agent(text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_link_agent(text,text,boolean) to authenticated;
grant execute on function public.admin_link_agent(text,text,boolean) to service_role;
revoke all on function public.admin_profile_emails() from public, anon, authenticated;
grant execute on function public.admin_profile_emails() to authenticated;
grant execute on function public.admin_profile_emails() to service_role;
revoke all on function public.admin_unlink_agent(text) from public, anon, authenticated;
grant execute on function public.admin_unlink_agent(text) to authenticated;
grant execute on function public.admin_unlink_agent(text) to service_role;
revoke all on function public.check_agent_signup(text,text) from public, anon, authenticated;
grant execute on function public.check_agent_signup(text,text) to anon;
grant execute on function public.check_agent_signup(text,text) to authenticated;
grant execute on function public.check_agent_signup(text,text) to service_role;
revoke all on function public.get_credited_agent(text,date) from public, anon, authenticated;
grant execute on function public.get_credited_agent(text,date) to service_role;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_admin() to service_role;
revoke all on function public.latest_report_upload() from public, anon, authenticated;
grant execute on function public.latest_report_upload() to authenticated;
grant execute on function public.latest_report_upload() to service_role;
revoke all on function public.link_my_agent_profile(text) from public, anon, authenticated;
grant execute on function public.link_my_agent_profile(text) to authenticated;
grant execute on function public.link_my_agent_profile(text) to service_role;
revoke all on function public.set_credited_agent() from public, anon, authenticated;
grant execute on function public.set_credited_agent() to anon;
grant execute on function public.set_credited_agent() to authenticated;
grant execute on function public.set_credited_agent() to service_role;
revoke all on function public.update_case_credited_agents() from public, anon, authenticated;
grant execute on function public.update_case_credited_agents() to anon;
grant execute on function public.update_case_credited_agents() to authenticated;
grant execute on function public.update_case_credited_agents() to service_role;

-- Product brochure storage (private bucket; admins upload, signed-in users read).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('product-assets', 'product-assets', false, 52428800, array['application/pdf', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']) on conflict (id) do nothing;
create policy "product_assets_delete_admin" on storage.objects as permissive for delete to authenticated using (((bucket_id = 'product-assets'::text) AND is_admin()));
create policy "product_assets_insert_admin" on storage.objects as permissive for insert to authenticated with check (((bucket_id = 'product-assets'::text) AND is_admin()));
create policy "product_assets_select_authenticated" on storage.objects as permissive for select to authenticated using ((bucket_id = 'product-assets'::text));
create policy "product_assets_update_admin" on storage.objects as permissive for update to authenticated using (((bucket_id = 'product-assets'::text) AND is_admin())) with check (((bucket_id = 'product-assets'::text) AND is_admin()));

-- After the first admin signs up, give them the admin role (replace the email):
-- insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = 'admin@example.com';
