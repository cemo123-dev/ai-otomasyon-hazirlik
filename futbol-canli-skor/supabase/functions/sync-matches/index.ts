// pg_cron ile çağrılır (bkz. 0002_pipeline.sql):
//   mode=live     → canlı maçların skor/dakika/olay/istatistikleri + yeni bitenler
//   mode=schedule → fikstür (ücretsiz: dün/bugün/yarın; ücretli: −1…+FIXTURE_DAYS_AHEAD) + biten maçların istatistikleri
//                   + F10 puan durumu (yalnız ücretli plan; lig+sezon başına ≤ 6 saatte 1, bkz. _shared/standings.ts)
// 0018 (Pro API): cron dakikalık tetikler ama app_config.api_paid false iken SQL yalnız ücretsiz takvim
// dakikalarında çağırır; cadence='paid' gelip API_FOOTBALL_PAID kapalıysa burada da ücretsiz takvime inilir.
// 3.39: secret açık olsa da /status planı ücretli göstermiyorsa (abonelik bitti) aynı ücretsiz yola inilir.
// Döngü 22 tek anahtar: Edge modu app_config.api_paid'den okunur (refreshPaidConfig; secret isteğe bağlı).
// [K-API] özellikleri app_config.football_features ile tek tek kapatılabilir (footballFeature).
import {
  apiGet,
  checkPaidPlan,
  footballFeature,
  isFootballSuspended,
  getFixturesByIds,
  hasQuotaForOptional,
  idsParamBlocked,
  hasQuotaForStatus,
  isTracked,
  lastQuotaRemaining,
  mapCore,
  mapDetails,
  mapPlayerMatchRows,
  MAX_SINGLE_FETCH,
  paidActive,
  paidConfigured,
  type PlanCheck,
  refreshPaidConfig,
} from '../_shared/apiFootball.ts';
import { runFootballAlerts } from '../_shared/alertStore.ts';
import { stampHeartbeat } from '../_shared/heartbeat.ts';
import { storeLineupFields } from '../_shared/lineups.ts';
import { budgetVerdict, estimateFootballDay } from '../_shared/footballBudget.ts';
import { planStateRecord, shouldWarnExpiry, utcDay } from '../_shared/quota.ts';
import { type StandingRow, standingsTargets, type StandingsTarget, syncStandings } from '../_shared/standings.ts';
import { loadStuckCandidates, loadStuckFails, refreshStuck, saveStuckFails, stuckLimit, stuckRotateMs } from '../_shared/stuckFixtures.ts';
import { admin, authorized, json } from '../_shared/supabaseAdmin.ts';
import { watchTransferFails } from '../_shared/transferWatch.ts';
import { fixtureDayOffsets, isMinutelyCadence, kickoffWindowMinutes, shouldRunSync, uniqueLocalDates } from '../_shared/syncUtils.ts';
import { followTeamFixtures, notifyKickoffs } from '../_shared/teamEvents.ts';
import { buildTeaser } from '../_shared/teaser.ts';
import { FINISHED, LIVE, type MatchRow } from '../_shared/types.ts';

import { footballBackup } from '../_shared/footballBackup.ts';
const KEY = Deno.env.get('API_FOOTBALL_KEY')!;
const TZ = 'Europe/Istanbul';

// Supabase Edge Runtime: yanıt döndükten sonra işin bitmesini bekler
const edgeRuntime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;

Deno.serve(async (req) => {
  if (!(await authorized(req))) return json({ error: 'unauthorized' }, 401);
  const { mode = 'live', cadence, slot } = await req.json().catch(() => ({}));
  // Döngü 35: taşıma kilidi izleme — API'den bağımsız (askıda/atlanan çalışmada da), yalnız schedule; throw etmez
  const backup = () => footballBackup().catch(() => console.error('[backup] sync failed'));
  if (mode === 'backup' || !KEY?.trim() || Deno.env.get('FOOTBALL_BACKUP_ONLY') === '1') {
    await backup();
    return json({ ok: true, mode: 'backup_only' });
  }
  const watch = mode === 'schedule' ? watchTransferFails(admin) : null;

  // 3.39 Üçüncü emniyet: secret açıkken /status planı doğrulanır (≤ 10 dk'da bir, kotaya sayılmaz). Abonelik
  // bittiyse paidActive() false olur → aşağıdaki ücretsiz takvim/rezerv yolu, DB api_paid true kalsa da.
  await refreshPaidConfig(admin);
  const check = await checkPaidPlan(KEY);
  if (check) await recordPlanState(check);
  const paid = paidActive();

  // İkinci emniyet (0018): DB "ücretli" dese de secret kapalıysa ücretsiz takvim dışında API'ye gidilmez
  if (!shouldRunSync({ mode: mode === 'schedule' ? 'schedule' : 'live', paid, cadence, slot, now: new Date() })) {
    const why = paidConfigured() ? 'ücretli plan doğrulanmadı ya da aktif değil (/status)' : 'ücretli mod kapalı (api_paid false)';
    console.log(`[sync-matches] ${mode} atlandı: ücretsiz plan takvimi dışında (${why})`);
    if (watch) await watch;
    return json({ ok: true, skipped: 'free_plan_cadence', mode });
  }

  // Ücretsiz planda istekler arası bekleme yüzünden iş ~1-2 dk sürebilir;
  // pg_net 60 sn'de zaman aşımına uğramasın diye hemen 202 dönülür, iş arka planda biter.
  const task = (mode === 'schedule' ? syncSchedule() : syncLive(isMinutelyCadence(paid, cadence)))
    // Döngü 30: sunucu nabzı — yalnız API'den en az bir yanıt alınan başarılı çalışmada (pencere boş olsa da)
    .then(async (r) => ((r as { apiOk?: boolean }).apiOk !== false && (await stampHeartbeat(admin, 'football')), r))
    .then(async r => {
      if ('skipped' in r && r.skipped.length) await backup();
      return r;
    })
    .then((r) => console.log(`[sync-matches] ${mode} ok`, JSON.stringify(r)))
    .catch(async (e) => {
      console.error('[sync-matches]', mode, e instanceof Error ? e.message : 'HATA');
      await backup();
    });

  const all = watch ? Promise.all([task, watch]) : task;
  if (edgeRuntime) {
    edgeRuntime.waitUntil(all);
    return json({ ok: true, accepted: true, mode }, 202);
  }
  await all;
  return json({ ok: true, mode });
});

async function syncSchedule() {
  const day = (offset: number) => new Date(Date.now() + offset * 86400_000).toLocaleDateString('en-CA', { timeZone: TZ });
  let count = 0;
  const skipped: string[] = [];
  const finishedIds: number[] = [];
  // F10: penceredeki takip edilen maçların lig+sezonları (puan durumu yalnız bunlar için çekilir)
  const tracked: unknown[] = [];

  // Ücretsiz: dün + bugün + yarın (plan yalnızca dar bir tarih aralığına izin verir).
  // Ücretli: −1…+FIXTURE_DAYS_AHEAD (varsayılan 7). Reddedilen tarih atlanır, diğerleri işlenir.
  const paid = paidActive();
  let datesOk = 0;
  for (const date of fixtureDayOffsets(paid, paid ? await fixtureDaysAheadRaw() : undefined).map(day)) {
    let fixtures;
    try {
      fixtures = (await apiGet(`/fixtures?date=${date}&timezone=${TZ}`, KEY)).filter(isTracked);
    } catch (e) {
      if (isFootballSuspended(e)) throw e; // Döngü 26: askıda kalan tarihler denenmez
      skipped.push(`${date}: ${e instanceof Error ? e.message : e}`);
      continue;
    }
    datesOk++;
    tracked.push(...fixtures);
    const rows = fixtures.map(mapCore);
    if (rows.length) {
      const { error } = await admin.from('matches').upsert(rows, { onConflict: 'fixture_id' });
      if (error) throw error;
    }
    count += rows.length;
    // Takımı takip edenler yeni maçlara otomatik bağlanır
    await followTeamFixtures(rows.filter((r) => r.status_short === 'NS').map((r) => r.fixture_id!));
    finishedIds.push(...rows.filter((r) => FINISHED.includes(r.status_short!)).map((r) => r.fixture_id!));
  }

  // Biten ama istatistiği olmayan maçlar: detay + şablon teaser (AI analizi istatistik ister)
  let enriched = 0;
  if (finishedIds.length) {
    const { data: missing, error } = await admin
      .from('matches')
      .select('fixture_id')
      .in('fixture_id', finishedIds)
      .is('stats', null);
    if (error) throw error;
    const ids = (missing ?? []).map((r) => r.fixture_id as number);
    if (ids.length) {
      const fetched = await getFixturesByIds(ids, KEY);
      const details = fetched.map((f) => {
        const row: Partial<MatchRow> = { ...mapCore(f), ...mapDetails(f) };
        row.summary_teaser = buildTeaser(row as MatchRow);
        return row;
      });
      if (details.length) {
        const { error: upErr } = await admin.from('matches').upsert(details, { onConflict: 'fixture_id' });
        if (upErr) throw upErr;
      }
      await storeLineupFields(admin, fetched); // 0013: kadro + puan (ayrı update; throw etmez)
      await storePlayerRows(fetched);
      enriched = details.length;
    }
  }

  // Döngü 28: başlama saati geçmiş, hiç kontrol edilmemiş NS fikstürler bir kez id ile tazelenir (askıda buraya gelinmez)
  const stuck = await refreshStuckFootball(paid);

  // F10 Puan durumu: yalnız ücretli plan (ücretsizde 0 istek), lig+sezon başına ≤ 6 saatte 1, kota rezervi korunur
  const targets = standingsTargets(tracked);
  const budget = paid ? logBudget(tracked, targets.length) : null;
  const standings = await syncStandings(targets, {
    paid: paid && footballFeature('standings'),
    hasQuota: () => hasQuotaForOptional(),
    claim: claimStandings,
    existingRows: existingStandingsRows,
    release: releaseStandings,
    fetch: (t) => apiGet(`/standings?league=${t.league_id}&season=${t.season}`, KEY),
    isFatal: isFootballSuspended,
    store: storeStandings,
  });
  return { scheduled: count, enriched, skipped, stuck, standings, budget, quota: lastQuotaRemaining(), apiOk: datesOk > 0 };
}

/**
 * Döngü 28 (test-raporu Döngü 20 bulgu 1): takılı NS fikstürler (_shared/stuckFixtures.ts). Ücretli: ids= partisi
 * (20 id/istek, en çok 40 id); ücretsiz: tekil id= (en çok 6/çalıştırma). Her istekten önce kota bekçisi.
 * Biten maç için detay + şablon teaser da yazılır (schedule zenginleştirmesiyle aynı).
 */
async function refreshStuckFootball(paid: boolean) {
  const nowMs = Date.now();
  let fetched: Parameters<typeof storeLineupFields>[1] = [];
  return await refreshStuck({
    limit: stuckLimit('football', paid, Deno.env.get('STUCK_REFRESH_MAX')),
    rotateMs: stuckRotateMs('football', paid),
    nowMs,
    isFatal: isFootballSuspended,
    warn: (m) => console.warn(`[sync-matches] ${m}`),
    load: () => loadStuckCandidates(admin, 'football', nowMs), // Döngü 30: 0029 SQL süzgeci (yoksa eski sorgu)
    // Döngü 35: kalıcı yazım hatası alan id'ler 3 gün baş yuvalarından geri atılır (app_config, migration yok)
    loadFails: () => loadStuckFails(admin, 'football'),
    saveFails: (m) => saveStuckFails(admin, 'football', m),
    fetch: async (ids) => {
      const fixtures: unknown[] = [];
      const attempted: number[] = [];
      const batch = !idsParamBlocked();
      const groups = batch ? Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20)) : ids.map((id) => [id]);
      for (const g of groups) {
        if (!hasQuotaForOptional()) break;
        try {
          fixtures.push(...(await apiGet(g.length > 1 ? `/fixtures?ids=${g.join('-')}` : `/fixtures?id=${g[0]}`, KEY)));
          attempted.push(...g);
        } catch (e) {
          if (isFootballSuspended(e)) throw e;
          console.warn('[sync-matches] takılı fikstür isteği atlandı:', e instanceof Error ? e.message : e);
          break; // ids reddi / ağ: kalanlar sonraki schedule'a
        }
      }
      fetched = fixtures as typeof fetched;
      const rows = (fixtures as Parameters<typeof mapCore>[0][]).map((f) => {
        const row: Partial<MatchRow> = { ...mapCore(f), ...mapDetails(f) };
        if (FINISHED.includes(row.status_short!)) row.summary_teaser = buildTeaser(row as MatchRow);
        return row as Partial<MatchRow> & { fixture_id: number };
      });
      return { rows, attempted };
    },
    write: async (rows) => {
      const { error } = await admin.from('matches').upsert(rows, { onConflict: 'fixture_id' });
      if (error) throw error;
      await storeLineupFields(admin, fetched); // 0013: kadro + puan (ayrı update; throw etmez)
    },
    touch: async (ids) => {
      const { error } = await admin.from('matches').update({ updated_at: new Date().toISOString() }).in('fixture_id', ids);
      if (error) console.warn('[sync-matches] takılı fikstür damgası yazılamadı:', error.message);
    },
  });
}

/**
 * Döngü 22: bugünün ve yarının (UTC) tahmini istek sayısı (footballBudget.ts). Fikstürün zaten çekilmiş verisinden;
 * ek istek yok. Tahmin × 1,5 + 500 rezerv 7.500'ü aşarsa yüksek sesli uyarı (rezerv freni yine korur).
 */
function logBudget(tracked: unknown[], targets: number) {
  const ko = (tracked as { fixture?: { date?: string } }[]).map((f) => Date.parse(f.fixture?.date ?? ''));
  const today = Math.floor(Date.now() / 86400_000) * 86400_000;
  const out = [today, today + 86400_000].map((day) => {
    const est = estimateFootballDay(ko, day, { standingsTargets: targets });
    const v = budgetVerdict(est.total);
    return { day: new Date(day).toISOString().slice(0, 10), matches: est.matches, total: est.total, withMargin: v.withMargin, ok: v.ok };
  });
  for (const d of out.filter((x) => !x.ok)) {
    console.error(`[quota] GÜNLÜK TAHMİN LİMİTİ AŞIYOR ${d.day}: ${d.total} istek (×1,5 = ${d.withMargin}) + 500 rezerv > 7500`);
  }
  return out;
}

/**
 * 0024 claim_standings_fetch: RPC yoksa fırlatır → syncStandings hiç istek atmadan çıkar. minMinutes syncStandings'ten
 * (6 saat; tablosu boş lig+sezon 24 saat — Döngü 11 bulgu 5)
 */
async function claimStandings(t: StandingsTarget, minMinutes: number): Promise<boolean> {
  const { data, error } = await admin.rpc('claim_standings_fetch', {
    p_league_id: t.league_id,
    p_season: t.season,
    p_min_minutes: minMinutes,
  });
  if (error) throw new Error(`${error.message} (0024 uygulandı mı?)`);
  return data === true;
}

/** Bu lig+sezonun mevcut satır sayısı (yalnız sayım, satır gelmez); hata → null (silme atlanır, hak 6 saat) */
async function existingStandingsRows(t: StandingsTarget): Promise<number | null> {
  const { count, error } = await admin
    .from('standings')
    .select('team_id', { count: 'exact', head: true })
    .eq('league_id', t.league_id)
    .eq('season', t.season);
  if (error) {
    console.warn('[standings] mevcut satır sayısı okunamadı:', error.message);
    return null;
  }
  return count ?? null;
}

/** Çekim başarısız: hak geri verilir, sonraki schedule çalıştırmasında yeniden denenir */
async function releaseStandings(t: StandingsTarget): Promise<void> {
  const { error } = await admin.from('standings_fetches').delete().eq('league_id', t.league_id).eq('season', t.season);
  if (error) console.warn('[standings] hak geri verilemedi:', error.message);
}

/**
 * Yeni tablo yazılır; prune ise bu lig+sezonda bu çekimde gelmeyen eski satırlar (gruptan çıkan takım) silinir.
 * prune false (kısmi yanıt şüphesi, bkz. syncStandings): yalnız upsert
 */
async function storeStandings(t: StandingsTarget, rows: StandingRow[], fetchedAt: Date, prune: boolean): Promise<void> {
  const { error } = await admin.from('standings').upsert(rows, { onConflict: 'league_id,season,team_id,group_name' });
  if (error) throw error;
  if (!prune) return;
  const { error: delErr } = await admin
    .from('standings')
    .delete()
    .eq('league_id', t.league_id)
    .eq('season', t.season)
    .lt('updated_at', fetchedAt.toISOString());
  if (delErr) console.warn('[standings] eski satırlar silinemedi:', delErr.message);
}

/**
 * Ücretli planda kaç gün ileri (Döngü 8 bulgu 8): tek kaynak app_config.fixture_days_ahead (0019;
 * istemci şeridi de aynı değeri okur). 0019 kurulmadıysa eski secret FIXTURE_DAYS_AHEAD (tanımsız → 7).
 */
let expiryWarnDay: number | null = null;

/**
 * 3.39: /status sonucunu app_config'e yazar (0022 record_football_plan, yalnız service_role) ve bitişe
 * ≤ 3 gün kaldıysa günde bir uyarı loglar. RPC yoksa (0022 uygulanmadı) yalnız uyarı; senkron sürer.
 * api_paid'e DOKUNULMAZ: ücretsize dönüş (bölüm C) bilinçli bir karardır, Edge zaten ücretsiz moda düştü.
 */
async function recordPlanState(check: PlanCheck) {
  const { status, verdict, at } = check;
  if (shouldWarnExpiry(verdict, expiryWarnDay, at)) {
    expiryWarnDay = utcDay(at);
    console.warn(
      `[quota] ÜCRETLİ PLAN ${verdict.daysLeft!.toFixed(1)} GÜN İÇİNDE BİTİYOR (subscription.end=${status?.end}) — ` +
        'panodan yenileyin ya da docs/ucretli-gecis.md bölüm C',
    );
  }
  if (verdict.state === 'unknown') return; // okunamayan durum DB'deki son bilinen durumu ezmesin
  const { error } = await admin.rpc('record_football_plan', {
    p_state: planStateRecord(status, verdict, at),
    p_end: status?.end ?? null,
  });
  if (error) console.warn('[quota] football_plan_state yazılamadı (0022 uygulandı mı?):', error.message);
}

async function fixtureDaysAheadRaw(): Promise<string | undefined> {
  const { data, error } = await admin.rpc('fixture_days_ahead');
  if (!error && typeof data === 'number') return String(data);
  return Deno.env.get('FIXTURE_DAYS_AHEAD');
}

/** `minutely`: istek dakikalık ücretli takvimden mi (secret açık + cadence 'paid'); "maç başladı" penceresi buna göre */
async function syncLive(minutely: boolean) {
  // 1) Şu an canlı olan takip edilen maçlar (1 istek): skor, dakika, durum
  const liveList = (await apiGet('/fixtures?live=all', KEY)).filter(isTracked);
  const liveIds = new Set(liveList.map((f) => f.fixture.id as number));
  const coreRows = liveList.map(mapCore);
  if (coreRows.length) {
    const { error: coreErr } = await admin.from('matches').upsert(coreRows, { onConflict: 'fixture_id' });
    if (coreErr) throw coreErr;
  }

  // 1a) "Maç başladı" bildirimi: 30 dk'lık senkronda → ilk 35 dk'da yakalananlar; dakikalık ücretli
  //     takvimde → yalnız ilk 5 dk (geç bildirim gitmez). Pencere secret'tan değil istek temposundan (Döngü 8)
  const kickoffs = await notifyKickoffs(
    coreRows.filter((r) => r.status_short === '1H') as { fixture_id: number; home_team: string; away_team: string; elapsed_minute: number | null }[],
    'football',
    kickoffWindowMinutes(minutely),
    footballFeature('smart_alarm') && footballFeature('halftime_auto'),
  );

  // 1b) Devre arası tespiti → "Soyunma Odası Reçetesi" otomatik kuyruğa (singleflight; her rapor 1 istek).
  //     Ücretli planda cron dakikalık olduğundan HT ~1 dk içinde yakalanır. Döngü 22: otomatik kuyruk YALNIZ
  //     ücretli modda ([K-API] halftime_auto); ücretsizde rapor yalnız Pro isteğiyle (request_halftime_report) üretilir.
  let halftimeQueued = 0;
  const autoHalftime = footballFeature('halftime_auto');
  for (const r of autoHalftime ? coreRows.filter((x) => x.status_short === 'HT') : []) {
    // Kuyruktaki işler henüz istek atmadı: her biri 1 istek harcayacağı için rezerv birikimli sınanır
    // (kalan 8'de 4 maç aynı anda HT'ye girerse yalnız 1'i kuyruğa girer; 6'lık rezerv korunur).
    if (!hasQuotaForOptional(halftimeQueued + 1)) break;
    const { data: claimed, error: cErr } = await admin.rpc('claim_halftime_job', { p_fixture_id: r.fixture_id });
    if (cErr) {
      console.warn('[sync-matches] claim_halftime_job:', cErr.message); // 0006 kurulmadıysa senkronu bozmaz
      break;
    }
    if (claimed) halftimeQueued++;
  }

  // 2) DB'de hâlâ canlı görünen ama listeden düşen FUTBOL maçları = yeni bitenler
  //    (sport_type filtresi şart: aksi halde canlı NBA maçları futbol API'sine sorulur)
  const { data: dbLive, error } = await admin
    .from('matches')
    .select('fixture_id, kickoff_at')
    .eq('sport_type', 'football')
    .in('status_short', LIVE);
  if (error) throw error;
  const goneRows = (dbLive ?? []).filter((r) => !liveIds.has(r.fixture_id as number));
  const gone = goneRows.map((r) => r.fixture_id as number);

  // 2a) Durum düzeltme: ücretsiz planda detay çalıştırma başına MAX_SINGLE_FETCH maçla sınırlı.
  //     Aynı anda çok maç bitince (ya da kota rezervi doluysa) hepsinin durum/skoru başlama günü
  //     başına TEK /fixtures?date= isteğiyle güncellenir (sync-nba ile aynı yöntem). Detay sonra gelir.
  let statusDates = 0;
  let statusFixed = 0;
  if (!paidActive() && gone.length && (gone.length > MAX_SINGLE_FETCH || !hasQuotaForOptional())) {
    const goneSet = new Set(gone);
    for (const date of uniqueLocalDates(goneRows.map((r) => r.kickoff_at as string), TZ)) {
      if (!hasQuotaForStatus()) break;
      try {
        const rows = (await apiGet(`/fixtures?date=${date}&timezone=${TZ}`, KEY))
          .filter((f) => goneSet.has(f.fixture?.id))
          .map(mapCore);
        statusDates++;
        if (!rows.length) continue;
        const { error: stErr } = await admin.from('matches').upsert(rows, { onConflict: 'fixture_id' });
        if (stErr) throw stErr;
        statusFixed += rows.length;
      } catch (e) {
        if (isFootballSuspended(e)) throw e; // Döngü 26
        console.warn(`[sync-matches] ${date} durum güncellemesi atlandı:`, e instanceof Error ? e.message : e);
      }
    }
  }

  // 2b) Biten ama detayı henüz hiç çekilmemiş son maçlar: tarih sorgusuyla MS olanlar artık "canlı"
  //     listesinde olmadığından detayları sonraki çalıştırmalarda buradan tamamlanır. Ölçüt teaser:
  //     detay çekimi her biten maça yazar (API istatistik vermese de) → aynı maç tekrar tekrar istenmez.
  const { data: pending, error: pendErr } = await admin
    .from('matches')
    .select('fixture_id')
    .eq('sport_type', 'football')
    .in('status_short', FINISHED)
    .is('summary_teaser', null)
    .gte('kickoff_at', new Date(Date.now() - 4 * 3600_000).toISOString())
    .order('kickoff_at', { ascending: false })
    .limit(10);
  if (pendErr) console.warn('[sync-matches] detaysız biten maçlar okunamadı:', pendErr.message);
  const needDetail = [...new Set([...gone, ...(pending ?? []).map((r) => r.fixture_id as number)])];

  // 3) Detaylar (olay, istatistik, kadro). Ücretsiz planda kotayı korumak için yalnızca
  //    yeni biten maçlar; ücretli planda canlı maçlar da (20 maç = 1 istek). Döngü 8 bulgu 7: canlı maç
  //    detayı ücretli planda da isteğe bağlıdır → kalan FOOTBALL_QUOTA_RESERVE_PAID'in (varsayılan 500) altına
  //    inecekse yalnız biten maçlar çekilir (skor/dakika 1. adımdaki canlı listeden gelmeye devam eder).
  const liveDetailOn = footballFeature('live_detail');
  const liveDetail = paidActive() && liveIds.size > 0 && hasQuotaForOptional(Math.ceil((liveIds.size + needDetail.length) / 20)) && liveDetailOn;
  if (paidActive() && liveDetailOn && liveIds.size > 0 && !liveDetail) console.warn('[sync-matches] kota rezervi korunuyor; canlı maç detayı atlandı');
  const ids = liveDetail ? [...new Set([...liveIds, ...needDetail])] : needDetail;
  const base = { live: liveIds.size, status_dates: statusDates, status_fixed: statusFixed, halftime_queued: halftimeQueued, kickoffs };
  if (!ids.length) return { ...base, finished: 0, quota: lastQuotaRemaining() };
  const fixtures = await getFixturesByIds(ids, KEY);
  let finished = 0;
  const rows: Partial<MatchRow>[] = fixtures.map((f) => {
    const row: Partial<MatchRow> = { ...mapCore(f), ...mapDetails(f) };
    if (FINISHED.includes(row.status_short!)) {
      row.summary_teaser = buildTeaser(row as MatchRow); // ücretsiz özet: 0 token
      finished++;
    }
    return row;
  });

  if (rows.length) {
    const { error: upErr } = await admin.from('matches').upsert(rows, { onConflict: 'fixture_id' });
    if (upErr) throw upErr;
  }
  await storeLineupFields(admin, fixtures); // 0013: kadro + puan (ayrı update; throw etmez)
  // Yalnızca biten maçların oyuncu verisi form hafızasına yazılır (canlı veri eksik olabilir)
  await storePlayerRows(fixtures.filter((f) => FINISHED.includes(f.fixture?.status?.short)));

  // 4) Akıllı alarm (yalnız ücretli plan: canlı istatistik + dakikalık senkron gerekir)
  const alertKinds = { pressure: footballFeature('smart_alarm'), redCard: footballFeature('red_card') };
  const alerts = paidActive() && (alertKinds.pressure || alertKinds.redCard) ? await runFootballAlerts(rows, LIVE, alertKinds) : 0;
  return { ...base, finished, alerts, quota: lastQuotaRemaining() };
}

/**
 * Maç öncesi AI'ın "son 5 maç" formu için tüm oyuncu istatistiklerini saklar (bkz. 0005_prematch.sql).
 * Veri zaten çekilmiş maç detayından gelir: ek API isteği yoktur.
 * Tablo henüz kurulmadıysa senkronu bozmaz, yalnızca uyarı loglar.
 */
async function storePlayerRows(fixtures: unknown[]) {
  const rows = fixtures.flatMap((f) => mapPlayerMatchRows(f));
  if (!rows.length) return;
  const { error } = await admin.from('player_match_stats').upsert(rows, { onConflict: 'fixture_id,player_id' });
  if (error) console.warn('[sync-matches] player_match_stats yazılamadı:', error.message);
}
