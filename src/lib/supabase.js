import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';
import { GOOGLE_AUTH_ENABLED } from '../auth/googleAuth';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const SUPABASE_AUTH_FLOW_TYPE = GOOGLE_AUTH_ENABLED ? 'pkce' : 'implicit';

export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey,
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: SUPABASE_AUTH_FLOW_TYPE,
    },
  }
);

// Validate a specific JWT with Supabase Auth without allowing auth-js to mutate
// the shared local session if that older JWT is rejected during a refresh race.
export async function verifySupabaseAccessToken(accessToken) {
  if (typeof accessToken !== 'string' || !accessToken ||
      typeof supabaseUrl !== 'string' || !supabaseUrl ||
      typeof supabasePublishableKey !== 'string' || !supabasePublishableKey ||
      typeof fetch !== 'function') return null;
  try {
    const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!response.ok) return null;
    const user = await response.json();
    return typeof user?.id === 'string' ? user : null;
  } catch {
    return null;
  }
}
