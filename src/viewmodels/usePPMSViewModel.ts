'use client';

import { useEffect, useState } from 'react';
import { managerView, mergeManager } from '../manager';
import { loadWorkspace, seed, storageKey, type Row } from '../model';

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

  function saveWorkspace(next: Row, action: string, manager?: Row, actorName?: string) {
    const updated = manager ? mergeManager(workspace, next, manager) : { ...next };
    updated.audit = [{ id: Date.now(), action, site: manager?.site, at: new Date().toLocaleString(), by: actorName }, ...workspace.audit];
    setWorkspace(updated);
    localStorage.setItem(storageKey, JSON.stringify(updated));
  }

  function viewForManager(manager: Row | undefined) {
    return manager ? managerView(workspace, manager) : workspace;
  }

  return { workspace, setWorkspace, session, changeSession, theme, setTheme, saveWorkspace, viewForManager };
}