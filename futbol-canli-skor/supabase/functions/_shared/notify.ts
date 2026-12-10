import { deliver, filterByPref, type NotifyKind, tokensByUser } from './pushUsers.ts';
import { admin } from './supabaseAdmin.ts';

export type { NotifyKind } from './pushUsers.ts';

/** PostgREST satır sınırı (varsayılan max-rows 1000): takipçiler bu boyutta sayfalanır */
const PAGE = 1000;
/** Güvenlik sınırı: sonsuz döngü olmasın (200 sayfa = 200 bin takipçi) */
const MAX_PAGES = 200;

/** Maçın tüm takipçileri, .range() ile sayfalı (ilk 1000 satırda kesilmez) */
async function followerIds(fixtureId: number): Promise<string[] | null> {
  const ids = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const { data, error } = await admin
      .from('match_follows')
      .select('user_id')
      .eq('fixture_id', fixtureId)
      .order('user_id')
      .range(from, from + PAGE - 1);
    if (error) {
      console.error(`[notify] ${fixtureId} takipçiler okunamadı (sayfa ${page + 1}):`, error.message);
      return page === 0 ? null : [...ids]; // okunan sayfalara yine gönderilsin
    }
    for (const r of data ?? []) ids.add(r.user_id as string);
    if ((data?.length ?? 0) < PAGE) {
      if (page > 0) console.log(`[notify] ${fixtureId}: ${ids.size} takipçi, ${page + 1} sayfa`);
      return [...ids];
    }
  }
  console.warn(`[notify] ${fixtureId}: takipçi sayfa sınırına (${MAX_PAGES * PAGE}) ulaşıldı; kalanlar atlandı`);
  return [...ids];
}

/**
 * Maçı takip eden ve bu bildirim türünü kapatmamış kullanıcılara push gönderir.
 * Geçersiz (DeviceNotRegistered) token'lar silinir. Dönüş: başarıyla gönderilen sayısı.
 */
export async function notifyFollowers(
  fixtureId: number,
  kind: NotifyKind,
  title: string,
  body: string,
  data: Record<string, unknown> = {},
): Promise<number> {
  const followers = await followerIds(fixtureId);
  if (!followers?.length) return 0;
  // Türü kapatanları çıkar; tercih / token / gönderim / geçersiz token silme _shared/pushUsers.ts'te (F1 ile ortak).
  // Davranış Döngü 4 bulgu 11 ile aynı: okunamayan tercih parçasının kullanıcılarına gönderilmez.
  const userIds = await filterByPref(admin, kind, followers, 'notify');
  if (!userIds.length) return 0;

  const tokens = [...(await tokensByUser(admin, userIds, 'notify')).values()].flat();
  if (!tokens.length) return 0;
  const sent = await deliver(
    admin,
    tokens.map((to) => ({ to, title, body, data: { fixture_id: fixtureId, kind, ...data } })),
    'notify',
  );
  return sent;
}
