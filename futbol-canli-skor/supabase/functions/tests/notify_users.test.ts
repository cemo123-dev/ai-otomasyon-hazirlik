// _shared/pushUsers.ts (F1 ile ortak push yardımcıları): sahte DB + sahte gönderici; ağ yok.
import { assertEquals } from 'jsr:@std/assert@1';
import { filterByPref, pushToUsers, type PushDb } from '../_shared/pushUsers.ts';

type Call = { table: string; op: string; args: unknown[] };

/** Zincirlenebilir sahte supabase-js: tablo → (filtreler) → sonuç */
function fakeDb(opts: { off?: string[]; tokens?: Record<string, string[]>; prefErr?: { code: string; message: string } }) {
  const calls: Call[] = [];
  const db: PushDb = {
    from(table: string) {
      const state: { op: string; ins: string[] } = { op: 'select', ins: [] };
      const q = {
        select: () => q,
        delete: () => {
          state.op = 'delete';
          return q;
        },
        in: (_col: string, v: string[]) => {
          state.ins = v;
          calls.push({ table, op: state.op, args: v });
          return q;
        },
        eq: () => q,
        then: (res: (v: unknown) => void) => {
          if (table === 'notification_prefs') {
            if (opts.prefErr) return res({ data: null, error: opts.prefErr });
            return res({ data: state.ins.filter((u) => opts.off?.includes(u)).map((user_id) => ({ user_id })), error: null });
          }
          if (table === 'push_tokens' && state.op === 'select') {
            return res({ data: state.ins.flatMap((u) => (opts.tokens?.[u] ?? []).map((token) => ({ user_id: u, token }))), error: null });
          }
          return res({ data: [], error: null });
        },
      };
      return q;
    },
  };
  return { db, calls };
}

Deno.test('pushToUsers 1: boş liste → {sent:0, users:0}, DB çağrısı yok', async () => {
  const { db, calls } = fakeDb({});
  assertEquals(await pushToUsers(db, 'nba_digest', [], 't', () => Promise.resolve({ sent: 0, invalidTokens: [] })), { sent: 0, users: 0 });
  assertEquals(calls.length, 0);
});

Deno.test('pushToUsers 2: tercihi kapalı kullanıcı düşer; token yok → sayılmaz; data kind eklenir', async () => {
  const { db } = fakeDb({ off: ['b'], tokens: { a: ['ta1', 'ta2'], b: ['tb'] } });
  const sentMsgs: { to: string; data?: Record<string, unknown> }[] = [];
  const r = await pushToUsers(
    db,
    'nba_digest',
    ['a', 'b', 'c'].map((userId) => ({ userId, title: 'T', body: 'B', data: { fixture_id: 1 } })),
    't',
    (m) => {
      sentMsgs.push(...m);
      return Promise.resolve({ sent: m.length, invalidTokens: [] });
    },
  );
  assertEquals(r, { sent: 2, users: 1 });
  assertEquals(sentMsgs.map((m) => m.to), ['ta1', 'ta2']);
  assertEquals(sentMsgs[0].data, { kind: 'nba_digest', fixture_id: 1 });
  // Kolon yoksa (0027 öncesi) herkes açık; başka hata → şüphede gönderme
  assertEquals(await filterByPref(fakeDb({ prefErr: { code: '42703', message: 'yok' } }).db, 'nba_digest', ['a'], 't'), ['a']);
  assertEquals(await filterByPref(fakeDb({ prefErr: { code: '500', message: 'x' } }).db, 'nba_digest', ['a'], 't'), []);
});

Deno.test('pushToUsers 3: geçersiz token silinir', async () => {
  const { db, calls } = fakeDb({ tokens: { a: ['ok', 'dead'] } });
  await pushToUsers(db, 'kickoff', [{ userId: 'a', title: 'T', body: 'B', data: {} }], 't', () =>
    Promise.resolve({ sent: 1, invalidTokens: ['dead'] }));
  assertEquals(calls.filter((c) => c.table === 'push_tokens' && c.op === 'delete').map((c) => c.args), [['dead']]);
});
