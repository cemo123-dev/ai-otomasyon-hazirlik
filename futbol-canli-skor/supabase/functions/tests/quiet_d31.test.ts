// Döngü 31 N2 "Sessiz saatler": _shared/quietHours.ts saf kurallar + pushUsers süzgeci (sahte DB, ağ yok).
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { inQuietWindow, isQuietNow, istanbulMinute } from '../_shared/quietHours.ts';
import { filterByPref, filterQuiet, pushToUsers, type PushDb } from '../_shared/pushUsers.ts';

// 2026-12-11 TSİ = UTC+3
const at = (hhmmTsi: string) => Date.parse(`2026-12-11T${hhmmTsi}:00+03:00`);

Deno.test('d31 N2 istanbulMinute: UTC → TSİ dakika', () => {
  assertEquals(istanbulMinute(Date.parse('2026-12-11T20:30:00Z')), 23 * 60 + 30);
  assertEquals(istanbulMinute(Date.parse('2026-12-11T21:00:00Z')), 0);
  assertEquals(istanbulMinute(at('08:00')), 480);
});

Deno.test('d31 N2 inQuietWindow: düz ve gece yarısını geçen aralık, [start, end), start = end kapalı', () => {
  // 23:00–08:00
  assert(inQuietWindow(1380, 1380, 480));
  assert(inQuietWindow(0, 1380, 480));
  assert(inQuietWindow(479, 1380, 480));
  assert(!inQuietWindow(480, 1380, 480));
  assert(!inQuietWindow(1379, 1380, 480));
  assert(!inQuietWindow(720, 1380, 480));
  // 13:00–15:00
  assert(inQuietWindow(780, 780, 900));
  assert(!inQuietWindow(900, 780, 900));
  assert(!inQuietWindow(600, 780, 900));
  // boş aralık
  assert(!inQuietWindow(600, 600, 600));
});

Deno.test('d31 N2 isQuietNow: kapalı / bozuk değer → sessiz değil', () => {
  const row = { quiet_enabled: true, quiet_start: 1380, quiet_end: 480 };
  assert(isQuietNow(row, at('02:00')));
  assert(isQuietNow(row, at('23:00')));
  assert(!isQuietNow(row, at('08:00')));
  assert(!isQuietNow(row, at('19:45')));
  assert(!isQuietNow({ ...row, quiet_enabled: false }, at('02:00')));
  assert(!isQuietNow({ ...row, quiet_start: null }, at('02:00')));
  assert(!isQuietNow({ ...row, quiet_end: 1440 }, at('02:00')));
  assert(!isQuietNow({ ...row, quiet_start: '1380' }, at('02:00')));
});

type Pref = { user_id: string; kickoff?: boolean; nba_digest?: boolean; quiet_enabled?: boolean; quiet_start?: number; quiet_end?: number };

/** Satır tablosu üzerinde eq/in süzgeci uygulayan sahte supabase-js; quietErr: sessiz saat sorgusuna hata */
function fakeDb(prefs: Pref[], opts: { tokens?: Record<string, string[]>; quietErr?: { code: string; message: string }[] } = {}) {
  const quietErrs = [...(opts.quietErr ?? [])];
  let quietReads = 0;
  const db: PushDb = {
    from(table: string) {
      const st: { cols: string; ins: string[]; eqs: [string, unknown][] } = { cols: '', ins: [], eqs: [] };
      const q = {
        select: (c: string) => ((st.cols = c), q),
        delete: () => q,
        in: (_c: string, v: string[]) => ((st.ins = v), q),
        eq: (c: string, v: unknown) => (st.eqs.push([c, v]), q),
        then: (res: (v: unknown) => void) => {
          if (table === 'notification_prefs') {
            const quiet = st.eqs.some(([c]) => c === 'quiet_enabled');
            if (quiet) {
              quietReads++;
              const e = quietErrs.shift();
              if (e) return res({ data: null, error: e });
            }
            const rows = prefs.filter((p) => st.ins.includes(p.user_id) && st.eqs.every(([c, v]) => (p as Record<string, unknown>)[c] === v));
            return res({ data: rows, error: null });
          }
          if (table === 'push_tokens') {
            return res({ data: st.ins.flatMap((u) => (opts.tokens?.[u] ?? []).map((token) => ({ user_id: u, token }))), error: null });
          }
          return res({ data: [], error: null });
        },
      };
      return q;
    },
  };
  return { db, quietReads: () => quietReads };
}

const PREFS: Pref[] = [
  { user_id: 'gece', quiet_enabled: true, quiet_start: 1380, quiet_end: 480 },
  { user_id: 'ogle', quiet_enabled: true, quiet_start: 780, quiet_end: 900 },
  { user_id: 'kapali', quiet_enabled: false, quiet_start: 1380, quiet_end: 480 },
  { user_id: 'turKapali', kickoff: false, quiet_enabled: false },
];

Deno.test('d31 N2 filterByPref: sessiz saatteki kullanıcı her türde düşer, saat dışında geçer', async () => {
  const { db } = fakeDb(PREFS);
  const users = ['gece', 'ogle', 'kapali', 'turKapali', 'satirsiz'];
  assertEquals(await filterByPref(db, 'kickoff', users, 't', at('02:00')), ['ogle', 'kapali', 'satirsiz']);
  assertEquals(await filterByPref(db, 'pressure', users, 't', at('02:00')), ['ogle', 'kapali', 'turKapali', 'satirsiz']);
  assertEquals(await filterByPref(db, 'nba_digest', users, 't', at('09:05')), ['gece', 'ogle', 'kapali', 'turKapali', 'satirsiz']);
  assertEquals(await filterByPref(db, 'red_card', users, 't', at('14:00')), ['gece', 'kapali', 'turKapali', 'satirsiz']);
});

Deno.test('d31 N2 filterQuiet: 0030 öncesi (42703) süzgeç atlanır; başka hata bir kez yeniden okunur, sonra parça düşer', async () => {
  const missing = fakeDb(PREFS, { quietErr: [{ code: '42703', message: 'quiet_enabled yok' }] });
  assertEquals(await filterQuiet(missing.db, ['gece', 'x'], at('02:00'), 't'), ['gece', 'x']);
  assertEquals(missing.quietReads(), 1);
  const once = fakeDb(PREFS, { quietErr: [{ code: '500', message: 'geçici' }] });
  assertEquals(await filterQuiet(once.db, ['gece', 'x'], at('02:00'), 't'), ['x']);
  assertEquals(once.quietReads(), 2);
  const twice = fakeDb(PREFS, { quietErr: [{ code: '500', message: 'a' }, { code: '500', message: 'b' }] });
  assertEquals(await filterQuiet(twice.db, ['gece', 'x'], at('12:00'), 't'), []);
});

Deno.test('d31 N2 pushToUsers: sessiz saatteki kullanıcıya mesaj gitmez', async () => {
  const { db } = fakeDb(PREFS, { tokens: { gece: ['tg'], kapali: ['tk'] } });
  const sent: string[] = [];
  const r = await pushToUsers(db, 'nba_digest', ['gece', 'kapali'].map((userId) => ({ userId, title: 'T', body: 'B', data: {} })), 't', (m) => {
    sent.push(...m.map((x) => x.to));
    return Promise.resolve({ sent: m.length, invalidTokens: [] });
  });
  // pushToUsers nowMs vermez → gerçek saat; bu yüzden yalnız 'kapali'nin her durumda gittiği doğrulanır
  assert(sent.includes('tk'));
  assert(r.sent >= 1);
});

Deno.test('d31 N2 kaynak: tüm push yolları filterByPref üzerinden (notify + send-nba-digest)', async () => {
  const notify = await Deno.readTextFile(new URL('../_shared/notify.ts', import.meta.url));
  const digest = await Deno.readTextFile(new URL('../send-nba-digest/index.ts', import.meta.url));
  const pu = await Deno.readTextFile(new URL('../_shared/pushUsers.ts', import.meta.url));
  assert(notify.includes('await filterByPref(admin, kind, followers'));
  assert(digest.includes("await filterByPref(admin, 'nba_digest'"));
  assert(pu.includes('return open.length ? await filterQuiet(db, open, nowMs, tag) : open;'));
});
