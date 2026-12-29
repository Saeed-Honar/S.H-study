-- راهنمای مهاجرت اختیاری به Supabase Auth + Row Level Security (RLS)
-- هشدار: این اسکریپت روی دیتابیس تولیدی تا زمانی که فرانت‌اند با Supabase Auth هماهنگ نشود نباید اجرا شود.
-- هدف: جلوگیری از خوانده شدن pwHash / pwSalt و پروفایل کاربران دیگر با anonKey عمومی.

-- ۱) افزودن ستون user_id متصل به auth.users
alter table public.study_profiles
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

-- ۲) فعال‌سازی RLS روی جدول
alter table public.study_profiles enable row level security;

-- ۳) حذف policyهای باز قبلی (در صورت وجود نام‌های مشابه)
drop policy if exists "Allow anon read" on public.study_profiles;
drop policy if exists "Allow anon write" on public.study_profiles;

-- ۴) فقط صاحب حساب به ردیف خودش دسترسی داشته باشد
create policy "Users manage own profile"
  on public.study_profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ۵) پس از اتصال کلاینت به supabase.auth.signInWithPassword / signUp،
-- فیلدهای pwHash و pwSalt را از ستون data پاک کنید و با auth.uid() کلیدبندی کنید.
