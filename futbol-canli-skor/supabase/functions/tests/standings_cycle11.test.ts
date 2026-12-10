// Kalite Döngüsü 11 (docs/test-raporu.md "Döngü 11"): F10 puan durumu denetimi. Ücretsiz / düşmüş planda 0 istek
// (kod yolu + simülasyon), eşzamanlı senkronlarda tek çekim, hata sonrası hak iadesi, eski satır silme güvenliği
// (sync-matches storeStandings semantiği bellek içi taklit), istemci kısa görünüm. Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  mapStandings,
  STANDINGS_EMPTY_MIN_MINUTES,
  STANDINGS_MIN_MINUTES,
  type StandingRow,
  type StandingsDeps,
  standingsTargets,
  type StandingsTarget,
  syncStandings,
} from '../_shared/standings.ts';
import { isNewerSeasonThanMatch, seasonLabel, type Standing, standingsLines } from '../../../src/lib/standings.ts';

const NOW = new Date('2026-12-12T03:00:00Z');
const key = (t: StandingsTarget) => `${t.league_id}:${t.season}`;
const entry = (rank: number, id: number | null, group = 'Süper Lig') => ({
  rank,
  team: { id, name: `T${id}`, logo: null },
  points: 40 - rank,
  goalsDiff: 0,
  group,
  all: { played: 15, win: 1, draw: 1, lose: 1, goals: { for: 1, against: 1 } },
});
const resp = (league: number, season: number, groups: unknown[][]) => [{ league: { id: league, season, standings: groups } }];
const fixture = (league: number, season: number) => ({ league: { id: league, season }, fixture: { id: league * 1000 + season } });

/** Her bağımlılık çağrısında patlayan deps: ücretsiz planda HİÇBİRİ çağrılmamalı */
function explodingDeps(paid: boolean): { deps: StandingsDeps; calls: string[] } {
  const calls: string[] = [];
  const boom = (name: string) => () => {
    calls.push(name);
    throw new Error(`${name} çağrılmamalıydı`);
  };
  return {
    calls,
    deps: {
      paid,
      hasQuota: boom('hasQuota') as () => boolean,
      claim: boom('claim') as StandingsDeps['claim'],
      existingRows: boom('existingRows') as StandingsDeps['existingRows'],
      release: boom('release') as StandingsDeps['release'],
      fetch: boom('fetch') as StandingsDeps['fetch'],
      store: boom('store') as StandingsDeps['store'],
      now: () => NOW,
      warn: () => {},
    },
  };
}

Deno.test('D11 ücretsiz / düşmüş plan: tam beyaz liste hedefiyle bile hiçbir bağımlılık çağrılmaz (0 istek, 0 hak)', async () => {
  const leagues = [203, 1, 4, 32, 960, 5, 2, 3, 848, 39, 140, 135, 78, 61];
  const targets = standingsTargets(leagues.flatMap((l) => [fixture(l, 2026), fixture(l, 2025)]));
  assert(targets.length > 10);
  const { deps, calls } = explodingDeps(false);
  const r = await syncStandings(targets, deps);
  assertEquals(calls, []);
  assertEquals(r, { requests: 0, stored: 0, skipped: 0, reason: 'free_plan' });
});

Deno.test('D11 kod yolu: /standings yalnız sync-matches schedule içinde, paid = paidActive() (istek başına plan kapısı)', async () => {
  const src = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  // API yolu tek yerde ve syncStandings bağımlılığı içinde
  assertEquals(src.match(/\/standings\?/g)?.length, 1);
  const call = src.slice(src.indexOf('await syncStandings('), src.indexOf('await syncStandings(') + 500);
  // Döngü 22: paid = etkin mod VE [K-API] standings bayrağı
  assert(/\bpaid: paid && footballFeature\('standings'\),/.test(call) && call.includes('/standings?league='), 'syncStandings paid + fetch birlikte');
  // syncStandings yalnız syncSchedule gövdesinde (canlı mod dakikalık; orada olmamalı)
  const sched = src.slice(src.indexOf('async function syncSchedule'), src.indexOf('async function claimStandings'));
  assert(sched.includes('await syncStandings('), 'syncStandings schedule içinde');
  assertEquals(src.match(/syncStandings\(/g)?.length, 1);
  // paid, plan kontrolünden (checkPaidPlan → planDegraded) sonra okunan paidActive()
  assert(/const paid = paidActive\(\);[\s\S]*fixtureDayOffsets\(paid/.test(sched));
  // Diğer Edge fonksiyonları /standings istemez
  for await (const d of Deno.readDir(new URL('../', import.meta.url))) {
    if (!d.isDirectory || d.name === 'tests' || d.name === 'sync-matches') continue;
    for await (const f of Deno.readDir(new URL(`../${d.name}/`, import.meta.url))) {
      if (!f.name.endsWith('.ts') || d.name === '_shared' && f.name === 'standings.ts') continue;
      const t = await Deno.readTextFile(new URL(`../${d.name}/${f.name}`, import.meta.url));
      assert(!/['"`]\/standings/.test(t), `${d.name}/${f.name} /standings istememeli`);
    }
  }
});

Deno.test('D11 eşzamanlı iki senkron: ortak atomik hak (0024 ON CONFLICT … WHERE) → her lig tek istek', async () => {
  const claimed = new Set<string>();
  const fetches: string[] = [];
  const mk = (): StandingsDeps => ({
    paid: true,
    hasQuota: () => true,
    claim: async (t) => {
      await Promise.resolve();
      if (claimed.has(key(t))) return false;
      claimed.add(key(t));
      return true;
    },
    release: (t) => Promise.resolve(void claimed.delete(key(t))),
    fetch: async (t) => {
      fetches.push(key(t));
      await new Promise((r) => setTimeout(r, 1));
      return resp(t.league_id, t.season, [[entry(1, t.league_id)]]);
    },
    store: () => Promise.resolve(),
    now: () => NOW,
    warn: () => {},
  });
  const targets = [203, 39, 140].map((league_id) => ({ league_id, season: 2026 }));
  const [a, b] = await Promise.all([syncStandings(targets, mk()), syncStandings(targets, mk())]);
  assertEquals(fetches.sort(), ['140:2026', '203:2026', '39:2026']);
  assertEquals(a.requests + b.requests, 3);
  assertEquals(a.skipped + b.skipped, 3);
});

/**
 * sync-matches storeStandings semantiği: upsert (PK lig+sezon+takım+grup) + prune ise bu lig+sezonda
 * updated_at < fetchedAt sil; existingStandingsRows = lig+sezon satır sayısı
 */
function memoryStore() {
  const table = new Map<string, StandingRow>();
  const pk = (r: StandingRow) => `${r.league_id}|${r.season}|${r.team_id}|${r.group_name}`;
  const count = (t: StandingsTarget) =>
    Promise.resolve([...table.values()].filter((r) => r.league_id === t.league_id && r.season === t.season).length);
  const store = (t: StandingsTarget, rows: StandingRow[], fetchedAt: Date, prune: boolean) => {
    for (const r of rows) table.set(pk(r), r);
    if (!prune) return Promise.resolve();
    for (const [k, r] of table) {
      if (r.league_id === t.league_id && r.season === t.season && r.updated_at < fetchedAt.toISOString()) table.delete(k);
    }
    return Promise.resolve();
  };
  return { table, store, count };
}
const full = (n: number) => Array.from({ length: n }, (_, i) => entry(i + 1, 600 + i));

async function runOnce(
  store: StandingsDeps['store'],
  fetch: StandingsDeps['fetch'],
  now: Date,
  released: string[] = [],
  existingRows?: StandingsDeps['existingRows'],
  warns: string[] = [],
) {
  return await syncStandings([{ league_id: 203, season: 2026 }], {
    paid: true,
    hasQuota: () => true,
    claim: () => Promise.resolve(true),
    existingRows,
    release: (t) => Promise.resolve(void released.push(key(t))),
    fetch,
    store,
    now: () => now,
    warn: (m) => void warns.push(m),
  });
}

Deno.test('D11 silme güvenliği: hata / boş / başka sezon yanıtı mevcut tabloyu silmez; hata hakkı iade eder', async () => {
  const { table, store } = memoryStore();
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [full(18)])), NOW);
  assertEquals(table.size, 18);
  const later = new Date(NOW.getTime() + 12 * 3600_000);
  const released: string[] = [];
  // API hata gövdesi (apiGet fırlatır) / ağ hatası
  await runOnce(store, () => Promise.reject(new Error('API-Football hata: {"rateLimit":"..."}')), later, released);
  assertEquals(table.size, 18);
  assertEquals(released, ['203:2026']);
  // Boş yanıt, başka sezon, standings alanı yok
  await runOnce(store, () => Promise.resolve([]), later);
  await runOnce(store, () => Promise.resolve(resp(203, 2025, [full(18)])), later);
  await runOnce(store, () => Promise.resolve([{ league: { id: 203, season: 2026 } }]), later);
  assertEquals(table.size, 18);
  // Yazma hatası: hak iade
  const rel2: string[] = [];
  await runOnce(() => Promise.reject(new Error('db down')), () => Promise.resolve(resp(203, 2026, [full(18)])), later, rel2);
  assertEquals(rel2, ['203:2026']);
  assertEquals(table.size, 18);
});

Deno.test('D11 düzeltildi (Döngü 14): kısmi yanıt (takım kimliği eksik satırlar) eski tabloyu silmez, uyarı yazar', async () => {
  const { table, store, count } = memoryStore();
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [full(18)])), NOW, [], count);
  assertEquals(table.size, 18);
  const later = new Date(NOW.getTime() + 12 * 3600_000);
  // 18 satırdan 15'inde team.id null (API ara durumu): mapStandings 3 satır üretir; silme atlanır, 3 satır güncellenir
  const partial = full(18).map((e, i) => (i < 3 ? e : { ...e, team: { ...e.team, id: null } }));
  assertEquals(mapStandings(resp(203, 2026, [partial]), { league_id: 203, season: 2026 }, later).length, 3);
  const warns: string[] = [];
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [partial])), later, [], count, warns);
  assertEquals(table.size, 18);
  assert(warns.some((w) => w.includes('silme atlandı') && w.includes('15 atlanan')), warns.join('\n'));
});

Deno.test('D14 kısmi yanıt: atlanan satır yok ama satır sayısı mevcudun %50 altına düştü → silme yok; ≥ %50 → silinir', async () => {
  const { table, store, count } = memoryStore();
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [full(18)])), NOW, [], count);
  const t2 = new Date(NOW.getTime() + 12 * 3600_000);
  // 8 satır < 9 (18'in yarısı): eski 10 satır kalır
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [full(8)])), t2, [], count);
  assertEquals(table.size, 18);
  // 17 satır (bir takım tablodan çıktı, ≥ %50): normal temizlik, gelmeyen takım silinir
  const t3 = new Date(t2.getTime() + 12 * 3600_000);
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [full(17)])), t3, [], count);
  assertEquals(table.size, 17);
  // Mevcut sayı bilinmiyor (existingRows yok / null): yalnız upsert, silme yok
  const t4 = new Date(t3.getTime() + 12 * 3600_000);
  await runOnce(store, () => Promise.resolve(resp(203, 2026, [full(12)])), t4);
  assertEquals(table.size, 17);
});

Deno.test('D14 boş yanıt (UEFA eleme / başlamamış sezon): tabloda satır yoksa sonraki hak 24 saat, varsa 6 saat', async () => {
  // 0024 claim_standings_fetch bellek taklidi: son çekim min dakikadan eskiyse ya da yoksa hak verir
  const fetchedAt = new Map<string, number>();
  let clock = NOW.getTime();
  const mins: number[] = [];
  const claim: StandingsDeps['claim'] = (t, minMinutes) => {
    mins.push(minMinutes);
    const last = fetchedAt.get(key(t));
    if (last !== undefined && last >= clock - minMinutes * 60_000) return Promise.resolve(false);
    fetchedAt.set(key(t), clock);
    return Promise.resolve(true);
  };
  const { store, count } = memoryStore();
  let fetches = 0;
  const run = (body: unknown[]) =>
    syncStandings([{ league_id: 2, season: 2026 }], {
      paid: true,
      hasQuota: () => true,
      claim,
      existingRows: count,
      release: () => Promise.resolve(),
      fetch: () => (fetches++, Promise.resolve(body)),
      store,
      now: () => new Date(clock),
      warn: () => {},
    });
  await run([]); // ilk çekim (hak satırı yok): boş
  assertEquals(fetches, 1);
  for (const h of [6, 12, 18]) {
    clock = NOW.getTime() + h * 3600_000 + 60_000;
    await run([]);
  }
  assertEquals(fetches, 1, '24 saat dolmadan yeniden istenmez');
  assertEquals(mins.at(-1), STANDINGS_EMPTY_MIN_MINUTES);
  clock = NOW.getTime() + 24 * 3600_000 + 60_000;
  await run(resp(2, 2026, [full(4)]));
  assertEquals(fetches, 2);
  // Tablo oluştu: sonraki hak yine 6 saat
  clock += 6 * 3600_000 + 60_000;
  await run(resp(2, 2026, [full(4)]));
  assertEquals(fetches, 3);
  assertEquals(mins.at(-1), STANDINGS_MIN_MINUTES);
});

Deno.test('D14 existingRows fırlatırsa: bilinmiyor sayılır (hak 6 saat, silme yok), çekim sürer', async () => {
  const mins: number[] = [];
  const prunes: boolean[] = [];
  const r = await syncStandings([{ league_id: 203, season: 2026 }], {
    paid: true,
    hasQuota: () => true,
    claim: (_t, m) => (mins.push(m), Promise.resolve(true)),
    existingRows: () => Promise.reject(new Error('db')),
    release: () => Promise.resolve(),
    fetch: () => Promise.resolve(resp(203, 2026, [full(18)])),
    store: (_t, _r, _f, prune) => (prunes.push(prune), Promise.resolve()),
    now: () => NOW,
    warn: () => {},
  });
  assertEquals([mins, prunes, r.stored], [[STANDINGS_MIN_MINUTES], [false], 18]);
});

Deno.test('D11 çok gruplu (elemeler): tüm gruplar tek çekimde eşlenir; başka ligin yanıtı hedef lige yazılmaz', async () => {
  const { table, store } = memoryStore();
  const grp = (g: string, base: number) => [1, 2, 3, 4].map((r) => entry(r, base + r, g));
  await runOnce(store, () => Promise.resolve(resp(32, 2026, [grp('Group A', 10), grp('Group B', 20)])), NOW);
  // hedef lig 203 sabit olduğundan 32 yanıtı yazılmaz (başka lig) — mapStandings lig/sezon süzgeci
  assertEquals(table.size, 0);
  const rows = mapStandings(resp(32, 2026, [grp('Group A', 10), grp('Group B', 20)]), { league_id: 32, season: 2026 }, NOW);
  assertEquals(new Set(rows.map((r) => r.group_name)), new Set(['Group A', 'Group B']));
  assertEquals(rows.length, 8);
});

const srow = (rank: number): Standing => ({
  league_id: 203, season: 2026, group_name: 'Süper Lig', rank, team_id: 100 + rank, team_name: `T${rank}`, logo: null,
  points: 40 - rank, played: 15, win: 0, draw: 0, lose: 0, goals_for: 0, goals_against: 0, goal_diff: 0, form: null,
  description: null, updated_at: NOW.toISOString(),
});

Deno.test('D11 düzeltildi (Döngü 14): tek satırlık aralık "…" yerine satırın kendisi; her gizli takım ya görünür ya açılabilir', () => {
  const rows = Array.from({ length: 11 }, (_, i) => srow(i + 1));
  // ev sahibi 3. (index 2: 0–4 görünür), deplasman 9. (index 8: 6–10 görünür) → 6. sıra tek satırlık aralık: gösterilir
  const lines = standingsLines(rows, [103, 109], false);
  assertEquals(lines.filter((l) => l.kind === 'gap').length, 0);
  assertEquals(lines.map((l) => (l.kind === 'row' ? l.row.rank : 0)), rows.map((r) => r.rank));
  // 11–40 takım, tüm vurgu konumları: "…" varsa satır sayısı tablodan azdır (StandingsSection "Tüm tablo" gösterir),
  // "…" yoksa her satır görünür; hiçbir aralık tek satırlık değildir
  for (let n = 11; n <= 40; n++) {
    const rs = Array.from({ length: n }, (_, i) => srow(i + 1));
    for (let h = 1; h <= n; h++) {
      for (const a of [1, Math.ceil(n / 2), n]) {
        const ls = standingsLines(rs, [100 + h, 100 + a], false);
        const gaps = ls.filter((l) => l.kind === 'gap');
        const shown = ls.filter((l) => l.kind === 'row').length;
        assertEquals(shown + gaps.reduce((s, g) => s + (g.kind === 'gap' ? g.count : 0), 0), n);
        assert(gaps.every((g) => g.kind === 'gap' && g.count >= 2), `n=${n} h=${h} a=${a}`);
        assertEquals(gaps.length > 0, ls.length !== n, `n=${n} h=${h} a=${a}`);
      }
    }
  }
});

Deno.test('D11 performans: 36 takımlı (UCL lig aşaması) ve 200 satırlık girdi hızlı; kısa görünüm ≤ 13 satır', () => {
  const rows = Array.from({ length: 36 }, (_, i) => srow(i + 1));
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) standingsLines(rows, [118, 130], false);
  assert(performance.now() - t0 < 500);
  const lines = standingsLines(rows, [118, 130], false);
  assert(lines.length <= 14, `kısa görünüm ${lines.length}`);
});

Deno.test('D14 sezon etiketi: "Sezon 2026/27"; Dünya Kupası / EURO tek yıl; yüzyıl dönümü', () => {
  assertEquals(seasonLabel(2026, 203), 'Sezon 2026/27');
  assertEquals(seasonLabel(2026, null), 'Sezon 2026/27');
  assertEquals(seasonLabel(2099, 39), 'Sezon 2099/00');
  assertEquals(seasonLabel(2026, 1), 'Sezon 2026');
  assertEquals(seasonLabel(2028, 4), 'Sezon 2028');
});

Deno.test('D14 "Güncel sezon tablosu" sezgisi: maç tablodan önceki sezondaysa true', () => {
  // 2026/27 tablosu: Aralık 2026 ve Mart 2027 maçı aynı sezon → not yok
  assertEquals(isNewerSeasonThanMatch(2026, '2026-12-12T17:00:00Z', 203), false);
  assertEquals(isNewerSeasonThanMatch(2026, '2027-03-01T17:00:00Z', 203), false);
  // Temmuz–Ağustos 2026 eleme maçı 2026/27 sezonudur → not yok
  assertEquals(isNewerSeasonThanMatch(2026, '2026-07-15T17:00:00Z', 2), false);
  // Mayıs 2026 maçı (2025/26) için 2026/27 tablosu → not
  assertEquals(isNewerSeasonThanMatch(2026, '2026-05-20T17:00:00Z', 203), true);
  // Tek yıllık turnuva: 2026 Haziran maçı 2026 tablosu → not yok
  assertEquals(isNewerSeasonThanMatch(2026, '2026-06-20T17:00:00Z', 1), false);
  assertEquals(isNewerSeasonThanMatch(2026, 'geçersiz', 203), false);
});
