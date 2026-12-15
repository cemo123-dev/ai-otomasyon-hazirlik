// Döngü 35: taşıma kilidi izleme (transferWatch), takılı fikstür hatalı id geri atma (stuckFixtures),
// takvim saat değişim tespiti (src/lib/calendar.ts). Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { busyHours, TRANSFER_BUSY_WARN_HOURS, watchTransferFails } from '../_shared/transferWatch.ts';
import {
  pickStuck,
  pruneStuckFails,
  refreshStuck,
  STUCK_FAIL_MAX,
  STUCK_FAIL_TTL_MS,
  type StuckFailMap,
  type StuckRow,
} from '../_shared/stuckFixtures.ts';
import {
  calendarAddedState,
  calendarChangedText,
  parseCalendarAdded,
  recordCalendarAdd,
} from '../../../src/lib/calendar.ts';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const M = 60_000;
const H = 60 * M;
const D = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const bucket = (t: number) => iso(Math.floor(t / (10 * M)) * 10 * M);

// ---------- 1) transferWatch ----------

Deno.test('d35 watch: boş / eşik altı → 0 saat, uyarı yok', () => {
  assertEquals(busyHours([], NOW), { busyHours: 0, totalFails: 0, peak: 0, warn: false });
  // 60 dk'da 99 hata (6 kova × 16 + 3) → kilit yok
  const rows = Array.from({ length: 6 }, (_, i) => ({ bucket: bucket(NOW - 2 * H + i * 10 * M), fails: i === 0 ? 19 : 16 }));
  const w = busyHours(rows, NOW);
  assertEquals(w.totalFails, 99);
  assertEquals(w.peak, 99);
  assertEquals(w.busyHours, 0);
});

Deno.test('d35 watch: 0031 kuralı — 6 kovalık kayan toplam ≥ 100 → o kovanın UTC saati busy', () => {
  // 5 kova × 20 = 100, aynı saat içinde → 1 saat
  const t0 = Date.parse('2026-12-11T08:00:00Z');
  const rows = Array.from({ length: 5 }, (_, i) => ({ bucket: iso(t0 + i * 10 * M), fails: 20 }));
  const w = busyHours(rows, NOW);
  assertEquals(w.busyHours, 1);
  assertEquals(w.peak, 100);
  // 7 kova arayla toplam: 6 kova önceki pencere dışında kalır (kova başlangıcı > an − 60 dk)
  const far = [{ bucket: iso(t0), fails: 60 }, { bucket: iso(t0 + 60 * M), fails: 60 }];
  assertEquals(busyHours(far, NOW).busyHours, 0, '60 dk arayla iki kova aynı pencerede sayılmaz');
  const near = [{ bucket: iso(t0), fails: 60 }, { bucket: iso(t0 + 50 * M), fails: 60 }];
  assertEquals(busyHours(near, NOW).busyHours, 1, '50 dk arayla iki kova aynı pencerede');
});

Deno.test('d35 watch: saat sayısı, 24 sa sınırı, > 3 uyarı', () => {
  // 4 farklı saatte birer yüksek kova (150) → 4 saat → uyarı
  const rows = [1, 3, 5, 7].map((h) => ({ bucket: iso(NOW - h * H), fails: 150 }));
  const w = busyHours(rows, NOW);
  assertEquals(w.busyHours, 4);
  assert(w.warn && w.busyHours > TRANSFER_BUSY_WARN_HOURS);
  assertEquals(busyHours(rows.slice(0, 3), NOW).warn, false, 'tam 3 saat uyarı değil');
  // 24 sa'ten eski kova sayılmaz ama penceresi içine düşen yeni kovanın toplamına katkı verir
  const edge = [{ bucket: iso(NOW - D - 20 * M), fails: 90 }, { bucket: iso(NOW - D + 10 * M), fails: 20 }];
  const e = busyHours(edge, NOW);
  assertEquals(e.totalFails, 20);
  assertEquals(e.busyHours, 1);
  // aynı saatin birden çok busy kovası tek saat
  const same = Array.from({ length: 6 }, (_, i) => ({ bucket: iso(Date.parse('2026-12-11T05:00:00Z') + i * 10 * M), fails: 100 }));
  assertEquals(busyHours(same, NOW).busyHours, 1);
  // bozuk satırlar yok sayılır
  assertEquals(busyHours([{ bucket: 'x', fails: 500 }, { bucket: iso(NOW - H), fails: Number.NaN }], NOW).totalFails, 0);
});

const reader = (data: unknown[] | null, error: { code?: string; message: string } | null, seen: string[] = []) => ({
  from: (_t: 'follow_transfer_fails') => ({
    select: (_c: string) => ({
      gte: (_col: string, v: string) => {
        seen.push(v);
        return Promise.resolve({ data: data as { bucket: string; fails: number }[] | null, error });
      },
    }),
  }),
});

Deno.test('d35 watch: okuma — 25 sa geriden, uyarı logu, tablo yok sessiz, hata/throw null', async () => {
  const warns: string[] = [];
  const logs: string[] = [];
  const ow = console.warn;
  const ol = console.log;
  console.warn = (...a: unknown[]) => void warns.push(a.join(' '));
  console.log = (...a: unknown[]) => void logs.push(a.join(' '));
  try {
    const seen: string[] = [];
    const rows = [1, 3, 5, 7].map((h) => ({ bucket: iso(NOW - h * H), fails: 150 }));
    const w = await watchTransferFails(reader(rows, null, seen), NOW);
    assertEquals(w?.busyHours, 4);
    assertEquals(seen, [iso(NOW - D - H)]);
    assert(warns.some((m) => m.includes('busy_hours_24h=4') && m.includes('UYARI')), warns.join('|'));
    await watchTransferFails(reader([], null), NOW);
    assert(logs.some((m) => m.startsWith('[transfer-watch] busy_hours_24h=0')), logs.join('|'));
    const before = warns.length;
    assertEquals(await watchTransferFails(reader(null, { code: '42P01', message: 'no table' }), NOW), null);
    assertEquals(await watchTransferFails(reader(null, { code: 'PGRST205', message: 'no table' }), NOW), null);
    assertEquals(warns.length, before, 'tablo yokken uyarı yok');
    assertEquals(await watchTransferFails(reader(null, { code: '500', message: 'down' }), NOW), null);
    assertEquals(warns.length, before + 1);
    const boom = { from: () => { throw new Error('boom'); } } as unknown as Parameters<typeof watchTransferFails>[0];
    assertEquals(await watchTransferFails(boom, NOW), null);
  } finally {
    console.warn = ow;
    console.log = ol;
  }
});

// ---------- 2a) takılı fikstür hatalı id geri atma ----------

// 30 aday, id küçük = daha yeni
const rows: StuckRow[] = Array.from({ length: 30 }, (_, i) => ({
  fixture_id: i + 1,
  kickoff_at: iso(NOW - 4 * H - i * D),
  updated_at: null,
}));

Deno.test('d35 P3-a: geri atılan id baş yuvasını almaz, kuyrukta sırası gelince yine seçilir, çıktı yeniden eskiye', () => {
  const demoted = new Set([1, 2]);
  const seenDemoted = new Set<number>();
  for (let r = 0; r < 20; r++) {
    const ids = pickStuck(rows, NOW, 6, r, demoted);
    assertEquals(ids.length, 6);
    // baş 3 yuva: geri atılmamış en yeni 3 (3,4,5)
    for (const h of [3, 4, 5]) assert(ids.includes(h), `rotate=${r}: ${ids}`);
    assert(ids.every((id, i) => i === 0 || id > ids[i - 1]), `sıra bozuk: ${ids}`);
    for (const d of demoted) if (ids.includes(d)) seenDemoted.add(d);
  }
  assertEquals(seenDemoted.size, 2, 'geri atılanlar rotasyonda yine denenir');
  // aday ≤ limit: hepsi, yeniden eskiye
  assertEquals(pickStuck(rows.slice(0, 5), NOW, 6, 0, new Set([1])), [1, 2, 3, 4, 5]);
  // rotate yok: geri atılan limit dışına düşer
  assertEquals(pickStuck(rows, NOW, 3, undefined, new Set([2])), [1, 3, 4]);
  // demoted boş: eski davranış
  assertEquals(pickStuck(rows, NOW, 6, 4, new Set()), pickStuck(rows, NOW, 6, 4));
});

Deno.test('d35 P3-a: pruneStuckFails — TTL, gelecek zaman, bozuk değer, en çok 200 (en yeni)', () => {
  assertEquals(pruneStuckFails(null, NOW), {});
  assertEquals(pruneStuckFails([1, 2], NOW), {});
  assertEquals(pruneStuckFails('x', NOW), {});
  const m = pruneStuckFails({ '1': NOW - H, '2': NOW - STUCK_FAIL_TTL_MS, '3': NOW + H, abc: NOW, '4': 'x', '5': NOW - 2 * D }, NOW);
  assertEquals(m, { '1': NOW - H, '5': NOW - 2 * D });
  const big = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [String(i + 1), NOW - i * M]));
  const p = pruneStuckFails(big, NOW);
  assertEquals(Object.keys(p).length, STUCK_FAIL_MAX);
  assert('1' in p && !('250' in p));
});

type Saved = StuckFailMap[];
const deps = (opts: { fails?: unknown; failIds?: number[]; missing?: number[]; loadFailsThrows?: boolean; touchThrows?: boolean; saved: Saved }) => ({
  limit: 6,
  nowMs: NOW,
  rotateMs: D,
  load: () => Promise.resolve(rows),
  loadFails: () => (opts.loadFailsThrows ? Promise.reject(new Error('cfg')) : Promise.resolve((opts.fails ?? {}) as StuckFailMap)),
  saveFails: (m: StuckFailMap) => {
    opts.saved.push(m);
    return Promise.resolve();
  },
  fetch: (ids: number[]) => Promise.resolve({ rows: ids.filter((id) => !(opts.missing ?? []).includes(id)).map((fixture_id) => ({ fixture_id })), attempted: ids }),
  write: (r: { fixture_id: number }[]) => {
    if (r.some((x) => (opts.failIds ?? []).includes(x.fixture_id))) return Promise.reject(new Error('fk'));
    return Promise.resolve();
  },
  touch: () => (opts.touchThrows ? Promise.reject(new Error('t')) : Promise.resolve()),
  warn: () => {},
});

Deno.test('d35 P3-a: refreshStuck — kalıcı hata kaydedilir, sonraki çalıştırmada baş yuvası boşalır, başarı kaydı siler', async () => {
  const saved: Saved = [];
  const r1 = await refreshStuck(deps({ failIds: [1], saved }));
  assertEquals(r1.reason, 'write_error');
  assertEquals(saved.length, 1);
  assertEquals(saved[0], { '1': NOW });
  // ikinci çalıştırma (12 sa sonra, aynı rotasyon günü): 1 geri atıldı → baş yuvaları 2,3,4
  const saved2: Saved = [];
  const picked: number[][] = [];
  const d2 = { ...deps({ fails: saved[0], failIds: [1], saved: saved2 }), nowMs: NOW + 12 * H };
  const r2 = await refreshStuck({ ...d2, fetch: (ids: number[]) => (picked.push(ids), d2.fetch(ids)) });
  assertEquals(r2.demoted, 1);
  assert([2, 3, 4].every((id) => picked[0].includes(id)), `${picked[0]}`);
  // 1 bu turda seçilmediyse kayıt değişmez → yazım yok
  if (!picked[0].includes(1)) assertEquals(saved2.length, 0);
  // başarıyla yazılınca kayıt silinir
  const saved3: Saved = [];
  await refreshStuck({ ...deps({ fails: { '1': NOW - H, '99': NOW - H }, saved: saved3 }), load: () => Promise.resolve(rows.slice(0, 4)) });
  assertEquals(saved3[0], { '99': NOW - H });
  // yanıtta olmayan + damgalanan id de kayıttan düşer
  const saved4: Saved = [];
  await refreshStuck({ ...deps({ fails: { '2': NOW - H }, missing: [2], saved: saved4 }), load: () => Promise.resolve(rows.slice(0, 4)) });
  assertEquals(saved4[0], {});
  // damga hatası: kayıt silinmez
  const saved5: Saved = [];
  await refreshStuck({ ...deps({ fails: { '2': NOW - H }, missing: [2], touchThrows: true, saved: saved5 }), load: () => Promise.resolve(rows.slice(0, 4)) });
  assertEquals(saved5.length, 0);
});

Deno.test('d35 P3-a: hata kaydı okunamazsa tazeleme sürer, kayıt üzerine yazılmaz', async () => {
  const saved: Saved = [];
  const r = await refreshStuck(deps({ loadFailsThrows: true, failIds: [1], saved }));
  assertEquals(r.candidates, 6);
  assertEquals(r.refreshed, 5);
  assertEquals(saved.length, 0, 'okunamayan kayıt körlemesine ezilmez');
  // loadFails/saveFails verilmezse eski davranış
  const plain = deps({ saved: [] }) as Partial<ReturnType<typeof deps>>;
  delete plain.loadFails;
  delete plain.saveFails;
  const r2 = await refreshStuck(plain as Parameters<typeof refreshStuck>[0]);
  assertEquals(r2.refreshed, 6);
  assertEquals(r2.demoted, undefined);
});

// ---------- 2b) takvim saat değişim tespiti ----------

const match = { fixture_id: 9007, status_short: 'NS', kickoff_at: '2026-12-11T18:30:00.000Z', home_team: 'A', away_team: 'B' };

// Döngü 36: kayıt biçimi { k, a } oldu; Döngü 35 biçimi (yalnız metin) parse ile okunur
const E = (k: string, a = 0) => ({ k, a });

Deno.test('d35 P3-b: calendarAddedState — yok / aynı (biçim farkı dahil) / değişti', () => {
  assertEquals(calendarAddedState({}, match), { kind: 'none' });
  assertEquals(calendarAddedState({ '9007': E('2026-12-11T18:30:00Z') }, match), { kind: 'same' });
  assertEquals(calendarAddedState({ '9007': E('2026-12-11T21:30:00+03:00') }, match), { kind: 'same' });
  assertEquals(calendarAddedState({ '9007': E('2026-12-11T17:00:00Z') }, match), { kind: 'changed', previous: '2026-12-11T17:00:00Z' });
  assertEquals(calendarAddedState({ '9007': E('2026-12-11T17:00:00Z') }, { ...match, fixture_id: undefined }), { kind: 'none' });
  assertEquals(calendarChangedText('2026-12-11T17:00:00Z'), 'Takvimdeki kayıt eski saatte: 11 Aralık 20:00 (TSİ). Yenisini ekle, eskisini sil.');
});

Deno.test('d35 P3-b: parse/record — bozuk girdi, eski biçim, eski kayıt düşer', () => {
  assertEquals(parseCalendarAdded(null), {});
  assertEquals(parseCalendarAdded('{bozuk'), {});
  assertEquals(parseCalendarAdded('[1]'), {});
  assertEquals(parseCalendarAdded('{"1":"2026-12-11T10:00:00Z","x":"2026-12-11T10:00:00Z","2":5,"3":"dün"}'), { '1': E('2026-12-11T10:00:00Z') });
  const now = Date.parse('2026-12-11T12:00:00Z');
  const rec = recordCalendarAdd({ '1': E('2026-12-09T10:00:00Z'), '2': E('2026-12-11T10:00:00Z') }, match, now);
  assertEquals(rec, { '2': E('2026-12-11T10:00:00Z'), '9007': E(match.kickoff_at, now) });
  assertEquals(recordCalendarAdd({}, { ...match, fixture_id: null }, now), {});
});
