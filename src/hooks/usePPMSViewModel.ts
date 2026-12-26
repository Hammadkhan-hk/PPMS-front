'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { changePassword, choosePassword, FormError, loadWorkspace, saveEntry, signIn, supabase } from '@/lib/api/backend';
import type { Row } from '@/lib/api/model';
import { useLanguage } from '@/lib/i18n';

const organizationKey = 'ppms-organization';
const inactive = 'This account or its organization is inactive. Ask your administrator to activate it.';

export type Appearance = 'light' | 'dark' | 'device';
const themeKey = 'fuelwise-theme', darkDevice = '(prefers-color-scheme: dark)';
/** The choice on this device. Nothing is stored for 'device', and app/layout.tsx follows the same rule. */
function savedAppearance(): Appearance {
  try {
    const saved = localStorage.getItem(themeKey);
    return saved === 'light' || saved === 'dark' ? saved : 'device';
  } catch {
    return 'device';
  }
}

export type Status = 'loading' | 'signed-out' | 'ready' | 'unreachable';
export type Save = (kind: string, entry: Row) => Promise<string>;

export function usePPMSViewModel() {
  const [workspace, setWorkspace] = useState<Row | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  /** True when the figures on screen may be old because the last refresh failed. */
  const [stale, setStale] = useState(false);
  const latest = useRef(0);
  const [appearance, setAppearance] = useState<Appearance>(savedAppearance);
  const [deviceDark, setDeviceDark] = useState(() => matchMedia(darkDevice).matches);
  const theme = appearance === 'device' ? (deviceDark ? 'dark' : 'light') : appearance;
  const { language, ready, setLanguage } = useLanguage();

  useEffect(() => {
    const device = matchMedia(darkDevice), changed = () => setDeviceDark(device.matches);
    device.addEventListener('change', changed);
    return () => device.removeEventListener('change', changed);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#142C30' : '#F5F6EF');
    try {
      if (appearance === 'device') localStorage.removeItem(themeKey);
      else localStorage.setItem(themeKey, appearance);
    } catch {}
  }, [theme, appearance]);

  const clear = useCallback(() => {
    latest.current++;
    sessionStorage.removeItem(organizationKey);
    setWorkspace(null);
    setStale(false);
    setStatus('signed-out');
  }, []);

  /** Reads everything again. An older answer never replaces a newer one. */
  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await loadWorkspace(sessionStorage.getItem(organizationKey) || undefined);
      if (turn !== latest.current) return next;
      if (next) {
        setWorkspace(next);
        setStale(false);
        setStatus('ready');
      } else {
        await supabase().auth.signOut({ scope: 'local' });
        clear();
      }
      return next;
    } catch (problem) {
      console.error(problem);
      if (turn === latest.current) {
        setStale(true);
        setStatus((now) => (now === 'ready' ? now : 'unreachable'));
      }
      throw problem;
    }
  }, [clear]);

  const start = useCallback(async () => {
    setStatus('loading');
    try {
      const { data } = await supabase().auth.getSession();
      if (data.session) await refresh();
      else setStatus('signed-out');
    } catch (problem) {
      console.error(problem);
      setStatus('unreachable');
    }
  }, [refresh]);

  useEffect(() => {
    void start();
    let subscription: { unsubscribe: () => void } | undefined;
    try {
      subscription = supabase().auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') clear();
      }).data.subscription;
    } catch {}
    return () => subscription?.unsubscribe();
  }, [start, clear]);

  useEffect(() => {
    // Other people may have saved something while this tab was in the background.
    if (status !== 'ready') return;
    const update = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {});
    };
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
    };
  }, [status, refresh]);

  async function enter(email: string, password: string) {
    await signIn(email, password);
    if (!(await refresh())) throw new FormError(inactive);
  }

  /** A new person's first visit, from the link in their welcome email. */
  async function enterFirstTime(link: string, password: string) {
    const email = await choosePassword(link, password);
    await enter(email, password);
    // Notes in the change history that they chose it themselves.
    await saveEntry('Password', {}).catch(console.error);
  }

  async function leave() {
    await supabase().auth.signOut({ scope: 'local' });
    clear();
  }

  async function openOrganization(id: string) {
    const before = sessionStorage.getItem(organizationKey);
    sessionStorage.setItem(organizationKey, id);
    try {
      await refresh();
    } catch (problem) {
      if (before) sessionStorage.setItem(organizationKey, before);
      else sessionStorage.removeItem(organizationKey);
      throw problem;
    }
  }

  /** Saves, then reads the records again. A failed read after a good save only marks the screen as old. */
  const save: Save = async (kind, entry) => {
    const id = await saveEntry(kind, { organizationId: workspace?.organizationId, ...entry });
    await refresh().catch(() => {});
    return id;
  };

  return { workspace, status, stale, start, refresh, enter, enterFirstTime, leave, openOrganization, save, changePassword, theme, appearance, setAppearance, language, ready, setLanguage };
}
