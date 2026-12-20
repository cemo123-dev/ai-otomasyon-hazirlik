import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import {
  EMPTY_LEAGUE_PREFS,
  hideLeague,
  LEAGUE_PREFS_KEY,
  type LeaguePrefs,
  type LeagueRef,
  parseLeaguePrefs,
  togglePin,
  unhideLeague,
} from '@/lib/leaguePrefs';

/**
 * N6 "Lig sabitle / gizle" (Döngü 40): modül deposu (liste ve Ayarlar aynı durumu görür). Cihazda; okuma hatası →
 * boş tercih (varsayılan liste). Yazma hatası sessiz (bu oturumda yine uygulanır).
 */
let prefs: LeaguePrefs = EMPTY_LEAGUE_PREFS;
const subs = new Set<() => void>();
const set = (next: LeaguePrefs) => {
  prefs = next;
  for (const f of subs) f();
  AsyncStorage.setItem(LEAGUE_PREFS_KEY, JSON.stringify(next)).catch(() => {});
};

let loading: Promise<void> | null = null;
function ensureLoaded() {
  loading ??= AsyncStorage.getItem(LEAGUE_PREFS_KEY)
    .then((raw) => {
      prefs = parseLeaguePrefs(raw);
      for (const f of subs) f();
    })
    .catch(() => {});
}
ensureLoaded();

const subscribe = (f: () => void) => {
  ensureLoaded();
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const get = () => prefs;

// Okuma bitmeden yapılan değişiklik kayıtlı tercihlerin üzerine yazmasın: önce okuma beklenir
const update = (fn: (p: LeaguePrefs) => LeaguePrefs) => {
  ensureLoaded();
  void loading?.then(() => set(fn(prefs)));
};

export function useLeaguePrefs() {
  const p = useSyncExternalStore(subscribe, get, get);
  return {
    prefs: p,
    togglePin: (ref: LeagueRef) => update((x) => togglePin(x, ref)),
    hide: (ref: LeagueRef) => update((x) => hideLeague(x, ref)),
    unhide: (id: string) => update((x) => unhideLeague(x, id)),
  };
}
