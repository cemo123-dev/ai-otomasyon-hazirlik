// Döngü 17 test turu (Döngü 21, commit 67d6d77): TSİ sınırları, özet sahiplenme kenarları. Saf mantık.
// BULGU vakaları `ignore: true` (düzeltilince açılır; docs/test-raporu.md Döngü 17).
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { ensureRecaps, type GenerateFn, type RecapDb } from '../_shared/nbaRecaps.ts';
import { digestWindow, type DigestGame } from '../_shared/nbaDigest.ts';
import { istanbulDayStartMs } from '../../../src/lib/days.ts';
import { nightCardVisibleAt, nightWindow } from '../../../src/lib/nightRecap.ts';

Deno.test('d17 1: kart penceresi sunucu digestWindow ile birebir (TSİ gece yarısı ve öğlen sınırları)', () => {
  for (const iso of ['2026-12-09T20:59:59.999Z', '2026-12-09T21:00:00Z', '2026-12-10T06:05:00Z', '2026-12-10T08:59:59.999Z', '2027-03-28T01:30:00Z', '2027-10-31T00:30:00Z']) {
    const now = Date.parse(iso);
    const c = nightWindow(now, false, istanbulDayStartMs);
    const s = digestWindow(now);
    assertEquals([new Date(c.from).toISOString(), new Date(c.to).toISOString()], [s.fromIso, s.toIso], iso);
  }
});

Deno.test('d17 2: öğlen gizleme — 08:59:59.999Z görünür, 09:00Z (12:00 TSİ) gizli; 21:00Z (00:00 TSİ) yeniden görünür', () => {
  assertEquals(nightCardVisibleAt(Date.parse('2026-12-10T08:59:59.999Z'), false, istanbulDayStartMs), true);
  assertEquals(nightCardVisibleAt(Date.parse('2026-12-10T09:00:00Z'), false, istanbulDayStartMs), false);
  assertEquals(nightCardVisibleAt(Date.parse('2026-12-10T20:59:00Z'), false, istanbulDayStartMs), false);
  assertEquals(nightCardVisibleAt(Date.parse('2026-12-10T21:00:00Z'), false, istanbulDayStartMs), true);
});

const game = (id: number): DigestGame => ({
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
});
type Row = { fixture_id: number; recap: string; source: string; model?: string | null; created_at?: string };
/** Döngü 24: yeniden deneme yalnız 10 dk'dan eski satırda; sonraki geçiş 11 dk sonra sayılır */
const LATER = Date.now() + 11 * 60_000;
const OLD = new Date(Date.now() - 60 * 60_000).toISOString();
/**
 * Yalnız bu testin kullandığı zincir: select/in, count, upsert+select, update+eq+is(+select).
 * Döngü 23: select satırın source/model alanlarını döndürür; update koşulları (source, model is null) uygular ve
 * güncellenen satırı döndürür (compare-and-set, yeniden deneme sahiplenmesi).
 */
function db(rows: Map<number, Row>, geminiCount: () => number): RecapDb {
  return {
    from() {
      const st: { op: string; ins: number[]; payload?: Partial<Row>; head?: boolean; eqs: [string, unknown][]; isNull: string[]; lts: [string, string][] } = {
        op: 'select',
        ins: [],
        eqs: [],
        isNull: [],
        lts: [],
      };
      const q = {
        select: (_c?: string, o?: { head?: boolean }) => ((st.head = st.op === 'select' && !!o?.head), q),
        in: (_c: string, v: number[]) => ((st.ins = v), q),
        eq: (c: string, v: unknown) => (st.eqs.push([c, v]), q),
        is: (c: string, _v: null) => (st.isNull.push(c), q),
        lt: (c: string, v: string) => (st.lts.push([c, v]), q),
        gte: () => q,
        upsert: (r: Row) => ((st.op = 'upsert'), (st.payload = r), q),
        update: (r: Partial<Row>) => ((st.op = 'update'), (st.payload = r), q),
        then: async (res: (v: unknown) => void) => {
          await Promise.resolve();
          if (st.op === 'select') {
            if (st.head) return res({ count: geminiCount(), error: null });
            const data = st.ins.filter((id) => rows.has(id)).map((id) => {
              const r = rows.get(id)!;
              return { fixture_id: id, source: r.source, model: r.model ?? null, created_at: r.created_at };
            });
            return res({ data, error: null });
          }
          if (st.op === 'upsert') {
            if (rows.has(st.payload!.fixture_id!)) return res({ data: [], error: null });
            rows.set(st.payload!.fixture_id!, { model: null, created_at: new Date().toISOString(), ...(st.payload as Row) });
            return res({ data: [{ fixture_id: st.payload!.fixture_id }], error: null });
          }
          const id = st.eqs.find(([c]) => c === 'fixture_id')?.[1] as number;
          const cur = rows.get(id);
          const ok = !!cur &&
            st.eqs.every(([c, v]) => (cur as Record<string, unknown>)[c] === v) &&
            st.isNull.every((c) => ((cur as Record<string, unknown>)[c] ?? null) === null) &&
            st.lts.every(([c, v]) => String((cur as Record<string, unknown>)[c] ?? '') < v);
          if (ok) rows.set(id, { ...cur!, ...st.payload });
          return res({ data: ok ? [{ fixture_id: id }] : [], error: null });
        },
      };
      return q;
    },
  };
}
const opts = (gen: GenerateFn, cap: unknown = 20) => ({ capCfg: cap, apiKey: 'k', model: 'm', maxOutputTokens: 200, generate: gen, tag: 't' });

Deno.test('d17 3: eşzamanlı iki çalıştırma sınırı yalnız DB sayımıyla bilir (sınır 1, 2 maç → en çok 2 çağrı, 1 değil)', async () => {
  const rows = new Map<number, Row>();
  let calls = 0;
  const gen: GenerateFn = async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 5));
    return { data: { recap: 'Rockets, Lakers karşısında 112-105 kazandı.' }, usage: { input: 1, output: 1, thought: 0 } };
  };
  await Promise.all([ensureRecaps(db(rows, () => 0), [game(1), game(2)], opts(gen, 1)), ensureRecaps(db(rows, () => 0), [game(2), game(1)], opts(gen, 1))]);
  assert(calls <= 2, `çağrı ${calls}`);
});

Deno.test({
  name: 'd17 4 (BULGU → düzeltildi D23): Gemini geçici hatasında şablon satırı sonraki geçişte yeniden denenmeli',
  fn: async () => {
    const rows = new Map<number, Row>();
    let n = 0;
    const flaky: GenerateFn = async () => {
      if (n++ === 0) throw new Error('Gemini 503');
      return { data: { recap: 'Rockets, Lakers karşısında 112-105 kazandı.' }, usage: { input: 1, output: 1, thought: 0 } };
    };
    await ensureRecaps(db(rows, () => 0), [game(1)], opts(flaky)); // geçiş 1: hata → şablon
    const r2 = await ensureRecaps(db(rows, () => 0), [game(1)], { ...opts(flaky), nowMs: LATER }); // geçiş 2 (11 dk sonra)
    assertEquals(r2.gemini, 1);
  },
});

// ─────────────────────────────────────────────── Döngü 23 (GELISTIRMELER 3.52)
const okRecap: GenerateFn = async () => ({ data: { recap: 'Rockets, Lakers karşısında 112-105 kazandı.' }, usage: { input: 1, output: 1, thought: 0 } });

Deno.test('d23 1: yeniden deneme TEK sefer — hep hata veren Gemini 3 geçişte en çok 2 çağrı, satır şablon + işaretli', async () => {
  const rows = new Map<number, Row>();
  let calls = 0;
  const bad: GenerateFn = async () => {
    calls++;
    throw new Error('Gemini 503');
  };
  const r1 = await ensureRecaps(db(rows, () => 0), [game(1)], opts(bad));
  const r2 = await ensureRecaps(db(rows, () => 0), [game(1)], { ...opts(bad), nowMs: LATER });
  const r3 = await ensureRecaps(db(rows, () => 0), [game(1)], { ...opts(bad), nowMs: LATER + 30 * 60_000 });
  assertEquals(calls, 2);
  assertEquals([r1.retried, r2.retried, r3.retried], [0, 1, 0]);
  assertEquals([rows.get(1)?.source, rows.get(1)?.model], ['template', 'retry']);
  assertEquals(r3.template + r3.gemini, 0);
});

Deno.test('d23 2: waitUntil ölümü (şablon satırı var, Gemini hiç bitmedi) → sonraki geçiş bir kez dener', async () => {
  const rows = new Map<number, Row>([[1, { fixture_id: 1, recap: 'şablon', source: 'template', model: null, created_at: OLD }]]);
  const r = await ensureRecaps(db(rows, () => 0), [game(1)], opts(okRecap));
  assertEquals([r.retried, r.gemini], [1, 1]);
  assertEquals([rows.get(1)?.source, rows.get(1)?.model], ['gemini', 'm']);
});

Deno.test('d23 3: eşzamanlı iki geçiş aynı yeniden denemeyi TEK çağrıyla yapar (compare-and-set)', async () => {
  const rows = new Map<number, Row>([[1, { fixture_id: 1, recap: 'şablon', source: 'template', model: null, created_at: OLD }]]);
  let calls = 0;
  const gen: GenerateFn = async (o) => {
    calls++;
    await new Promise((r) => setTimeout(r, 5));
    return okRecap(o);
  };
  const [a, b] = await Promise.all([ensureRecaps(db(rows, () => 0), [game(1)], opts(gen)), ensureRecaps(db(rows, () => 0), [game(1)], opts(gen))]);
  assertEquals(calls, 1);
  assertEquals(a.retried + b.retried, 1);
  assertEquals(a.skipped + b.skipped, 1);
});

Deno.test('d23 4: sınır dolu / anahtar yok → yeniden deneme hakkı harcanmaz (işaret konmaz), sonra denenir', async () => {
  const rows = new Map<number, Row>([[1, { fixture_id: 1, recap: 'şablon', source: 'template', model: null, created_at: OLD }]]);
  let calls = 0;
  const gen: GenerateFn = async (o) => (calls++, okRecap(o));
  const full = await ensureRecaps(db(rows, () => 5), [game(1)], opts(gen, 5));
  assertEquals([calls, full.skipped, rows.get(1)?.model], [0, 1, null]);
  const noKey = await ensureRecaps(db(rows, () => 0), [game(1)], { ...opts(gen), apiKey: null });
  assertEquals([calls, noKey.skipped, rows.get(1)?.model], [0, 1, null]);
  const ok = await ensureRecaps(db(rows, () => 0), [game(1)], opts(gen));
  assertEquals([calls, ok.gemini, rows.get(1)?.source], [1, 1, 'gemini']);
});

Deno.test('d23 5 (P2-3): send-nba-digest — deliver try/catch içinde, özet görevi finally içinde başlar', async () => {
  const src = await Deno.readTextFile(new URL('../send-nba-digest/index.ts', import.meta.url));
  const del = src.indexOf('sent = await deliver(admin, messages, TAG);');
  const tryAt = src.lastIndexOf('try {', del);
  assert(del > 0 && tryAt > 0 && del - tryAt < 40, 'deliver try bloğunun ilk satırı olmalı');
  assert(src.slice(del, del + 300).includes("error: 'deliver' as const"));
  const serve = src.slice(src.indexOf('Deno.serve('));
  const push = serve.indexOf('push = await pushDigests(');
  const fin = serve.indexOf('} finally {');
  const start = serve.indexOf('recapsP = startRecaps();');
  assert(push > 0 && fin > push && start > fin && start - fin < 40, `${push} ${fin} ${start}`);
  assert(serve.indexOf('} catch (e) {', push) < fin);
});

Deno.test('d23 6 (T8-1, T9-1..4): NbaRecapCard kaynak — tek "Tümünü gör (+N)", en büyük harf, skor daralmaz, bölünmez aralık', async () => {
  const src = await Deno.readTextFile(new URL('../../../src/components/nba/NbaRecapCard.tsx', import.meta.url));
  assert(!src.includes('maç daha\n') && src.includes('`Tümünü gör (+${more})`'), 'T8-1');
  assertEquals((src.match(/onPress=\{onShowAll\}/g) ?? []).length, 1, 'T8-1: tek bağlantı');
  assert(src.includes(".toLocaleUpperCase('en')") && !src.includes("toLocaleUpperCase('tr')"), 'T9-2');
  assert(/score: \{\s*flexShrink: 0,/.test(src) && /abbr: \{[^}]*flexShrink: 1, minWidth: 0/.test(src), 'T9-1');
  assertEquals((src.match(/styles\.abbr[^>]*numberOfLines=\{1\}/g) ?? []).length, 2, 'T9-1: iki kısaltma tek satır');
  assert(src.includes('{noBreakRanges(recap.recap)}') && src.includes("'$1\\u2011'"), 'T9-4');
  assert(src.includes('<View style={styles.reportWrap}>') && src.includes('reportWrap: { paddingHorizontal: space(1) }'), 'T9-3');
  const logo = await Deno.readTextFile(new URL('../../../src/components/TeamLogo.tsx', import.meta.url));
  assert(!logo.includes("toLocaleUpperCase('tr')"), 'T9-2: TeamLogo baş harfleri');
});

// ─────────────────────────────────────────────── Döngü 24 (GELISTIRMELER 3.53)
Deno.test('d24 1: genç şablon satırı (< 10 dk) yeniden denenmez — ilk sahip Gemini beklerken ikinci çağrı yok', async () => {
  const rows = new Map<number, Row>();
  let calls = 0;
  let release!: () => void;
  const slow: GenerateFn = async (o) => {
    calls++;
    await new Promise<void>((r) => (release = r));
    return okRecap(o);
  };
  const first = ensureRecaps(db(rows, () => 0), [game(1)], opts(slow)); // sahip: satır template, model null
  while (calls === 0) await new Promise((r) => setTimeout(r, 1));
  const second = await ensureRecaps(db(rows, () => 0), [game(1)], opts(slow)); // aynı anda ikinci geçiş
  assertEquals([calls, second.retried, second.gemini], [1, 0, 0]);
  release();
  const r1 = await first;
  assertEquals([r1.gemini, rows.get(1)?.source], [1, 'gemini']);
});

Deno.test('d24 2: 10 dk sınırı — 9 dk eski satır atlanır, 10 dk eski satır bir kez denenir', async () => {
  const now = Date.now();
  const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
  let calls = 0;
  const gen: GenerateFn = async (o) => (calls++, okRecap(o));
  const young = new Map<number, Row>([[1, { fixture_id: 1, recap: 'ş', source: 'template', model: null, created_at: at(9) }]]);
  const a = await ensureRecaps(db(young, () => 0), [game(1)], { ...opts(gen), nowMs: now });
  assertEquals([calls, a.retried, young.get(1)?.model], [0, 0, null]);
  const old = new Map<number, Row>([[1, { fixture_id: 1, recap: 'ş', source: 'template', model: null, created_at: at(10.01) }]]);
  const b = await ensureRecaps(db(old, () => 0), [game(1)], { ...opts(gen), nowMs: now });
  assertEquals([calls, b.retried, old.get(1)?.source], [1, 1, 'gemini']);
});

Deno.test('d24 3: özet en çok 2 cümle (tasarım tur 10); "J. Smith" kısaltması cümle sayılmaz', async () => {
  const { validateRecap, recapSentences, RECAP_SYSTEM } = await import('../_shared/nbaDigest.ts');
  assertEquals(recapSentences('Rockets 112-105 kazandı.'), 1);
  assertEquals(recapSentences('Rockets 112-105 kazandı. J. Smith 31 sayı attı.'), 2);
  assertEquals(recapSentences('A kazandı. B kaybetti. C izledi.'), 3);
  assertEquals(recapSentences('Rockets kazandı'), 1);
  assert(validateRecap('Rockets, Lakers karşısında 112-105 kazandı. Jalen Smith 31 sayı attı.', game(1)) !== null);
  assertEquals(validateRecap('Rockets kazandı. Lakers kaybetti. Jalen Smith 31 sayı attı.', game(1)), null);
  assert(RECAP_SYSTEM.includes('En fazla 2 cümle'));
});
