import { corsHeaders, getAuthenticatedUser, jsonResponse } from '../_shared/account.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { supabase, user } = await getAuthenticatedUser(req);
    // 期限を過ぎたら、削除が始まるので取り消せない
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('deletion_due_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profile?.deletion_due_at && new Date(profile.deletion_due_at).getTime() <= Date.now()) {
      return jsonResponse({ error: '期限を過ぎたため取り消せません。' }, { status: 400 });
    }

    const { error } = await supabase
      .from('profiles')
      .update({
        account_status: 'active',
        deactivated_at: null,
        deletion_scheduled_at: null,
        deletion_due_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);
    if (error) throw error;

    return jsonResponse({ ok: true });
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : 'Restore failed' }, { status: 400 });
  }
});
