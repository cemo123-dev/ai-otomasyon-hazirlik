import { useCallback, useEffect, useState } from 'react';
import { dataSource } from '@/lib/data';
import { friendlyError } from '@/lib/errors';
import { pickStandingsTable, type StandingsTable } from '@/lib/standings';
import type { Match } from '@/lib/types';

export type StandingsState =
  | { kind: 'loading' }
  /** Ücretsiz veri planı: istek atılmaz (tablo yalnız ücretli planda güncellenir) */
  | { kind: 'not_paid' }
  /** Ligin tablosu yok / maçın grubu bulunamadı */
  | { kind: 'empty'; paid: boolean | null }
  | { kind: 'ready'; table: StandingsTable }
  | { kind: 'error'; message: string };

type Fetched = { key: string; table: StandingsTable | null } | { key: string; error: string };

/**
 * F10 Puan durumu (yalnız futbol). `paid`: useApiPaid('football'); false → istek yok, "ücretli veri planıyla gelir".
 * null (bilinmiyor) → yine okunur: veri varsa gösterilir. `enabled` false iken okunmaz.
 * Durum türetilir (efekt içinde eşzamanlı setState yok): yalnız çekim sonucu anahtarıyla saklanır.
 */
export function useStandings(match: Match | null, paid: boolean | null, enabled: boolean) {
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [version, setVersion] = useState(0);
  const leagueId = match?.sport_type === 'football' ? (match.league_id ?? null) : null;
  const homeId = match?.home_team_id ?? null;
  const awayId = match?.away_team_id ?? null;
  const active = enabled && paid !== false && leagueId !== null;
  const key = `${leagueId}:${homeId}:${awayId}:${version}`;

  useEffect(() => {
    if (!active || leagueId === null) return;
    let alive = true;
    dataSource
      .getStandings(leagueId)
      .then((rows) => {
        if (alive) setFetched({ key, table: pickStandingsTable(rows, homeId, awayId) });
      })
      .catch((e) => {
        if (alive) setFetched({ key, error: friendlyError(e, 'Puan durumu yüklenemedi. Tekrar dene.') });
      });
    return () => {
      alive = false;
    };
  }, [active, key, leagueId, homeId, awayId]);

  const retry = useCallback(() => setVersion((v) => v + 1), []);

  let state: StandingsState;
  if (paid === false) state = { kind: 'not_paid' };
  else if (leagueId === null) state = { kind: 'empty', paid };
  else if (!fetched || fetched.key !== key) state = { kind: 'loading' };
  else if ('error' in fetched) state = { kind: 'error', message: fetched.error };
  else state = fetched.table ? { kind: 'ready', table: fetched.table } : { kind: 'empty', paid };
  return { state, retry };
}
