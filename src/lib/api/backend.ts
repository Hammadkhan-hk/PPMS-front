import { createClient } from '../../../utils/supabase/client';
import { t } from '../i18n';
import type { Row } from './model';
import { splitDeleted } from './operations';

/** A problem the person can fix. Its message is shown as it is. */
export class FormError extends Error {}
const tryAgain = 'PPMS could not be reached, so this was not confirmed. Check your internet connection and try again.';

let client: ReturnType<typeof createClient> | undefined;
export const supabase = () => (client ??= createClient());

/** Errors raised by the rules in supabase/migrations carry a message written for the person. */
function explain(error: { code?: string; message: string }) {
  if (['P0001', '42501'].includes(error.code || '') && !error.message.startsWith('permission denied')) return new FormError(t(error.message));
  console.error(error);
  return new FormError(error.code ? 'This could not be saved. Try again.' : tryAgain);
}

/** Everything this person may see in one organization. Null when their account or organization is switched off. */
export async function loadWorkspace(organizationId?: string): Promise<Row | null> {
  const { data, error } = await supabase().rpc('workspace', organizationId ? { organization: organizationId } : {});
  if (error) throw error;
  return data && splitDeleted(data);
}

/** Forms that also change someone's sign-in. They go through supabase/functions/manage-user. */
const signInForms = ['User', 'Reset password', 'Profile', 'Welcome email', 'Choose password'];

/** Saves one form. The database checks the rules and who is asking. Returns the record's id. */
export async function saveEntry(kind: string, entry: Row): Promise<string> {
  if (!signInForms.includes(kind)) {
    const { data, error } = await supabase().rpc('save', { kind, entry });
    if (error) throw explain(error);
    return data;
  }
  const { data, error } = await supabase().functions.invoke('manage-user', { body: { kind, entry } });
  if (error) throw explain({ message: error.message, code: error.context instanceof Response ? 'server' : undefined });
  if (data.error) throw new FormError(t(data.error));
  return data.id;
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  if (!error) return;
  if (error.code === 'invalid_credentials') throw new FormError('The email or password is not correct.');
  if (error.status === 429) throw new FormError('Too many tries. Wait a minute, then try again.');
  console.error(error);
  throw new FormError('PPMS could not be reached. Check your internet connection and try again.');
}

/** Uses the private link from a welcome email. Returns the email to sign in with. */
export const choosePassword = (link: string, password: string) => saveEntry('Choose password', { link, password });

export async function changePassword(email: string, current: string, password: string) {
  if (password.length < 8) throw new FormError('Use at least 8 characters for the password.');
  const { error: wrong } = await supabase().auth.signInWithPassword({ email, password: current });
  if (wrong) throw new FormError(wrong.code === 'invalid_credentials' ? 'Your current password is not correct.' : tryAgain);
  const { error } = await supabase().auth.updateUser({ password });
  if (error?.code === 'same_password') throw new FormError('The new password is the same as the old one.');
  if (error?.code === 'weak_password') throw new FormError('Choose a stronger password.');
  if (error) throw explain({ message: error.message });
  await saveEntry('Password', {});
}

const recordNames: Record<string, string> = {
  organizations: 'organization', sites: 'site', profiles: 'user', products: 'product', product_prices: 'price', tanks: 'tank', nozzles: 'nozzle', shifts: 'shift',
  shift_tank_dips: 'tank dip', meter_readings: 'meter reading', shift_sales_splits: 'sales breakdown', customers: 'customer', customer_vehicles: 'vehicle',
  fuel_credit_sales: 'credit fuel sale', suppliers: 'supplier', fuel_deliveries: 'fuel delivery', accounts: 'account', transactions: 'transaction', supplier_bills: 'fuel purchase',
  lubricant_deliveries: 'lubricant delivery', lubricant_sales: 'lubricant sale', lubricant_adjustments: 'lubricant stock', facilities: 'facility', rent_bills: 'rent bill', rent_payments: 'rent payment', shift_delete_requests: 'request to delete a shift', fuel_orders: 'fuel order',
};
/** Reasons PPMS writes itself. A reason typed by a person stays as typed. */
export const reasonText = (reason?: string) => (['First price', 'Stock corrected', 'Opening stock'].includes(reason!) ? t(reason!) : reason);
const statusWords: Record<string, string> = { void: 'Voided', inactive: 'Turned off', active: 'Turned on', closed: 'Closed', open: 'Reopened', deleted: 'Deleted', approved: 'Approved', declined: 'Declined' };

/** One line of the change history, in the chosen language. */
export function describeChange(entry: Row) {
  if (entry.reason === 'Password changed') return t('Changed the password of {0}', entry.full_name);
  const verb = entry.action === 'insert' ? 'Added' : entry.action === 'delete' ? 'Deleted' : entry.status !== entry.old_status ? statusWords[entry.status] : 'Edited';
  const name = entry.name || entry.full_name || entry.registration || entry.reference || entry.date;
  return [t(verb + ' {0}', t(recordNames[entry.table_name] || entry.table_name)), name, entry.price && 'Rs ' + Number(entry.price), reasonText(entry.reason)].filter(Boolean).join(' · ');
}

/** The newest changes, or those of one record. */
export async function loadHistory(recordId?: string): Promise<Row[]> {
  const value = (key: string, as = key) => `${as}:new_values->>${key}`;
  let query = supabase().from('audit_log')
    .select(['id', 'organization_id', 'record_id', 'actor_name', 'action', 'table_name', 'reason', 'created_at', 'old_status:old_values->>status', 'old_name:old_values->>name',
      value('status'), value('name'), value('full_name'), value('registration'), value('reference'), value('price'), value('business_date', 'date')].join(','))
    .or('table_name.neq.shift_tank_dips,action.neq.insert')
    .order('id', { ascending: false }).limit(1000);
  if (recordId) query = query.eq('record_id', recordId);
  const { data, error } = await query;
  if (error) throw error;
  return (data as Row[]).map((row) => ({ ...row, name: row.name || row.old_name }) as Row).map((entry) => ({
    id: entry.id, organizationId: entry.organization_id, by: entry.actor_name,
    at: new Date(entry.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' }),
    action: describeChange(entry), change: entry,
  }));
}
