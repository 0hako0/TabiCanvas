import { corsHeaders, getAuthenticatedUser, jsonResponse, scheduleDeletion } from '../_shared/account.ts';

// 「退会する」ボタンから呼ばれる。30日後の削除を予約する。
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { supabase, user } = await getAuthenticatedUser(req);
    const deletionDueAt = await scheduleDeletion(supabase, user.id);
    return jsonResponse({ ok: true, deletion_due_at: deletionDueAt });
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : 'Withdrawal failed' }, { status: 400 });
  }
});
