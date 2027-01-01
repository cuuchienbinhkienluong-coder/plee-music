import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AudioWaveform, Heart, ListMusic, Quote } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import supabase from '../lib/supabase';
import { signInWithGoogle } from '../lib/googleAuth';
import { inApp } from '../lib/native';
import { Spinner } from '../components/ui';

export default function Login() {
  const { user, loading } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/library" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email address.';
    if (password.length < 6) next.password = 'Passwords need at least 6 characters.';
    setErrors(next);
    setNotice('');
    if (next.email || next.password) return;
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        nav('/library');
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (data.session) nav('/library');
        else {
          setNotice('Almost there. Check your inbox to confirm your email, then sign in.');
          setMode('in');
        }
      }
    } catch (err) {
      const msg = (err as Error).message || 'Something went wrong';
      setErrors({ form: /invalid login/i.test(msg) ? 'That email and password don’t match an account.' : msg });
    } finally {
      setBusy(false);
    }
  };

  const google = () => {
    setErrors({});
    // Google's sign-in opens in the phone's browser and can't hand the session back to the app.
    if (inApp) return setErrors({ form: 'Google sign-in isn’t available inside the Android app yet. Sign in with your email and password here, or use Google on the website.' });
    if (!signInWithGoogle('Plee Music')) setErrors({ form: 'The Google sign-in window was blocked. Allow pop-ups for this site and try again.' });
  };

  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 pt-4 lg:grid-cols-2 lg:pt-14">
      <div className="rise">
        <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-accent">Plee Music · open-source music hub</p>
        <h1 className="mt-3 font-display text-5xl font-extrabold leading-[0.95] tracking-tighter sm:text-7xl">
          Keep the songs.
          <br />
          Keep the mixes.
        </h1>
        <ul className="mt-8 space-y-4 text-[15px] font-semibold text-dim">
          {[
            [Heart, 'Liked songs and listening history that follow you'],
            [ListMusic, 'Playlists with your own photo covers'],
            [AudioWaveform, 'Saved remixes: one song’s vocals over another’s beat'],
            [Quote, 'Your lyric language and transition settings, synced'],
          ].map(([Icon, text], i) => {
            const I = Icon as typeof Heart;
            return (
              <li key={i} className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/[0.08] text-fg">
                  <I className="h-[18px] w-[18px]" />
                </span>
                {text as string}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="rise glass rounded-[32px] p-6 sm:p-8" style={{ ['--i' as string]: 2 }}>
        <div className="mb-6 flex rounded-full bg-white/10 p-1" role="tablist">
          {(['in', 'up'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setErrors({});
              }}
              className={`flex-1 rounded-full py-2.5 text-sm font-extrabold transition ${mode === m ? 'bg-white text-black' : 'text-fg'}`}
            >
              {m === 'in' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        <button onClick={google} className="flex w-full items-center justify-center gap-3 rounded-full bg-white py-3.5 text-[15px] font-extrabold text-black transition hover:bg-white/85">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.2v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8l4.1-3.1Z" />
            <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.2 6.6l4.1 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
          </svg>
          Continue with Google
        </button>

        <div className="my-5 flex items-center gap-3 text-xs font-bold uppercase tracking-widest text-faint">
          <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
        </div>

        <form onSubmit={submit} noValidate className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-extrabold">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? 'email-error' : undefined}
              className={`w-full rounded-2xl bg-white/10 px-4 py-3.5 text-[15px] font-semibold outline-none focus:bg-white/[0.15] ${errors.email ? 'ring-2 ring-amber' : ''}`}
            />
            {errors.email && (
              <p id="email-error" className="mt-1.5 text-sm font-semibold text-amber" role="alert">
                {errors.email}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-extrabold">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'password-error' : undefined}
              className={`w-full rounded-2xl bg-white/10 px-4 py-3.5 text-[15px] font-semibold outline-none focus:bg-white/[0.15] ${errors.password ? 'ring-2 ring-amber' : ''}`}
            />
            {errors.password && (
              <p id="password-error" className="mt-1.5 text-sm font-semibold text-amber" role="alert">
                {errors.password}
              </p>
            )}
          </div>
          {errors.form && (
            <p className="rounded-2xl bg-amber/15 px-4 py-3 text-sm font-semibold text-amber" role="alert">
              {errors.form}
            </p>
          )}
          {notice && (
            <p className="rounded-2xl bg-lime/15 px-4 py-3 text-sm font-semibold text-lime" role="status">
              {notice}
            </p>
          )}
          <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-full bg-accent py-3.5 text-[15px] font-extrabold text-white transition hover:brightness-110 disabled:opacity-60">
            {busy && <Spinner className="h-4 w-4" />}
            {mode === 'in' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
