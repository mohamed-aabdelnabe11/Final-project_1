-- تشغيل مرة واحدة في Supabase SQL Editor لتفعيل الصور الشخصية

-- 1. عمود رابط الصورة
alter table public.profiles add column if not exists avatar_url text;

-- 2. مخزن الصور (عام للقراءة)
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

-- 3. كل مستخدم يرفع ويعدل صورته فقط داخل فولدر باسم الـ id الخاص به
drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects
for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects
for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 4. القراءة: الرفع بـ upsert يحتاج صلاحية SELECT على الملفات (هذا سبب خطأ RLS)
drop policy if exists avatars_select_all on storage.objects;
create policy avatars_select_all on storage.objects
for select to public
using (bucket_id = 'avatars');
