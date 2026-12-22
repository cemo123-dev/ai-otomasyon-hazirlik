import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { dataSource } from '@/lib/data';
import { assessFallback, assessFreshness, shouldShow, type Freshness, type FreshnessRow } from '@/lib/freshness';
import type { Match, Sport } from '@/lib/types';

const TICK_MS = 60_000;

/**
 * Şimdiki zaman; ekran odaktayken 60 sn'de bir ve uygulama öne gelince güncellenir
 * (veri değişmese de tazelik şeridi zamanla çıksın / kalksın).
 */
export function useNow(): number {
  const [nowMs, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const t = setInterval(() => setNow(Date.now()), TICK_MS);
      return () => clearInterval(t);
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setNow(Date.now());
    });
    return () => sub.remove();
  }, []);
  return nowMs;
}

/** Oturum içi kapatma (kalıcı değil; appSignals deseni): spor başına kapatıldığı andaki lastSyncMs */
const dismissedAt = new Map<Sport, number | null>();

/**
 * N1 veri tazelik şeridi (docs/inovasyon-onerileri.md §0.11). Girdi: useMatches'in `all`'ı (seçili sporun tüm satırları,
 * gün filtresi yok). Liste boşsa (askıda fikstür de gelmez) sporun kickoff'u geçmiş son 5 satırı bir kez okunur.
 */
export function useFreshness(all: Map<number, Match> | null, sport: Sport, paid: boolean | null) {
  const nowMs = useNow();
  const empty = useMemo(() => all !== null && [...all.values()].every(m => !!m.backup_source), [all]);
  const [fallback, setFallback] = useState<{ sport: Sport; rows: FreshnessRow[]; heartbeat: number | null } | null>(null);
  useEffect(() => {
    if (!empty) return;
    let alive = true;
    // Döngü 30: sunucu nabzı da (0029; yoksa null → eski kural)
    Promise.all([dataSource.recentPastMatches(sport).catch(() => null), dataSource.syncHeartbeat(sport).catch(() => null)])
      .then(([rows, heartbeat]) => {
        if (alive && (rows || heartbeat != null)) setFallback({ sport, rows: rows ?? [], heartbeat });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // `all` değişince (öne gelme / yenileme yeni Map üretir) yedek de tazelenir
  }, [empty, sport, all]);

  const freshness: Freshness | null = useMemo(() => {
    if (!all) return null;
    if (!empty) return assessFreshness(all.values(), nowMs, paid);
    return fallback?.sport === sport ? assessFallback(fallback.rows, nowMs, paid, fallback.heartbeat) : null;
  }, [all, empty, fallback, sport, nowMs, paid]);

  const [, setDismissTick] = useState(0);
  const dismiss = useCallback(() => {
    dismissedAt.set(sport, freshness?.lastSyncMs ?? null);
    setDismissTick((n) => n + 1);
  }, [sport, freshness]);

  const visible = !!freshness && shouldShow(freshness, dismissedAt.has(sport) ? dismissedAt.get(sport) : undefined);
  return { freshness, visible, dismiss, nowMs };
}
