import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
}

// 新しい secret key（sb_secret_…）を使う。SUPABASE_SECRET_KEYS は「名前: 鍵」の JSON。
// 読めないときだけ、廃止予定の SUPABASE_SERVICE_ROLE_KEY を使う。
function getSecretKey(): string | undefined {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const secretKey = keys ? JSON.parse(keys).default : undefined;
  return secretKey ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
}

export function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = getSecretKey();
  if (!url || !secretKey) {
    throw new Error('Missing SUPABASE_URL or Supabase secret key');
  }
  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function getAuthenticatedUser(req: Request) {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace('Bearer ', '');
  if (!token) throw new Error('Missing authorization token');
  const supabase = getAdminClient();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error('Invalid authorization token');
  return { supabase, user: data.user };
}

export async function getUserCoupleIds(supabase: ReturnType<typeof getAdminClient>, userId: string) {
  const { data, error } = await supabase.from('couple_members').select('couple_id').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((row) => row.couple_id as string);
}

export async function notifyOtherMembers(
  supabase: ReturnType<typeof getAdminClient>,
  userId: string,
  title: string,
  message: string,
) {
  const coupleIds = await getUserCoupleIds(supabase, userId);
  if (coupleIds.length === 0) return;
  const { data: members, error } = await supabase
    .from('couple_members')
    .select('couple_id, user_id')
    .in('couple_id', coupleIds)
    .neq('user_id', userId);
  if (error) throw error;
  const notifications = (members ?? []).map((member) => ({
    couple_id: member.couple_id,
    recipient_user_id: member.user_id,
    actor_user_id: userId,
    type: 'account_status',
    title,
    message,
  }));
  if (notifications.length > 0) {
    const { error: notificationError } = await supabase.from('notifications').insert(notifications);
    if (notificationError) throw notificationError;
  }
}

export const DELETION_GRACE_DAYS = 30;

// 退会の予約。データと写真はすぐには消さず、期限後に account-purge が消す。
export async function scheduleDeletion(supabase: ReturnType<typeof getAdminClient>, userId: string) {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('nickname, account_status, deletion_due_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error('プロフィールが見つからないため、退会の手続きができません。');

  // すでに予約済みなら、期限は延ばさない
  if (profile.account_status === 'scheduled_for_deletion' && profile.deletion_due_at) {
    return profile.deletion_due_at as string;
  }

  const now = new Date();
  const due = new Date(now.getTime() + DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000);
  const { error } = await supabase
    .from('profiles')
    .update({
      account_status: 'scheduled_for_deletion',
      deactivated_at: now.toISOString(),
      deletion_scheduled_at: now.toISOString(),
      deletion_due_at: due.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq('user_id', userId);
  if (error) throw error;

  await supabase.from('push_subscriptions').delete().eq('user_id', userId);
  await notifyOtherMembers(
    supabase,
    userId,
    `${profile.nickname ?? 'メンバー'}さんが退会の手続きをしました`,
    `${DELETION_GRACE_DAYS}日後に、本人の思い出と写真が削除されます。それまでは本人が取り消せます。`,
  );

  return due.toISOString();
}
