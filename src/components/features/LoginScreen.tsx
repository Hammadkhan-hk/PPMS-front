import { useState } from 'react';
import { ChartNoAxesCombined, Check, Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react';
import { StationArt } from './StationArt';
import { t } from '@/lib/i18n';

type Props = {
  theme: string;
  themeSwitch: React.ReactNode;
  languageSwitch: React.ReactNode;
  /** Throws when the email or password is wrong, or the account is switched off. */
  onSignIn: (email: string, password: string) => Promise<void>;
  /** Set when the page was opened from a welcome email. Throws when the link no longer works. */
  onChoosePassword?: (password: string) => Promise<void>;
  onCancel: () => void;
};

function PasswordField({ id, label, autoComplete, minLength }: { id: string; label: string; autoComplete: string; minLength?: number }) {
  const [visible, setVisible] = useState(false);
  return <>
    <label className="field" htmlFor={id}>{t(label)}</label>
    <div className="login-input">
      <LockKeyhole size={19} aria-hidden="true" />
      <input id={id} name={id} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={minLength} required />
      <button type="button" className="login-password-toggle" aria-label={visible ? t('Hide password') : t('Show password')} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={19} /> : <Eye size={19} />}
      </button>
    </div>
  </>;
}

export function LoginScreen({ theme, themeSwitch, languageSwitch, onSignIn, onChoosePassword, onCancel }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const password = String(form.get('password'));
      if (!onChoosePassword) await onSignIn(String(form.get('email')).trim(), password);
      else if (password === form.get('confirm')) await onChoosePassword(password);
      else throw Error(t('The two passwords do not match.'));
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story" aria-label={t('About PPMS')}>
        <div className="login-story-logo"><img src="/brand/PPMS-mint.svg" alt="PPMS" width="140" /></div>
        <div className="login-story-copy">
          <h2>{t('Petrol pump management')}</h2>
          <p>{t('Meter readings, tank stock, cash and credit for every station you run.')}</p>
        </div>
        <div className="login-art" dir="ltr" aria-hidden="true">
          <StationArt />
          <div className="login-float login-float-sales">
            <span className="login-mini-icon"><ChartNoAxesCombined size={20} /></span>
            <div>
              <small>{t('Business overview')}</small>
              <strong>{t('Clarity in every shift.')}</strong>
            </div>
            <svg viewBox="0 0 70 30" width="70" height="30">
              <path d="M2 26 16 18 27 21 40 10 50 14 68 2" fill="none" stroke="#a6f2cb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="login-float login-float-check">
            <span className="login-mini-icon"><Check size={18} /></span>
            <div>
              <strong>{t('Everything connected')}</strong>
              <small>{t('People. Pumps. Performance.')}</small>
            </div>
          </div>
        </div>
      </section>
      <section className="login-form-side">
        <div className="login-theme">{languageSwitch}{themeSwitch}</div>
        <div className="login-form-wrap">
          <div className="login-form-logo"><img src={theme === 'dark' ? '/brand/PPMS-mint.svg' : '/brand/PPMS-petrol.svg'} alt="PPMS" width="140" /></div>
          <h1>{onChoosePassword ? t('Choose your password') : t('Sign in')}</h1>
          <p className="login-intro">{onChoosePassword ? t('Welcome to PPMS. You will use this password with your email each time you sign in.') : t('Use your email and password.')}</p>
          <form aria-busy={busy} onSubmit={submit}>
            {onChoosePassword ? <>
              <PasswordField key="new" id="password" label="New password (at least 8 characters)" autoComplete="new-password" minLength={8} />
              <PasswordField id="confirm" label="New password again" autoComplete="new-password" minLength={8} />
            </> : <>
              <label className="field" htmlFor="email">{t('Email')}</label>
              <div className="login-input"><Mail size={19} aria-hidden="true" /><input id="email" name="email" type="email" autoComplete="username" required /></div>
              <PasswordField id="password" label="Password" autoComplete="current-password" />
            </>}
            {error && <p role="alert" className="form-error">{t(error)}</p>}
            <button className="button primary full login-submit" type="submit" disabled={busy}>{busy ? t('Please wait…') : onChoosePassword ? t('Save and sign in') : t('Sign in')}</button>
          </form>
          {onChoosePassword
            ? <p className="login-local-note">{t('Already have a password?')}{' '}<button type="button" className="text-button" onClick={onCancel}>{t('Sign in')}</button></p>
            : <p className="login-local-note">{t('Forgot your password? Ask your administrator to set a new one.')}</p>}
        </div>
        <p className="login-footer"><strong>{t('Every litre counted. Every rupee clear.')}</strong><br />{t('Copyright © {0} PPMS. All rights reserved.', new Date().getFullYear())}</p>
      </section>
    </main>
  );
}
