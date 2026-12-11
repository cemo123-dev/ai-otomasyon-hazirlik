// Döngü 24 (test-raporu Döngü 18 bulgu 1/4/5): hesap askısı tanıma, istemci plan kapısı (0028), ayarlar HT satırı.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { createSuspendWarner, SUSPEND_WARN_MS, suspendedLine, suspendedReason } from '../_shared/quota.ts';
import { parseFootballConfig, featureEnabled } from '../../../src/lib/paidFeatures.ts';

const PROD = { get: 'fixtures', errors: { access: 'Your account is suspended, check on https://dashboard.api-football.com.' }, results: 0, response: [] };

Deno.test('d24 askı: prod yanıtı, kökte access ve dizi biçimi tanınır; token hatası ve normal yanıt askı değil', () => {
  assert(suspendedReason(PROD)?.includes('suspended'));
  assert(suspendedReason({ access: 'Your account is suspended' }));
  assert(suspendedReason({ errors: ['Account SUSPENDED'] }));
  assertEquals(suspendedReason({ errors: { token: 'Invalid API key' } }), null);
  assertEquals(suspendedReason({ errors: [], response: [{}] }), null);
  assertEquals(suspendedReason(null), null);
  assertEquals(suspendedReason('suspended'), null); // gövde nesne değilse alan yok
});

Deno.test('d24 askı: uyarı tek satır, ürün adlı; instance başına 10 dk\'da bir', () => {
  const line = suspendedLine('API-NBA', 'Your account is suspended');
  assert(!line.includes('\n') && line.startsWith('[api-sports] HESAP ASKIDA (API-NBA)') && line.includes('dashboard.api-football.com'));
  const w = createSuspendWarner();
  assertEquals([w(0), w(1000), w(SUSPEND_WARN_MS - 1), w(SUSPEND_WARN_MS)], [true, false, false, true]);
});

Deno.test('d24 askı: apiFootball / nbaApi / doğrulama betiği askıyı HTTP kodundan önce tanır (kaynak)', async () => {
  const af = await Deno.readTextFile(new URL('../_shared/apiFootball.ts', import.meta.url));
  const get = af.slice(af.indexOf('export async function apiGet'));
  assert(get.indexOf('checkSuspended(body)') > 0 && get.indexOf('checkSuspended(body)') < get.indexOf('if (!res.ok)'));
  assert(af.includes("suspendedLine('API-Football /status', why)"));
  const nba = await Deno.readTextFile(new URL('../_shared/nbaApi.ts', import.meta.url));
  const ng = nba.slice(nba.indexOf('export async function nbaGet'));
  assert(ng.indexOf('suspendedReason(body)') > 0 && ng.indexOf('suspendedReason(body)') < ng.indexOf('if (!res.ok)'));
  assert(!/apiFootball/.test(nba), 'NBA futbol modülünü içe aktarmaz');
  const sc = await Deno.readTextFile(new URL('../../../scripts/verify-paid-api.mjs', import.meta.url));
  assert(sc.includes('SONUÇ: HESAP ASKIDA') && sc.includes('return 3;'));
  assert(sc.indexOf('if (susp) return suspendedExit(susp);') < sc.indexOf('const errs = errorsOf(body);'));
});

Deno.test('d24 plan kapısı: istemci yalnız active=true (0028: Edge doğrulama kaydı api_paid\'den yeni) ise ücretli', async () => {
  // api_paid true ama doğrulama yok → 0028 active=false döner → hiçbir [K-API] açık değil
  const pending = parseFootballConfig({ paid: true, plan_state: null, plan_verified: false, active: false, features: {} });
  assertEquals(featureEnabled(pending, 'standings'), false);
  const sql = await Deno.readTextFile(new URL('../../migrations/0028_paid_features.sql', import.meta.url));
  assert(sql.includes("'active', coalesce(c.paid and c.plan_state = 'paid' and c.plan_at >= c.paid_at, false)"));
  const doc = await Deno.readTextFile(new URL('../../../docs/ucretli-gecis.md', import.meta.url));
  assert(/B8[\s\S]{0,400}verify:api/.test(doc), 'B8 verify:api şartı');
});

Deno.test('d24 ayarlar: Devre Arası AI Raporu satırı halftime_auto bayrağına bağlı (kaynak)', async () => {
  const st = await Deno.readTextFile(new URL('../../../src/app/settings.tsx', import.meta.url));
  assert(/key: 'halftime',[^\n]*paidOnly: 'football'/.test(st));
  assert(st.includes("halftime: usePaidFeature('halftime_auto'),"));
});

Deno.test('d25 askı (D19 bulgu 3): sync-nba askıda tarih sorgusu yedeğine ve diğer maçlara geçmez (kaynak)', async () => {
  const src = await Deno.readTextFile(new URL('../sync-nba/index.ts', import.meta.url));
  const live = src.slice(src.indexOf('async function syncLive'));
  const fb = live.indexOf("console.warn('[sync-nba] live=all kullanılamadı");
  const guard = live.indexOf('if (isNbaSuspended(e)) throw e;');
  assert(guard > 0 && guard < fb, 'askı kontrolü yedekten önce');
  // takvim, istatistik ve geri doldurma döngüleri de askıda durur
  // Döngü 28: + takılı maç tazeleme (refreshStuckNba) = 5
  assertEquals((src.match(/if \(isNbaSuspended\(e\)\) throw e;/g) ?? []).length, 5);
  const nba = await Deno.readTextFile(new URL('../_shared/nbaApi.ts', import.meta.url));
  assert(nba.includes('export const isNbaSuspended = (e: unknown): boolean => e instanceof Error && e.message === NBA_SUSPENDED_ERROR;'));
});

Deno.test('d26 askı: sync-matches fikstür / durum / detay / puan durumu döngüleri ilk askı hatasında durur (kaynak)', async () => {
  const src = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  // Döngü 28: + takılı fikstür tazeleme (refreshStuckFootball) = 3
  assertEquals((src.match(/if \(isFootballSuspended\(e\)\) throw e;/g) ?? []).length, 3, 'fikstür + durum tarih döngüleri + takılı fikstür');
  const sched = src.slice(src.indexOf('async function syncSchedule'));
  assert(sched.indexOf('if (isFootballSuspended(e)) throw e;') < sched.indexOf('skipped.push('));
  assert(src.includes('isFatal: isFootballSuspended,'), 'puan durumu');
  const af = await Deno.readTextFile(new URL('../_shared/apiFootball.ts', import.meta.url));
  assert(af.includes('export const isFootballSuspended = (e: unknown): boolean => e instanceof Error && e.message === SUSPENDED_ERROR;'));
  const byIds = af.slice(af.indexOf('export async function getFixturesByIds'), af.indexOf('export function isTracked'));
  assert(byIds.indexOf('if (isFootballSuspended(e)) throw e;') < byIds.indexOf("atlandı:"), 'tek tek detay (kadro) döngüsü');
});
