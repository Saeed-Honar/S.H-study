-- راهنمای مهاجرت به Supabase Auth + Row Level Security (RLS)
-- وضعیت: روی جدول تولیدی study_profiles اجرا و با خطای 401 برای anon تأیید شده است.
-- هدف: جلوگیری از خوانده شدن و تغییر پروفایل کاربران با anonKey عمومی.

-- ۱) افزودن ستون user_id متصل به auth.users
alter table public.study_profiles
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

-- ۲) حذف همه سیاست‌های باز قبلی روی study_profiles (با هر نامی)
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'study_profiles'
  loop
    execute format('drop policy if exists %I on public.study_profiles', pol.policyname);
  end loop;
end $$;

-- ۳) فعال‌سازی RLS، بستن دسترسی anon و دادن مجوز فقط به کاربران واردشده
alter table public.study_profiles enable row level security;

revoke all on table public.study_profiles from anon;
grant select, insert, update, delete on table public.study_profiles to authenticated;

-- ۴) فقط صاحب حساب به ردیف خودش دسترسی داشته باشد
create policy "Users manage own profile"
  on public.study_profiles
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ۵) پس از ورود با Supabase Auth، کلاینت به‌صورت خودکار user_id را ست می‌کند
-- و فیلدهای pwHash و pwSalt را از ستون data روی سرور پاک می‌کند.
