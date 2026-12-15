import { useEffect, useState } from 'react';
import { dataSource } from '@/lib/data';
import { teamWeekRowLimit, teamWeekView, type TeamWeekView } from '@/lib/teamWeek';
import type { FollowedTeam, Sport } from '@/lib/types';

/**
 * F15 "Takımının haftası" (Döngü 36): seçili sporda takip edilen takımlardan biri için kart durumu.
 * Tek dar sorgu (listTeamWeek: [şimdi − 7 gün, şimdi + 7 gün]); hata → kart gizli (sessiz, ana listeyi etkilemez).
 * Takım seçimi: son 7 günde biten maçı olanlardan en son oynayan (eşitlikte ada göre). Hiçbiri 'ok' değilse ve biri
 * bayatsa 'stale' (nötr not). Push YOK (pazarlama kararı: önce kart).
 */
/** `partial` (Döngü 37): sorgu satır sınırına ulaştı → liste kesilmiş olabilir, kart "eksik olabilir" der */
export type TeamWeekCardState =
  | { kind: 'hidden' }
  | { kind: 'stale'; team: FollowedTeam }
  | { kind: 'ok'; team: FollowedTeam; view: Extract<TeamWeekView, { kind: 'ok' }>; partial?: boolean };

const DAY = 86_400_000;
const HIDDEN: TeamWeekCardState = { kind: 'hidden' };

export function pickTeamWeek(teams: FollowedTeam[], rows: Parameters<typeof teamWeekView>[1], nowMs: number): TeamWeekCardState {
  let best: TeamWeekCardState = { kind: 'hidden' };
  let bestLast = -Infinity;
  let stale: FollowedTeam | null = null;
  for (const t of [...teams].sort((a, b) => a.team_name.localeCompare(b.team_name, 'tr'))) {
    const v = teamWeekView({ name: t.team_name, id: t.team_id }, rows, nowMs);
    if (v.kind === 'stale') stale ??= t;
    if (v.kind !== 'ok') continue;
    const last = Date.parse(v.week.items[v.week.items.length - 1].kickoff_at);
    if (last > bestLast) {
      best = { kind: 'ok', team: t, view: v };
      bestLast = last;
    }
  }
  if (best.kind === 'hidden' && stale) return { kind: 'stale', team: stale };
  return best;
}

export function useTeamWeek(sport: Sport, teams: Map<string, FollowedTeam>, refreshKey: number): TeamWeekCardState {
  // Durum hangi spor + takım kümesi için üretildiyse onunla saklanır: spor değişince eski kart bir an bile görünmez
  const [state, setState] = useState<{ tag: string; v: TeamWeekCardState }>({ tag: '', v: HIDDEN });
  const mine = [...teams.values()].filter((t) => t.sport_type === sport);
  const key = mine
    .map((t) => t.team_id)
    .sort((a, b) => a - b)
    .join(',');
  useEffect(() => {
    let alive = true;
    const list = [...teams.values()].filter((t) => t.sport_type === sport);
    if (!list.length) return;
    const now = Date.now();
    const tag = `${sport}|${key}`;
    dataSource
      .listTeamWeek(
        sport,
        list.map((t) => t.team_id),
        now - 7 * DAY,
        now + 7 * DAY,
      )
      .then((rows) => {
        if (!alive) return;
        const v = pickTeamWeek(list, rows, Date.now());
        const partial = rows.length >= teamWeekRowLimit(Math.min(list.length, 20));
        setState({ tag, v: v.kind === 'ok' && partial ? { ...v, partial } : v });
      })
      .catch(() => alive && setState({ tag, v: HIDDEN }));
    return () => {
      alive = false;
    };
    // key: takip edilen takım kümesi; teams nesnesi her render'da yeni olabilir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sport, key, refreshKey]);
  // Takip edilen takım kalmadıysa eski durum gösterilmez (efektte setState yok)
  return mine.length && state.tag === `${sport}|${key}` ? state.v : HIDDEN;
}
