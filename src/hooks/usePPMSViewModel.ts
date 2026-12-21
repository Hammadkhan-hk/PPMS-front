'use client';

import { useEffect, useState } from 'react';
import { managerView, mergeManager } from '@/lib/api/manager';
import { loadWorkspace, seed, storageKey, type Row } from '@/lib/api/model';
import { isManager, isSuperAdmin } from '@/lib/api/permissions';
import { mergeOrganizationView, organizationView, resolveSessionUser } from '@/lib/api/roles';

const sessionKey = 'ppms-session';

export function usePPMSViewModel() {
  const [workspace, setWorkspace] = useState<Row>(() => {
    try {
      return loadWorkspace(localStorage);
    } catch {
      return seed();
    }
  });
  const [session, setSession] = useState(() => sessionStorage.getItem(sessionKey) ?? '');
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#142C30' : '#F5F6EF');
    try {
      localStorage.setItem('fuelwise-theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    // Keeps two open tabs on the same records, so one cannot overwrite the other's work.
    function syncWorkspace(event: StorageEvent) {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        setWorkspace(JSON.parse(event.newValue));
      } catch {}
    }
    window.addEventListener('storage', syncWorkspace);
    return () => window.removeEventListener('storage', syncWorkspace);
  }, []);

  function changeSession(id: string) {
    if (id) sessionStorage.setItem(sessionKey, id);
    else sessionStorage.removeItem(sessionKey);
    setSession(id);
  }

  /** Stores the change first, so the screen never shows something that was not saved. */
  function store(updated: Row) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      throw Error('This browser is out of storage space, so nothing was saved. Free some space and try again.');
    }
    setWorkspace(updated);
  }

  function saveWorkspace(next: Row, action: string, account: Row) {
    const organizationId = next.activeOrganizationId || account.organizationId;
    const updated = isManager(account)
      ? mergeManager(workspace, next, account)
      : mergeOrganizationView(workspace, next, organizationId, isSuperAdmin(account));
    const entry = { id: crypto.randomUUID(), action, site: account.site, organizationId, at: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' }), by: account.name };
    store({ ...updated, audit: [entry, ...workspace.audit] });
  }

  /** First run only: saves the SuperAdmin's own password. */
  function savePassword(userId: string, credential: Row) {
    store({ ...workspace, users: workspace.users.map((user: Row) => (user.id === userId ? { ...user, credential } : user)) });
  }

  function viewForUser(user: Row, organizationId?: string) {
    return isManager(user) ? managerView(workspace, user) : organizationView(workspace, organizationId || user.organizationId, user);
  }

  return { workspace, account: resolveSessionUser(workspace, session), changeSession, theme, setTheme, saveWorkspace, savePassword, viewForUser };
}
