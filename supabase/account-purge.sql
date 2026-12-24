-- 退会から30日が過ぎたアカウントを完全に削除するための関数と定期実行。
-- schema.sql を実行したあとに、SQL Editor で実行する。何度実行しても同じ結果になる。
-- 事前に account-purge 関数を verify_jwt=false でデプロイしておく。

-- サムネイル作り直し前の記録（本番にはすでにある。ない環境では空の表を作る）。
create table if not exists public.thumbnail_backup (
  photo_id uuid primary key references public.photos(id) on delete cascade,
  old_thumbnail_storage_path text,
  old_thumbnail_url text,
  new_thumbnail_path text not null,
  old_size_bytes bigint,
  new_size_bytes bigint,
  created_at timestamptz not null default now()
);
alter table public.thumbnail_backup enable row level security;

-- 消す写真ファイルの一覧。ほかの人に残る写真が使っているファイルは含めない。
create or replace function public.account_purge_files(target uuid)
returns text[]
language sql
security definer
set search_path = ''
stable
as $$
  with solo as (
    -- この人のほかにメンバーがいないアルバム
    select c.id
    from public.couples c
    where (c.created_by = target
           or exists (select 1 from public.couple_members m where m.couple_id = c.id and m.user_id = target))
      and not exists (select 1 from public.couple_members m where m.couple_id = c.id and m.user_id <> target)
  ),
  doomed as (
    select p.* from public.photos p
    where p.created_by = target or p.couple_id in (select id from solo)
  ),
  kept as (
    select p.* from public.photos p
    where p.id not in (select id from doomed)
  ),
  candidates as (
    select unnest(array[d.storage_path, d.original_storage_path, d.thumbnail_storage_path, d.original_url, d.thumbnail_url]) as path
    from doomed d
    union
    select unnest(array[b.old_thumbnail_storage_path, b.new_thumbnail_path])
    from public.thumbnail_backup b
    where b.photo_id in (select id from doomed)
    union
    -- この人がアップロードしたファイル（思い出ごと消して記録がなくなったものも含む）
    select o.name from storage.objects o
    where o.bucket_id = 'travel-photos' and o.owner_id = target::text
    union
    select o.name from storage.objects o
    where o.bucket_id = 'travel-photos' and split_part(o.name, '/', 1) in (select id::text from solo)
  ),
  in_use as (
    select unnest(array[k.storage_path, k.original_storage_path, k.thumbnail_storage_path, k.original_url, k.thumbnail_url]) as path
    from kept k
    union
    select unnest(array[b.old_thumbnail_storage_path, b.new_thumbnail_path])
    from public.thumbnail_backup b
    where b.photo_id in (select id from kept)
  )
  select coalesce(array_agg(o.name order by o.name), '{}'::text[])
  from storage.objects o
  where o.bucket_id = 'travel-photos'
    and o.name in (select path from candidates where path is not null)
    and o.name not in (select path from in_use where path is not null);
$$;

-- データの削除。全部まとめて成功するか、何も変わらないかのどちらかになる。
create or replace function public.account_purge_rows(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  album record;
  heir uuid;
begin
  if not exists (
    select 1 from public.profiles
    where user_id = target
      and account_status = 'scheduled_for_deletion'
      and deletion_due_at <= now()
    for update
  ) then
    raise exception 'account is not due for deletion';
  end if;

  -- 1人だけのアルバムは、アルバムごと消す
  delete from public.couples c
  where (c.created_by = target
         or exists (select 1 from public.couple_members m where m.couple_id = c.id and m.user_id = target))
    and not exists (select 1 from public.couple_members m where m.couple_id = c.id and m.user_id <> target);

  delete from public.photos where created_by = target;
  delete from public.visit_comments where user_id = target;
  delete from public.wishlist where created_by = target;
  delete from public.notifications where recipient_user_id = target;

  -- ほかのメンバーがいるアルバムは、アルバムと相手の写真・コメントを残す
  for album in
    select c.id
    from public.couples c
    where c.created_by = target
       or exists (select 1 from public.couple_members m where m.couple_id = c.id and m.user_id = target)
       or exists (select 1 from public.prefecture_visits v where v.couple_id = c.id and v.created_by = target)
  loop
    select m.user_id into heir
    from public.couple_members m
    left join public.profiles p on p.user_id = m.user_id
    where m.couple_id = album.id and m.user_id <> target
    order by (coalesce(p.account_status, 'active') = 'active') desc, m.created_at
    limit 1;

    -- 作成者のままだと、ログイン情報を消すときにアルバムごと消えるので引き継ぐ
    update public.couples set created_by = heir
    where id = album.id and created_by = target and heir is not null;
    update public.couple_members set role = 'owner'
    where couple_id = album.id and user_id = heir
      and exists (select 1 from public.couple_members m where m.couple_id = album.id and m.user_id = target and m.role = 'owner');

    -- 相手の写真やコメントが付いた思い出は、相手に引き継ぐ
    update public.prefecture_visits v set created_by = heir
    where v.couple_id = album.id and v.created_by = target
      and (exists (select 1 from public.photos p where p.visit_id = v.id)
           or exists (select 1 from public.visit_comments c where c.visit_id = v.id));
    delete from public.prefecture_visits v
    where v.couple_id = album.id and v.created_by = target
      and not exists (select 1 from public.photos p where p.visit_id = v.id)
      and not exists (select 1 from public.visit_comments c where c.visit_id = v.id);
  end loop;
end;
$$;

revoke all on function public.account_purge_files(uuid) from public, anon, authenticated;
revoke all on function public.account_purge_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_purge_files(uuid) to service_role;
grant execute on function public.account_purge_rows(uuid) to service_role;

-- ここから定期実行 (schedule)

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- 定期実行だけが知っている合言葉。データベース内で作って Vault に保存する（人が扱う必要はない）。
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'account_purge_token')
where not exists (select 1 from vault.secrets where name = 'account_purge_token');

create or replace function public.account_purge_check_token(token text)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'account_purge_token' and decrypted_secret = token
  );
$$;

revoke all on function public.account_purge_check_token(text) from public, anon, authenticated;
grant execute on function public.account_purge_check_token(text) to service_role;

-- 毎日 03:00（日本時間）。URL は各自のプロジェクトのものにする。
select cron.schedule(
  'account-purge-daily',
  '0 18 * * *',
  $job$
  select net.http_post(
    url := 'https://jdjkailotljltfrdnies.supabase.co/functions/v1/account-purge',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-purge-token', (select decrypted_secret from vault.decrypted_secrets where name = 'account_purge_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);
