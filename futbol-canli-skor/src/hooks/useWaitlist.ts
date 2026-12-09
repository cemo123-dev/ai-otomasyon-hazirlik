import { useCallback, useEffect, useReducer, useState } from 'react';
import { AppState } from 'react-native';
import { dataSource } from '@/lib/data';
import { friendlyError } from '@/lib/errors';
import { hasPushPermission } from '@/lib/notifications';
import type { WaitlistSource, WaitlistStatus } from '@/lib/showcase';
import type { Sport } from '@/lib/types';

/**
 * F2 Pro bekleme listesi (0025). Paywall, maç ekranı CTA kartı, PaywallGate satırı ve Ayarlar kartı aynı durumu
 * paylaşır (modül önbelleği + dinleyiciler): birinde katılınca diğerleri hemen "Listedesin" gösterir.
 * status: undefined = yükleniyor / henüz okunamadı, null = 0025 kurulmadı (tüm F2 yüzeyleri gizli; hata gösterilmez).
 * Döngü 12 bulgu 6: ağ hatası ya da oturum açılamaması null sayılmaz; durum undefined kalır ve bir sonraki ekran
 * açılışında (mount) ya da uygulama öne gelince yeniden okunur.
 */
let status: WaitlistStatus | null | undefined;
let pending: Promise<void> | null = null;
let push: boolean | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let lastAppState: string | null | undefined = AppState.currentState;
let subscribed = false;

function setStatus(v: WaitlistStatus | null): void {
  status = v;
  emit();
}

/** Modül ömrü boyunca tek dinleyici: arka plandan öne gelince okunamamış durum yeniden denenir */
function ensureForegroundRetry(): void {
  if (subscribed) return;
  subscribed = true;
  AppState.addEventListener('change', (next) => {
    const wasActive = lastAppState === 'active';
    lastAppState = next;
    if (next === 'active' && !wasActive && status === undefined) load();
  });
}

function load(): void {
  if (pending || status !== undefined) return;
  pending = dataSource
    .getWaitlist()
    // Hata: undefined kalır (yüzeyler gizli), sonraki mount / öne gelme yeniden dener
    .then(setStatus, () => undefined)
    .finally(() => {
      pending = null;
    });
  if (push === null) {
    void hasPushPermission().then((v) => {
      push = v;
      emit();
    });
  }
}

/** Hesap silinince: yeni hesabın durumu yeniden okunur */
export function resetWaitlistCache(): void {
  status = undefined;
  emit();
  load();
}

export type JoinParams = { source: WaitlistSource; sport?: Sport | null; fixtureId?: number | null; founder?: boolean };

export function useWaitlist() {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listeners.add(rerender);
    ensureForegroundRetry();
    load();
    return () => {
      listeners.delete(rerender);
    };
  }, []);

  /** Başarılıysa true; hata metni `error`'da (friendlyError) */
  const join = useCallback(async (p: JoinParams) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await dataSource.joinWaitlist(p));
      return true;
    } catch (e) {
      setError(friendlyError(e, 'Kayıt şu an yapılamadı. Tekrar dene.'));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const leave = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await dataSource.leaveWaitlist();
      setStatus({ joined: false, founder: false });
      return true;
    } catch (e) {
      setError(friendlyError(e, 'Listeden çıkılamadı. Tekrar dene.'));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { status, hasPush: push === true, busy, error, join, leave, clearError: () => setError(null) };
}
