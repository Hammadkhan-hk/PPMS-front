import { supabaseEnv } from '@/config/env';

export function getSupabaseConfig() {
  const { url, publishableKey } = supabaseEnv;

  if (!url || !publishableKey) {
    throw new Error('Supabase URL and publishable key must be configured.');
  }

  return { url, publishableKey };
}
