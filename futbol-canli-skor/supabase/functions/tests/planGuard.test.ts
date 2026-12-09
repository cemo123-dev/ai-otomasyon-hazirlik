// 3.39 Ücretli plan sona erme emniyeti: /status ayrıştırıcısı ve ücretli/ücretsiz kararı (_shared/quota.ts, saf).
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  FREE_FOOTBALL_DAILY_LIMIT,
  paidPlanVerdict,
  parsePlanStatus,
  planStateRecord,
  shouldWarnExpiry,
  utcDay,
} from '../_shared/quota.ts';
import { isFreePlanSlot, shouldRunSync } from '../_shared/syncUtils.ts';

const NOW = Date.UTC(2026, 11, 9, 14, 7, 0); // 14:07 UTC: ücretsiz dilim DEĞİL
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', '+00:00');

/** API-Football /status gerçek yanıt biçimi (response nesne) */
const statusBody = (sub: Record<string, unknown>, req: Record<string, unknown> = { current: 120, limit_day: 7500 }) => ({
  get: 'status',
  parameters: [],
  errors: [],
  results: 1,
  response: { account: { firstname: 'x' }, subscription: sub, requests: req },
});
const PRO = { plan: 'Pro', end: iso(NOW + 20 * DAY), active: true };

Deno.test('parsePlanStatus: Pro yanıtı alanları okunur', () => {
  const st = parsePlanStatus(statusBody(PRO))!;
  assertEquals(st.plan, 'Pro');
  assertEquals(st.active, true);
  assertEquals(st.limitDay, 7500);
  assertEquals(st.current, 120);
  assertEquals(st.end, PRO.end);
  assertEquals(st.endMs, NOW + 20 * DAY);
});

Deno.test('parsePlanStatus: response dizi, metin sayılar, eksik/bozuk alanlar', () => {
  const st = parsePlanStatus({ response: [{ subscription: { plan: ' Free ', end: 'yarın', active: 'true' }, requests: { limit_day: '100', current: '' } }] })!;
  assertEquals(st.plan, 'Free');
  assertEquals(st.end, null); // Date.parse edilemez
  assertEquals(st.endMs, null);
  assertEquals(st.active, null); // metin "true" boolean sayılmaz
  assertEquals(st.limitDay, 100);
  assertEquals(st.current, null); // '' → 0 olmamalı
  assertEquals(parsePlanStatus({ response: { requests: { limit_day: null } } }), null); // Number(null)=0 tuzağı
});

Deno.test('parsePlanStatus: okunamayan gövde → null', () => {
  assertEquals(parsePlanStatus(null), null);
  assertEquals(parsePlanStatus({ errors: { token: 'Error/Missing application key' }, response: [] }), null);
  assertEquals(parsePlanStatus({ response: 'x' }), null);
  assertEquals(parsePlanStatus({ response: { subscription: null, requests: {} } }), null);
});

Deno.test('paidPlanVerdict: geçerli Pro → paid, uyarı yok', () => {
  const v = paidPlanVerdict(parsePlanStatus(statusBody(PRO)), NOW);
  assertEquals(v.state, 'paid');
  assertEquals(v.reasons, []);
  assertEquals(v.daysLeft, 20);
  assertEquals(v.expiringSoon, false);
});

Deno.test('paidPlanVerdict: her sebep tek başına ücretsize düşürür', () => {
  const cases: [Record<string, unknown>, Record<string, unknown> | undefined, string][] = [
    [{ ...PRO, plan: 'Free' }, undefined, 'plan=Free'],
    [{ ...PRO, plan: 'free' }, undefined, 'plan=free'],
    [{ ...PRO, active: false }, undefined, 'active=false'],
    [{ ...PRO, end: iso(NOW - 60_000) }, undefined, 'geçti'],
    [{ ...PRO, end: iso(NOW) }, undefined, 'geçti'], // tam bitiş anı: bitmiş sayılır
    [PRO, { current: 3, limit_day: FREE_FOOTBALL_DAILY_LIMIT }, 'limit_day=100'],
    [PRO, { current: 3, limit_day: 10 }, 'limit_day=10'],
  ];
  for (const [sub, req, reason] of cases) {
    const v = paidPlanVerdict(parsePlanStatus(statusBody(sub, req)), NOW);
    assertEquals(v.state, 'degraded', reason);
    assert(v.reasons.some((r) => r.includes(reason)), `${reason}: ${v.reasons}`);
    assertEquals(v.expiringSoon, false);
  }
});

Deno.test('paidPlanVerdict: abonelik bitince API ücretsiz yanıtı (gerçekçi) → tüm sebepler', () => {
  const v = paidPlanVerdict(parsePlanStatus(statusBody({ plan: 'Free', end: iso(NOW - DAY), active: false }, { current: 95, limit_day: 100 })), NOW);
  assertEquals(v.state, 'degraded');
  assertEquals(v.reasons.length, 4);
  assert(v.daysLeft! < 0);
});

Deno.test('paidPlanVerdict: /status okunamadı → unknown (mod korunur), kısmi bilgi yeterli', () => {
  assertEquals(paidPlanVerdict(null, NOW).state, 'unknown');
  // Yalnız limit_day 7500 okunabildi → ücretli sayılır (aleyhte kanıt yok)
  assertEquals(paidPlanVerdict(parsePlanStatus({ response: { requests: { limit_day: 7500, current: 1 } } }), NOW).state, 'paid');
  // Diğer ücretli plan adları (Ultra/Mega) da ücretli sayılır; plan adından yalnız "Free" düşürür
  assertEquals(paidPlanVerdict(parsePlanStatus(statusBody({ ...PRO, plan: 'Ultra' })), NOW).state, 'paid');
});

Deno.test('paidPlanVerdict + shouldWarnExpiry: ≤ 3 gün kala günde bir uyarı', () => {
  const mk = (ms: number) => paidPlanVerdict(parsePlanStatus(statusBody({ ...PRO, end: iso(NOW + ms) })), NOW);
  assertEquals(mk(3 * DAY + 60_000).expiringSoon, false);
  const v = mk(3 * DAY);
  assertEquals(v.state, 'paid');
  assertEquals(v.expiringSoon, true);
  assertEquals(mk(2 * 3600_000).expiringSoon, true);
  assert(shouldWarnExpiry(v, null, NOW));
  assertEquals(shouldWarnExpiry(v, utcDay(NOW), NOW + 3600_000), false); // aynı UTC gün
  assert(shouldWarnExpiry(v, utcDay(NOW), NOW + DAY)); // ertesi gün yeniden
  assertEquals(shouldWarnExpiry(mk(10 * DAY), null, NOW), false);
});

Deno.test('ücretsize düşünce sync kararı: dakikalık canlı çağrı ücretsiz dilim dışında atlanır, fikstür çalışır', () => {
  const v = paidPlanVerdict(parsePlanStatus(statusBody({ ...PRO, active: false })), NOW);
  const paid = v.state !== 'degraded'; // sync-matches: paidActive() = PAID && !planDegraded
  assertEquals(paid, false);
  const at = new Date(NOW);
  assertEquals(isFreePlanSlot('live', at), false);
  assertEquals(shouldRunSync({ mode: 'live', paid, cadence: 'paid', now: at }), false);
  assert(shouldRunSync({ mode: 'live', paid, cadence: 'paid', now: new Date(Date.UTC(2026, 11, 9, 14, 30)) }));
  assert(shouldRunSync({ mode: 'schedule', paid, cadence: 'paid', now: at }));
  // Plan geçerliyken dakikalık çağrı çalışır
  assert(shouldRunSync({ mode: 'live', paid: true, cadence: 'paid', now: at }));
});

Deno.test('planStateRecord: app_config özeti (anahtar/kişisel bilgi yok)', () => {
  const st = parsePlanStatus(statusBody({ ...PRO, end: iso(NOW + 2.26 * DAY) }));
  const rec = planStateRecord(st, paidPlanVerdict(st, NOW), NOW);
  assertEquals(rec.state, 'paid');
  assertEquals(rec.days_left, 2.3);
  assertEquals(rec.limit_day, 7500);
  assertEquals(rec.checked_at, new Date(NOW).toISOString());
  assert(!JSON.stringify(rec).includes('firstname'));
  const unk = planStateRecord(null, paidPlanVerdict(null, NOW), NOW);
  assertEquals([unk.state, unk.plan, unk.days_left], ['unknown', null, null]);
});
