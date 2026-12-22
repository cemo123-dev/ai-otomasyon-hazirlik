import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

export const PREVIEW_MODE =
  __DEV__ && Platform.OS === 'web' && process.env.EXPO_PUBLIC_PREVIEW_MODE === '1';

function initClient(): SupabaseClient | null {
  if (PREVIEW_MODE || !url || !anonKey) return null;
  try {
    return createClient(url, anonKey, {
      auth: {
        // Web'de SSR sırasında window yok; AsyncStorage yalnızca native'de gerekli
        storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
      realtime: { params: { eventsPerSecond: 10 } },
    });
  } catch {
    return null;
  }
}

export const supabase = initClient();
export const CONFIG_ERROR = !PREVIEW_MODE && !supabase;

// Uygulama ön plandayken token'ı otomatik yenile (Supabase RN önerisi)
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/**
 * RPC'ler auth.uid() ister. Kullanıcı giriş yapmamışsa anonim oturum açılır
 * (Supabase Dashboard > Auth > "Allow anonymous sign-ins" açık olmalı).
 */
// Tek uçuş: ilk açılışta eşzamanlı çağrılar (Pro, takip, test hesabı …) aynı oturum isteğini paylaşır;
// aksi halde her biri ayrı signInAnonymously() ile kurulum başına birden çok anonim kullanıcı açar.
let inflight: Promise<string | null> | null = null;

export function ensureSession(): Promise<string | null> {
  if (!supabase) return Promise.resolve(null);
  if (!inflight) {
    inflight = resolveSession(supabase).finally(() => {
      inflight = null; // sonuç oturumda saklı; bir sonraki çağrı getSession ile hızlıca döner
    });
  }
  return inflight;
}

async function resolveSession(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb.auth.getSession();
  if (data.session) return data.session.user.id;
  const { data: anon, error } = await sb.auth.signInAnonymously();
  if (error) {
    console.warn('[supabase] anonim oturum açılamadı:', error.message);
    return null;
  }
  return anon.user?.id ?? null;
}
