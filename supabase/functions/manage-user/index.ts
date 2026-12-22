// The parts of managing people that need Supabase's secret key: making a sign-in, setting someone's password, changing an email.
// Who may do what is decided by the database (may_manage_user and save), asked as the person who is signed in.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { canSend, sendWelcome } from './welcome.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const key = (name: string, legacy: string) => JSON.parse(Deno.env.get(name) || '{}').default || Deno.env.get(legacy)!;
const publishableKey = key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
const secretKey = key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
class Refused extends Error {}
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Refused(message);
};

const appUrl = Deno.env.get('APP_URL') || 'https://ppms-app.vercel.app';
const inviteDays = 3;
const service = () => createClient(url, secretKey, noSession);
const digest = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');

/** Uses up the private link from a welcome email. The visitor is not signed in, so the link is the only proof. */
async function choosePassword(link: string, password: string) {
  const { admin } = service().auth;
  const [id, token] = link.split('.');
  const known = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) && token;
  const { data } = known ? await admin.getUserById(id) : { data: { user: null } };
  const invite = data.user?.app_metadata.invite;
  check(invite && invite.expires > Date.now() && invite.hash === await digest(token), 'This link has expired or was already used. Ask your administrator for a new one.');
  check(password.length >= 8, 'Use at least 8 characters for the password.');
  const { error } = await admin.updateUserById(id, { password, app_metadata: { invite: null } });
  if (error?.code === 'weak_password') throw new Refused('Choose a stronger password.');
  if (error) throw error;
  return data.user!.email;
}

async function handle(request: Request) {
  const { kind, entry } = await request.json();
  if (kind === 'Choose password') return await choosePassword(String(entry.link ?? ''), String(entry.password ?? ''));

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const me = createClient(url, publishableKey, { ...noSession, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: signedIn } = token ? await me.auth.getUser(token) : { data: { user: null } };
  check(signedIn.user, 'Sign in again to continue.');
  const admin = createClient(url, secretKey, noSession).auth.admin;

  const email = String(entry.email ?? '').trim().toLowerCase();
  const password = String(entry.password ?? '');
  const save = async (values: Record<string, unknown>) => {
    const { data, error } = await me.rpc('save', { kind, entry: values });
    if (error) throw ['P0001', '42501'].includes(error.code) ? new Refused(error.message) : error;
    return data as string;
  };
  const mayManage = async (target: string | null) => {
    const { data, error } = await me.rpc('may_manage_user', { target });
    if (error) throw error;
    check(data, 'Your account cannot do this.');
  };
  const changeSignIn = async (id: string, change: { email?: string; email_confirm?: boolean; password?: string }) => {
    // A new email or password also ends any welcome link sent before.
    const { error } = await admin.updateUserById(id, { ...change, app_metadata: { invite: null } });
    if (error?.code === 'email_exists') throw new Refused('Another account already uses this email.');
    if (error?.code === 'weak_password') throw new Refused('Choose a stronger password.');
    if (error) throw error;
  };

  if (kind === 'User' && !entry.row) {
    await mayManage(null);
    check(email, 'Enter an email address.');
    check(!password || password.length >= 8, 'Use at least 8 characters for the password.');
    // Without a password Supabase makes a long random one. The person chooses their own from the welcome email.
    const { data, error } = await admin.createUser({ email, password: password || undefined, email_confirm: true, app_metadata: { ppms: true } });
    if (error?.code === 'email_exists') throw new Refused('Another account already uses this email.');
    if (error?.code === 'weak_password') throw new Refused('Choose a stronger password.');
    if (error) throw error;
    try {
      return await save({ ...entry, password: undefined, newId: data.user.id });
    } catch (problem) {
      // Never leave a sign-in behind that belongs to nobody.
      await admin.deleteUser(data.user.id);
      throw problem;
    }
  }

  if (kind === 'Welcome email') {
    const id = String(entry.row);
    // Only who may add users may send this, and only for an account nobody has used yet.
    await mayManage(null);
    await mayManage(id);
    check(canSend(), 'The welcome email was not sent, because the Gmail secrets are not saved in Supabase.');
    const [{ data: account }, { data: person }] = await Promise.all([
      admin.getUserById(id),
      me.from('profiles').select('full_name, status, organizations!profiles_organization_id_fkey(name)').eq('id', id).single(),
    ]);
    if (!account.user?.email || !person) throw new Error('The account could not be read.');
    check(!account.user.last_sign_in_at, 'This person has already signed in. Use "Set new password" instead.');
    check(person.status === 'active', 'Turn this account on first.');
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    const invite = { hash: await digest(token), expires: Date.now() + inviteDays * 864e5 };
    const { error } = await admin.updateUserById(id, { app_metadata: { invite } });
    if (error) throw error;
    try {
      // After the # so the link never reaches a server log.
      await sendWelcome(account.user.email, person.full_name, (person.organizations as unknown as { name: string }).name, `${appUrl}/#welcome=${id}.${token}`, inviteDays);
    } catch (problem) {
      console.error('welcome email failed:', (problem as { code?: string }).code, (problem as { responseCode?: number }).responseCode);
      throw new Refused((problem as { code?: string }).code === 'EAUTH' ? 'The welcome email was not sent. Gmail refused the address or app password saved in Supabase.' : 'The welcome email was not sent. Try again in a few minutes.');
    }
    return id;
  }

  const own = kind === 'Profile';
  check(own || kind === 'User' || kind === 'Reset password', 'This form is not available.');
  const target: string = own ? signedIn.user!.id : String(entry.row);
  if (!own) await mayManage(target);
  check(!password || password.length >= 8, 'Use at least 8 characters for the password.');
  check(kind !== 'Reset password' || password, 'Enter a password.');

  // An Admin may set a manager's password, and nothing else.
  if (kind === 'Reset password') {
    await changeSignIn(target, { password });
    return await save({ row: target });
  }

  check(email, 'Enter an email address.');
  const id = await save({ ...entry, password: undefined });
  const { data } = await admin.getUserById(target);
  if (data.user && data.user.email !== email) await changeSignIn(target, { email, email_confirm: true });
  if (password && !own) {
    await changeSignIn(target, { password });
    const { error } = await me.rpc('save', { kind: 'Reset password', entry: { row: target } });
    if (error) throw error;
  }
  return id;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  try {
    return Response.json({ id: await handle(request) }, { headers });
  } catch (problem) {
    if (problem instanceof Refused) return Response.json({ error: problem.message }, { headers });
    console.error('manage-user failed:', (problem as Error)?.message || problem);
    return Response.json({ error: 'This could not be saved. Try again.' }, { status: 500, headers });
  }
});
