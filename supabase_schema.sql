-- Run this SQL once in your Supabase SQL Editor (https://supabase.com/dashboard)
-- Creates a lightweight table keyed by user_code for cross-device study sync.
-- Security note: For production multi-user hardening beyond the lightweight code model,
-- migrate login to Supabase Auth and scope policies with `auth.uid() = user_id`.

create table if not exists public.study_profiles (
  code text primary key check (char_length(code) between 2 and 64),
  display_name text not null default '' check (char_length(display_name) <= 80),
  puzzles integer not null default 0 check (puzzles >= 0),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 2097152),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_profiles_updated_at on public.study_profiles (updated_at desc);

alter table public.study_profiles enable row level security;

-- Simple code-based read/write policy (matches lightweight User Code model)
drop policy if exists "Allow anon read study_profiles" on public.study_profiles;
create policy "Allow anon read study_profiles"
  on public.study_profiles for select
  to anon
  using (true);

drop policy if exists "Allow anon insert study_profiles" on public.study_profiles;
create policy "Allow anon insert study_profiles"
  on public.study_profiles for insert
  to anon
  with check (char_length(code) between 2 and 64 and octet_length(data::text) <= 2097152);

drop policy if exists "Allow anon update study_profiles" on public.study_profiles;
create policy "Allow anon update study_profiles"
  on public.study_profiles for update
  to anon
  using (true)
  with check (char_length(code) between 2 and 64 and octet_length(data::text) <= 2097152);
