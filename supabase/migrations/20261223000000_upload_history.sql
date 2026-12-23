-- Upload history + job status for the Python import backend.
-- Free hosting (Render) wipes local files on every restart, so history lives here.
-- Only the backend (service role) reads/writes it; RLS on with no policies blocks
-- direct access from the browser.

create table if not exists public.upload_history (
  id            text primary key,
  type          text not null check (type in ('report_316', 'master_import')),
  file_name     text not null,
  status        text not null check (status in ('processing', 'success', 'error')),
  progress      integer not null default 0,
  stage         text,
  records       integer not null default 0,
  file_size_mb  numeric(10, 2),
  error         text,
  details       jsonb not null default '{}'::jsonb,
  uploaded_by   uuid references auth.users (id) on delete set null,
  upload_date   timestamptz not null default now(),
  finished_at   timestamptz
);

create index if not exists upload_history_upload_date_idx on public.upload_history (upload_date desc);

alter table public.upload_history enable row level security;
