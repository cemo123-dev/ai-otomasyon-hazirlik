// pg_cron ile çağrılır (bkz. 0004_quota.sql, 0026_smart_scheduler.sql):
//   mode=tick     → (F12b, 0026) her 5 dk; DB'deki maçlara bakar, pencere yoksa API'ye GİTMEZ. Pencerede
//                   aralık kalan NBA kotasına göre 4-30 dk + olay anları (başlama / devre arası / bitiş);
//                   karar saf _shared/scheduler.ts'te. 0026 kurulmadıysa `no_state` döner (API yok).
//   mode=live     → canlı NBA skorları + yeni bitenler (0004 ritmi; elle tetikleme ve GERİ DÖNÜŞ için aynen durur)
//   mode=schedule → günde 1 kez dün/bugün/yarın fikstürü
// Her iki modda da biten ve istatistiği olmayan maçlar için kutu skoru çekilip
// ön-hesaplama motoru (nbaMetrics.ts) çalıştırılır; teaser şablonla yazılır (0 token).
// API-NBA kotası futboldan ayrıdır (her biri 100/gün): isteğe bağlı çekimler NBA'in kendi kota bekçisine (hasNbaQuota) tabidir.
import { buildNbaTeaser, pickTopPlayers, type NbaMatchRow } from '../_shared/nbaAnalysis.ts';
import {
  hasNbaQuota,
  lastNbaQuota,
  mapGame,
  mapPlayers,
  mapTeamBoxes,
  isNbaSuspended,
  NBA_PAID,
  nbaGet,
  seedNbaQuota,
  toGameId,
} from '../_shared/nbaApi.ts';
import { boxScoreToStore, isMissingBoxColumn } from '../_shared/nbaBox.ts';
import { stampHeartbeat } from '../_shared/heartbeat.ts';
import { DEFAULT_RESERVES, envNumber, utcDay } from '../_shared/quota.ts';
import { loadStuckCandidates, loadStuckFails, refreshStuck, saveStuckFails, stuckLimit, stuckRotateMs } from '../_shared/stuckFixtures.ts';
import {
  candidateHorizon,
  cfgFor,
  decidePoll,
  DEFAULT_CFG,
  effectiveRemaining,
  parseMilestones,
  shouldEnrichOnly,
} from '../_shared/scheduler.ts';
import { claimEnrich, claimPoll, loadCandidates, logPoll, readSyncState, recordRemaining, recordState } from '../_shared/syncState.ts';
import { mirrorNbaLogos, withMirroredLogos } from '../_shared/logoMirror.ts';
import { computeNbaMetrics, type NbaPlayerLine } from '../_shared/nbaMetrics.ts';
import { runNbaAlerts } from '../_shared/alertStore.ts';
import { admin, authorized, json } from '../_shared/supabaseAdmin.ts';
import { syncNbaBackup } from '../_shared/nbaBackup.ts';
import { followTeamFixtures, notifyKickoffs } from '../_shared/teamEvents.ts';

const KEY = Deno.env.get('API_FOOTBALL_KEY')!; // api-sports anahtarı NBA için de geçerli
/**
 * Seri alarmı dakikalık skor görüntüsü ister: yalnız API_NBA_PAID=1 (NBA'in kendi planı; futbol
 * bayrağı API_FOOTBALL_PAID burada okunmaz — Pro futbol NBA kota bekçisini kapatmasın, bkz. paidFlags.ts)
 */
const PAID = NBA_PAID;
/** Tek çalıştırmada kutu skoru çekilecek en fazla maç (maç başına 2 istek) */
const MAX_ENRICH = Number(Deno.env.get('NBA_MAX_ENRICH') ?? 3);
/** Tek çalıştırmada box score'u geri doldurulacak en fazla maç (maç başına 1 istek) */
const MAX_BOX_BACKFILL = Number(Deno.env.get('NBA_MAX_BOX_BACKFILL') ?? 3);
/** Geri doldurma isteğe bağlı: NBA_QUOTA_RESERVE'e ek olarak NBA günlük sabit işleri (fikstür, canlı) için bu kadar istek bırakılır */
const BOX_BACKFILL_RESERVE = envNumber(Deno.env.get('NBA_BOX_BACKFILL_RESERVE'), DEFAULT_RESERVES.nbaBoxBackfill);
/** API-NBA ücretsiz günlük kota (UTC gece yarısı sıfırlanır ⚠ panoda doğrula); tick yalnız "dünkü değer" görünce varsayar */
const NBA_DAILY_LIMIT = envNumber(Deno.env.get('NBA_DAILY_LIMIT'), 100);
/**
 * F12b NBA ayarı. Olay anları ⚠ AYARLANABİLİR: secret NBA_TICK_MILESTONES (ör. "5,75,140,155"; dk, başlamadan
 * sonra). İlk hafta sync_poll_log ile doğrulanır (devre arası ~+70..+85, bitiş ~+135..+155).
 */
const TICK_CFG = cfgFor('nba', {
  milestonesMin: parseMilestones(Deno.env.get('NBA_TICK_MILESTONES'), DEFAULT_CFG.nba.milestonesMin),
});

const edgeRuntime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;

Deno.serve(async (req) => {
  if (!(await authorized(req))) return json({ error: 'unauthorized' }, 401);
  const { mode = 'live' } = await req.json().catch(() => ({}));
  const backup = () => syncNbaBackup().catch(() => 'provider_failed');
  if (mode === 'backup' || Deno.env.get('NBA_BACKUP_ONLY') === '1') {
    const result = await backup();
    return json({ mode: 'backup', result });
  }

  const run = mode === 'tick'
    ? nbaTick()
    : (mode === 'schedule' ? syncSchedule() : syncLive())
      .then(async (r) => ({ ...r, enriched: await enrichFinished(), logos: await mirrorLogosSafe(), quota: lastNbaQuota() }))
      // Döngü 30: sunucu nabzı — API'den en az bir yanıt alınan başarılı çalışmada (pencere boş olsa da)
      .then(async (r) => ((r as { apiOk?: boolean }).apiOk !== false && (await stampHeartbeat(admin, 'nba')), r))
      // Tick dışı çalıştırmanın harcadığı kota da sonraki tick'in bütçesine yansısın (0026 yoksa sessiz)
      .then(async (r) => (await recordRemaining('nba', r.quota), r));
  const primary = run
    .then((r) => console.log(`[sync-nba] ${mode} ok`, JSON.stringify(r)))
    .catch((e) => console.error(`[sync-nba] ${mode} HATA`, e instanceof Error ? e.message : e));
  const task = mode === 'tick' && Deno.env.get('BALLDONTLIE_API_KEY')?.trim()
    ? Promise.all([primary, backup().then(result => console.log('[nba-backup]', result))])
    : primary;

  if (edgeRuntime) {
    edgeRuntime.waitUntil(task);
    return json({ ok: true, accepted: true, mode }, 202);
  }
  await task;
  return json({ ok: true, mode });
});

async function upsert(rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  // Veri tazeliği: kaynak şu an kontrol edildi (uygulamada "Son güncelleme HH:MM")
  const now = new Date().toISOString();
  const { error } = await admin
    .from('matches')
    .upsert((await withMirroredLogos(rows)).map((r) => ({ ...r, updated_at: now })), { onConflict: 'fixture_id' });
  if (error) throw error;
}

/** Logo kopyalama API kotası harcamaz; hata senkronu durdurmaz */
async function mirrorLogosSafe() {
  try {
    return await mirrorNbaLogos();
  } catch (e) {
    console.warn('[sync-nba] logo kopyalama atlandı:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * F12b tick (0026 `nba-sync-tick`, her 5 dk). Maç penceresi yoksa 0 API isteği. Yoklama varsa bugünkü
 * live zinciriyle aynı iş (canlı + zenginleştirme + logo). Yoklama yoksa ve biten maçın kutu skoru eksikse
 * en sık 30 dk'da bir yalnız zenginleştirme (canlı liste isteği harcanmaz).
 */
async function nbaTick() {
  const now = Date.now();
  const state = await readSyncState('nba');
  if (!state) return { tick: 'no_state' }; // 0026 kurulmadı: API çağrılmaz
  // Yeni Edge örneği: bekçiyi sync_state'teki bugünkü değerle başlat (sıcak örneğin kendi değeri korunur)
  if (lastNbaQuota() === null && state.remaining !== null && state.remainingAtMs !== null && utcDay(state.remainingAtMs) === utcDay(now)) {
    seedNbaQuota(state.remaining, state.remainingAtMs);
  }
  const remaining = effectiveRemaining({
    memory: lastNbaQuota(),
    stored: state.remaining,
    storedAtMs: state.remainingAtMs,
    nowMs: now,
    dailyLimit: NBA_DAILY_LIMIT,
  });
  const candidates = await loadCandidates('nba', candidateHorizon(now, TICK_CFG)); // bulgu 7: gece yarısı sonrası ilk dakikalar
  if (!candidates) return { tick: 'no_state' };
  const d = decidePoll({ sport: 'nba', nowMs: now, lastPollMs: state.lastPollMs, remaining, candidates, paid: PAID, cfg: TICK_CFG });
  // Kayda yalnız API'den öğrenilmiş değer yazılır (varsayılan 100 yazılmaz)
  await recordState('nba', d, lastNbaQuota());
  const next = d.nextDueMs === null ? null : new Date(d.nextDueMs).toISOString();

  if (!d.poll) {
    if (shouldEnrichOnly({ nowMs: now, lastEnrichMs: state.lastEnrichMs, candidates, cfg: TICK_CFG })
      && (await claimEnrich('nba', TICK_CFG.enrichGapMin * 60 - 30))) {
      const before = lastNbaQuota();
      const enriched = await enrichFinished();
      const after = lastNbaQuota();
      await recordRemaining('nba', after);
      await logPoll('nba', 'enrich', null, before, after, null);
      return { tick: d.reason, enrich_only: true, enriched, gap: d.gapMin, next, quota: after };
    }
    return { tick: d.reason, gap: d.gapMin, next, budget: d.budget, windows: d.activeWindows };
  }

  // Ücretli NBA (API_NBA_PAID=1) dakikalık cron'a izin verir; ücretsizde iki yoklama arası en az ~3,5 dk
  const minGapSec = PAID ? 50 : TICK_CFG.minGapMin * 60 - 30;
  if (!(await claimPoll('nba', minGapSec, d.reason))) return { tick: 'claimed_elsewhere' };
  const before = lastNbaQuota();
  const r = await syncLive();
  await stampHeartbeat(admin, 'nba'); // Döngü 30: yoklama başarılı (askıda syncLive fırlatır, buraya gelinmez)
  const enriched = await enrichFinished();
  const logos = await mirrorLogosSafe();
  const after = lastNbaQuota();
  await recordState('nba', d, after);
  await logPoll('nba', d.reason, d.gapMin, before, after, r.live);
  return { tick: d.reason, gap: d.gapMin, next, ...r, enriched, logos, quota: after };
}

const utcDate = (iso: string | Date) => new Date(iso).toISOString().slice(0, 10);

async function syncSchedule() {
  const day = (offset: number) => utcDate(new Date(Date.now() + offset * 86400_000));
  let count = 0;
  const skipped: string[] = [];
  let datesOk = 0;
  for (const date of [day(-1), day(0), day(1)]) {
    try {
      const rows = (await nbaGet(`/games?date=${date}`, KEY)).map(mapGame);
      datesOk++;
      await upsert(rows);
      count += rows.length;
      await followTeamFixtures(rows.filter((r) => r.status_short === 'NS').map((r) => r.fixture_id));
    } catch (e) {
      if (isNbaSuspended(e)) throw e; // Döngü 25: askıda kalan tarihler denenmez
      skipped.push(`${date}: ${e instanceof Error ? e.message : e}`);
    }
  }
  // Döngü 28: başlama saati geçmiş, hiç kontrol edilmemiş NS maçlar (ertelenen / askıda kalan) bir kez games?id= ile
  // (en çok 3 istek/çalıştırma, NBA kota bekçisi; API yine NS dönse de updated_at ilerler → tekrar istenmez)
  const stuck = await refreshStuckNba();
  return { scheduled: count, skipped, stuck, apiOk: datesOk > 0 };
}

async function refreshStuckNba() {
  const nowMs = Date.now();
  return await refreshStuck({
    limit: stuckLimit('nba', PAID, Deno.env.get('STUCK_REFRESH_MAX')),
    rotateMs: stuckRotateMs('nba', PAID),
    nowMs,
    isFatal: isNbaSuspended,
    warn: (m) => console.warn(`[sync-nba] ${m}`),
    load: () => loadStuckCandidates(admin, 'nba', nowMs), // Döngü 30: 0029 SQL süzgeci (yoksa eski sorgu)
    // Döngü 35: kalıcı yazım hatası alan id'ler 3 gün baş yuvalarından geri atılır (app_config, migration yok)
    loadFails: () => loadStuckFails(admin, 'nba'),
    saveFails: (m) => saveStuckFails(admin, 'nba', m),
    fetch: async (ids) => {
      const rows: { fixture_id: number }[] = [];
      const attempted: number[] = [];
      for (const id of ids) {
        if (!hasNbaQuota()) break;
        try {
          rows.push(...(await nbaGet(`/games?id=${toGameId(id)}`, KEY)).map(mapGame));
          attempted.push(id);
        } catch (e) {
          if (isNbaSuspended(e)) throw e;
          console.warn('[sync-nba] takılı maç isteği atlandı:', e instanceof Error ? e.message : e);
          break;
        }
      }
      return { rows, attempted };
    },
    write: (rows) => upsert(rows as Record<string, unknown>[]),
    touch: async (ids) => {
      const { error } = await admin.from('matches').update({ updated_at: new Date().toISOString() }).in('fixture_id', ids);
      if (error) console.warn('[sync-nba] takılı maç damgası yazılamadı:', error.message);
    },
  });
}

async function syncLive() {
  // 1) Canlı maçlar (1 istek). Plan "live" parametresini kapatmışsa bugünün tarih sorgusuna düş.
  let games;
  try {
    games = await nbaGet('/games?live=all', KEY);
  } catch (e) {
    if (isNbaSuspended(e)) throw e; // Döngü 25 (test-raporu Döngü 19 bulgu 3): askıda tarih sorgusu yedeği yok
    console.warn('[sync-nba] live=all kullanılamadı, tarih sorgusuna geçiliyor:', e instanceof Error ? e.message : e);
    games = (await nbaGet(`/games?date=${utcDate(new Date())}`, KEY)).filter((g) => g.status?.short === 2);
  }
  const live = games.map(mapGame);
  await upsert(live);
  // "Maç başladı": yalnız 1. çeyrekte yakalanan maçlar
  const kickoffs = await notifyKickoffs(live.filter((r) => r.status_short === 'LIVE'), 'nba', 1);

  // 2) DB'de canlı görünen ama listeden düşen maçlar → bitmiş olabilir.
  //    Maç başına 1 istek yerine, başlama tarihine göre gün başına 1 istekle güncellenir.
  const liveIds = new Set(live.map((r) => r.fixture_id));
  const { data: dbLive, error } = await admin
    .from('matches')
    .select('fixture_id, kickoff_at')
    .eq('sport_type', 'nba')
    .in('status_short', ['LIVE', 'HT']);
  if (error) throw error;
  const gone = (dbLive ?? []).filter((r) => !liveIds.has(r.fixture_id as number));
  const goneIds = new Set(gone.map((r) => r.fixture_id as number));
  const dates = [...new Set(gone.map((r) => utcDate(r.kickoff_at as string)))];
  for (const date of dates) {
    const rows = (await nbaGet(`/games?date=${date}`, KEY)).map(mapGame).filter((r) => goneIds.has(r.fixture_id));
    await upsert(rows);
  }
  // Akıllı alarm: NBA seri alarmı (ek istek yok, canlı skorlar zaten çekildi)
  const alerts = PAID ? await runNbaAlerts(live as Parameters<typeof runNbaAlerts>[0]) : 0;
  return { live: live.length, refreshed: gone.length, date_requests: dates.length, alerts, kickoffs };
}

/** Biten ama istatistiği olmayan maçlar: kutu skoru + ön-hesaplama + şablon teaser */
async function enrichFinished() {
  const since = new Date(Date.now() - 2 * 86400_000).toISOString();
  const { data, error } = await admin
    .from('matches')
    .select('fixture_id, home_team, away_team, home_score, away_score, status_short, period_scores')
    .eq('sport_type', 'nba')
    .eq('status_short', 'FT')
    .is('stats', null)
    .gte('kickoff_at', since)
    .order('kickoff_at', { ascending: false })
    .limit(MAX_ENRICH);
  if (error) throw error;

  let done = 0;
  // Bu çalıştırmada oyuncu verisi zaten istenen maçlar geri doldurmada tekrar istenmez
  const tried = new Set<number>();
  for (const m of data ?? []) {
    // Her maç 2 istek ister; NBA kota rezervinin altına inilecekse dur
    if (!hasNbaQuota(2)) {
      console.warn('[sync-nba] kota rezervi korunuyor; kalan maç istatistikleri sonraki çalıştırmaya kaldı');
      break;
    }
    const gameId = toGameId(m.fixture_id);
    try {
      const boxes = mapTeamBoxes(await nbaGet(`/games/statistics?id=${gameId}`, KEY), m.home_team);
      if (!boxes) continue;
      const players = mapPlayers(await nbaGet(`/players/statistics?game=${gameId}`, KEY), m.home_team);
      const periods = (m.period_scores as { home: number[]; away: number[] } | null) ?? { home: [], away: [] };
      const metrics = computeNbaMetrics(
        { home: boxes.home, away: boxes.away, periods, players },
        { home: m.home_team, away: m.away_team },
      );
      const row: NbaMatchRow = {
        fixture_id: m.fixture_id,
        home_team: m.home_team,
        away_team: m.away_team,
        home_score: m.home_score,
        away_score: m.away_score,
        status_short: m.status_short,
        stats: { home: boxes.home, away: boxes.away, metrics },
        top_players: pickTopPlayers(players),
      };
      const { error: upErr } = await admin
        .from('matches')
        .update({ stats: row.stats, top_players: row.top_players, summary_teaser: buildNbaTeaser(row) })
        .eq('fixture_id', m.fixture_id);
      if (upErr) throw upErr;
      // Oyuncu verisi maç bitiminde gecikebilir: boşsa işaretlenmez, sonraki çalıştırmada geri doldurma bir kez dener
      tried.add(m.fixture_id);
      await storeBoxScore(m.fixture_id, players, false);
      done++;
    } catch (e) {
      if (isNbaSuspended(e)) throw e; // askıda diğer maçlar ve geri doldurma denenmez
      console.warn(`[sync-nba] ${m.fixture_id} istatistik atlandı:`, e instanceof Error ? e.message : e);
    }
  }
  return done + (await backfillBoxScores(MAX_BOX_BACKFILL, tried));
}

/**
 * Box score ayrı yazılır: 0014 yoksa yalnız uyarı (senkron durmaz).
 * markEmpty: oyuncu verisi boşsa [] yazılır ("denendi" işareti; tekrar istenmez).
 * Dönüş: 'stored' = dolu yazıldı, 'empty' = boş (işaretlendi ya da atlandı), 'no-column' = 0014 yok
 */
async function storeBoxScore(fixtureId: number, players: NbaPlayerLine[], markEmpty: boolean): Promise<'stored' | 'empty' | 'no-column'> {
  const box = boxScoreToStore(players, markEmpty);
  if (!box) return 'empty';
  const { error } = await admin.from('matches').update({ box_score: box }).eq('fixture_id', fixtureId);
  if (isMissingBoxColumn(error)) {
    console.warn('[sync-nba] 0014_nba_box.sql kurulmamış; box score atlandı');
    return 'no-column';
  }
  if (error) console.warn(`[sync-nba] ${fixtureId} box score yazılamadı:`, error.message);
  return box.length ? 'stored' : 'empty';
}

/**
 * Önceden işlenmiş (istatistiği olan) ama box score'u olmayan son 3 günün maçları:
 * yalnız oyuncu istatistiği çekilir (maç başına 1 istek). Kota bekçisi NBA'in kendi sabit işleri için
 * küçük bir pay bırakır (BOX_BACKFILL_RESERVE); boş yanıt [] ile işaretlenir ve sayaca katılmaz.
 */
async function backfillBoxScores(limit: number, skip: Set<number>): Promise<number> {
  if (limit <= 0) return 0;
  const since = new Date(Date.now() - 3 * 86400_000).toISOString();
  const { data, error } = await admin
    .from('matches')
    .select('fixture_id, home_team')
    .eq('sport_type', 'nba')
    .eq('status_short', 'FT')
    .not('stats', 'is', null)
    .is('box_score', null)
    .gte('kickoff_at', since)
    .order('kickoff_at', { ascending: false })
    .limit(limit + skip.size);
  if (error) {
    if (!isMissingBoxColumn(error)) console.warn('[sync-nba] box score geri doldurma sorgusu:', error.message);
    return 0;
  }
  let n = 0;
  for (const m of (data ?? []).filter((x) => !skip.has(x.fixture_id)).slice(0, limit)) {
    if (!hasNbaQuota(1 + BOX_BACKFILL_RESERVE)) break;
    try {
      const players = mapPlayers(await nbaGet(`/players/statistics?game=${toGameId(m.fixture_id)}`, KEY), m.home_team);
      const r = await storeBoxScore(m.fixture_id, players, true);
      if (r === 'no-column') break;
      if (r === 'stored') n++;
    } catch (e) {
      if (isNbaSuspended(e)) throw e;
      console.warn(`[sync-nba] ${m.fixture_id} box score geri doldurma atlandı:`, e instanceof Error ? e.message : e);
    }
  }
  return n;
}
