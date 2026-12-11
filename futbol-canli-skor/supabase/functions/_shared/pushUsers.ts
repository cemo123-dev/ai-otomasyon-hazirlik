// Kişi başına push: tercih filtresi, token okuma, gönderim + geçersiz token silme (F1, §0.9.5).
// notify.ts (maç takipçileri) ve send-nba-digest (sabah özeti) ortak kullanır. supabaseAdmin'i İÇE AKTARMAZ:
// istemci parametreyle gelir, böylece testte sahte nesneyle denenir (tests/notify_users.test.ts).
import { type PushMessage, sendExpoPush } from './push.ts';
import { isQuietNow } from './quietHours.ts';
import { chunk } from './syncUtils.ts';

/** notification_prefs kolonları (0007, 0010, 0027). Satırı olmayan kullanıcıda hepsi açık. Sessiz saat (0030) türden bağımsız. */
export type NotifyKind = 'halftime' | 'pressure' | 'nba_run' | 'red_card' | 'kickoff' | 'nba_digest';

/**
 * `in.(…)` listesi GET URL'ine yazılır (uid başına ~37 karakter). Kalabalık maçta URL sınırı
 * aşılmasın diye uid / token listeleri bu boyutta parçalanır.
 */
export const IN_CHUNK = 100;

/** Tablo/kolon henüz kurulmamış (migration eksik): tercih yok sayılır, herkes açık */
export const isMissingTable = (e: { code?: string } | null | undefined) =>
  !!e && ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code ?? '');

type DbError = { message: string; code?: string } | null;
type DbResult = PromiseLike<{ data: Record<string, unknown>[] | null; error: DbError }>;
/** Kullanılan supabase-js zinciri (yalnız bu yöntemler); testte sahte nesne yeterli */
// deno-lint-ignore no-explicit-any
export type PushDb = { from(table: string): any };

/**
 * Türü kapatanları ve şu an sessiz saatinde olanları (N2, 0030) çıkarır (tablo/kolon henüz kurulmadıysa herkes açık sayılır).
 * Başka bir hatada parça bir kez yeniden okunur; yine okunamazsa o parçanın kullanıcıları düşer
 * (şüphede gönderme; Döngü 4, bulgu 11). Diğer parçalar etkilenmez.
 * Tüm push yolları buradan geçer: notify.ts notifyFollowers (maç başladı + alarmlar) ve send-nba-digest (sabah özeti).
 */
export async function filterByPref(db: PushDb, kind: NotifyKind, userIds: string[], tag: string, nowMs = Date.now()): Promise<string[]> {
  const blocked = new Set<string>();
  const readOff = (part: string[]): DbResult => db.from('notification_prefs').select('user_id').in('user_id', part).eq(kind, false);
  for (const part of chunk(userIds, IN_CHUNK)) {
    let { data: off, error: prefErr } = await readOff(part);
    if (prefErr && !isMissingTable(prefErr)) ({ data: off, error: prefErr } = await readOff(part));
    if (prefErr) {
      if (isMissingTable(prefErr)) {
        console.warn(`[${tag}] notification_prefs tablosu/kolonu yok, tümü açık sayıldı:`, prefErr.message);
        break;
      }
      console.warn(`[${tag}] notification_prefs parçası okunamadı, ${part.length} kullanıcı atlandı:`, prefErr.message);
      for (const u of part) blocked.add(u);
      continue;
    }
    for (const r of off ?? []) blocked.add(r.user_id as string);
  }
  const open = userIds.filter((u) => !blocked.has(u));
  return open.length ? await filterQuiet(db, open, nowMs, tag) : open;
}

/**
 * N2 sessiz saatler (Döngü 31, 0030): yalnız quiet_enabled = true satırlar okunur, aralığı şu an kapsayanlar düşer.
 * 0030 uygulanmadıysa (42703) süzgeç atlanır (tür süzgeci aynen). Başka hata: bir kez yeniden okunur, yine okunamazsa
 * o parçanın kullanıcıları düşer (filterByPref ile aynı "şüphede gönderme" kuralı). Düşen bildirim sonradan gönderilmez.
 */
export async function filterQuiet(db: PushDb, userIds: string[], nowMs: number, tag: string): Promise<string[]> {
  const blocked = new Set<string>();
  const readQuiet = (part: string[]): DbResult =>
    db.from('notification_prefs').select('user_id, quiet_enabled, quiet_start, quiet_end').in('user_id', part).eq('quiet_enabled', true);
  for (const part of chunk(userIds, IN_CHUNK)) {
    let { data: rows, error } = await readQuiet(part);
    if (error && !isMissingTable(error)) ({ data: rows, error } = await readQuiet(part));
    if (error) {
      if (isMissingTable(error)) break; // 0030 öncesi: sessiz saat yok
      console.warn(`[${tag}] sessiz saatler okunamadı, ${part.length} kullanıcı atlandı:`, error.message);
      for (const u of part) blocked.add(u);
      continue;
    }
    for (const r of rows ?? []) if (isQuietNow(r, nowMs)) blocked.add(r.user_id as string);
  }
  if (blocked.size) console.log(`[${tag}] sessiz saat / okunamayan: ${blocked.size} kullanıcı atlandı`);
  return userIds.filter((u) => !blocked.has(u));
}

/** Kullanıcı → push token'ları. Okunamayan parça atlanır (diğerleri yine gönderilsin). */
export async function tokensByUser(db: PushDb, userIds: string[], tag: string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const part of chunk(userIds, IN_CHUNK)) {
    const { data: rows, error } = await (db.from('push_tokens').select('user_id, token').in('user_id', part) as DbResult);
    if (error) {
      console.error(`[${tag}] push token'ları okunamadı:`, error.message);
      continue;
    }
    for (const r of rows ?? []) {
      const u = r.user_id as string;
      out.set(u, [...(out.get(u) ?? []), r.token as string]);
    }
  }
  return out;
}

export type SendFn = (messages: PushMessage[]) => Promise<{ sent: number; invalidTokens: string[] }>;

/** Gönderir; DeviceNotRegistered dönen token'ları siler. Dönüş: başarıyla gönderilen sayısı. */
export async function deliver(db: PushDb, messages: PushMessage[], tag: string, send: SendFn = sendExpoPush): Promise<number> {
  if (!messages.length) return 0;
  const { sent, invalidTokens } = await send(messages);
  for (const part of chunk(invalidTokens, IN_CHUNK)) {
    const { error } = await (db.from('push_tokens').delete().in('token', part) as DbResult);
    if (error) console.warn(`[${tag}] geçersiz token silinemedi:`, error.message);
  }
  return sent;
}

export type UserPush = { userId: string; title: string; body: string; data: Record<string, unknown> };

/**
 * Kişiye özel mesajlar: tercihi kapalı kullanıcı düşer, token'ı olmayan atlanır. Dönüş: gönderilen mesaj ve
 * en az bir token'ı olan kullanıcı sayısı.
 */
export async function pushToUsers(
  db: PushDb,
  kind: NotifyKind,
  items: UserPush[],
  tag: string,
  send: SendFn = sendExpoPush,
): Promise<{ sent: number; users: number }> {
  if (!items.length) return { sent: 0, users: 0 };
  const allowed = new Set(await filterByPref(db, kind, [...new Set(items.map((i) => i.userId))], tag));
  const kept = items.filter((i) => allowed.has(i.userId));
  if (!kept.length) return { sent: 0, users: 0 };
  const tokens = await tokensByUser(db, kept.map((i) => i.userId), tag);
  const messages: PushMessage[] = [];
  let users = 0;
  for (const it of kept) {
    const ts = tokens.get(it.userId) ?? [];
    if (ts.length) users++;
    for (const to of ts) messages.push({ to, title: it.title, body: it.body, data: { kind, ...it.data } });
  }
  return { sent: await deliver(db, messages, tag, send), users };
}
