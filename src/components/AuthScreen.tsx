import { FormEvent, useState } from 'react';
import { LockKeyhole, LogIn, Mail, MapPinned } from 'lucide-react';
import { supabase } from '../lib/supabase';

// Supabase のエラーは英語で返るので、よくあるものは日本語の文にして見せる
function toJapaneseAuthError(error: { message: string; code?: string }) {
  const code = error.code ?? '';
  const message = error.message.toLowerCase();
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return 'メールアドレスかパスワードが違います。';
  }
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'メールアドレスの確認がまだ終わっていません。届いたメールのリンクを開いてから、もう一度ログインしてください。';
  }
  if (code === 'user_already_exists' || code === 'email_exists' || message.includes('already registered')) {
    return 'このメールアドレスはすでに登録されています。「ログインに戻る」からログインしてください。';
  }
  if (code === 'weak_password' || message.includes('password should be')) {
    return 'パスワードは6文字以上にしてください。';
  }
  if (code === 'email_address_invalid' || message.includes('invalid format')) {
    return 'メールアドレスの形を確かめてください。';
  }
  if (code.startsWith('over_') || message.includes('rate limit') || message.includes('security purposes')) {
    return '続けて操作されたため、少し待ってからもう一度お試しください。';
  }
  return `うまくいきませんでした。少し待ってからもう一度お試しください。（${error.message}）`;
}

export function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage('');

    const action =
      mode === 'signIn'
        ? supabase.auth.signInWithPassword({ email, password })
        : supabase.auth.signUp({ email, password });
    const { error } = await action;

    setLoading(false);
    if (error) {
      setMessage(toJapaneseAuthError(error));
      return;
    }
    setMessage(mode === 'signUp' ? '確認メールが有効な場合はメールを確認してください。' : '');
  }

  async function signInWithGoogle() {
    setLoading(true);
    setMessage('');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      setLoading(false);
      setMessage(toJapaneseAuthError(error));
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card auth-card-subtle">
        <div className="auth-subtle-map" aria-hidden="true" />
        <div className="brand-mark auth-brand-mark">
          <MapPinned size={25} />
        </div>
        <p className="eyebrow">{mode === 'signIn' ? 'TRAVEL MEMORY MAP' : 'はじめての方'}</p>
        <h1>{mode === 'signIn' ? 'TabiCanvas' : 'アカウントを作成'}</h1>
        <p className="lead">旅の思い出を、日本地図に描いていこう</p>
        <p className="auth-subcopy">行った場所、撮った写真、忘れたくない瞬間をひとつの地図に。</p>

        <form onSubmit={handleSubmit} className="stack auth-form">
          <label>
            メールアドレス
            <span className="input-with-icon">
              <Mail size={18} />
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
              />
            </span>
          </label>
          <label>
            パスワード
            <span className="input-with-icon">
              <LockKeyhole size={18} />
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
                placeholder={mode === 'signIn' ? 'パスワードを入力' : '6文字以上で決めてください'}
                minLength={6}
                required
              />
            </span>
            {mode === 'signUp' && <small className="auth-hint">パスワードは6文字以上です。</small>}
          </label>
          <button className="primary-button auth-submit" disabled={loading}>
            <LogIn size={18} />
            {loading ? '処理中...' : mode === 'signIn' ? 'ログイン' : 'アカウント作成'}
          </button>
        </form>

        <div className="auth-divider">
          <span>または</span>
        </div>
        <button className="google-button" type="button" onClick={signInWithGoogle} disabled={loading}>
          <span className="google-mark">G</span>
          Googleでログイン
        </button>

        {message && <p className="form-message">{message}</p>}
        <button
          className="text-button auth-switch"
          type="button"
          onClick={() => {
            setMode(mode === 'signIn' ? 'signUp' : 'signIn');
            setMessage('');
          }}
        >
          {mode === 'signIn' ? 'はじめての方はこちら' : 'ログインに戻る'}
        </button>
      </section>
    </main>
  );
}
