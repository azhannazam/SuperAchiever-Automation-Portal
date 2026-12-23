-- Phase 6: the dashboard shows "last Report 316 upload" to every signed-in user.
-- It used to ask the upload backend, which becomes admin-only. This returns just the
-- date and file name of the latest successful Report 316 import, nothing else from
-- upload_history (which stays closed to agents).
create or replace function public.latest_report_upload()
returns table (upload_date timestamptz, file_name text)
language sql
stable
security definer
set search_path = public
as $$
  select h.upload_date, h.file_name
  from public.upload_history h
  where h.type = 'report_316' and h.status = 'success'
  order by h.upload_date desc
  limit 1;
$$;

revoke all on function public.latest_report_upload() from public, anon;
grant execute on function public.latest_report_upload() to authenticated;
