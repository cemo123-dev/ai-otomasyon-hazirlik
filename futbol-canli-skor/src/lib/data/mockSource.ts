import {
  AI_REPORT_NOTE_MAX,
  ASSISTANT_QUESTION_LIMIT,
  DEFAULT_PREFS,
  isFinished,
  isLive,
  type AiReport,
  type AnyTacticalPayload,
  type HalftimePayload,
  type Match,
  type ChatMessage,
  type FollowedTeam,
  type MatchAlert,
  type MatchEvent,
  type NbaRecap,
  type NotificationPrefs,
  type PreviewPayload,
} from '../types';
import { teamWeekRowLimit } from '@/lib/teamWeek';
import { mockAnswer } from './assistantMockData';
import { LIVE_PRESSURE_MINUTE, livePressureAlert, redCardAnalysisMock, seedAlerts, TURKEY_SCOTLAND_ID } from './alertsMockData';
import { buildMockHalftime } from './halftimeMockData';
import { clampToToday, dayStripMatches, mockLineups } from './lineupMockData';
import { PREVIEW_MOCK_ID, previewMockPayload } from './previewMockData';
import {
  buildFallbackPayload,
  initialMatches,
  lombardiaPayload,
  SCENARIO_FIXTURE_ID,
  scenarioPayload,
} from './mockData';
import { NBA_SCENARIO_ID, nbaMatches, nbaScenarioBox, nbaScenarioPayload } from './nbaMockData';
import { MOCK_LEAGUE_IDS, mockStandings } from './standingsMockData';
import { normalizeInviteInput } from '../share';
import { normalizeTransferInput, TRANSFER_ALPHABET } from '../transfer';
import { allFeatures, FOOTBALL_FEATURES } from '../paidFeatures';
import type { ShowcaseItem, WaitlistStatus } from '../showcase';
import { STORE_MODE } from '../storeMode';
import type { DataSource, InviteState } from './types';

/** F3 önizleme: e2e (share_ui.mjs) bu değerlere dayanır. Geçerli başka kod: XYZ789 */
const MOCK_INVITE: InviteState = { code: 'ABC234', total: 4, active: 2, invited: false, canRedeem: true };

/**
 * Önizleme modu: Supabase Realtime + RPC davranışını bellekte taklit eder.
 * - Canlı futbol maçlarında dakika, canlı NBA maçlarında çeyrek saati ilerler; ara sıra skor olur.
 * - request_match_analysis singleflight mantığı birebir uygulanır.
 */
const TICK_MS = 4000;
const GENERATION_MS = 6500;
const NBA_TICK_SECONDS = 37;

/** Önizleme: takım kimliği isimden türetilir (gerçek sistemde API kimliği) */
const teamId = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 1_000_000;
const withTeamIds = (m: Match): Match => ({
  ...m,
  home_team_id: teamId(m.home_team),
  away_team_id: teamId(m.away_team),
  home_logo: null,
  away_logo: null,
  // F10: puan durumu lig kimliğiyle okunur (önizlemede yalnız futbol liglerinin adından)
  league_id: m.sport_type === 'football' ? (MOCK_LEAGUE_IDS[m.league_name] ?? null) : null,
});

/**
 * F15 (Döngü 36) önizleme: Olympique Riviera'nın son 7 günü (liste şeridinin dışında kalan günler; ana listeye
 * girmez, yalnız listTeamWeek / getMatch görür). ?teamweek=stale → 3 gün önce başlaması gereken maç NS kalmış.
 */
function teamWeekExtras(mode: string | null): Match[] {
  const stale = mode === 'stale';
  const base = buildMatches().find((m) => m.fixture_id === 9007)!;
  const day = 86_400_000;
  const row = (fixture_id: number, agoMs: number, home: string, away: string, hs: number | null, as: number | null, st: string): Match =>
    withTeamIds({
      ...structuredClone(base),
      fixture_id,
      kickoff_at: new Date(Date.now() - agoMs).toISOString(),
      home_team: home,
      away_team: away,
      home_score: hs,
      away_score: as,
      status_short: st,
      elapsed_minute: st === 'FT' ? 90 : null,
      summary_teaser: null,
      events: null,
      stats: null,
      updated_at: new Date(Date.now() - SYNCED_AGO_MS).toISOString(),
    } as Match);
  return [
    row(9601, 6 * day, 'Olympique Riviera', 'Stade Armorique', 1, 3, 'FT'),
    // ?teamweek=pen (Döngü 37): penaltılı maç (kazanan veride yok → "B (pen.)")
    mode === 'pen' ? row(9602, 4 * day, 'Massif Central FC', 'Olympique Riviera', 1, 1, 'PEN') : row(9602, 4 * day, 'Massif Central FC', 'Olympique Riviera', 0, 0, 'FT'),
    row(9603, 2 * day, 'Olympique Riviera', 'Port Lumière', 2, 1, 'FT'),
    ...(stale ? [row(9604, 3 * day, 'Olympique Riviera', 'Côte Sauvage', null, null, 'NS')] : []),
  ];
}

/** Veri tazeliği taklidi: ilk açılışta "birkaç dakika önce kontrol edildi" */
const SYNCED_AGO_MS = 7 * 60_000;
/** N1 (Döngü 27) ?mockStale=1: senkron durmuş gibi canlı maçların son kontrolü 50 dk önce (ücretsiz eşik 45 dk) */
const STALE_AGO_MS = 50 * 60_000;
/** Sunucu canlı döngüsü her tikte canlı maçın updated_at'ini yazar; taklit dakikada bir damgalar */
const LIVE_STAMP_MS = 60_000;

/**
 * Mağaza görseli (?store=1): gerçek milli takım ve gerçek oyuncu adı içeren Türkiye–İskoçya, İtalya–Portekiz
 * ve "UEFA" başlıklı grup listeye girmez (docs/tasarim-rehberi.md "Play Store görselleri" §1).
 */
const STORE_HIDDEN_IDS = new Set([TURKEY_SCOTLAND_ID, 9011, 9012]);

const buildMatches = (): Match[] =>
  [
    ...initialMatches.map((m) => ({
      ...m,
      sport_type: 'football' as const,
      period_scores: null,
      status_detail: null,
      preview_status: 'none' as const,
      halftime_status: 'none' as const,
      halftime_teaser: null,
      ...mockLineups[m.fixture_id],
    })),
    ...nbaMatches.map((m) => (m.fixture_id === NBA_SCENARIO_ID ? { ...m, box_score: nbaScenarioBox } : m)),
  ]
    // Tarih şeridi: göreli saatli örnek maçlar her saatte "Bugün"de kalır
    .map((m) => ({ ...m, kickoff_at: clampToToday(m.kickoff_at) }))
    .concat(dayStripMatches())
    .filter((m) => !STORE_MODE || !STORE_HIDDEN_IDS.has(m.fixture_id))
    .map((m) => ({ ...withTeamIds(m), updated_at: new Date(Date.now() - SYNCED_AGO_MS).toISOString() }));

/** "Q3 04:12" → { period: 3, seconds: 252 } */
const parseClock = (detail: string | null) => {
  const m = detail?.match(/^Q(\d)\s+(\d{1,2}):(\d{2})/);
  return m ? { period: Number(m[1]), seconds: Number(m[2]) * 60 + Number(m[3]) } : null;
};
const fmtClock = (period: number, seconds: number) =>
  `Q${period} ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export function createMockSource(): DataSource {
  const matches = new Map<number, Match>(buildMatches().map((m) => [m.fixture_id, structuredClone(m)]));
  const analyses = new Map<number, AnyTacticalPayload>([[9004, lombardiaPayload]]);
  const previews = new Map<number, PreviewPayload>();
  const halftimes = new Map<number, HalftimePayload>();
  const follows = new Set<number>();
  const teamFollows = new Map<string, FollowedTeam>();
  if (/[?&]digest=1(?:&|$)/.test(globalThis.location?.search ?? '')) {
    for (const name of ['Desert Vipers']) {
      teamFollows.set(`nba:${teamId(name)}`, { sport_type: 'nba', team_id: teamId(name), team_name: name, team_logo: null });
    }
  }
  // e2e (F15, Döngü 36): ?teamweek=1|stale → Olympique Riviera takipte; hafta satırları ayrı tutulur
  const teamWeekMode = /[?&]teamweek=(1|stale|pen)(?:&|$)/.exec(globalThis.location?.search ?? '')?.[1] ?? null;
  const weekExtras = new Map(teamWeekExtras(teamWeekMode).map((m) => [m.fixture_id, m]));
  if (teamWeekMode) {
    const name = 'Olympique Riviera';
    teamFollows.set(`football:${teamId(name)}`, { sport_type: 'football', team_id: teamId(name), team_name: name, team_logo: null });
  }
  // match_follows.source = 'team' ve match_unfollows taklidi (bkz. 0015_quality.sql)
  const autoFollows = new Set<number>();
  const unfollowed = new Set<number>();
  // e2e: ?mockFail=list → liste istekleri, test globalThis.__skorMockOk = true diyene kadar ağ hatası verir
  // (ana ekran "Tekrar dene" testi; uygulama öne gelince yapılan otomatik yenileme de başarısız kalır)
  const failOn = (what: 'list' | 'prefs' | 'invite' | 'waitlist' | 'waitlistRead' | 'recaps' | 'teamweek') => () =>
    typeof globalThis.location !== 'undefined' &&
    new RegExp(`[?&]mockFail=${what}(?:&|$)`).test(globalThis.location.search ?? '') &&
    !(globalThis as { __skorMockOk?: boolean }).__skorMockOk;
  const failList = failOn('list');
  // e2e (N1, Döngü 27): ?mockStale=1 → liste/maç satırları bayat (canlı 50 dk önce), simülasyon damgalamaz;
  // ?mockStale=empty → Dün–Yarın listesi boş; son veri yazımı 17 gün önce, ertesi gün maçı NS kalmış (prod askı taklidi, Döngü 29).
  // Test globalThis.__skorMockOk = true deyince veri tazelenir (öne gelme / yeniden yükleme şeridi kaldırır).
  const staleMode = (): '1' | 'empty' | null =>
    (globalThis as { __skorMockOk?: boolean }).__skorMockOk
      ? null
      : ((/[?&]mockStale=(1|empty)(?:&|$)/.exec(globalThis.location?.search ?? '')?.[1] as '1' | 'empty' | undefined) ?? null);
  // Son kontrol anı sabit (açılıştan 50 dk önce): zaman ilerledikçe "ilerleyen senkron" gibi görünmesin
  const staleAt = new Date(Date.now() - STALE_AGO_MS).toISOString();
  const staleRow = (m: Match): Match => (staleMode() === '1' ? { ...m, updated_at: staleAt } : { ...m });
  const failRecaps = failOn('recaps');
  // e2e (Döngü 23, T8-1): ?digestmore=N → senaryo maçının N kopyası daha (toplam N+1 maç) (aynı gece, FT) → kartta "Tümünü gör (+N)"
  const moreM = /[?&]digestmore=(\d)(?:&|$)/.exec(globalThis.location?.search ?? '');
  // e2e (Döngü 36, takvim P3-b): ?mockStatus=9007:PST → maç durumu elle (ertelendi / TBD / iptal senaryosu)
  for (const [, id, st] of (globalThis.location?.search ?? '').matchAll(/[?&]mockStatus=(\d+):([A-Z]{2,4})(?=&|$)/g)) {
    const row = matches.get(Number(id));
    if (row) matches.set(Number(id), { ...row, status_short: st });
  }
  // e2e (Döngü 39, skor gizle P2): ?mockNbaOt=1 → canlı NBA maçı uzatmada (UZ1), senaryo maçı uzatmayla bitti
  if (/[?&]mockNbaOt=1(?=&|$)/.test(globalThis.location?.search ?? '')) {
    const live = matches.get(9_000_009_102);
    if (live) matches.set(live.fixture_id, { ...live, elapsed_minute: 5, status_detail: 'UZ1 02:10' });
    const fin = matches.get(NBA_SCENARIO_ID);
    if (fin) matches.set(fin.fixture_id, { ...fin, status_detail: 'Maç Sonu (UZ)' });
  }
  const scenario = matches.get(NBA_SCENARIO_ID);
  if (moreM && scenario) {
    for (let i = 1; i <= Number(moreM[1]); i++) matches.set(9000009900 + i, { ...structuredClone(scenario), fixture_id: 9000009900 + i });
  }
  // F1 önizlemesi: ?digest=1 → senaryo maçının iki takımı takipte, Gemini özeti hazır ("Gece ne oldu?" kartı;
  // saat kapısı önizlemede kalkar — bkz. hooks/useNbaRecaps.ts)
  const DIGEST_ON = /[?&]digest=1(?:&|$)/.test(globalThis.location?.search ?? '');
  const mockRecaps = new Map<number, NbaRecap>([
    [
      NBA_SCENARIO_ID,
      {
        fixture_id: NBA_SCENARIO_ID,
        source: 'gemini',
        recap: "Desert Vipers, 3. çeyrekteki 34-22'lik üstünlükle Lakeshore Comets karşısında 115-104 kazandı.",
      },
    ],
  ]);
  // e2e: ?mockFail=prefs → ayarlar okunamaz (anahtarlar kilitli + "Tekrar dene"; Döngü 3, bulgu 4)
  const failPrefs = failOn('prefs');
  // e2e: ?mockFail=invite → davet bilgisi okunamaz (kart içinde uyarı bandı + "Tekrar dene")
  const failInvite = failOn('invite');
  // e2e: ?mockFail=waitlist → bekleme listesine katılma / çıkma ağ hatası verir (uyarı bandı + "Tekrar dene")
  const failWaitlist = failOn('waitlist');
  // e2e: ?mockFail=waitlistRead → durum okunamaz (ağ hatası); __skorMockOk sonrası öne gelme / yeni ekran yeniden dener
  const failWaitlistRead = failOn('waitlistRead');
  // F2 (0025) önizlemesi: ?showcase=1 → AC Lombardia maçı (9004, raporu hazır) 2 saat önce vitrine alınmış;
  // ?waitlist=0 → 0025 kurulmamış gibi (bekleme listesi RPC'si yok: CTA'lar gizli, paywall bugünkü hâlinde)
  // Açılış adresinde okunur (sunucu durumu gibi): uygulama içi gezinme (?tab=ai) parametreyi düşürse de kalır
  const openSearch = globalThis.location?.search ?? '';
  const SHOWCASE_ON = /[?&]showcase=1(?:&|$)/.test(openSearch);
  const NO_WAITLIST = /[?&]waitlist=0(?:&|$)/.test(openSearch);
  const showcaseOn = () => SHOWCASE_ON;
  const noWaitlist = () => NO_WAITLIST;
  const SHOWCASE_ID = 9004;
  const showcaseAt = new Date(Date.now() - 2 * 3_600_000).toISOString();
  let waitlist: WaitlistStatus = { joined: false, founder: false };
  // e2e globalThis.__skorWaitlist ile son join çağrısını okur (kaynak / spor / maç / founder)
  const waitlistCalls: unknown[] = [];
  (globalThis as { __skorWaitlist?: unknown[] }).__skorWaitlist = waitlistCalls;
  // e2e: ?paid=0 → ücretsiz API planı (takip bandı alarm vaat etmez), ?tester=0 → test kullanıcısı değil
  // (ana ekran hapı '✦ Pro · yakında'). Tasarım B-7.
  const urlOff = (name: 'paid' | 'nbapaid' | 'tester') =>
    typeof globalThis.location !== 'undefined' && new RegExp(`[?&]${name}=0(?:&|$)`).test(globalThis.location.search ?? '');
  const alerts: MatchAlert[] = seedAlerts.map((a) => ({ ...a }));
  const alertListeners = new Set<(a: MatchAlert) => void>();
  // Döngü 31 N2: ?quiet=0 → sunucuda 0030 yok gibi (sessiz saat satırı gizli); e2e kayıtlı tercihi __skorPrefs ile okur
  const NO_QUIET = /[?&]quiet=0(?:&|$)/.test(openSearch);
  let prefs: NotificationPrefs = { ...DEFAULT_PREFS, quiet_enabled: NO_QUIET ? null : DEFAULT_PREFS.quiet_enabled };
  const transferMode = /[?&]transfer=(0|limit|busy)(?:&|$)/.exec(openSearch)?.[1] ?? null;
  let myTransfer: string | null = null;
  let transferSeq = 0;
  let transferFails = 0;
  let transferUsed = false;
  const exposePrefs = () => ((globalThis as { __skorPrefs?: NotificationPrefs }).__skorPrefs = { ...prefs });
  exposePrefs();
  const chat: ChatMessage[] = [];
  const chatListeners = new Set<(m: ChatMessage) => void>();
  const listeners = new Set<(m: Match) => void>();
  let premium = false;
  let invite: InviteState = { ...MOCK_INVITE };
  // e2e: ?invite=0 → 0017 kurulmamış gibi (davet kartı gizli, paylaşım bağlantısında k yok)
  const noInvite = () => typeof globalThis.location !== 'undefined' && /[?&]invite=0(?:&|$)/.test(globalThis.location.search ?? '');
  // F7 "Hata bildir": gönderilen bildirimler (e2e globalThis.__skorAiReports ile okur). ?aireport=0 → 0020
  // kurulmamış gibi ('unavailable'), ?aireport=limit → günlük sınır dolmuş ('rate_limited')
  const aiReports: (AiReport & { at: number })[] = [];
  (globalThis as { __skorAiReports?: typeof aiReports }).__skorAiReports = aiReports;
  const aiReportMode = () => /[?&]aireport=(0|limit)(?:&|$)/.exec(globalThis.location?.search ?? '')?.[1] ?? null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const htTicks = new Map<number, number>();

  const emit = (m: Match) => listeners.forEach((l) => l(staleRow(m)));

  const update = (id: number, patch: Partial<Match>) => {
    const cur = matches.get(id);
    if (!cur) return;
    // Skor/dakika değişimi = kaynak kontrol edildi (0013 tetikleyicisinin taklidi); AI durum alanları tazelik sayılmaz
    const synced = ['home_score', 'away_score', 'status_short', 'elapsed_minute', 'status_detail', 'events', 'stats'].some(
      (k) => k in patch,
    );
    const next = { ...cur, ...patch, ...(synced && !staleMode() ? { updated_at: new Date().toISOString() } : {}) };
    matches.set(id, next);
    emit(next);
  };

  /** Devre arası raporu (singleflight taklidi); gerçek sistemde takipçilere push da gider */
  const startHalftime = (id: number) => {
    const m = matches.get(id);
    if (!m || m.sport_type !== 'football' || m.halftime_status === 'generating' || m.halftime_status === 'completed') return;
    update(id, { halftime_status: 'generating' });
    setTimeout(() => {
      const report = buildMockHalftime(matches.get(id)!);
      halftimes.set(id, report);
      update(id, { halftime_status: 'completed', halftime_teaser: report.teaser });
    }, GENERATION_MS);
  };

  const tickNba = (m: Match) => {
    const c = parseClock(m.status_detail);
    if (!c || !m.period_scores) return;
    const ps = structuredClone(m.period_scores);
    const patch: Partial<Match> = {};
    // Her adımda iki tarafa da olası sayı
    for (const side of ['home', 'away'] as const) {
      if (Math.random() < 0.55) {
        const pts = Math.random() < 0.35 ? 3 : 2;
        ps[side][c.period - 1] = (ps[side][c.period - 1] ?? 0) + pts;
        patch[side === 'home' ? 'home_score' : 'away_score'] = (m[side === 'home' ? 'home_score' : 'away_score'] ?? 0) + pts;
      }
    }
    patch.period_scores = ps;
    const left = c.seconds - NBA_TICK_SECONDS;
    if (left > 0) {
      patch.status_detail = fmtClock(c.period, left);
    } else if (c.period < 4) {
      ps.home.push(0);
      ps.away.push(0);
      patch.elapsed_minute = c.period + 1;
      patch.status_detail = fmtClock(c.period + 1, 12 * 60);
    } else {
      const h = patch.home_score ?? m.home_score;
      const a = patch.away_score ?? m.away_score;
      Object.assign(patch, {
        status_short: 'FT',
        status_detail: 'Maç Sonu',
        summary_teaser: `${m.home_team} ${h}-${a} ${m.away_team}. (Önizleme: canlı simülasyon sona erdi.)`,
      });
    }
    update(m.fixture_id, patch);
  };

  const tick = () => {
    // N1: canlı döngü taklidi — değişmeyen canlı maç da dakikada bir "kontrol edildi" damgası alır
    const stampBefore = Date.now() - LIVE_STAMP_MS;
    for (const m of matches.values()) {
      if (isLive(m.status_short) && !staleMode() && Date.parse(m.updated_at ?? '') < stampBefore) {
        update(m.fixture_id, { status_short: m.status_short });
      }
    }
    for (const m of matches.values()) {
      if (m.sport_type === 'nba') {
        if (m.status_short === 'LIVE') tickNba(m);
        continue;
      }
      if (m.status_short === 'HT') {
        const t = (htTicks.get(m.fixture_id) ?? 0) + 1;
        htTicks.set(m.fixture_id, t);
        // Devre arası önizlemede ~40 sn sürer (raporu görecek kadar)
        if (t >= 10) update(m.fixture_id, { status_short: '2H', elapsed_minute: 46 });
        continue;
      }
      if (m.status_short !== '1H' && m.status_short !== '2H') continue;
      const minute = (m.elapsed_minute ?? 0) + 1;
      if (m.status_short === '1H' && minute > 45) {
        update(m.fixture_id, { status_short: 'HT', elapsed_minute: 45 });
        startHalftime(m.fixture_id); // sync-matches'teki otomatik HT tespitinin taklidi
        continue;
      }
      if (m.status_short === '2H' && minute > 90) {
        update(m.fixture_id, {
          status_short: 'FT',
          elapsed_minute: 90,
          summary_teaser: `${m.home_team} ${m.home_score}-${m.away_score} ${m.away_team}. xG: ${m.stats?.home.xg.toFixed(2)} - ${m.stats?.away.xg.toFixed(2)}.`,
        });
        continue;
      }
      const patch: Partial<Match> = { elapsed_minute: minute };
      // sync-matches'teki baskı alarmı tespitinin taklidi (Realtime ile maç ekranına düşer)
      if (m.fixture_id === TURKEY_SCOTLAND_ID && minute === LIVE_PRESSURE_MINUTE && !alerts.some((a) => a.kind === 'pressure')) {
        const a = livePressureAlert(Math.max(0, ...alerts.map((x) => x.id)) + 1);
        alerts.unshift(a);
        alertListeners.forEach((l) => l({ ...a }));
      }
      if (Math.random() < 0.06) {
        const side: 'home' | 'away' = Math.random() < 0.5 ? 'home' : 'away';
        const ev: MatchEvent = { minute, team: side, type: 'goal', player: side === 'home' ? 'Ev Sahibi Forvet' : 'Deplasman Forvet' };
        patch.events = [...(m.events ?? []), ev];
        if (side === 'home') patch.home_score = (m.home_score ?? 0) + 1;
        else patch.away_score = (m.away_score ?? 0) + 1;
        if (m.stats) {
          const s = structuredClone(m.stats);
          s[side].xg = +(s[side].xg + 0.35).toFixed(2);
          s[side].shots_total += 1;
          s[side].shots_on_target += 1;
          s[side].shots_inside_box += 1;
          patch.stats = s;
        }
      }
      update(m.fixture_id, patch);
    }
  };

  const ensureTicking = () => {
    if (!timer) timer = setInterval(tick, TICK_MS);
  };
  const maybeStop = () => {
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const subscribe = (filter: (m: Match) => boolean, onChange: (m: Match) => void) => {
    const l = (m: Match) => filter(m) && onChange(m);
    listeners.add(l);
    ensureTicking();
    return () => {
      listeners.delete(l);
      maybeStop();
    };
  };

  const payloadFor = (id: number): AnyTacticalPayload => {
    if (id === SCENARIO_FIXTURE_ID) return scenarioPayload;
    if (id === NBA_SCENARIO_ID) return nbaScenarioPayload;
    const m = matches.get(id)!;
    // Simülasyonda biten NBA maçının istatistiği yok; senaryo raporu örnek olarak kullanılır
    return m.sport_type === 'nba' ? nbaScenarioPayload : buildFallbackPayload(m);
  };

  return {
    async listMatches(sport) {
      if (failList()) throw new TypeError('Failed to fetch');
      // e2e: ?mockSlow=list → ilk liste isteği, test globalThis.__skorMockOk = true diyene kadar bekler
      // (ana ekran iskeleti görünür kalsın; tasarım tur 3 §D-1)
      if (/[?&]mockSlow=list(?:&|$)/.test(globalThis.location?.search ?? '')) {
        while (!(globalThis as { __skorMockOk?: boolean }).__skorMockOk) await new Promise((r) => setTimeout(r, 100));
      }
      if (staleMode() === 'empty') return [];
      const rows = [...matches.values()].filter((m) => m.sport_type === sport).map(staleRow);
      if (sport === 'football' && /[?&]mockBackup=1(?:&|$)/.test(globalThis.location?.search ?? '')) {
        // Listeye özel: takım kimliği, takip ve maç detayı oluşturma.
        rows.push({
          fixture_id: -9044, sport_type: 'football', backup_source: 'openfootball',
          updated_at: new Date(Date.now() - 5 * 60_000).toISOString(),
          league_name: 'Yedek Lig', league_country: 'Türkiye', league_priority: 1,
          kickoff_at: clampToToday(new Date(Date.now() - 3 * 60 * 60_000).toISOString()),
          home_team: 'Yedek Spor', away_team: 'Kıyı FK', home_score: 4, away_score: 2,
          status_short: 'FT', elapsed_minute: null, period_scores: null, status_detail: null,
          analysis_status: 'none', preview_status: 'none', halftime_status: 'none',
          summary_teaser: null, halftime_teaser: null, events: null, stats: null,
        });
      }
      return rows;
    },
    async getMatch(id) {
      const m = matches.get(id) ?? weekExtras.get(id);
      return m ? staleRow(m) : null;
    },
    // e2e (Döngü 30): ?heartbeat=none → nabız yok (eski sunucu); ?heartbeat=old → 3 gün önce; ?mockStale=empty → 17 gün önce
    async syncHeartbeat() {
      const q = /[?&]heartbeat=(none|old)(?:&|$)/.exec(globalThis.location?.search ?? '')?.[1];
      if (q === 'none') return null;
      if (q === 'old') return Date.now() - 3 * 86_400_000;
      if (staleMode() === 'empty') return Date.now() - 17 * 86_400_000;
      return Date.now() - 5 * 60_000;
    },
    async listArchive(sport, offset, limit, aiReady = false) {
      const rows = [...matches.values()];
      if (/[?&]mockArchive=1(?:&|$)/.test(globalThis.location?.search ?? '')) {
        const nba = sport === 'nba';
        rows.push({
          fixture_id: -9047, sport_type: sport, backup_source: nba ? 'balldontlie' : 'openliga',
          updated_at: new Date().toISOString(), kickoff_at: new Date(Date.now() - 86400000).toISOString(),
          league_name: nba ? 'NBA' : 'Bundesliga', league_country: nba ? 'ABD' : 'Almanya', league_priority: 1,
          home_team: 'Arşiv SK', away_team: 'Kıyı FK', home_score: nba ? 105 : 2, away_score: nba ? 99 : 0,
          status_short: 'FT', elapsed_minute: null, period_scores: null, status_detail: null,
          analysis_status: 'none', summary_teaser: null, events: null, stats: null,
        });
      }
      return rows
        .filter(m => !aiReady || (!m.backup_source && m.analysis_status === 'completed'))
        .filter(m => m.sport_type === sport && isFinished(m.status_short) && m.home_score != null && m.away_score != null)
        .sort((a, b) => Date.parse(b.kickoff_at) - Date.parse(a.kickoff_at) || b.fixture_id - a.fixture_id)
        .slice(offset, offset + limit);
    },
    async recentPastMatches(sport, limit = 5) {
      if (staleMode() === 'empty') {
        // Döngü 29: prod askısı taklidi — son veri yazımı 17 gün önce, ertesi gün başlaması gereken maçlar NS kaldı
        // (uzun kesinti yolu: son yazım 26 sa+ eski ve sonrasında başlaması gereken satır var)
        const day = 86_400_000;
        const write = new Date(Date.now() - 17 * day).toISOString();
        return [
          { fixture_id: 9_900_001, status_short: 'NS', kickoff_at: new Date(Date.now() - 16 * day).toISOString(), updated_at: write },
          { fixture_id: 9_900_002, status_short: 'FT', kickoff_at: new Date(Date.now() - 17 * day - 3 * 3_600_000).toISOString(), updated_at: write },
        ];
      }
      const now = Date.now();
      return [...matches.values()]
        .filter((m) => m.sport_type === sport && Date.parse(m.kickoff_at) < now)
        .sort((a, b) => Date.parse(b.kickoff_at) - Date.parse(a.kickoff_at))
        .slice(0, limit)
        .map((m) => ({ fixture_id: m.fixture_id, status_short: m.status_short, kickoff_at: m.kickoff_at, updated_at: staleRow(m).updated_at }));
    },
    subscribeMatches: (sport, cb) => subscribe((m) => m.sport_type === sport, cb),
    subscribeMatch: (id, cb) => subscribe((m) => m.fixture_id === id, cb),

    async isApiPaid(sport = 'football') {
      // Önizleme tüm özellikleri gösterir. ?paid=0 → iki spor da ücretsiz; ?nbapaid=0 → yalnız NBA ücretsiz
      // (Pro futbol + ücretsiz NBA, 0018 senaryosu: e2e ?paid=1&nbapaid=0)
      if (urlOff('paid')) return false;
      return sport === 'nba' ? !urlOff('nbapaid') : true;
    },

    async footballPaidConfig() {
      // e2e: ?paid=0 → ücretsiz; ?featoff=standings,smart_alarm → o [K-API] bayrakları kapalı (app_config.football_features)
      const m = /[?&]featoff=([a-z_,]+)/.exec(globalThis.location?.search ?? '');
      const off = new Set(m ? m[1].split(',') : []);
      const features = allFeatures(true);
      for (const f of FOOTBALL_FEATURES) if (off.has(f)) features[f] = false;
      return { active: !urlOff('paid'), features };
    },

    async getStandings(leagueId) {
      // F10: ?paid=0 iken ekran zaten istemez (ücretli plan mesajı); tablo yalnız örnek Süper Lig (203)
      await new Promise((r) => setTimeout(r, 150));
      return mockStandings(leagueId, teamId, new Date(Date.now() - SYNCED_AGO_MS).toISOString());
    },

    async fixtureDaysAhead() {
      // e2e: ?days=3 → sunucu app_config.fixture_days_ahead = 3 (şerit −1…+3)
      const m = /[?&]days=(\d+)(?:&|$)/.exec(globalThis.location?.search ?? '');
      return m ? Number(m[1]) : 7;
    },

    async requestAnalysis(id) {
      const m = matches.get(id);
      if (!m) return 'not_found';
      if (!isFinished(m.status_short)) return 'not_finished';
      if (!premium) return 'paywall_blocked';
      if (m.analysis_status === 'completed') return 'completed';
      if (m.analysis_status === 'generating') return 'generating'; // singleflight: ikinci üretim başlamaz
      update(id, { analysis_status: 'generating' });
      setTimeout(() => {
        analyses.set(id, payloadFor(id));
        update(id, { analysis_status: 'completed' });
      }, GENERATION_MS);
      return 'generating';
    },

    async getAnalysis(id) {
      if (!premium && !(showcaseOn() && id === SHOWCASE_ID)) return null; // RLS taklidi (0025: vitrin raporu herkese açık)
      return analyses.get(id) ?? null;
    },

    // Maç öncesi AI: request_match_preview kurallarının taklidi (≤45 dk, singleflight)
    async requestPreview(id) {
      const m = matches.get(id);
      if (!m) return 'not_found';
      if (m.sport_type !== 'football') return 'not_supported';
      if (m.preview_status === 'completed') return premium ? 'completed' : 'paywall_blocked';
      if (m.status_short !== 'NS') return 'not_prematch';
      if (new Date(m.kickoff_at).getTime() > Date.now() + 45 * 60_000) return 'too_early';
      if (!premium) return 'paywall_blocked';
      if (m.preview_status === 'generating') return 'generating';
      update(id, { preview_status: 'generating' });
      setTimeout(() => {
        // Örnek rapor yalnızca senaryo maçı için hazır; diğerlerinde aynı yapı gösterilir
        previews.set(id, id === PREVIEW_MOCK_ID ? previewMockPayload : { ...previewMockPayload, headline: `${m.home_team} - ${m.away_team}: Taktik Eşleşme` });
        update(id, { preview_status: 'completed', lineups: previewMockPayload.lineups });
      }, GENERATION_MS);
      return 'generating';
    },

    async getPreview(id) {
      if (!premium) return null; // RLS taklidi
      return previews.get(id) ?? null;
    },

    // request_halftime_report kurallarının taklidi
    async requestHalftime(id) {
      const m = matches.get(id);
      if (!m) return 'not_found';
      if (m.sport_type !== 'football') return 'not_supported';
      if (m.halftime_status === 'completed' || m.halftime_status === 'generating') {
        return premium ? (m.halftime_status as 'completed' | 'generating') : 'paywall_blocked';
      }
      if (m.status_short !== 'HT') return 'not_halftime';
      if (!premium) return 'paywall_blocked';
      startHalftime(id);
      return 'generating';
    },

    async getHalftime(id) {
      if (!premium) return null; // RLS taklidi
      return halftimes.get(id) ?? null;
    },

    async toggleFollow(id) {
      autoFollows.delete(id);
      if (follows.delete(id)) unfollowed.add(id);
      else {
        follows.add(id);
        unfollowed.delete(id);
      }
      return follows.has(id);
    },

    async listFollowedIds() {
      return [...follows];
    },

    // toggle_team_follow taklidi: takip edilince takımın başlamamış maçları da takibe alınır
    async toggleTeamFollow(t) {
      const key = `${t.sport_type}:${t.team_id}`;
      const plays = (m: Match, id: number) => m.sport_type === t.sport_type && (m.home_team_id === id || m.away_team_id === id);
      const followsOther = (m: Match) =>
        [m.home_team_id, m.away_team_id].some((id) => id != null && id !== t.team_id && teamFollows.has(`${m.sport_type}:${id}`));
      if (teamFollows.delete(key)) {
        // Bırakınca yalnız takımla otomatik eklenen, başlamamış maçlar silinir
        for (const m of matches.values()) {
          if (m.status_short === 'NS' && plays(m, t.team_id) && autoFollows.has(m.fixture_id) && !followsOther(m)) {
            follows.delete(m.fixture_id);
            autoFollows.delete(m.fixture_id);
          }
        }
        return false;
      }
      teamFollows.set(key, { ...t });
      for (const m of matches.values()) {
        if (m.status_short === 'NS' && plays(m, t.team_id) && !follows.has(m.fixture_id) && !unfollowed.has(m.fixture_id)) {
          follows.add(m.fixture_id);
          autoFollows.add(m.fixture_id);
        }
      }
      return true;
    },

    async listFollowedTeams() {
      return [...teamFollows.values()];
    },

    async registerPushToken() {
      // Önizlemede push yok
    },

    async listAlerts(id) {
      return alerts.filter((a) => a.fixture_id === id).map((a) => ({ ...a }));
    },

    subscribeAlerts(id, onAlert) {
      const l = (a: MatchAlert) => a.fixture_id === id && onAlert(a);
      alertListeners.add(l);
      // Alarm akışı maç simülasyonuyla ilerler
      const unsub = subscribe((m) => m.fixture_id === id, () => {});
      return () => {
        alertListeners.delete(l);
        unsub();
      };
    },

    async getAlertAnalysis(alertId) {
      if (!premium) return null; // RLS taklidi
      const a = alerts.find((x) => x.id === alertId);
      return a?.kind === 'red_card' && a.analysis_status === 'completed' ? redCardAnalysisMock : null;
    },

    async listChat(id) {
      return chat.filter((c) => c.fixture_id === id).map((c) => ({ ...c }));
    },

    // ask_assistant RPC kurallarının taklidi; yanıt ~1,2 sn sonra "Realtime" ile gelir
    async askAssistant(id, question) {
      const m = matches.get(id);
      if (!m) return 'not_found';
      if (m.analysis_status !== 'completed') return 'not_ready';
      if (!premium) return 'paywall_blocked';
      const q = question.trim();
      if (q.length < 3 || q.length > 200) return 'invalid';
      const mine = chat.filter((c) => c.fixture_id === id);
      if (mine.some((c) => c.status === 'pending')) return 'busy';
      if (mine.filter((c) => c.status !== 'failed').length >= ASSISTANT_QUESTION_LIMIT) return 'limit_reached';
      const msg: ChatMessage = { id: chat.length + 1, fixture_id: id, question: q, answer: null, status: 'pending', created_at: new Date().toISOString() };
      chat.push(msg);
      chatListeners.forEach((l) => l({ ...msg }));
      setTimeout(() => {
        Object.assign(msg, { status: 'answered', answer: mockAnswer(matches.get(id)!, q) });
        chatListeners.forEach((l) => l({ ...msg }));
      }, 1200);
      return 'queued';
    },

    subscribeChat(id, onMessage) {
      const l = (m: ChatMessage) => m.fixture_id === id && onMessage(m);
      chatListeners.add(l);
      return () => {
        chatListeners.delete(l);
      };
    },

    async isTestUser() {
      return !urlOff('tester'); // önizlemede test aboneliği açık (?tester=0 hariç)
    },

    async getAccountId() {
      return '00000000-0000-0000-0000-000000000000';
    },

    async deleteAccount() {
      premium = false;
      follows.clear();
      teamFollows.clear();
      chat.length = 0;
      prefs = { ...DEFAULT_PREFS };
      invite = { ...MOCK_INVITE };
      waitlist = { joined: false, founder: false }; // 0025: pro_waitlist cascade
    },

    async touchActivity() {
      return true;
    },

    async getInvite() {
      if (failInvite()) throw new TypeError('Failed to fetch');
      if (noInvite()) return null;
      // e2e: ?invite=few → 2 davetli (KVKK: "Aktif olan" gizli; sunucu active'i null döner)
      if (/[?&]invite=few(?:&|$)/.test(globalThis.location?.search ?? '')) return { ...invite, total: 2, active: null };
      return { ...invite };
    },

    async redeemInvite(raw) {
      const code = normalizeInviteInput(raw);
      if (invite.invited) return 'already';
      if (code === invite.code) return 'self';
      if (code === 'XYZ789') {
        invite = { ...invite, invited: true, canRedeem: false };
        return 'ok';
      }
      return 'invalid';
    },

    // F14 (0031) taklidi. ?transfer=0 → 0031 yok (kart gizli); ?transfer=limit → üretim sınırı; ?transfer=busy →
    // genel hata sınırı (Döngü 34). Kodlar (10 karakter): KARTA-23456 → ok (Olympique Riviera takımı + 9007 maçı +
    // sessiz saat), EXPDA-23456 → expired, USEDA-23456 → used, bu oturumun ürettiği → self; diğerleri invalid,
    // 10 hatadan sonra rate_limited.
    async createFollowTransfer() {
      await new Promise((r) => setTimeout(r, 200));
      if (transferMode === '0') return { status: 'unavailable' };
      if (transferMode === 'limit') return { status: 'rate_limited' };
      transferSeq++;
      myTransfer = `MYKDA${TRANSFER_ALPHABET.slice(transferSeq % 26, (transferSeq % 26) + 5)}`;
      return { status: 'ok', code: myTransfer, expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString() };
    },

    async redeemFollowTransfer(raw) {
      await new Promise((r) => setTimeout(r, 200));
      if (transferMode === '0') return { status: 'unavailable' };
      const code = normalizeTransferInput(raw);
      if (transferFails >= 10) return { status: 'rate_limited' };
      if (transferMode === 'busy') return { status: 'busy' };
      if (myTransfer && code === myTransfer) return { status: 'self' };
      if (code === 'EXPDA23456') return { status: 'expired' };
      if (code === 'USEDA23456') return { status: 'used' };
      if (code !== 'KARTA23456' || transferUsed) {
        if (code === 'KARTA23456') return { status: 'used' };
        transferFails++;
        return { status: 'invalid' };
      }
      transferUsed = true;
      transferFails = 0;
      const m = matches.get(9007);
      let teams = 0;
      let added = 0;
      if (m) {
        const key = `football:${m.home_team_id}`;
        if (!teamFollows.has(key)) {
          teamFollows.set(key, { sport_type: 'football', team_id: m.home_team_id!, team_name: m.home_team, team_logo: null });
          teams++;
        }
        if (!follows.has(9007)) {
          follows.add(9007);
          added++;
        }
      }
      prefs = { ...prefs, kickoff: false, quiet_enabled: prefs.quiet_enabled === null ? null : true, quiet_start: 22 * 60, quiet_end: 7 * 60 };
      exposePrefs();
      return { status: 'ok', teams, matches: added, prefs: true };
    },

    async reportAiOutput(r) {
      const mode = aiReportMode();
      if (mode === '0') return 'unavailable';
      // Sunucu kuralının taklidi: kullanıcı başına 24 saatte 20 bildirim
      const dayAgo = Date.now() - 86_400_000;
      if (mode === 'limit' || aiReports.filter((x) => x.at > dayAgo).length >= 20) return 'rate_limited';
      const note = r.note?.trim().slice(0, AI_REPORT_NOTE_MAX) || null;
      aiReports.push({ ...r, note, at: Date.now() });
      return 'ok';
    },

    async getShowcase(): Promise<ShowcaseItem[]> {
      if (!showcaseOn() || noWaitlist()) return [];
      const m = matches.get(SHOWCASE_ID);
      return m ? [{ fixture_id: SHOWCASE_ID, sport_type: m.sport_type, showcased_at: showcaseAt, home_team: m.home_team, away_team: m.away_team }] : [];
    },

    async getWaitlist() {
      await new Promise((r) => setTimeout(r, 120));
      if (failWaitlistRead()) throw new TypeError('Failed to fetch');
      return noWaitlist() ? null : { ...waitlist };
    },

    async joinWaitlist(p) {
      await new Promise((r) => setTimeout(r, 300));
      if (failWaitlist()) throw new TypeError('Failed to fetch');
      waitlistCalls.push({ ...p });
      // Tekrar katılma yalnız bayrağı günceller; founder verilmezse mevcut işaret korunur (0025, Döngü 12 bulgu 4)
      waitlist = { joined: true, founder: p.founder ?? (waitlist.joined && waitlist.founder) };
      return { ...waitlist };
    },

    async leaveWaitlist() {
      await new Promise((r) => setTimeout(r, 300));
      if (failWaitlist()) throw new TypeError('Failed to fetch');
      waitlist = { joined: false, founder: false };
    },

    async getNotificationPrefs() {
      if (failPrefs()) throw new TypeError('Failed to fetch');
      return { ...prefs };
    },

    async setNotificationPrefs(p) {
      prefs = { ...p, quiet_enabled: NO_QUIET ? null : p.quiet_enabled };
      exposePrefs();
    },

    async markNbaDigestOpened() {},

    async listTeamWeek(sport, teamIds, fromMs, toMs) {
      if (failOn('teamweek')()) throw new TypeError('Failed to fetch');
      const ids = new Set(teamIds);
      return [...matches.values(), ...weekExtras.values()]
        .filter((m) => m.sport_type === sport)
        .filter((m) => ids.has(m.home_team_id ?? -1) || ids.has(m.away_team_id ?? -1))
        .filter((m) => {
          const t = Date.parse(m.kickoff_at);
          return t >= fromMs && t < toMs;
        })
        .sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at))
        .slice(0, teamWeekRowLimit(ids.size))
        .map(staleRow)
        // e2e (Döngü 37): ?teamweekfull=1 → sunucu satır sınırı doldu taklidi (kesilmiş liste → "eksik olabilir");
        // dolgu satırları 8+ gün sonrası, kartın penceresine girmez
        .concat(
          /[?&]teamweekfull=1(?:&|$)/.test(globalThis.location?.search ?? '')
            ? Array.from({ length: teamWeekRowLimit(ids.size) }, (_, i) => ({
                ...matches.get(9007)!,
                fixture_id: 9700 + i,
                kickoff_at: new Date(toMs + i * 60_000).toISOString(),
              }))
            : [],
        )
        .slice(0, teamWeekRowLimit(ids.size));
    },
    async listNightNba(teamIds, fromMs, toMs) {
      if (failRecaps()) throw new TypeError('Failed to fetch');
      const ids = new Set(teamIds);
      // e2e sayaç: kart ana liste NBA'dayken bu çağrıyı yapmamalı (Döngü 16 bulgu 3)
      const g = globalThis as { __skorNightNbaCalls?: number };
      g.__skorNightNbaCalls = (g.__skorNightNbaCalls ?? 0) + 1;
      return [...matches.values()]
        .filter((m) => m.sport_type === 'nba' && m.status_short === 'FT')
        .filter((m) => ids.has(m.home_team_id ?? -1) || ids.has(m.away_team_id ?? -1))
        .filter((m) => {
          const t = Date.parse(m.kickoff_at);
          return t >= fromMs && t < toMs;
        })
        .map((m) => ({ ...m }));
    },

    async getNbaRecaps(ids) {
      // e2e: ?mockFail=recaps → ağ hatası (kart içi "Yeniden dene"); ?mockSlow=recaps → __skorMockOk'a kadar bekler
      if (/[?&]mockSlow=recaps(?:&|$)/.test(globalThis.location?.search ?? '')) {
        while (!(globalThis as { __skorMockOk?: boolean }).__skorMockOk) await new Promise((r) => setTimeout(r, 100));
      }
      if (failRecaps()) throw new TypeError('Failed to fetch');
      const out = new Map<number, NbaRecap>();
      for (const id of ids) {
        const r = DIGEST_ON ? mockRecaps.get(id) : undefined;
        if (r) out.set(id, r);
      }
      return out;
    },

    async getPremium() {
      return premium;
    },

    async simulateSubscription(plan) {
      premium = plan !== null;
      return premium;
    },
  };
}
