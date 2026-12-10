import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFollows } from '@/hooks/useFollows';
import { dataSource } from '@/lib/data';
import { istanbulDayStartMs } from '@/lib/days';
import { nightCardVisibleAt, nightGames, nightWindow } from '@/lib/nightRecap';
import { PREVIEW_MODE } from '@/lib/supabase';
import type { Match, NbaRecap } from '@/lib/types';

/**
 * F1 "Gece ne oldu?" (ana ekran): takip edilen NBA takımlarının gece biten maçları + özetleri (nba_game_recaps).
 * Görünürlük (tasarım tur 7): yalnız takip edilen NBA takımı gece oynadıysa; TSİ öğle 12:00'den sonra gizli.
 * Saat ve pencere cihaz saatine değil TSİ'ye (Europe/Istanbul) göre (Döngü 16 bulgu 2; sunucudaki digestWindow ile
 * aynı): [dün 12:00 TSİ, bugün 12:00 TSİ).
 * Veri (Döngü 16 bulgu 3): ana liste NBA'dayken ekranın yüklü verisi kullanılır (ek maç sorgusu yok); değilken yalnız
 * takip edilen takımların biten maçları için dar sorgu (listNightNba). Maçlar bilinmeden kart çizilmez (iskelet
 * görünüp kaybolmaz); skor önce, özet sonra gelir. refresh(): aşağı çekip yenileme ve odak.
 * Önizleme: `?digest=1` saat kapısını ve pencereyi kaldırır (son 24 saat).
 */
export type NightRecapState =
  | { status: 'hidden' }
  | { status: 'error'; retry: () => void }
  | {
      status: 'ready';
      games: Match[];
      recaps: Map<number, NbaRecap>;
      retry: () => void;
    };

const previewForced = () => PREVIEW_MODE && /[?&]digest=1(?:&|$)/.test(globalThis.location?.search ?? '');

const HIDDEN: NightRecapState = { status: 'hidden' };
const EMPTY = new Map<number, NbaRecap>();

type Loaded = {
  key: string;
  games: Match[] | null;
  recaps: Map<number, NbaRecap> | null;
  failed: boolean;
};

/**
 * screenNba: ana liste NBA'dayken yüklü maçlar (yoksa null → dar sorgu). refreshKey değişince (yenileme / odak)
 * veriler yeniden okunur.
 */
export function useNightRecap(screenNba: Iterable<Match> | null, refreshKey = 0): NightRecapState {
  const { teams } = useFollows();
  const teamKey = useMemo(
    () =>
      [...teams.values()]
        .filter((t) => t.sport_type === 'nba')
        .map((t) => t.team_id)
        .sort((a, b) => a - b)
        .join(','),
    [teams],
  );
  const forced = previewForced();
  const now = new Date().getTime(); // odak / yenilemede yeniden çizilir (refreshKey)
  const visible = teamKey !== '' && nightCardVisibleAt(now, forced, istanbulDayStartMs);
  const { from: winFrom, to: winTo } = nightWindow(now, forced, istanbulDayStartMs);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const loadKey = `${teamKey}|${refreshKey}|${attempt}`;

  // Ekran verisinden türetilen maçlar (NBA seçiliyken): ek sorgu yok
  const screenGames = useMemo(() => {
    if (!screenNba || !visible) return null;
    return nightGames(screenNba, new Set(teamKey.split(',').map(Number)), { from: winFrom, to: winTo });
  }, [screenNba, visible, teamKey, winFrom, winTo]);
  const screenIds = screenGames?.map((g) => g.fixture_id).join(',') ?? null;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const ids = new Set(teamKey.split(',').map(Number));
    (async () => {
      try {
        let games: Match[] | null = null;
        if (screenIds === null) {
          const win = nightWindow(Date.now(), forced, istanbulDayStartMs);
          games = nightGames(await dataSource.listNightNba([...ids], win.from, win.to), ids, win);
        }
        const fixtureIds = screenIds !== null ? (screenIds ? screenIds.split(',').map(Number) : []) : games!.map((g) => g.fixture_id);
        if (alive) setLoaded({ key: loadKey, games, recaps: null, failed: false });
        const recaps = fixtureIds.length ? await dataSource.getNbaRecaps(fixtureIds) : new Map<number, NbaRecap>();
        if (alive) setLoaded({ key: loadKey, games, recaps, failed: false });
      } catch {
        if (alive)
          setLoaded((l) => ({
            key: loadKey,
            games: l?.key === loadKey ? l.games : null,
            recaps: null,
            failed: true,
          }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [visible, teamKey, loadKey, screenIds, forced]);

  const cur = loaded?.key === loadKey ? loaded : null;
  const games = visible ? (screenGames ?? cur?.games ?? null) : null;
  const failed = visible && !!cur?.failed;
  const recaps = cur?.recaps ?? loaded?.recaps ?? EMPTY;
  // Kararlı nesne: NightRecapCard memo'su yalnız gerçek değişiklikte yeniden çizer (Döngü 16 bulgu 6)
  return useMemo<NightRecapState>(() => {
    if (!visible) return HIDDEN;
    if (failed && !games?.length) return { status: 'error', retry };
    // Maçlar henüz bilinmiyor ya da yok: kart çizilmez (iskelet görünüp kaybolmasın)
    if (!games || !games.length) return HIDDEN;
    // Skor önce: özet gelene kadar (ya da özet okunamazsa) yalnız skor satırları
    return { status: 'ready', games, recaps, retry };
  }, [visible, failed, games, recaps, retry]);
}
