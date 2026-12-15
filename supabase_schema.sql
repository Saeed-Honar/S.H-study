-- Run this SQL once in your Supabase SQL Editor (https://supabase.com/dashboard)
-- Creates a lightweight table keyed by user_code for cross-device study sync.

create table if not exists public.study_profiles (
  code text primary key,
  display_name text not null default '',
  puzzles integer not null default 0,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.study_profiles enable row level security;

-- Simple code-based read/write policy (matches lightweight no-password User Code model)
drop policy if exists "Allow anon read study_profiles" on public.study_profiles;
create policy "Allow anon read study_profiles"
  on public.study_profiles for select
  to anon
  using (true);

drop policy if exists "Allow anon insert study_profiles" on public.study_profiles;
create policy "Allow anon insert study_profiles"
  on public.study_profiles for insert
  to anon
  with check (true);

drop policy if exists "Allow anon update study_profiles" on public.study_profiles;
create policy "Allow anon update study_profiles"
  on public.study_profiles for update
  to anon
  using (true)
  with check (true);
