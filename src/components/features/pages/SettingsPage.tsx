import { useState } from 'react';
import { Check } from 'lucide-react';
import { appVersion, privacyContact } from '@/config/app';
import type { Appearance } from '@/hooks/usePPMSViewModel';
import { languages, ltr, t, type Language } from '@/lib/i18n';
import { roleName } from '@/lib/api/permissions';
import { initials } from '@/lib/utils';
import { PageHeading } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import type { PageProps } from './shared';

/** Each language is written in its own letters, so people find theirs whatever the app is showing now. */
export function LanguageChoice({ value, onChange, compact }: { value: Language; onChange: (language: Language) => void; compact?: boolean }) {
  return (
    <fieldset className={compact ? 'language-choice compact' : 'language-choice'}>
      <legend className="sr-only">{t('Language')}</legend>
      {languages.map(({ id, name, english }) => (
        <label key={id} className={value === id ? 'chosen' : ''}>
          <input type="radio" name={compact ? 'language-short' : 'language'} value={id} checked={value === id} onChange={() => onChange(id)} />
          <span lang={id} dir="auto">{name}</span>
          {!compact && <small>{t(english)}</small>}
          {!compact && value === id && <Check size={17} aria-hidden="true" />}
        </label>
      ))}
    </fieldset>
  );
}

const looks: [Appearance, string][] = [['light', 'Light'], ['dark', 'Dark'], ['device', 'Same as device']];
function AppearanceChoice({ value, onChange }: { value: Appearance; onChange: (appearance: Appearance) => void }) {
  return (
    <fieldset className="appearance-choice">
      <legend className="sr-only">{t('Appearance')}</legend>
      {looks.map(([id, name]) => (
        <label key={id} className={value === id ? 'chosen' : ''}>
          <input type="radio" name="appearance" value={id} checked={value === id} onChange={() => onChange(id)} />
          <span className={'look look-' + id} aria-hidden="true" />
          <span>{t(name)}{value === id && <Check size={17} aria-hidden="true" />}</span>
        </label>
      ))}
    </fieldset>
  );
}

type Props = { page: PageProps; language: Language; setLanguage: (language: Language) => void; appearance: Appearance; setAppearance: (appearance: Appearance) => void };

/** Everything a person can set for themselves. Every role has it. */
export function SettingsPage({ page, language, setLanguage, appearance, setAppearance }: Props) {
  const { account } = page;
  const [reading, setReading] = useState<'privacy' | 'terms' | 'about' | null>(null);
  const close = () => setReading(null);
  return <>
    <PageHeading title="Settings" />
    <section className="panel settings">
      <div className="setting setting-person">
        <span className="avatar large">{initials(account.name)}</span>
        <div>
          <h2>{account.name}</h2>
          <p>{t(roleName(account.role))}</p>
          <p>{ltr(account.email)}</p>
          <p>{account.phone ? ltr(account.phone) : t('No phone number added')}</p>
        </div>
        <button className="button" onClick={() => page.open('Profile', account)}>{t('Edit profile')}</button>
      </div>
      <div className="setting">
        <div><h2>{t('Password')}</h2><p>{t('You need your current password to change it.')}</p></div>
        <button className="button" onClick={() => page.open('Password')}>{t('Change password')}</button>
      </div>
      <div className="setting setting-wide">
        <div><h2>{t('Language')}</h2><p>{t('Names, notes and numbers stay as they were typed. PDF reports and exports stay in English.')}</p></div>
        <LanguageChoice value={language} onChange={setLanguage} />
      </div>
      <div className="setting setting-wide">
        <div><h2>{t('Appearance')}</h2><p>{t('Language and appearance are remembered on this device only.')}</p></div>
        <AppearanceChoice value={appearance} onChange={setAppearance} />
      </div>
      <div className="setting">
        <div><h2>{t('Privacy policy')}</h2><p>{t('What PPMS stores and who can see it.')}</p></div>
        <button className="button" onClick={() => setReading('privacy')}>{t('Read the policy')}</button>
      </div>
      <div className="setting">
        <div><h2>{t('Terms and conditions')}</h2><p>{t('The rules for using PPMS.')}</p></div>
        <button className="button" onClick={() => setReading('terms')}>{t('Read the terms')}</button>
      </div>
      <div className="setting">
        <div><h2>{t('About PPMS')}</h2><p>{t('Version {0}', appVersion)}</p></div>
        <button className="button" onClick={() => setReading('about')}>{t('What PPMS does')}</button>
      </div>
    </section>
    {reading === 'privacy' && <Drawer title="Privacy policy" closeOnOutsideClick onClose={close}><PrivacyPolicy /></Drawer>}
    {reading === 'terms' && <Drawer title="Terms and conditions" closeOnOutsideClick onClose={close}><Terms /></Drawer>}
    {reading === 'about' && <Drawer title="About PPMS" closeOnOutsideClick onClose={close}><About /></Drawer>}
  </>;
}

/** Says only what the app really does. Change it together with what is stored, who can see it, or the services used. */
function PrivacyPolicy() {
  return (
    <div className="drawer-body reading">
      <p>{t('PPMS keeps the records of your stations. This page says what is stored, who can see it and how it is protected.')}</p>
      <h3>{t('What is stored')}</h3>
      <ul>
        <li>{t('Your account: name, email, phone number, role and site.')}</li>
        <li>{t('Station records: shifts, meter readings, dips, sales, deliveries, expenses, accounts and rent.')}</li>
        <li>{t('Customers, their drivers, tenants and suppliers: names, phone numbers, vehicles and amounts owed, as your team enters them.')}</li>
        <li>{t('A history of changes: who added or changed a record, and when.')}</li>
      </ul>
      <h3>{t('Who can see it')}</h3>
      <ul>
        <li>{t('A Site Manager sees the records of their own site.')}</li>
        <li>{t('An Admin sees the records of their own organization.')}</li>
        <li>{t('The Super Admin sees all organizations and manages the accounts.')}</li>
      </ul>
      <h3>{t('How it is protected')}</h3>
      <p>{t('You need an account to see any record, and the database checks your role each time. Your password is stored in a scrambled form that nobody can read, not even the Super Admin.')}</p>
      <h3>{t('Services PPMS uses')}</h3>
      <p>{t('Supabase keeps the database and sign-ins, Vercel runs the website, and Gmail sends the welcome email. PPMS has no adverts and no tracking tools.')}</p>
      <h3>{t('On this device')}</h3>
      <p>{t('Your browser keeps you signed in and remembers your language and light or dark mode. Logging out ends the sign-in on this device.')}</p>
      <h3>{t('How long it is kept')}</h3>
      <p>{t('Records stay so that balances and reports remain correct. A deleted shift no longer counts, but the Super Admin can still see it. When an account is turned off, its past work stays in the records.')}</p>
      <h3>{t('Questions and corrections')}</h3>
      <p>{privacyContact ? t('To see, correct or remove your details, contact {0}.', privacyContact) : t('To see, correct or remove your details, ask your administrator.')}</p>
    </div>
  );
}

/** The rules in plain words. Payment, liability and the law that applies are left for the owner to decide. */
function Terms() {
  return (
    <div className="drawer-body reading">
      <p>{t('These are the rules for everyone who uses PPMS. By using it you agree to them.')}</p>
      <h3>{t('Your account')}</h3>
      <ul>
        <li>{t('Only a person with an account from the administrator may use PPMS.')}</li>
        <li>{t('Keep your password to yourself and do not share your account. What is done with your account is recorded under your name.')}</li>
        <li>{t('If you think someone else knows your password, change it at once and tell your administrator.')}</li>
      </ul>
      <h3>{t('What you enter')}</h3>
      <ul>
        <li>{t('Enter true and complete figures, on the right day and for the right site.')}</li>
        <li>{t('Enter a customer\'s or tenant\'s details only when the business needs them.')}</li>
        <li>{t('The records belong to the organization that entered them.')}</li>
      </ul>
      <h3>{t('What is not allowed')}</h3>
      <ul>
        <li>{t('Trying to see or change records of a site or organization that is not yours.')}</li>
        <li>{t('Trying to break, copy or get around the security of PPMS.')}</li>
        <li>{t('Using PPMS for anything against the law.')}</li>
      </ul>
      <h3>{t('Figures and reports')}</h3>
      <p>{t('PPMS works out sales, stock, balances and reports from what people enter. Check them against your meters, dips, cash and bank before you rely on them. A wrong entry gives a wrong report.')}</p>
      <h3>{t('When PPMS is not available')}</h3>
      <p>{t('PPMS needs the internet and can stop for a while for repairs or a fault. Keep a written note of your readings during that time and enter them later.')}</p>
      <h3>{t('Turning off an account')}</h3>
      <p>{t('The Super Admin can turn off any account, and an Admin can turn off a manager\'s account in their own organization. Past work stays in the records.')}</p>
      <h3>{t('Changes to these terms')}</h3>
      <p>{t('These terms can change when PPMS changes. The latest version is always on this page.')}</p>
      <h3>{t('Questions')}</h3>
      <p>{privacyContact ? t('For questions about these terms, contact {0}.', privacyContact) : t('For questions about these terms, ask your administrator.')}</p>
    </div>
  );
}

function About() {
  return (
    <div className="drawer-body reading">
      <p>{t('PPMS is a petrol pump management system. It keeps the daily work of fuel stations in one place.')}</p>
      <ul>
        <li>{t('Shifts, meter readings and tank dips')}</li>
        <li>{t('Cash, card and credit sales, and customers who pay later')}</li>
        <li>{t('Fuel and lubricant deliveries, stock, and gain or loss')}</li>
        <li>{t('Expenses, accounts, rent and daily reports')}</li>
      </ul>
      <p className="helper">{t('Version {0}', appVersion)}</p>
    </div>
  );
}
