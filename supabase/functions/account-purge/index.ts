import { getAdminClient, jsonResponse } from '../_shared/account.ts';

// 退会から30日が過ぎたアカウントを、写真ファイルまで削除する。
// 毎日1回、データベースの定期実行（pg_cron）からだけ呼ぶ。合言葉が合わない呼び出しは拒否する。
// デプロイは verify_jwt=false（ログインしたユーザーがいないため、合言葉で確認する）。
const BUCKET = 'travel-photos';
const MAX_ACCOUNTS_PER_RUN = 20;

type Admin = ReturnType<typeof getAdminClient>;

async function listFiles(supabase: Admin, userId: string) {
  const { data, error } = await supabase.rpc('account_purge_files', { target: userId });
  if (error) throw error;
  return (data ?? []) as string[];
}

async function purgeAccount(supabase: Admin, userId: string) {
  // 直前にもう一度確認する（取り消されていたら何もしない）
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('account_status, deletion_due_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (
    !profile ||
    profile.account_status !== 'scheduled_for_deletion' ||
    !profile.deletion_due_at ||
    new Date(profile.deletion_due_at).getTime() > Date.now()
  ) {
    return 'skipped';
  }

  // 1. 写真ファイル（元画像・サムネイル・作り直し前のサムネイル）。
  //    消せなかったら、記録を残したまま中断して次の日にやり直す。
  const files = await listFiles(supabase, userId);
  for (let index = 0; index < files.length; index += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(files.slice(index, index + 100));
    if (error) throw error;
  }
  const left = await listFiles(supabase, userId);
  if (left.length > 0) throw new Error(`${left.length} files still remain`);

  // 2. データ
  const { error: rowsError } = await supabase.rpc('account_purge_rows', { target: userId });
  if (rowsError) throw rowsError;

  // 3. ログイン情報（プロフィールやメンバー情報も一緒に消える）
  const { error: deleteError } = await supabase.auth.admin.deleteUser(userId);
  if (deleteError) throw deleteError;
  return 'purged';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, { status: 405 });

  try {
    const supabase = getAdminClient();
    const { data: allowed, error: tokenError } = await supabase.rpc('account_purge_check_token', {
      token: req.headers.get('x-purge-token') ?? '',
    });
    if (tokenError) throw tokenError;
    if (allowed !== true) return jsonResponse({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const { data: due, error: dueError } = await supabase
      .from('profiles')
      .select('user_id')
      .eq('account_status', 'scheduled_for_deletion')
      .lte('deletion_due_at', new Date().toISOString())
      .order('deletion_due_at')
      .limit(MAX_ACCOUNTS_PER_RUN);
    if (dueError) throw dueError;

    // { "dry_run": true } は件数を数えるだけで、何も消さない
    if (body?.dry_run === true) {
      let files = 0;
      for (const row of due ?? []) files += (await listFiles(supabase, row.user_id)).length;
      return jsonResponse({ ok: true, dry_run: true, due_accounts: (due ?? []).length, files });
    }

    const result = { purged: 0, skipped: 0, failed: 0 };
    for (const row of due ?? []) {
      try {
        result[await purgeAccount(supabase, row.user_id)] += 1;
      } catch (error) {
        result.failed += 1;
        console.error('account-purge failed', row.user_id, error);
      }
    }
    return jsonResponse({ ok: result.failed === 0, ...result }, { status: result.failed === 0 ? 200 : 500 });
  } catch (error) {
    console.error('account-purge', error);
    return jsonResponse({ error: 'Purge failed' }, { status: 500 });
  }
});
