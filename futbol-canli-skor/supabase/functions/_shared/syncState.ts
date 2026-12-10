/**
 * F12b zamanlayıcı durumu (I/O; karar mantığı saf `scheduler.ts`'te). Tablolar ve RPC'ler: 0026_smart_scheduler.sql.
 * 0026 kurulmadıysa (tablo/RPC yok) okumalar null/boş, sahiplenmeler false döner ve `console.warn` yazar:
 * tick bu durumda API'yi ÇAĞIRMAZ (`no_state`). Yazma hataları senkronu durdurmaz.
 */
import { type Candidate, candidateFromRow, type PollDecision, type Sport } from './scheduler.ts';
import { admin } from './supabaseAdmin.ts';

export type SyncState = {
  lastPollMs: number | null;
  lastEnrichMs: number | null;
  remaining: number | null;
  remainingAtMs: number | null;
};

const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

const warn = (what: string, e: { message?: string } | null | undefined) =>
  console.warn(`[syncState] ${what} (0026 kurulu mu?):`, e?.message ?? 'satır yok');

export async function readSyncState(sport: Sport): Promise<SyncState | null> {
  const { data, error } = await admin
    .from('sync_state')
    .select('last_poll_at, last_enrich_at, remaining, remaining_at')
    .eq('sport', sport)
    .maybeSingle();
  if (error || !data) {
    warn(`sync_state okunamadı (${sport})`, error);
    return null;
  }
  return {
    lastPollMs: ms(data.last_poll_at),
    lastEnrichMs: ms(data.last_enrich_at),
    remaining: typeof data.remaining === 'number' ? data.remaining : null,
    remainingAtMs: ms(data.remaining_at),
  };
}

/** [şimdi − 8 sa, untilMs] arasında başlayan maçlar (takip ve detay ihtiyacıyla) */
export async function loadCandidates(sport: Sport, untilMs: number): Promise<Candidate[] | null> {
  const { data, error } = await admin.rpc('sync_candidates', { p_sport: sport, p_until: new Date(untilMs).toISOString() });
  if (error) {
    warn('sync_candidates', error);
    return null;
  }
  return ((data ?? []) as Parameters<typeof candidateFromRow>[0][])
    .map(candidateFromRow)
    .filter((c): c is Candidate => c !== null);
}

/** Atomik sahiplenme: çakışan iki tick'ten yalnız biri API'yi çağırır */
export async function claimPoll(sport: Sport, minGapSec: number, reason: string): Promise<boolean> {
  const { data, error } = await admin.rpc('claim_sync_poll', { p_sport: sport, p_min_gap_sec: Math.round(minGapSec), p_reason: reason });
  if (error) warn('claim_sync_poll', error);
  return !error && data === true;
}

export async function claimEnrich(sport: Sport, minGapSec: number): Promise<boolean> {
  const { data, error } = await admin.rpc('claim_sync_enrich', { p_sport: sport, p_min_gap_sec: Math.round(minGapSec) });
  if (error) warn('claim_sync_enrich', error);
  return !error && data === true;
}

/** Karar ve kota kaydı (remaining null ise eski değer korunur) */
export async function recordState(sport: Sport, d: PollDecision, remaining: number | null): Promise<void> {
  const { error } = await admin.rpc('record_sync_state', {
    p_sport: sport,
    p_reason: d.reason,
    p_gap_min: d.gapMin === null ? null : Math.round(d.gapMin * 10) / 10,
    p_next_due_at: d.nextDueMs === null ? null : new Date(d.nextDueMs).toISOString(),
    p_remaining: remaining,
  });
  if (error) warn('record_sync_state', error);
}

/** Yalnız kalan kota (tick dışı çalıştırmalar: fikstür, elle live) — sonraki tick'in bütçesi tazelensin */
export async function recordRemaining(sport: Sport, remaining: number | null): Promise<void> {
  if (remaining === null) return;
  const now = new Date().toISOString();
  const { error } = await admin
    .from('sync_state')
    .update({ remaining, remaining_at: now, updated_at: now })
    .eq('sport', sport);
  // 0026 yoksa sessiz geç (eski cron'la çalışan sürüm)
  if (error && !/sync_state/.test(error.message ?? '')) warn('sync_state kota yazılamadı', error);
}

export async function logPoll(
  sport: Sport,
  reason: string,
  gapMin: number | null,
  before: number | null,
  after: number | null,
  liveCount: number | null,
): Promise<void> {
  const { error } = await admin.rpc('log_sync_poll', {
    p_sport: sport,
    p_reason: reason,
    p_gap_min: gapMin === null ? null : Math.round(gapMin * 10) / 10,
    p_before: before,
    p_after: after,
    p_live: liveCount,
  });
  if (error) warn('log_sync_poll', error);
}
