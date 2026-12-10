'use client';

import { useEffect, useState } from 'react';
import { managerView, mergeManager } from '@/lib/api/manager';
import { loadWorkspace, seed, storageKey, type Row } from '@/lib/api/model';
import { mergeOrganizationView, organizationView, resolveSessionUser } from '@/lib/api/roles';

export function usePPMSViewModel() {
  const [workspace, setWorkspace] = useState<Row>(() => {
    try {
      return loadWorkspace(localStorage);
    } catch {
      return seed();
    }
  });
  const [session, setSession] = useState(() => sessionStorage.getItem('ppms-session') ?? 'signed-out');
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
    function syncWorkspace(event: StorageEvent) {
      if (event.key === storageKey && event.newValue) setWorkspace(JSON.parse(event.newValue));
    }
    window.addEventListener('storage', syncWorkspace);
    return () => window.removeEventListener('storage', syncWorkspace);
  }, []);

  function changeSession(id: string) {
    sessionStorage.setItem('ppms-session', id);
    setSession(id);
  }

  function saveWorkspace(next: Row, action: string, account?: Row | null, actorName?: string) {
    const organizationId = next.activeOrganizationId || account?.organizationId;
    const updated = account?.role === 'Operation Manager'
      ? mergeManager(workspace, next, account)
      : account && ['Portal Admin', 'SuperAdmin'].includes(account.role)
        ? mergeOrganizationView(workspace, next, organizationId, account.role === 'SuperAdmin')
        : { ...next };
    updated.audit = [{ id: Date.now(), action, site: account?.site, organizationId, at: new Date().toLocaleString(), by: actorName || account?.name }, ...workspace.audit];
    setWorkspace(updated);
    localStorage.setItem(storageKey, JSON.stringify(updated));
  }

  function viewForManager(manager: Row | undefined) {
    return manager ? managerView(workspace, manager) : workspace;
  }

  function viewForUser(user: Row | null, organizationId?: string) {
    if (!user) return workspace;
    if (user.role === 'Operation Manager') return managerView(workspace, user);
    return organizationView(workspace, organizationId || user.organizationId, user);
  }

  return { workspace, setWorkspace, session, changeSession, theme, setTheme, saveWorkspace, viewForManager, viewForUser, resolveUser: (id = session) => resolveSessionUser(workspace, id) };
}