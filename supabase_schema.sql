-- Run this SQL once in your Supabase SQL Editor (https://supabase.com/dashboard)
-- Matches the live production schema secured with Supabase Auth + Row Level Security (RLS).
-- See also: docs/supabase-auth-rls-migration.sql

create table if not exists public.study_profiles (
  code text primary key check (char_length(code) between 2 and 64),
  user_id uuid references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  puzzles integer not null default 0 check (puzzles >= 0),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 2097152),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_profiles_updated_at on public.study_profiles (updated_at desc);

alter table public.study_profiles enable row level security;

revoke all on table public.study_profiles from anon;
grant select, insert, update, delete on table public.study_profiles to authenticated;

drop policy if exists "Users manage own profile" on public.study_profiles;
create policy "Users manage own profile"
  on public.study_profiles
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
