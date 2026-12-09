import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let clientForRefresh: SupabaseClient | null = null;

const refreshSessionOnApiUnauthorized: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input.clone() : input;
  const response = await fetch(request, init);
  const requestUrl = typeof input === 'string' ? input
    : input instanceof URL ? input.href
      : input.url;
  const parsedUrl = new URL(requestUrl, supabaseUrl);
  const isSupabaseApiRequest = parsedUrl.origin === new URL(supabaseUrl).origin
    && /\/(functions|rest|storage|graphql)\/v1\//.test(parsedUrl.pathname);
  if (response.status !== 401
    || !isSupabaseApiRequest
    || !clientForRefresh) {
    return response;
  }

  const { data, error } = await clientForRefresh.auth.refreshSession();
  if (error || !data.session) {
    if (error?.status === 400 || !data.session) {
      await clientForRefresh.auth.signOut({ scope: 'local' });
    }
    return response;
  }

  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('Authorization', `Bearer ${data.session.access_token}`);
  return fetch(input instanceof Request ? input.clone() : input, { ...init, headers });
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
      global: { fetch: refreshSessionOnApiUnauthorized },
    })
  : null;

clientForRefresh = supabase;

export function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add the required VITE_SUPABASE variables.');
  }
  return supabase;
}
