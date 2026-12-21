import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const outputDir = await mkdtemp(join(tmpdir(), 'ppms-role-tests-'));
const outputFile = join(outputDir, 'model.mjs');
const rolesFile = join(outputDir, 'roles.mjs');
const managerFile = join(outputDir, 'manager.mjs');
const operationsFile = join(outputDir, 'operations.mjs');

await build({
  entryPoints: ['src/lib/api/model.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: outputFile,
});
await build({
  entryPoints: ['src/lib/api/roles.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: rolesFile,
});
await build({
  entryPoints: ['src/lib/api/manager.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: managerFile,
});
await build({
  entryPoints: ['src/lib/api/operations.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: operationsFile,
});

const { loadWorkspace, seed, storageKey } = await import(pathToFileURL(outputFile));
const { organizationView, mergeOrganizationView, resolveSessionUser } = await import(pathToFileURL(rolesFile));
const { managerView, mergeManager } = await import(pathToFileURL(managerFile));
const { postReceipt } = await import(pathToFileURL(operationsFile));
const workspace = seed();

assert.equal(workspace.organizations?.length, 1);
assert.equal(workspace.profile.role, 'SuperAdmin');
assert.ok(workspace.users.some((user) => user.role === 'SuperAdmin'));
assert.equal(workspace.settings.length, 0); // Fresh start - no sites

const legacy = seed();
// Add test data for migration test since fresh start has no Portal Admin or Operation Manager
legacy.users.push({ id: 'U-NAZAR', name: 'Nazar Khan', email: 'nazar@ppms.demo', role: 'Operation Manager', site: 'hascol10', status: 'Active' });
legacy.settings.push({ id: 'SITE-HASCOL10', name: 'hascol10', site: 'hascol10', address: '', start: '07:00', manager: 'Nazar Khan', status: 'Active' });
delete legacy.organizations;
delete legacy.profile.role;
delete legacy.profile.organizationId;
legacy.users = legacy.users.filter((user) => user.role !== 'SuperAdmin');
legacy.users.forEach((user) => delete user.organizationId);
legacy.settings.forEach((site) => delete site.organizationId);
legacy.shifts.push({ id: 'legacy-shift', site: 'hascol10', status: 'Closed', dips: {} });
legacy.meters.push({ id: 'legacy-meter', site: 'hascol10', shift: 'legacy-shift', opening: 100, closing: 200, testing: 5, rate: 215 });
legacy.transactions.push({ id: 'legacy-tx', site: 'hascol10', shift: 'legacy-shift', amount: 1250, status: 'Posted' });

let serialized = JSON.stringify(legacy);
const storage = {
  getItem(key) { return key === storageKey ? serialized : null; },
  setItem(key, value) { if (key === storageKey) serialized = value; },
  removeItem() {},
};

const migrated = loadWorkspace(storage);
assert.equal(migrated.organizations?.length, 1);
assert.equal(migrated.profile.name, legacy.profile.name);
assert.equal(migrated.users.find((user) => user.email === 'nazar@ppms.demo')?.site, 'hascol10');
assert.equal(migrated.meters.find((meter) => meter.id === 'legacy-meter')?.rate, 215);
assert.equal(migrated.shifts.find((shift) => shift.id === 'legacy-shift')?.status, 'Closed');
assert.equal(migrated.transactions.find((transaction) => transaction.id === 'legacy-tx')?.amount, 1250);
assert.equal(migrated.settings[0].organizationId, migrated.organizations[0].id);
assert.equal(migrated.profile.role, 'Portal Admin');
assert.ok(migrated.users.some((user) => user.role === 'SuperAdmin'));
const firstMigration = serialized;
assert.equal(JSON.stringify(loadWorkspace(storage)), firstMigration);

let freshSerialized = null;
const freshStorage = {
  getItem(key) { return key === storageKey ? freshSerialized : null; },
  setItem(key, value) { if (key === storageKey) freshSerialized = value; },
  removeItem() {},
};
const freshWorkspace = loadWorkspace(freshStorage);
assert.ok(freshWorkspace.products.every((product) => product.organizationId === freshWorkspace.organizations[0].id));

assert.equal(typeof organizationView, 'function');
assert.equal(typeof mergeOrganizationView, 'function');

const twoOrganizations = {
  organizations: [
    { id: 'ORG-A', name: 'Station A', status: 'Active' },
    { id: 'ORG-B', name: 'Station B', status: 'Active' },
  ],
  profile: { id: 'U-ADMIN-A', name: 'Admin A', role: 'Portal Admin', organizationId: 'ORG-A' },
  users: [
    { id: 'U-SUPERADMIN', role: 'SuperAdmin', organizationId: null },
    { id: 'U-ADMIN-A', role: 'Portal Admin', organizationId: 'ORG-A' },
    { id: 'U-MANAGER-A', role: 'Operation Manager', organizationId: 'ORG-A', site: 'a-site' },
    { id: 'U-ADMIN-B', role: 'Portal Admin', organizationId: 'ORG-B' },
  ],
  settings: [
    { id: 'SITE-A', site: 'a-site', organizationId: 'ORG-A' },
    { id: 'SITE-B', site: 'b-site', organizationId: 'ORG-B' },
  ],
  products: [
    { id: 'PRODUCT-A', organizationId: 'ORG-A', category: 'Lubricant', stock: 5, stockBySite: { 'a-site': 5 } },
    { id: 'PRODUCT-B', organizationId: 'ORG-B', category: 'Lubricant', stock: 9, stockBySite: { 'b-site': 9 } },
  ],
  shifts: [
    { id: 'SHIFT-A', site: 'a-site', organizationId: 'ORG-A' },
    { id: 'SHIFT-B', site: 'b-site', organizationId: 'ORG-B' },
  ],
  meters: [], tanks: [], nozzles: [], transactions: [
    { id: 'TX-A', site: 'a-site', organizationId: 'ORG-A', amount: 10 },
    { id: 'TX-B', site: 'b-site', organizationId: 'ORG-B', amount: 20 },
  ],
  sales: [], facilities: [], nfr: [], customers: [], accounts: [], receipts: [], audit: [], priceHistory: [],
  allocations: { 'SHIFT-A': { petrol: 10 }, 'SHIFT-B': { petrol: 20 } },
};
const portalAdmin = twoOrganizations.users.find((user) => user.id === 'U-ADMIN-A');
const superAdmin = twoOrganizations.users.find((user) => user.role === 'SuperAdmin');
const managerA = twoOrganizations.users.find((user) => user.id === 'U-MANAGER-A');
const portalView = organizationView(twoOrganizations, 'ORG-A', portalAdmin);
const superAdminView = organizationView(twoOrganizations, 'ORG-A', superAdmin);
assert.deepEqual(portalView.organizations.map((organization) => organization.id), ['ORG-A']);
assert.deepEqual(portalView.users.map((user) => user.id), ['U-ADMIN-A', 'U-MANAGER-A']);
assert.deepEqual(portalView.transactions.map((transaction) => transaction.id), ['TX-A']);
assert.deepEqual(Object.keys(portalView.allocations), ['SHIFT-A']);
assert.deepEqual(superAdminView.organizations.map((organization) => organization.id), ['ORG-A', 'ORG-B']);
assert.deepEqual(superAdminView.users.map((user) => user.id), ['U-SUPERADMIN', 'U-ADMIN-A', 'U-MANAGER-A', 'U-ADMIN-B']);
assert.deepEqual(superAdminView.transactions.map((transaction) => transaction.id), ['TX-A']);
assert.deepEqual(managerView(twoOrganizations, managerA).products.map((product) => product.id), ['PRODUCT-A']);
const managerSave = mergeManager(twoOrganizations, managerView(twoOrganizations, managerA), managerA);
assert.equal(managerSave.products.find((product) => product.id === 'PRODUCT-B')?.stock, 9);
const receiptDb = {
  products: [{ id: 'OIL', name: 'Engine Oil', category: 'Lubricant', pack: '1 L', status: 'Active', stock: 0, stockBySite: {} }],
  shifts: [{ id: 'SHIFT-RECEIPT-A', site: 'a-site', organizationId: 'ORG-A', date: '2026-12-09', status: 'Open' }],
  receipts: [], transactions: [], meters: [], tanks: [], sales: [], nfr: [], accounts: [], customers: [],
};
const postedReceipt = postReceipt(receiptDb, { id: 'RECEIPT-A', kind: 'Receive Lubricants', site: 'a-site', product: 'OIL', date: '2026-12-09', qty: 3, party: 'Supplier', reference: 'DEL-1' });
assert.equal(postedReceipt.receipts[0].organizationId, 'ORG-A');
const switchedSuperAdminView = organizationView(twoOrganizations, 'ORG-B', superAdmin);
assert.deepEqual(switchedSuperAdminView.organizations.map((organization) => organization.id), ['ORG-A', 'ORG-B']);
assert.deepEqual(switchedSuperAdminView.users.map((user) => user.id), ['U-SUPERADMIN', 'U-ADMIN-A', 'U-MANAGER-A', 'U-ADMIN-B']);
assert.deepEqual(switchedSuperAdminView.settings.map((site) => site.site), ['b-site']);
assert.deepEqual(switchedSuperAdminView.transactions.map((transaction) => transaction.id), ['TX-B']);

const editedPortalView = structuredClone(portalView);
editedPortalView.transactions[0].amount = 999;
editedPortalView.transactions.push({ id: 'TX-A2', site: 'a-site', organizationId: 'ORG-A', amount: 30 });
const merged = mergeOrganizationView(twoOrganizations, editedPortalView, 'ORG-A', false);
assert.equal(merged.transactions.find((transaction) => transaction.id === 'TX-A')?.amount, 999);
assert.equal(merged.transactions.find((transaction) => transaction.id === 'TX-B')?.amount, 20);
assert.ok(merged.transactions.some((transaction) => transaction.id === 'TX-A2'));
const globalChanges = structuredClone(superAdminView);
globalChanges.organizations.push({ id: 'ORG-C', name: 'Station C', status: 'Active' });
globalChanges.users.push({ id: 'U-ADMIN-C', role: 'Portal Admin', organizationId: 'ORG-C' });
globalChanges.settings.push({ id: 'SITE-C', site: 'c-site', organizationId: 'ORG-C' });
const globalMerged = mergeOrganizationView(twoOrganizations, globalChanges, 'ORG-A', true);
assert.ok(globalMerged.organizations.some((organization) => organization.id === 'ORG-C'));
assert.ok(globalMerged.users.some((user) => user.id === 'U-ADMIN-C'));
assert.ok(globalMerged.settings.some((site) => site.id === 'SITE-C'));

assert.equal(typeof resolveSessionUser, 'function');
assert.equal(resolveSessionUser(workspace, 'U-SUPERADMIN').role, 'SuperAdmin');
// Fresh start: no Portal Admin or Operation Manager in seed - create test data
const testWorkspaceForResolve = {
  ...workspace,
  users: [
    ...workspace.users,
    { id: 'U-PORTAL-TEST', email: 'portal@test.com', role: 'Portal Admin', organizationId: 'ORG-HASCOL10', status: 'Active' },
    { id: 'U-MANAGER-TEST', email: 'manager@test.com', role: 'Operation Manager', organizationId: 'ORG-HASCOL10', site: 'test-site', status: 'Active' },
  ],
};
assert.equal(resolveSessionUser(testWorkspaceForResolve, 'U-PORTAL-TEST').role, 'Portal Admin');
assert.equal(resolveSessionUser(testWorkspaceForResolve, 'U-MANAGER-TEST').role, 'Operation Manager');
const inactiveAccountWorkspace = structuredClone(testWorkspaceForResolve);
inactiveAccountWorkspace.users.find((user) => user.id === 'U-MANAGER-TEST').status = 'Inactive';
assert.equal(resolveSessionUser(inactiveAccountWorkspace, 'U-MANAGER-TEST'), null);
const inactiveOrganizationWorkspace = structuredClone(testWorkspaceForResolve);
inactiveOrganizationWorkspace.organizations[0].status = 'Inactive';
assert.equal(resolveSessionUser(inactiveOrganizationWorkspace, 'U-MANAGER-TEST'), null);
assert.equal(resolveSessionUser(workspace, 'unknown-user'), null);

const orgAView = organizationView(twoOrganizations, 'ORG-A', portalAdmin);
const orgBView = organizationView(twoOrganizations, 'ORG-B', twoOrganizations.users.find((user) => user.id === 'U-ADMIN-B'));
assert.deepEqual(orgAView.settings.map((site) => site.site), ['a-site']);
assert.deepEqual(orgBView.settings.map((site) => site.site), ['b-site']);
const superAdminOrgAView = organizationView(twoOrganizations, 'ORG-A', superAdmin);
const superAdminOrgBView = organizationView(twoOrganizations, 'ORG-B', superAdmin);
assert.deepEqual(superAdminOrgAView.settings.map((site) => site.site), ['a-site']);
assert.deepEqual(superAdminOrgBView.settings.map((site) => site.site), ['b-site']);

console.log('Passed seeded organization and account roles.');

// Test: Organization creation assigns stable ID
console.log('Testing organization creation with stable ID assignment...');
const workspaceWithOneOrg = {
  organizations: [{ id: 'ORG-FIRST', name: 'First Org', status: 'Active' }],
  profile: { id: 'U-SUPER', role: 'SuperAdmin', organizationId: null },
  users: [{ id: 'U-SUPER', role: 'SuperAdmin', organizationId: null }],
  settings: [],
  products: [],
  shifts: [],
  meters: [],
  tanks: [],
  nozzles: [],
  transactions: [],
  sales: [],
  facilities: [],
  nfr: [],
  customers: [],
  accounts: [],
  receipts: [],
  audit: [],
  priceHistory: [],
  allocations: {},
};
const updatedOrgView = structuredClone(workspaceWithOneOrg);
updatedOrgView.organizations.push({ id: 'ORG-SECOND', name: 'Second Org', status: 'Active' });
const mergedWithNewOrg = mergeOrganizationView(workspaceWithOneOrg, updatedOrgView, 'ORG-FIRST', true);
assert.equal(mergedWithNewOrg.organizations.length, 2);
assert.ok(mergedWithNewOrg.organizations.some((org) => org.id === 'ORG-FIRST'));
assert.ok(mergedWithNewOrg.organizations.some((org) => org.id === 'ORG-SECOND'));
console.log('✓ Organization creation assigns stable ID');

// Test: Inactive organization blocks sign-in
console.log('Testing inactive organization blocks sign-in...');
const workspaceWithInactiveOrg = {
  organizations: [{ id: 'ORG-INACTIVE', name: 'Inactive Org', status: 'Inactive' }],
  profile: { id: 'U-PORTAL-ADMIN', name: 'Portal Admin', role: 'Portal Admin', organizationId: 'ORG-INACTIVE' },
  users: [
    { id: 'U-PORTAL-ADMIN', name: 'Portal Admin', role: 'Portal Admin', organizationId: 'ORG-INACTIVE', status: 'Active' },
  ],
  settings: [],
};
const resolvedUser = resolveSessionUser(workspaceWithInactiveOrg, 'U-PORTAL-ADMIN');
assert.equal(resolvedUser, null);
console.log('✓ Inactive organization blocks Portal Admin sign-in');

// Test: Site creation assigns organizationId from context
console.log('Testing site creation assigns organizationId...');
const workspaceForSiteCreation = {
  organizations: [
    { id: 'ORG-ALPHA', name: 'Alpha', status: 'Active' },
    { id: 'ORG-BETA', name: 'Beta', status: 'Active' },
  ],
  profile: { id: 'U-ADMIN-ALPHA', role: 'Portal Admin', organizationId: 'ORG-ALPHA' },
  users: [{ id: 'U-ADMIN-ALPHA', role: 'Portal Admin', organizationId: 'ORG-ALPHA' }],
  settings: [],
  products: [],
  shifts: [],
  meters: [],
  tanks: [],
  nozzles: [],
  transactions: [],
  sales: [],
  facilities: [],
  nfr: [],
  customers: [],
  accounts: [],
  receipts: [],
  audit: [],
  priceHistory: [],
  allocations: {},
};
const adminAlphaView = organizationView(workspaceForSiteCreation, 'ORG-ALPHA', workspaceForSiteCreation.users[0]);
const updatedViewWithNewSite = structuredClone(adminAlphaView);
updatedViewWithNewSite.settings.push({ id: 'SITE-NEW', site: 'new-site', name: 'New Site', organizationId: 'ORG-ALPHA' });
// Only the SuperAdmin adds sites (docs/ROLE_ACCESS.md), so an admin's save must not create one.
assert.equal(mergeOrganizationView(workspaceForSiteCreation, updatedViewWithNewSite, 'ORG-ALPHA', false).settings.length, 0);
const mergedWithNewSite = mergeOrganizationView(workspaceForSiteCreation, updatedViewWithNewSite, 'ORG-ALPHA', true);
const createdSite = mergedWithNewSite.settings.find((site) => site.id === 'SITE-NEW');
assert.ok(createdSite);
assert.equal(createdSite.organizationId, 'ORG-ALPHA');
const alphaOrgView = organizationView(mergedWithNewSite, 'ORG-ALPHA', workspaceForSiteCreation.users[0]);
assert.ok(alphaOrgView.settings.some((site) => site.id === 'SITE-NEW'));
console.log('✓ Site creation assigns correct organizationId');

// Test: Manager view filters products to manager org only
console.log('Testing manager view filters products by organization...');
const workspaceForManagerFilter = {
  organizations: [
    { id: 'ORG-X', name: 'Org X', status: 'Active' },
    { id: 'ORG-Y', name: 'Org Y', status: 'Active' },
  ],
  profile: { id: 'U-MANAGER-X', role: 'Operation Manager', organizationId: 'ORG-X', site: 'x-site' },
  users: [
    { id: 'U-MANAGER-X', role: 'Operation Manager', organizationId: 'ORG-X', site: 'x-site', status: 'Active' },
    { id: 'U-MANAGER-Y', role: 'Operation Manager', organizationId: 'ORG-Y', site: 'y-site', status: 'Active' },
  ],
  settings: [
    { id: 'SITE-X', site: 'x-site', organizationId: 'ORG-X' },
    { id: 'SITE-Y', site: 'y-site', organizationId: 'ORG-Y' },
  ],
  products: [
    { id: 'PRODUCT-X', name: 'Product X', category: 'Lubricant', organizationId: 'ORG-X', stock: 10, stockBySite: { 'x-site': 10 } },
    { id: 'PRODUCT-Y', name: 'Product Y', category: 'Lubricant', organizationId: 'ORG-Y', stock: 20, stockBySite: { 'y-site': 20 } },
  ],
  shifts: [],
  meters: [],
  tanks: [],
  nozzles: [],
  transactions: [],
  sales: [],
  facilities: [],
  nfr: [],
  customers: [],
  accounts: [],
  receipts: [],
  audit: [],
  priceHistory: [],
  allocations: {},
};
const managerX = workspaceForManagerFilter.users[0];
const managerXView = managerView(workspaceForManagerFilter, managerX);
assert.equal(managerXView.products.length, 1);
assert.equal(managerXView.products[0].id, 'PRODUCT-X');
assert.ok(!managerXView.products.some((p) => p.id === 'PRODUCT-Y'));
// Dialogs look up the organization of the record being edited, so the view must always carry the list.
assert.deepEqual(managerXView.organizations.map((organization) => organization.id), ['ORG-X']);
assert.deepEqual(mergeManager(workspaceForManagerFilter, managerXView, managerX).organizations, workspaceForManagerFilter.organizations);
console.log('✓ Manager view filters products to manager organization only');

// Test: Cross-org isolation in organizationView
console.log('Testing cross-organization data isolation...');
const workspaceForIsolation = {
  organizations: [
    { id: 'ORG-ISOLATE-A', name: 'Isolate A', status: 'Active' },
    { id: 'ORG-ISOLATE-B', name: 'Isolate B', status: 'Active' },
  ],
  profile: { id: 'U-ADMIN-ISOLATE-A', role: 'Portal Admin', organizationId: 'ORG-ISOLATE-A' },
  users: [
    { id: 'U-ADMIN-ISOLATE-A', role: 'Portal Admin', organizationId: 'ORG-ISOLATE-A', status: 'Active' },
    { id: 'U-ADMIN-ISOLATE-B', role: 'Portal Admin', organizationId: 'ORG-ISOLATE-B', status: 'Active' },
  ],
  settings: [
    { id: 'SITE-ISOLATE-A', site: 'isolate-a-site', organizationId: 'ORG-ISOLATE-A' },
    { id: 'SITE-ISOLATE-B', site: 'isolate-b-site', organizationId: 'ORG-ISOLATE-B' },
  ],
  products: [
    { id: 'PROD-ISOLATE-A', organizationId: 'ORG-ISOLATE-A', category: 'Lubricant', stock: 5 },
    { id: 'PROD-ISOLATE-B', organizationId: 'ORG-ISOLATE-B', category: 'Lubricant', stock: 7 },
  ],
  shifts: [
    { id: 'SHIFT-ISOLATE-A', site: 'isolate-a-site', organizationId: 'ORG-ISOLATE-A' },
    { id: 'SHIFT-ISOLATE-B', site: 'isolate-b-site', organizationId: 'ORG-ISOLATE-B' },
  ],
  meters: [],
  tanks: [],
  nozzles: [],
  transactions: [
    { id: 'TX-ISOLATE-A', site: 'isolate-a-site', organizationId: 'ORG-ISOLATE-A', amount: 100 },
    { id: 'TX-ISOLATE-B', site: 'isolate-b-site', organizationId: 'ORG-ISOLATE-B', amount: 200 },
  ],
  sales: [],
  facilities: [],
  nfr: [],
  customers: [],
  accounts: [],
  receipts: [],
  audit: [],
  priceHistory: [],
  allocations: {
    'SHIFT-ISOLATE-A': { petrol: 100 },
    'SHIFT-ISOLATE-B': { diesel: 200 },
  },
};
const adminIsolateA = workspaceForIsolation.users[0];
const isolateAView = organizationView(workspaceForIsolation, 'ORG-ISOLATE-A', adminIsolateA);
assert.equal(isolateAView.organizations.length, 1);
assert.equal(isolateAView.organizations[0].id, 'ORG-ISOLATE-A');
assert.equal(isolateAView.settings.length, 1);
assert.equal(isolateAView.settings[0].id, 'SITE-ISOLATE-A');
assert.equal(isolateAView.products.length, 1);
assert.equal(isolateAView.products[0].id, 'PROD-ISOLATE-A');
assert.equal(isolateAView.shifts.length, 1);
assert.equal(isolateAView.shifts[0].id, 'SHIFT-ISOLATE-A');
assert.equal(isolateAView.transactions.length, 1);
assert.equal(isolateAView.transactions[0].id, 'TX-ISOLATE-A');
assert.deepEqual(Object.keys(isolateAView.allocations), ['SHIFT-ISOLATE-A']);
assert.ok(!isolateAView.settings.some((s) => s.id === 'SITE-ISOLATE-B'));
assert.ok(!isolateAView.products.some((p) => p.id === 'PROD-ISOLATE-B'));
assert.ok(!isolateAView.transactions.some((t) => t.id === 'TX-ISOLATE-B'));
assert.ok(!isolateAView.allocations['SHIFT-ISOLATE-B']);
console.log('✓ Cross-organization data isolation verified');

console.log('\nAll role and organization test cases passed.');