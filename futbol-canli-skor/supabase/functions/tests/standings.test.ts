// _shared/standings.ts (F10 Puan durumu, GELISTIRMELER 3.41): /standings eşlemesi, lig+sezon tekilleştirme ve
// senkron döngüsünün kota kuralları (ücretsiz planda 0 istek, rezerv, 6 saatlik hak). Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  mapStandings,
  MAX_STANDINGS_PER_RUN,
  type StandingRow,
  type StandingsDeps,
  standingsTargets,
  type StandingsTarget,
  syncStandings,
} from '../_shared/standings.ts';

const NOW = new Date('2026-12-12T03:00:00Z');
const fx = (league: number, season: number | string | null) => ({ league: { id: league, season }, fixture: { id: 1 } });

const entry = (rank: number, id: number, name: string, extra: Record<string, unknown> = {}) => ({
  rank,
  team: { id, name, logo: `https://media.api-sports.io/football/teams/${id}.png` },
  points: 40 - rank,
  goalsDiff: 10 - rank,
  group: 'Süper Lig',
  form: 'WWDLW',
  status: 'same',
  description: rank === 1 ? 'Promotion - Champions League (League phase: )' : null,
  all: { played: 15, win: 12 - rank, draw: 2, lose: rank, goals: { for: 30 - rank, against: 10 + rank } },
  ...extra,
});
const resp = (league: number, season: number, groups: unknown[][]) => [{ league: { id: league, season, standings: groups } }];

Deno.test('standingsTargets: lig+sezon tekil, tablosuz ligler (10, 531) ve geçersiz sezon atlanır, sıralı', () => {
  const t = standingsTargets([fx(203, 2026), fx(39, 2026), fx(203, 2026), fx(10, 2026), fx(531, 2026), fx(2, null), fx(2, 'x'), fx(140, '2026'), {}, null]);
  assertEquals(t, [
    { league_id: 39, season: 2026 },
    { league_id: 140, season: 2026 },
    { league_id: 203, season: 2026 },
  ]);
});

Deno.test('standingsTargets: aynı lig iki sezon (sezon geçişi) iki hedef; üst sınır MAX_STANDINGS_PER_RUN', () => {
  assertEquals(standingsTargets([fx(1, 2026), fx(1, 2025)]).length, 2);
  const many = Array.from({ length: 40 }, (_, i) => fx(1000 + i, 2026));
  assertEquals(standingsTargets(many).length, MAX_STANDINGS_PER_RUN);
  assertEquals(standingsTargets([]), []);
});

Deno.test('mapStandings: alanlar, grup adı, form, açıklama, updated_at', () => {
  const rows = mapStandings(resp(203, 2026, [[entry(1, 645, 'Galatasaray'), entry(2, 611, 'Fenerbahce')]]), { league_id: 203, season: 2026 }, NOW);
  assertEquals(rows.length, 2);
  const g = rows[0];
  assertEquals(g, {
    league_id: 203,
    season: 2026,
    group_name: 'Süper Lig',
    rank: 1,
    team_id: 645,
    team_name: 'Galatasaray',
    logo: 'https://media.api-sports.io/football/teams/645.png',
    points: 39,
    played: 15,
    win: 11,
    draw: 2,
    lose: 1,
    goals_for: 29,
    goals_against: 11,
    goal_diff: 9,
    form: 'WWDLW',
    description: 'Promotion - Champions League (League phase: )',
    updated_at: NOW.toISOString(),
  });
  assertEquals(rows[1].description, null);
});

Deno.test('mapStandings: çok gruplu turnuva (elemeler) — her grup ayrı group_name', () => {
  const rows = mapStandings(
    resp(32, 2024, [
      [entry(1, 777, 'Turkey', { group: 'Group A' }), entry(2, 1108, 'Scotland', { group: 'Group A' })],
      [entry(1, 768, 'Italy', { group: 'Group B' })],
    ]),
    { league_id: 32, season: 2024 },
    NOW,
  );
  assertEquals(rows.map((r) => `${r.group_name}:${r.rank}:${r.team_name}`), ['Group A:1:Turkey', 'Group A:2:Scotland', 'Group B:1:Italy']);
});

Deno.test('mapStandings: bozuk girdi — kimliksiz/sırasız satır atlanır, PK tekrarı tek, eksik sayılar 0, goalsDiff yoksa hesaplanır', () => {
  const rows = mapStandings(
    resp(39, 2026, [
      [
        entry(1, 40, 'Liverpool', { goalsDiff: null, form: 'W?X', group: null }),
        entry(1, 40, 'Liverpool'), // aynı takım aynı grup değil (group 'Süper Lig' ≠ '') → ayrı PK; aynı grupta tekrar:
        entry(1, 40, 'Liverpool', { group: null }),
        { rank: 3, team: { name: 'Kimliksiz' } },
        { team: { id: 5, name: 'Sırasız' } },
        { rank: 4, team: { id: 6, name: '' } },
        { rank: 5, team: { id: 7, name: 'Boş' }, all: {} },
      ],
      'grup dizisi değil' as unknown as unknown[],
    ]),
    { league_id: 39, season: 2026 },
    NOW,
  );
  assertEquals(rows.map((r) => `${r.team_id}|${r.group_name}`), ['40|', '40|Süper Lig', '7|']);
  assertEquals(rows[0].goal_diff, 29 - 11); // goals.for − goals.against
  assertEquals(rows[0].form, null); // W/D/L dışı harf
  const empty = rows[2];
  assertEquals([empty.points, empty.played, empty.win, empty.goals_for, empty.goal_diff, empty.logo], [0, 0, 0, 0, 0, null]);
});

Deno.test('mapStandings: yanıt başka lig/sezona aitse satır yok; boş / null yanıt', () => {
  assertEquals(mapStandings(resp(203, 2025, [[entry(1, 645, 'Galatasaray')]]), { league_id: 203, season: 2026 }, NOW), []);
  assertEquals(mapStandings(resp(39, 2026, [[entry(1, 645, 'Galatasaray')]]), { league_id: 203, season: 2026 }, NOW), []);
  assertEquals(mapStandings([], { league_id: 203, season: 2026 }, NOW), []);
  assertEquals(mapStandings(null as unknown as [], { league_id: 203, season: 2026 }, NOW), []);
});

/** Sahte bağımlılıklar: istek, hak ve yazma sayaçları */
function fakeDeps(over: Partial<StandingsDeps> = {}) {
  const log = { fetch: [] as string[], claim: [] as string[], release: [] as string[], stored: [] as StandingRow[][] };
  const claimed = new Set<string>();
  const key = (t: StandingsTarget) => `${t.league_id}/${t.season}`;
  const deps: StandingsDeps = {
    paid: true,
    hasQuota: () => true,
    claim: (t) => {
      log.claim.push(key(t));
      if (claimed.has(key(t))) return Promise.resolve(false); // 6 saat dolmadı
      claimed.add(key(t));
      return Promise.resolve(true);
    },
    release: (t) => {
      log.release.push(key(t));
      claimed.delete(key(t));
      return Promise.resolve();
    },
    fetch: (t) => {
      log.fetch.push(key(t));
      return Promise.resolve(resp(t.league_id, t.season, [[entry(1, t.league_id * 10, `T${t.league_id}`)]]));
    },
    store: (_t, rows) => {
      log.stored.push(rows);
      return Promise.resolve();
    },
    now: () => NOW,
    warn: () => {},
    ...over,
  };
  return { deps, log };
}
const T = (...ids: number[]) => ids.map((league_id) => ({ league_id, season: 2026 }));

Deno.test('syncStandings: ücretsiz planda 0 istek, 0 hak, 0 yazma', async () => {
  const { deps, log } = fakeDeps({ paid: false });
  const r = await syncStandings(T(203, 39), deps);
  assertEquals(r, { requests: 0, stored: 0, skipped: 0, reason: 'free_plan' });
  assertEquals([log.fetch.length, log.claim.length, log.stored.length], [0, 0, 0]);
});

Deno.test('syncStandings: ücretli — lig başına 1 istek; ikinci çalıştırma (hak alınmış, < 6 sa) 0 istek', async () => {
  const { deps, log } = fakeDeps();
  const r1 = await syncStandings(T(203, 39, 140), deps);
  assertEquals(r1, { requests: 3, stored: 3, skipped: 0 });
  const r2 = await syncStandings(T(203, 39, 140), deps);
  assertEquals(r2, { requests: 0, stored: 0, skipped: 3 });
  assertEquals(log.fetch, ['203/2026', '39/2026', '140/2026']);
});

Deno.test('syncStandings: kota rezervi dolunca durur, hak yakılmaz', async () => {
  let left = 1;
  const { deps, log } = fakeDeps({ hasQuota: () => left-- > 0 });
  const r = await syncStandings(T(203, 39, 140), deps);
  assertEquals(r, { requests: 1, stored: 1, skipped: 2, reason: 'quota_reserve' });
  assertEquals(log.claim, ['203/2026']); // 39 ve 140 için hak alınmadı → sonraki çalıştırmada çekilebilir
});

Deno.test('syncStandings: API hatası → hak geri verilir, diğer ligler sürer', async () => {
  const { deps, log } = fakeDeps();
  const base = deps.fetch;
  deps.fetch = (t) => (t.league_id === 39 ? Promise.reject(new Error('API-Football 500')) : base(t));
  const r = await syncStandings(T(203, 39, 140), deps);
  assertEquals(r, { requests: 3, stored: 2, skipped: 0 });
  assertEquals(log.release, ['39/2026']);
  // Geri verilen lig sonraki çalıştırmada yeniden çekilir, diğerleri çekilmez
  deps.fetch = base;
  const r2 = await syncStandings(T(203, 39, 140), deps);
  assertEquals(r2.requests, 1);
});

Deno.test('syncStandings: claim RPC yok (0024 uygulanmadı) → hiç istek atılmaz', async () => {
  const { deps, log } = fakeDeps({ claim: () => Promise.reject(new Error('function not found')) });
  const r = await syncStandings(T(203, 39), deps);
  assertEquals(r, { requests: 0, stored: 0, skipped: 2, reason: 'claim_failed' });
  assertEquals(log.fetch.length, 0);
});

Deno.test('syncStandings: boş yanıt (tablosuz turnuva) eski tabloyu silmez, hak kalır; yazma hatası hakkı geri verir', async () => {
  const { deps, log } = fakeDeps({ fetch: () => Promise.resolve([]) });
  const r = await syncStandings(T(2), deps);
  assertEquals(r, { requests: 1, stored: 0, skipped: 0 });
  assertEquals([log.stored.length, log.release.length], [0, 0]);

  const f2 = fakeDeps({ store: () => Promise.reject(new Error('relation "standings" does not exist')) });
  const r2 = await syncStandings(T(203), f2.deps);
  assertEquals(r2.stored, 0);
  assertEquals(f2.log.release, ['203/2026']);
});

Deno.test('syncStandings: hedef yoksa hiçbir bağımlılık çağrılmaz', async () => {
  const { deps, log } = fakeDeps();
  assertEquals(await syncStandings([], deps), { requests: 0, stored: 0, skipped: 0 });
  assert(!log.claim.length && !log.fetch.length);
});

// Döngü 26: hesap askısı (isFatal) → ilk hatada durur, hak geri verilir, kalan ligler istenmez
Deno.test('syncStandings d26: isFatal hatası döngüyü durdurur (askı); isFatal yoksa her lig denenir', async () => {
  const SUSP = 'API-Football: HESAP ASKIDA (access suspended)';
  const failing = () => Promise.reject(new Error(SUSP));
  const a = fakeDeps({ fetch: (t) => (a.log.fetch.push(`${t.league_id}/${t.season}`), failing()), isFatal: (e) => e instanceof Error && e.message === SUSP });
  const r = await syncStandings(T(203, 39, 140), a.deps);
  assertEquals(r, { requests: 1, stored: 0, skipped: 2, reason: 'suspended' });
  assertEquals([a.log.fetch.length, a.log.release], [1, ['203/2026']]);
  const b = fakeDeps({ fetch: (t) => (b.log.fetch.push(`${t.league_id}/${t.season}`), failing()) });
  const r2 = await syncStandings(T(203, 39, 140), b.deps);
  assertEquals([r2.requests, b.log.fetch.length, r2.reason], [3, 3, undefined]);
});
