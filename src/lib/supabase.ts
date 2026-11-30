import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && key && !url.includes('xxxxxxxx'));

/**
 * Klien Supabase. Sesi perangkat (anonymous auth) disimpan persisten di perangkat
 * sehingga pengguna tetap berada di ruangnya saat membuka aplikasi lagi —
 * tanpa login, tanpa password.
 */
export const supabase: SupabaseClient = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'dk:device-session',
  },
  db: { schema: 'public' },
  realtime: { params: { eventsPerSecond: 20 } },
  global: { headers: { 'x-client-info': 'duit-kita-web/1.0' } },
});
