import type { Row } from './model';

export const receiptPages = ['Receive Petrol', 'Receive Diesel', 'Receive HOBC', 'Receive Lubricants'];

/** The rules in docs/ROLE_ACCESS.md. Change that file first, then this one. */
export const transactionTypes = ['Expense', 'Fuel Stock Receipt', 'Customer Payment', 'Customer Credit Fuel Sale', 'Supplier Payment', 'Fuel Collection', 'Transfer', 'Adjustment'];

const superAdminOnly = {
  pages: ['Organizations'],
  forms: ['Organization', 'Site', 'User'],
};
const manager = {
  pages: ['Dashboard', 'Daily Report', 'Tanks', 'Nozzle & Meter Readings', 'Expense', 'Income', 'Stock Reconciliation', 'Order Planning', 'Transactions', 'Shift History', ...receiptPages, 'Products & Pricing', 'Lubricant Sales', 'NFR Entry', 'Accounts', 'Customers', 'Settings'],
  forms: ['Open shift', 'Close shift', 'Ask to delete shift', 'Reading', 'DIP', 'Tank', 'Nozzle', 'Transaction', 'Credit purchase', 'Sale', 'NFR', 'Rent payment', 'Price', 'Fuel order', 'Profile', 'Password'],
  transactionTypes: ['Expense', 'Customer Payment', 'Customer Credit Fuel Sale'],
};
/** Screens a manager can open while their site has no open shift. */
const withoutShift = ['Dashboard', 'Daily Report', 'Nozzle & Meter Readings', 'Tanks', 'Order Planning', 'Shift History', 'Income', 'Products & Pricing', 'Settings'];

export const isManager = (account?: Row | null) => account?.role === 'Operation Manager';
/** The role's name on screen. Records and saves keep the stored name, 'Operation Manager'. */
export const roleName = (role: string) => ({ 'Operation Manager': 'Site Manager', SuperAdmin: 'Super Admin' })[role] ?? role;
export const isSuperAdmin = (account?: Row | null) => account?.role === 'SuperAdmin';

export function canOpen(account: Row, page: string) {
  return isManager(account) ? manager.pages.includes(page) : isSuperAdmin(account) || !superAdminOnly.pages.includes(page);
}
export function canUse(account: Row, form: string) {
  return isManager(account) ? manager.forms.includes(form) : isSuperAdmin(account) || !superAdminOnly.forms.includes(form);
}
/** Whose password and status this account may change. Admins look after the managers in their own organization. */
export function canManageUser(account: Row, user: Row) {
  if (isSuperAdmin(account)) return !isSuperAdmin(user);
  return account.role === 'Portal Admin' && isManager(user) && !!user.organizationId && user.organizationId === account.organizationId;
}
export const needsShift = (account: Row, page: string) => isManager(account) && !withoutShift.includes(page);
export const allowedTransactionTypes = (account: Row) => isManager(account) ? manager.transactionTypes : transactionTypes;
