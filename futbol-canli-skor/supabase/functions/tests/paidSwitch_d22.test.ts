// Döngü 22: API-Football Pro geçiş hazırlığı — tek anahtar (app_config.api_paid), [K-API] bayrakları, kota tahmini.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { budgetVerdict, estimateFootballDay, PRO_DAILY_LIMIT, PRO_RESERVE, SAFETY_FACTOR } from '../_shared/footballBudget.ts';
import {
  ALL_FEATURES_ON,
  FOOTBALL_FEATURES,
  featureOn,
  footballConfigured,
  nextPlanGate,
  paidModeActive,
  parsePaidConfig,
} from '../_shared/paidMode.ts';
import { FOOTBALL_FEATURES as CLIENT_FEATURES, featureEnabled, parseFootballConfig } from '../../../src/lib/paidFeatures.ts';

const DAY = Date.UTC(2026, 11, 12); // cumartesi
const at = (h: number, m: number, n: number) => Array.from({ length: n }, () => DAY + (h * 60 + m) * 60_000);
const SATURDAY = [...at(11, 30, 10), ...at(14, 0, 20), ...at(16, 30, 15), ...at(19, 0, 15)];

Deno.test('d22 tek anahtar: secret ya da DB api_paid yapılandırır; ücretli mod yalnız /status doğrulanınca', () => {
  assertEquals(footballConfigured(false, null), false);
  assertEquals(footballConfigured(false, false), false);
  assertEquals(footballConfigured(false, true), true); // yalnız DB yeter (secret gerekmez)
  assertEquals(footballConfigured(true, false), true); // eski runbook: secret
  assertEquals(paidModeActive(true, 'unverified'), false); // ödeme işlenmeden api_paid=true → ücretsiz yol
  assertEquals(paidModeActive(true, 'paid'), true);
  assertEquals(paidModeActive(true, 'degraded'), false);
  assertEquals(paidModeActive(false, 'paid'), false); // api_paid false → ücretsiz (R1 tek adım)
  // ağ hatası kapıyı değiştirmez: doğrulanmamış doğrulanmamış kalır, ücretli ücretli kalır
  assertEquals(nextPlanGate('unverified', 'unknown'), 'unverified');
  assertEquals(nextPlanGate('paid', 'unknown'), 'paid');
  assertEquals(nextPlanGate('paid', 'degraded'), 'degraded');
  assertEquals(nextPlanGate('degraded', 'paid'), 'paid');
});

Deno.test('d22 football_paid_config ayrıştırma: eksik/bozuk bayrak açık, yalnız false kapatır; bozuk yanıt null', () => {
  assertEquals(parsePaidConfig(null), null);
  assertEquals(parsePaidConfig([]), null);
  assertEquals(parsePaidConfig({ active: true }), null); // paid yok
  const c = parsePaidConfig({ paid: true, plan_state: 'paid', active: true, features: { standings: false, red_card: 'x' } })!;
  assertEquals(c.dbPaid, true);
  assertEquals(c.planState, 'paid');
  assertEquals(c.features.standings, false);
  assertEquals(c.features.red_card, true);
  assertEquals(c.features.smart_alarm, true);
  assertEquals(parsePaidConfig({ paid: false, features: [] })!.features, { ...ALL_FEATURES_ON });
  assertEquals(featureOn(false, ALL_FEATURES_ON, 'standings'), false); // ücretsiz modda hiçbir [K-API] açık değil
  assertEquals(featureOn(true, c.features, 'standings'), false);
  assertEquals(featureOn(true, c.features, 'halftime_auto'), true);
});

Deno.test('d22 istemci ve Edge aynı bayrak adlarını kullanır; istemci active (degraded → false) okur', () => {
  assertEquals([...CLIENT_FEATURES], [...FOOTBALL_FEATURES]);
  assertEquals(parseFootballConfig(null), null);
  assertEquals(parseFootballConfig({ paid: true }), null);
  const degraded = parseFootballConfig({ paid: true, plan_state: 'degraded', active: false, features: {} });
  assertEquals(featureEnabled(degraded, 'standings'), false);
  const on = parseFootballConfig({ paid: true, plan_state: 'paid', active: true, features: { smart_alarm: false } });
  assertEquals(featureEnabled(on, 'standings'), true);
  assertEquals(featureEnabled(on, 'smart_alarm'), false);
  assertEquals(featureEnabled(null, 'standings'), null);
});

Deno.test('d22 kota tahmini: maçsız gün yalnız canlı liste + sabit işler', () => {
  const e = estimateFootballDay([], DAY);
  assertEquals(e.liveList, 15 * 60); // * 9-23 UTC
  assertEquals(e.liveDetail, 0);
  assertEquals(e.schedule, 2 * (7 + 2));
  assert(budgetVerdict(e.total).ok);
});

Deno.test('d22 kota tahmini: en kötü cumartesi (60 maç) ve iki katı yedek payıyla 7.500 altında', () => {
  const sat = estimateFootballDay(SATURDAY, DAY);
  assertEquals(sat.matches, 60);
  // 14:00 kümesinde 20 maç canlı + 11:30 kuyruğu → o dakikalarda 2 parti
  assert(sat.liveDetail > 0 && sat.liveDetail < 15 * 60 * 2);
  const v = budgetVerdict(sat.total);
  assert(v.ok, JSON.stringify({ sat, v }));
  assert(v.withMargin + PRO_RESERVE <= PRO_DAILY_LIMIT);
  assertEquals(v.withMargin, Math.ceil(sat.total * SAFETY_FACTOR));
  // stres: aynı günün iki katı maç (120) da sığar
  const twice = estimateFootballDay([...SATURDAY, ...SATURDAY], DAY);
  assert(budgetVerdict(twice.total).ok, JSON.stringify(twice));
  // gün dışındaki ve geçersiz başlama saatleri sayılmaz
  assertEquals(estimateFootballDay([DAY - 1, DAY + 86_400_000, NaN], DAY).matches, 0);
});

Deno.test('d22 kota tahmini: limit aşımı yakalanır (ör. ücretsiz 100/gün planında dakikalık takvim)', () => {
  const v = budgetVerdict(estimateFootballDay(SATURDAY, DAY).total, 100, 6);
  assertEquals(v.ok, false);
  assert(v.headroom < 0);
});

Deno.test('d22 kaynak: sync-matches tek anahtarı okur, [K-API] dalları bayraklı, tahmin loglanır', async () => {
  const src = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  const refresh = src.indexOf('await refreshPaidConfig(admin)');
  assert(refresh > 0 && refresh < src.indexOf('await checkPaidPlan(KEY)'), 'plan ayarı /status kontrolünden önce okunmalı');
  assert(src.includes("const autoHalftime = footballFeature('halftime_auto');"));
  assert(src.includes("&& liveDetailOn;"));
  assert(src.includes("pressure: footballFeature('smart_alarm'), redCard: footballFeature('red_card')"));
  assert(src.includes("paid: paid && footballFeature('standings'),"));
  assert(src.includes('logBudget(tracked, targets.length)'));
  const preview = await Deno.readTextFile(new URL('../generate-preview/index.ts', import.meta.url));
  assert(preview.indexOf('await refreshPaidConfig(admin)') < preview.indexOf('await primeQuota(KEY)'));
  const af = await Deno.readTextFile(new URL('../_shared/apiFootball.ts', import.meta.url));
  assert(af.includes("db.rpc('football_paid_config')") && af.includes("db.rpc('api_paid_for', { p_sport: 'football' })"));
  assert(af.includes('const idsParamBlocked = () => !paidActive() || idsRejected;'));
});

Deno.test('d22 kaynak: doğrulama betiği anahtarı yalnız env\'den okur, repoda anahtar yok', async () => {
  const s = await Deno.readTextFile(new URL('../../../scripts/verify-paid-api.mjs', import.meta.url));
  assert(s.includes('process.env.API_FOOTBALL_KEY'));
  assert(!/x-apisports-key['"]?\s*:\s*['"][0-9a-f]{20,}/i.test(s), 'betikte gömülü anahtar');
  assert(!/[0-9a-f]{32}/i.test(s), 'betikte 32 haneli hex dizi (anahtar biçimi)');
  // Anahtar ekrana yazılmaz
  assert(!/console\.log\([^)]*\bkey\b/.test(s));
});
