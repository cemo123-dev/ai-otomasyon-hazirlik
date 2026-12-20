import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { isSpoilerHidden, parseSpoilerSetting, SPOILER_KEY, type SpoilerMatch, spoilerState } from '@/lib/spoiler';

/**
 * N5 "Skor gizle" (Döngü 38): modül deposu (bağlam sağlayıcısı gerekmez; tüm ekranlar aynı durumu görür).
 * enabled: AsyncStorage'dan bir kez okunur (okunana dek false değil "bilinmiyor" sayılmaz — ilk karede skor
 * görünmesin diye okunana kadar GİZLİ varsayılır, okuma bitince gerçek değer). revealed: yalnız oturum içi.
 */
type Snap = { enabled: boolean; loaded: boolean; revealed: ReadonlySet<number> };
let snap: Snap = { enabled: false, loaded: false, revealed: new Set() };
const subs = new Set<() => void>();
const emit = (next: Partial<Snap>) => {
  snap = { ...snap, ...next };
  for (const f of subs) f();
};

let loading: Promise<void> | null = null;
function ensureLoaded() {
  loading ??= AsyncStorage.getItem(SPOILER_KEY)
    .then((raw) => emit({ enabled: parseSpoilerSetting(raw), loaded: true }))
    // Döngü 39 (test turu 31 P3): okuma hatasında GİZLİ say (sızıntı yerine fazla gizleme)
    .catch(() => emit({ enabled: true, loaded: true }));
}
// Modül yüklenir yüklenmez okumaya başla: ilk liste çizilene dek çoğunlukla biter (yer tutucu süresi kısa)
ensureLoaded();

const subscribe = (f: () => void) => {
  ensureLoaded();
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const getSnap = () => snap;

export function useSpoiler() {
  const s = useSyncExternalStore(subscribe, getSnap, getSnap);
  return {
    enabled: s.enabled,
    loaded: s.loaded,
    /** Okuma bitmeden de gizli say: açılışta bir kare skor sızmasın (ayar kapalıysa okuma ms'ler içinde biter) */
    isHidden: (m: SpoilerMatch) => isSpoilerHidden(s.loaded ? s.enabled : true, s.revealed, m),
    /** Döngü 39: 'pending' (ayar okunmadı) → skor da düğme de yok, nötr yer tutucu */
    state: (m: SpoilerMatch) => spoilerState(s.loaded, s.enabled, s.revealed, m),
    reveal: (id: number) => emit({ revealed: new Set([...snap.revealed, id]) }),
    revealMany: (ids: readonly number[]) => emit({ revealed: new Set([...snap.revealed, ...ids]) }),
  };
}

export async function setSpoilerEnabled(on: boolean): Promise<void> {
  emit({ enabled: on, loaded: true, revealed: new Set() });
  await AsyncStorage.setItem(SPOILER_KEY, on ? '1' : '0').catch(() => {});
}

/** Bildirim işleyicisi için (hook dışı): ayar açık mı (okunmadıysa okur) */
export async function spoilerEnabledNow(): Promise<boolean> {
  ensureLoaded();
  await loading;
  return snap.enabled;
}

/** Hook dışı: maç bu oturumda açıldı mı */
export function spoilerRevealed(id: number): boolean {
  return snap.revealed.has(id);
}
