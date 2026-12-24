import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, KeyRound, Loader2, LogOut, RotateCcw, UserX } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types';

type Props = {
  profile: Profile;
  inviteCode?: string;
  inAppNotificationsEnabled?: boolean;
  pushNotificationsEnabled?: boolean;
  onSettingsChanged?: () => Promise<void> | void;
  onChanged: () => Promise<void> | void;
};

type ActionState = 'idle' | 'exporting' | 'withdrawing' | 'restoring' | 'saving-settings' | 'saving-password';

function daysUntil(dateText?: string | null) {
  if (!dateText) return null;
  const due = new Date(dateText).getTime();
  const now = Date.now();
  return Math.max(0, Math.ceil((due - now) / (1000 * 60 * 60 * 24)));
}

export function AccountManagement({
  profile,
  inviteCode,
  inAppNotificationsEnabled = true,
  pushNotificationsEnabled = false,
  onSettingsChanged,
  onChanged,
}: Props) {
  const [action, setAction] = useState<ActionState>('idle');
  const [message, setMessage] = useState('');
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [inAppEnabled, setInAppEnabled] = useState(inAppNotificationsEnabled);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const remainingDays = useMemo(() => daysUntil(profile.deletion_due_at), [profile.deletion_due_at]);

  useEffect(() => {
    setInAppEnabled(inAppNotificationsEnabled);
  }, [inAppNotificationsEnabled]);

  async function callFunction<T>(name: string) {
    const { data, error } = await supabase.functions.invoke<T>(name);
    if (error) throw error;
    return data;
  }

  async function saveInAppNotificationSetting(nextValue: boolean) {
    const previousValue = inAppEnabled;
    setInAppEnabled(nextValue);
    setAction('saving-settings');
    setMessage('');
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error('ログイン情報を確認できませんでした。');
      const { error } = await supabase.from('user_settings').upsert(
        {
          user_id: data.user.id,
          in_app_notifications_enabled: nextValue,
          push_notifications_enabled: pushNotificationsEnabled,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
      if (error) throw error;
      setMessage(nextValue ? 'アプリ内通知をオンにしました。' : 'アプリ内通知をオフにしました。');
      await onSettingsChanged?.();
    } catch (error) {
      setInAppEnabled(previousValue);
      setMessage(error instanceof Error ? error.message : '通知設定の保存に失敗しました。');
    } finally {
      setAction('idle');
    }
  }

  async function updatePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordMessage('');
    if (newPassword.length < 6) {
      setPasswordMessage('パスワードは6文字以上で入力してください。');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage('確認用パスワードが一致しません。');
      return;
    }
    setAction('saving-password');
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage('パスワードを変更しました。');
    } catch (error) {
      setPasswordMessage(error instanceof Error ? error.message : 'パスワードの変更に失敗しました。');
    } finally {
      setAction('idle');
    }
  }

  async function exportData() {
    setAction('exporting');
    setMessage('');
    try {
      const data = await callFunction<Record<string, unknown>>('account-export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `tabicanvas-export-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage('エクスポート用JSONを作成しました。写真はJSON内のdownload_urlから保存できます。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'エクスポートに失敗しました。');
    } finally {
      setAction('idle');
    }
  }

  // 30日後の削除を予約する。データと写真はその場では消さない。
  async function withdrawAccount() {
    setAction('withdrawing');
    setMessage('');
    try {
      await callFunction('account-deactivate');
      setIsConfirmOpen(false);
      setMessage('退会の手続きをしました。30日以内なら取り消せます。');
      await onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '退会の手続きに失敗しました。');
    } finally {
      setAction('idle');
    }
  }

  async function restoreAccount() {
    setAction('restoring');
    setMessage('');
    try {
      await callFunction('account-restore');
      setMessage('退会を取り消しました。');
      await onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '退会の取り消しに失敗しました。');
    } finally {
      setAction('idle');
    }
  }

  const isBusy = action !== 'idle';
  const isStopped = profile.account_status && profile.account_status !== 'active';

  return (
    <section className="account-management">
      <section className="settings-section profile-settings">
        <div className="profile-avatar">{profile.nickname.slice(0, 1)}</div>
        <div>
          <h3>{profile.nickname}</h3>
          {inviteCode && (
            <p>
              招待コード: <strong>{inviteCode}</strong>
            </p>
          )}
        </div>
      </section>

      <section className="settings-section">
        <h3>通知</h3>
        <label className="settings-toggle">
          <span>
            <strong>アプリ内通知</strong>
            <small>思い出・写真・行きたい場所の追加をアプリ内で受け取ります。</small>
          </span>
          <input
            type="checkbox"
            checked={inAppEnabled}
            disabled={isBusy}
            onChange={(event) => saveInAppNotificationSetting(event.target.checked)}
          />
        </label>
        <label className="settings-toggle is-disabled">
          <span>
            <strong>プッシュ通知</strong>
            <small>次の段階で対応予定です。現在はアプリ内通知のみ使えます。</small>
          </span>
          <input type="checkbox" checked={pushNotificationsEnabled} disabled readOnly />
        </label>
      </section>

      <section className="settings-section">
        <h3>パスワードの変更</h3>
        <p className="account-help">ログインできなくなった場合に備えて、定期的に変更しておくと安心です。</p>
        <form className="stack" onSubmit={updatePassword}>
          <label>
            新しいパスワード
            <input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              placeholder="6文字以上"
              minLength={6}
              required
            />
          </label>
          <label>
            新しいパスワード（確認）
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              placeholder="もう一度入力"
              minLength={6}
              required
            />
          </label>
          <button className="secondary-button" disabled={isBusy}>
            {action === 'saving-password' ? <Loader2 className="spin" size={18} /> : <KeyRound size={18} />}
            パスワードを変更する
          </button>
          {passwordMessage && <p className="form-message">{passwordMessage}</p>}
        </form>
      </section>

      <div className="section-title danger-title">
        <AlertTriangle size={18} />
        <h2>アカウント管理</h2>
      </div>
      <p className="account-help">
        退会前に旅の思い出データを保存できます。退会の手続きから30日たつと、データと写真が削除されます。
      </p>

      <button className="secondary-button" onClick={exportData} disabled={isBusy}>
        {action === 'exporting' ? <Loader2 className="spin" size={18} /> : <Download size={18} />}
        データをエクスポート
      </button>

      {isStopped && (
        <div className="account-warning">
          <strong>退会の手続き中です</strong>
          <p>
            削除予定日: {profile.deletion_due_at ? new Date(profile.deletion_due_at).toLocaleDateString('ja-JP') : '未設定'}
          </p>
          {remainingDays !== null && (
            <p>{remainingDays > 0 ? `あと${remainingDays}日以内なら取り消せます。` : '期限を過ぎたため、まもなく削除されます。'}</p>
          )}
          <button className="primary-button" onClick={restoreAccount} disabled={isBusy || remainingDays === 0}>
            {action === 'restoring' ? <Loader2 className="spin" size={18} /> : <RotateCcw size={18} />}
            退会を取り消す
          </button>
          <button className="secondary-button" type="button" onClick={() => supabase.auth.signOut()} disabled={isBusy}>
            <LogOut size={18} />
            ログアウト
          </button>
        </div>
      )}

      {!isStopped && (
        <div className="danger-form danger-delete">
          <div>
            <strong>退会する</strong>
            <p>30日後に、あなたが作成した思い出と写真を削除します。それまでは取り消せます。</p>
          </div>
          <button className="danger-button solid" type="button" disabled={isBusy} onClick={() => setIsConfirmOpen(true)}>
            <UserX size={18} />
            退会する
          </button>
        </div>
      )}

      {message && <p className="form-message">{message}</p>}

      {isConfirmOpen && (
        <div className="confirm-overlay" role="dialog" aria-modal="true">
          <section className="confirm-dialog">
            <div className="section-title danger-title">
              <AlertTriangle size={18} />
              <h2>退会しますか？</h2>
            </div>
            <p>
              30日後に、あなたが作成した思い出、写真、行きたい場所、通知、メンバー情報が削除されます。削除後は元に戻せません。
              30日以内なら、ログインして取り消せます。
            </p>
            <p>
              共有している相手がいる場合、相手のアカウントと相手が作成したデータは残ります。
              相手の写真やコメントが付いた思い出は、相手に引き継ぎます。
            </p>
            <div className="confirm-actions">
              <button className="secondary-button" type="button" disabled={isBusy} onClick={() => setIsConfirmOpen(false)}>
                キャンセル
              </button>
              <button className="danger-button solid" type="button" disabled={isBusy} onClick={withdrawAccount}>
                {action === 'withdrawing' ? <Loader2 className="spin" size={18} /> : null}
                退会する
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
