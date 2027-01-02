-- Run this SQL in your Supabase SQL Editor (https://supabase.com/dashboard)
-- Production schema secured with Supabase Auth + Row Level Security (RLS)
-- + single-row-per-user cap (prevents DB exhaustion DoS & username squatting).

create table if not exists public.study_profiles (
  code text primary key check (char_length(code) between 2 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  puzzles integer not null default 0 check (puzzles >= 0),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 2097152),
  updated_at timestamptz not null default now()
);

-- Upgrade path if table already existed with nullable user_id:
-- delete from public.study_profiles where user_id is null;
-- alter table public.study_profiles alter column user_id set not null;

-- Critical anti-DoS lock: strictly 1 profile row per auth.users account
create unique index if not exists idx_study_profiles_user_id_unique on public.study_profiles (user_id);
create index if not exists idx_study_profiles_updated_at on public.study_profiles (updated_at desc);

-- Prevent a user from mutating their profile code or reassigning user_id on UPDATE
create or replace function public.lock_study_profile_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Cannot change study_profiles.user_id';
  end if;
  if new.code is distinct from old.code then
    raise exception 'Cannot change study_profiles.code';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_lock_study_profile_identity on public.study_profiles;
create trigger trg_lock_study_profile_identity
  before update on public.study_profiles
  for each row
  execute function public.lock_study_profile_identity();

alter table public.study_profiles enable row level security;

revoke all on table public.study_profiles from anon;
revoke all on table public.study_profiles from public;
grant select, insert, update, delete on table public.study_profiles to authenticated;

drop policy if exists "Users manage own profile" on public.study_profiles;
drop policy if exists "study_profiles_select_own" on public.study_profiles;
drop policy if exists "study_profiles_insert_own" on public.study_profiles;
drop policy if exists "study_profiles_update_own" on public.study_profiles;
drop policy if exists "study_profiles_delete_own" on public.study_profiles;

create policy "study_profiles_select_own"
  on public.study_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "study_profiles_insert_own"
  on public.study_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "study_profiles_update_own"
  on public.study_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "study_profiles_delete_own"
  on public.study_profiles for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- Future Subscription Blueprint (uncomment when activating paid plans)
-- NEVER store plan/subscription status inside study_profiles.data (user-writable!).
-- Only server-side webhooks (service_role) may INSERT/UPDATE/DELETE subscriptions.
-- ============================================================================
-- create table if not exists public.subscriptions (
--   user_id uuid primary key references auth.users(id) on delete cascade,
--   plan text not null check (plan in ('free', 'pro', 'institution')),
--   status text not null check (status in ('active', 'past_due', 'canceled', 'expired')),
--   expires_at timestamptz not null,
--   provider_ref text unique,
--   updated_at timestamptz not null default now()
-- );
-- alter table public.subscriptions enable row level security;
-- revoke all on table public.subscriptions from anon, public, authenticated;
-- grant select on table public.subscriptions to authenticated;
-- create policy "subscriptions_read_own"
--   on public.subscriptions for select to authenticated
--   using ((select auth.uid()) = user_id);
