import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react';
import type { Row } from '@/lib/api/model';
import { createCredential, passwordMatches } from '@/lib/api/passwords';
import { resolveSessionUser } from '@/lib/api/roles';
import { StationArt } from './StationArt';

type Props = {
  workspace: Row;
  theme: string;
  themeSwitch: React.ReactNode;
  onSignIn: (userId: string) => void;
  onPasswordCreated: (userId: string, credential: Row) => void;
};

function PasswordField({ id, label, autoComplete }: { id: string; label: string; autoComplete: string }) {
  const [visible, setVisible] = useState(false);
  return <>
    <label className="field" htmlFor={id}>{label}</label>
    <div className="login-input">
      <LockKeyhole size={19} aria-hidden="true" />
      <input id={id} name={id} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={autoComplete === 'new-password' ? 8 : undefined} required />
      <button type="button" className="login-password-toggle" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={19} /> : <Eye size={19} />}
      </button>
    </div>
  </>;
}

export function LoginScreen({ workspace, theme, themeSwitch, onSignIn, onPasswordCreated }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const superAdmin = workspace.users.find((user: Row) => user.role === 'SuperAdmin');
  const firstRun = !!superAdmin && !superAdmin.credential;

  async function signIn(form: FormData) {
    const email = String(form.get('email')).trim().toLowerCase();
    // Older data can hold two accounts with one email, so the password decides which one it is.
    const matches: Row[] = workspace.users.filter((user: Row) => user.email?.toLowerCase() === email);
    for (const user of matches) {
      if (!(await passwordMatches(String(form.get('password')), user.credential))) continue;
      if (!resolveSessionUser(workspace, user.id)) throw Error('This account or its organization is inactive. Ask your administrator to activate it.');
      return onSignIn(user.id);
    }
    if (matches.length && matches.every((user) => !user.credential)) throw Error('This account has no password yet. Ask your administrator to set one.');
    throw Error('The email or password is not correct.');
  }

  async function createPassword(form: FormData) {
    if (form.get('password') !== form.get('confirm')) throw Error('The two passwords do not match.');
    onPasswordCreated(superAdmin.id, await createCredential(String(form.get('password'))));
    onSignIn(superAdmin.id);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await (firstRun ? createPassword(form) : signIn(form));
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story" aria-label="About PPMS">
        <div className="login-story-logo"><img src="/brand/PPMS-mint.svg" alt="PPMS" width="140" /></div>
        <div className="login-story-copy">
          <h2>Petrol pump management</h2>
          <p>Meter readings, tank stock, cash and credit for every station you run.</p>
        </div>
        <div className="login-art" aria-hidden="true"><StationArt /></div>
      </section>
      <section className="login-form-side">
        <div className="login-theme">{themeSwitch}</div>
        <div className="login-form-wrap">
          <div className="login-form-logo"><img src={theme === 'dark' ? '/brand/PPMS-mint.svg' : '/brand/PPMS-petrol.svg'} alt="PPMS" width="140" /></div>
          <h1>{firstRun ? 'Set the SuperAdmin password' : 'Sign in'}</h1>
          <p className="login-intro">{firstRun ? `This is the password for ${superAdmin.email}, the account that can see and change everything. Keep it safe, because nobody else can reset it.` : 'Use the email and password your administrator gave you.'}</p>
          <form aria-busy={busy} onSubmit={submit} key={firstRun ? 'setup' : 'sign-in'}>
            {firstRun ? <>
              <PasswordField id="password" label="New password (at least 8 characters)" autoComplete="new-password" />
              <PasswordField id="confirm" label="New password again" autoComplete="new-password" />
            </> : <>
              <label className="field" htmlFor="email">Email</label>
              <div className="login-input"><Mail size={19} aria-hidden="true" /><input id="email" name="email" type="email" autoComplete="username" required /></div>
              <PasswordField id="password" label="Password" autoComplete="current-password" />
            </>}
            {error && <p role="alert" className="form-error">{error}</p>}
            <button className="button primary full login-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : firstRun ? 'Save and sign in' : 'Sign in'}</button>
          </form>
          {!firstRun && <p className="login-local-note">Forgot your password? Ask your administrator to set a new one.</p>}
        </div>
      </section>
    </main>
  );
}
