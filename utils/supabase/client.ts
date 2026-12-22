'use client';

import { createBrowserClient } from '@supabase/ssr';
import { getSupabaseConfig } from './config';

export function createClient() {
  const { url, publishableKey } = getSupabaseConfig();
  return createBrowserClient(url, publishableKey, {
    // On the live site the sign-in cookie is never sent over an unencrypted connection.
    cookieOptions: { secure: window.location.protocol === 'https:' },
  });
}