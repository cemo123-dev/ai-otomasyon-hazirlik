// Döngü 21 (test turu 16 bulguları): sürüm 1.1.1, kart TSİ kuralları, özet sahiplenmesi (eşzamanlılık), push
// hatasında özet. Saf mantık + sahte DB; env/ağ yok.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { ensureRecaps, type GenerateFn, type RecapDb } from '../_shared/nbaRecaps.ts';
import type { DigestGame } from '../_shared/nbaDigest.ts';
import { istanbulDayStartMs } from '../../../src/lib/days.ts';
import { nightCardVisibleAt, nightGames, nightWindow } from '../../../src/lib/nightRecap.ts';

const HOUR = 3_600_000;

Deno.test('d16 1 (P1): app.json 1.1.1, runtimeVersion appVersion (OTA 1.1.0 ikilisine gitmez), versionCode EAS remote', async () => {
  const app = JSON.parse(await Deno.readTextFile(new URL('../../../app.json', import.meta.url))).expo;
  const eas = JSON.parse(await Deno.readTextFile(new URL('../../../eas.json', import.meta.url)));
  assertEquals(app.version, '1.1.1');
  assertEquals(app.runtimeVersion, { policy: 'appVersion' });
  assertEquals(app.android.runtimeVersion, { policy: 'appVersion' });
  // versionCode/buildNumber app.json'da YOK: appVersionSource remote + autoIncrement (EAS sunucusu bir artırır)
  assertEquals(app.android.versionCode, undefined);
  assertEquals(app.ios.buildNumber, undefined);
  assertEquals(eas.cli.appVersionSource, 'remote');
  assertEquals(eas.build.production.autoIncrement, true);
});

Deno.test('d16 2 (P2-1): kart penceresi ve öğlen gizleme TSİ — cihaz saat diliminden bağımsız', () => {
  // 10 Ara 08:59Z = 11:59 TSİ → görünür; 09:00Z = 12:00 TSİ → gizli (cihaz UTC ya da New York olsa da)
  assert(nightCardVisibleAt(Date.UTC(2026, 11, 10, 8, 59), false, istanbulDayStartMs));
  assert(!nightCardVisibleAt(Date.UTC(2026, 11, 10, 9, 0), false, istanbulDayStartMs));
  // 21:30Z (00:30 TSİ, ertesi gün) → görünür; pencere 10 Ara 09:00Z – 11 Ara 09:00Z
  const t = Date.UTC(2026, 11, 10, 21, 30);
  assert(nightCardVisibleAt(t, false, istanbulDayStartMs));
  assertEquals(nightWindow(t, false, istanbulDayStartMs), { from: Date.UTC(2026, 11, 10, 9), to: Date.UTC(2026, 11, 11, 9) });
  // Sunucu digestWindow ile aynı: 06:05Z → 9 Ara 09:00Z – 10 Ara 09:00Z
  assertEquals(nightWindow(Date.UTC(2026, 11, 10, 6, 5), false, istanbulDayStartMs), {
    from: Date.UTC(2026, 11, 9, 9),
    to: Date.UTC(2026, 11, 10, 9),
  });
  // Önizleme zorlaması: dakikaya yuvarlı (render'lar arası sabit)
  const f1 = nightWindow(Date.UTC(2026, 11, 10, 15, 0, 1), true, istanbulDayStartMs);
  const f2 = nightWindow(Date.UTC(2026, 11, 10, 15, 0, 59), true, istanbulDayStartMs);
  assertEquals(f1, f2);
  assertEquals(f1.to - f1.from, 24 * HOUR + 60_000);
});

Deno.test('d16 3 (P2-2): nightGames ekran verisinden süzer (FT + skor + takip + pencere, sıralı)', () => {
  const win = { from: Date.UTC(2026, 11, 9, 9), to: Date.UTC(2026, 11, 10, 9) };
  const m = (id: number, o: Record<string, unknown> = {}) => ({
    fixture_id: id,
    sport_type: 'nba',
    status_short: 'FT',
    home_score: 100,
    away_score: 90,
    home_team_id: 1,
    away_team_id: 2,
    kickoff_at: '2026-12-10T01:00:00Z',
    ...o,
  });
  const all = [
    m(1, { kickoff_at: '2026-12-10T03:00:00Z' }),
    m(2, { kickoff_at: '2026-12-10T00:30:00Z', home_team_id: 5, away_team_id: 1 }),
    m(3, { status_short: 'LIVE' }),
    m(4, { home_team_id: 7, away_team_id: 8 }),
    m(5, { kickoff_at: '2026-12-10T09:00:00Z' }), // pencere dışı (12:00 TSİ)
    m(6, { home_score: null }),
    m(7, { sport_type: 'football' }),
  ];
  assertEquals(nightGames(all, new Set([1]), win).map((g) => g.fixture_id), [2, 1]);
});

Deno.test('d16 4 (P2-2): istemci kaynağı — kart ana liste NBA\'dayken listMatches çağırmaz; yenileme/odak tazeler', async () => {
  const hook = await Deno.readTextFile(new URL('../../../src/hooks/useNbaRecaps.ts', import.meta.url));
  assert(!hook.includes('listMatches('), 'hook listMatches çağırmamalı');
  assert(hook.includes('listNightNba('));
  const index = await Deno.readTextFile(new URL('../../../src/app/index.tsx', import.meta.url));
  assert(/useNightRecap\(nbaOnScreen, nightRefresh\)/.test(index));
  assert((index.match(/setNightRefresh\(\(n\) => n \+ 1\)/g) ?? []).length >= 2, 'odak + aşağı çekme');
  // P2-5: ListHeaderComponent memo'lu öğe
  assert(index.includes('ListHeaderComponent={nightHeader}'));
  assert(/const nightHeader = useMemo\(/.test(index));
  // Maçlar bilinmeden kart yok: 'loading' durumu kalktı (iskelet görünüp kaybolmaz)
  assert(!hook.includes("status: 'loading'"));
});

Deno.test('d16 5 (P2-3/P2-4): AI hapı accessible; her AI özeti için ayrı Hata bildir; kart memo', async () => {
  const src = await Deno.readTextFile(new URL('../../../src/components/nba/NbaRecapCard.tsx', import.meta.url));
  assert(/style=\{styles\.aiPill\}\s+accessible\s+accessibilityLabel=/.test(src));
  assert(src.includes("recap?.source === 'gemini' ? (") && src.includes('<ReportAiButton fixtureId={m.fixture_id}'));
  assert(!src.includes('aiShown[0].fixture_id'), 'kart başına tek buton kalmamalı');
  assert(src.includes('export const NightRecapCard = memo('));
});

// ─────────────────────────────────────────────── P2-6: özet sahiplenmesi (sahte DB, gerçek upsert/update anlamı)
const game = (id: number, o: Partial<DigestGame> = {}): DigestGame => ({
  fixture_id: id,
  home_team: 'Rockets',
  away_team: 'Lakers',
  home_team_id: 10,
  away_team_id: 20,
  home_score: 112,
  away_score: 105,
  status_short: 'FT',
  period: 4,
  kickoff_at: '2026-12-10T00:00:00Z',
  box_score: [{ name: 'Jalen Smith', team: 'home', minutes: 30, points: 31, rebounds: 8, assists: 4, fgm: 13, fga: 25 }],
  period_scores: { home: [30, 25, 27, 30], away: [28, 26, 24, 27] },
  ...o,
});

type Row = { fixture_id: number; recap: string; source: string; model?: string | null };
function fakeDb(rows: Map<number, Row>, opts: { failSelect?: boolean } = {}): RecapDb {
  return {
    from(_t: string) {
      const st: { op: string; ins: number[]; payload?: Row | Partial<Row>; eqs: [string, unknown][]; head?: boolean } = {
        op: 'select',
        ins: [],
        eqs: [],
      };
      const q = {
        select: (_c?: string, o?: { head?: boolean }) => {
          if (st.op === 'select') st.head = !!o?.head;
          return q;
        },
        in: (_c: string, v: number[]) => ((st.ins = v), q),
        eq: (c: string, v: unknown) => (st.eqs.push([c, v]), q),
        gte: () => q,
        upsert: (r: Row) => ((st.op = 'upsert'), (st.payload = r), q),
        update: (r: Partial<Row>) => ((st.op = 'update'), (st.payload = r), q),
        then: async (res: (v: unknown) => void) => {
          await Promise.resolve(); // eşzamanlı çalıştırmalar araya girsin
          if (st.op === 'select') {
            if (opts.failSelect) return res({ data: null, error: { message: 'x' } });
            if (st.head) return res({ count: [...rows.values()].filter((r) => r.source === 'gemini').length, error: null });
            return res({ data: st.ins.filter((id) => rows.has(id)).map((fixture_id) => ({ fixture_id })), error: null });
          }
          if (st.op === 'upsert') {
            const r = st.payload as Row;
            if (rows.has(r.fixture_id)) return res({ data: [], error: null }); // on conflict do nothing
            rows.set(r.fixture_id, { ...r });
            return res({ data: [{ fixture_id: r.fixture_id }], error: null });
          }
          const id = st.eqs.find(([c]) => c === 'fixture_id')?.[1] as number;
          const src = st.eqs.find(([c]) => c === 'source')?.[1];
          const cur = rows.get(id);
          if (cur && (src === undefined || cur.source === src)) rows.set(id, { ...cur, ...(st.payload as Partial<Row>) });
          return res({ data: null, error: null });
        },
      };
      return q;
    },
  };
}
const okGen = (calls: number[], recap = 'Rockets, Lakers karşısında 112-105 kazandı.'): GenerateFn => async (o) => {
  calls.push(JSON.parse(o.input).score[0]);
  await new Promise((r) => setTimeout(r, 5));
  return { data: { recap }, usage: { input: 10, output: 5, thought: 0 } };
};
const opts = (gen: GenerateFn, cap: unknown = 20) => ({ capCfg: cap, apiKey: 'k', model: 'm', maxOutputTokens: 200, generate: gen, tag: 't' });

Deno.test('d16 6 (P2-6): eşzamanlı iki çalıştırma aynı maç için TEK Gemini çağrısı; satır gemini olur', async () => {
  const rows = new Map<number, Row>();
  const calls: number[] = [];
  const gs = [game(1), game(2)];
  const [a, b] = await Promise.all([ensureRecaps(fakeDb(rows), gs, opts(okGen(calls))), ensureRecaps(fakeDb(rows), gs, opts(okGen(calls)))]);
  assertEquals(calls.length, 2, 'maç başına 1 çağrı');
  assertEquals(a.gemini + b.gemini, 2);
  assertEquals(a.skipped + b.skipped, 2);
  assertEquals([...rows.values()].map((r) => r.source), ['gemini', 'gemini']);
  // Üçüncü çalıştırma: özet var → çağrı yok
  const c = await ensureRecaps(fakeDb(rows), gs, opts(okGen(calls)));
  assertEquals([calls.length, c.gemini, c.template], [2, 0, 0]);
});

Deno.test('d16 7 (P2-6): bekçi reddi / sınır 0 → şablon kalır; Gemini hatası diğer maçı durdurmaz', async () => {
  const rows = new Map<number, Row>();
  const calls: number[] = [];
  const r1 = await ensureRecaps(fakeDb(rows), [game(1)], opts(okGen(calls, 'Rockets 40 sayı fark attı.')));
  assertEquals([r1.template, rows.get(1)?.source], [1, 'template']);
  const rows2 = new Map<number, Row>();
  const calls2: number[] = [];
  const r2 = await ensureRecaps(fakeDb(rows2), [game(1)], opts(okGen(calls2), 0));
  assertEquals([calls2.length, r2.template, rows2.get(1)?.source], [0, 1, 'template']);
  const rows3 = new Map<number, Row>();
  let n = 0;
  const flaky: GenerateFn = async () => {
    if (n++ === 0) throw new Error('Gemini 503');
    return { data: { recap: 'Rockets, Lakers karşısında 112-105 kazandı.' }, usage: { input: 1, output: 1, thought: 0 } };
  };
  const r3 = await ensureRecaps(fakeDb(rows3), [game(1), game(2)], opts(flaky));
  assertEquals([r3.template, r3.gemini, r3.failed], [1, 1, 0]);
});

Deno.test('d16 8 (P2-6): send-nba-digest — team_follows / digest_log hatası özeti engellemez', async () => {
  const src = await Deno.readTextFile(new URL('../send-nba-digest/index.ts', import.meta.url));
  const serve = src.slice(src.indexOf('Deno.serve('));
  // serve içinde push okuma hataları erken dönüş yapmaz; yalnız ayar ve matches okuma hatası 500 erken döner
  assert(!/error: 'team_follows' \}, 500\)|error: 'digest_log' \}, 500\)/.test(src), '500 erken dönüşü kalmamalı');
  assert(src.includes("return { error: 'team_follows' as const }") && src.includes("return { error: 'digest_log' as const }"));
  const push = serve.indexOf('await pushDigests(');
  // Döngü 23 (P2-3): özet görevi startRecaps() içinde tanımlı, push'tan SONRA finally'de başlar
  const rec = serve.indexOf('recapsP = startRecaps()');
  assert(push > 0 && rec > push, `${push} ${rec}`);
  assert(!serve.slice(push, rec).includes('return json('), 'push ile özet arasında erken dönüş yok');
});
