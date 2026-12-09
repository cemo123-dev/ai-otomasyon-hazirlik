// src/lib/showcase.ts (F2 AI vitrini + Pro bekleme listesi, istemci saf mantığı). Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  activeShowcaseIds,
  bannedClaims,
  bannerBody,
  dismissKey,
  isShowcaseActive,
  pickBannerShowcase,
  proCta,
  SHOWCASE_LABEL,
  SHOWCASE_SKEW_MS,
  SHOWCASE_WEEKLY_CAP,
  SHOWCASE_WINDOW_MS,
  showcaseLabel,
  type ShowcaseItem,
  WAITLIST_TEXT,
  waitlistCopy,
  waitlistStatusLine,
} from '../../../src/lib/showcase.ts';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const item = (fixture_id: number, hoursAgo: number, sport_type: 'football' | 'nba' = 'football'): ShowcaseItem => ({
  fixture_id,
  sport_type,
  showcased_at: ago(hoursAgo),
  home_team: `Ev${fixture_id}`,
  away_team: `Dep${fixture_id}`,
});

Deno.test('sunucu ile aynı sabitler: 7 gün, haftada 3', () => {
  assertEquals(SHOWCASE_WINDOW_MS, 7 * 24 * 3_600_000);
  assertEquals(SHOWCASE_WEEKLY_CAP, 3);
});

Deno.test('isShowcaseActive: 7 gün sınırı', () => {
  assert(isShowcaseActive(item(1, 0), NOW));
  assert(isShowcaseActive(item(1, 7 * 24 - 0.01), NOW));
  assert(!isShowcaseActive(item(1, 7 * 24), NOW));
  assert(!isShowcaseActive(item(1, 200), NOW));
  // Döngü 12 bulgu 2: gelecek damga yalnız 5 dk tolerans içinde açık (sunucu is_ai_showcase ile aynı)
  assert(isShowcaseActive({ showcased_at: new Date(NOW + SHOWCASE_SKEW_MS).toISOString() }, NOW));
  assert(!isShowcaseActive({ showcased_at: new Date(NOW + SHOWCASE_SKEW_MS + 1000).toISOString() }, NOW));
  assert(!isShowcaseActive({ showcased_at: ago(-1) }, NOW));
  assert(!isShowcaseActive({ showcased_at: ago(-365 * 24) }, NOW));
  assert(!isShowcaseActive({ showcased_at: null }, NOW));
  assert(!isShowcaseActive({ showcased_at: 'bozuk' }, NOW));
  assert(!isShowcaseActive(null, NOW));
});

Deno.test('activeShowcaseIds: yalnız etkin vitrinler', () => {
  assertEquals([...activeShowcaseIds([item(1, 1), item(2, 200), item(3, 50, 'nba')], NOW)].sort(), [1, 3]);
});

Deno.test('pickBannerShowcase: Bugün + Tümü + spor, en yeni, kapatılan hariç', () => {
  const list = [item(1, 30), item(2, 5), item(3, 1, 'nba'), item(4, 300)];
  const base = { sport: 'football' as const, day: 0, filter: 'all', dismissed: new Set<number>(), nowMs: NOW };
  assertEquals(pickBannerShowcase(list, base)?.fixture_id, 2);
  assertEquals(pickBannerShowcase(list, { ...base, sport: 'nba' })?.fixture_id, 3);
  assertEquals(pickBannerShowcase(list, { ...base, dismissed: new Set([2]) })?.fixture_id, 1);
  assertEquals(pickBannerShowcase(list, { ...base, dismissed: new Set([1, 2]) }), null);
  assertEquals(pickBannerShowcase(list, { ...base, day: 1 }), null);
  assertEquals(pickBannerShowcase(list, { ...base, day: -1 }), null);
  assertEquals(pickBannerShowcase(list, { ...base, filter: 'live' }), null);
  assertEquals(pickBannerShowcase([item(4, 300)], base), null); // süresi dolmuş
  assertEquals(pickBannerShowcase([], base), null);
});

Deno.test('bant metni ve kapatma anahtarı', () => {
  assertEquals(bannerBody(item(7, 1)), 'Ev7 – Dep7 · herkese açık');
  assertEquals(dismissKey(9004), 'skor.showcase.dismissed.9004');
});

Deno.test('etiket: satış yokken "yakında", satışta "Pro örneği"; kicker büyük harf eşleşir', () => {
  assertEquals(showcaseLabel(false).text, 'Pro (yakında) örneği');
  assertEquals(showcaseLabel(true).text, 'Pro örneği');
  assert(!/yakında/i.test(showcaseLabel(true).kicker));
  for (const l of Object.values(SHOWCASE_LABEL)) assertEquals(l.kicker, l.text.toLocaleUpperCase('tr-TR'));
});

Deno.test('proCta: satın alma açık → store; test → simulate; 0025 yok → none', () => {
  assertEquals(proCta({ purchasesEnabled: true, isTestUser: true, waitlistAvailable: true }), 'store');
  assertEquals(proCta({ purchasesEnabled: true, isTestUser: false, waitlistAvailable: false }), 'store');
  assertEquals(proCta({ purchasesEnabled: false, isTestUser: true, waitlistAvailable: true }), 'simulate');
  assertEquals(proCta({ purchasesEnabled: false, isTestUser: false, waitlistAvailable: true }), 'waitlist');
  assertEquals(proCta({ purchasesEnabled: false, isTestUser: false, waitlistAvailable: false }), 'none');
});

Deno.test('waitlistCopy / durum satırı', () => {
  assertEquals(waitlistCopy({ joined: true, founder: false }, true).title, '✓ Listedesin');
  assertEquals(waitlistCopy({ joined: true, founder: true }, true).title, '✓ Kurucu Destekçi ön kaydın alındı');
  assertEquals(waitlistCopy({ joined: true, founder: false }, true).push, 'Bildirimle de haber vereceğiz.');
  assert(waitlistCopy({ joined: true, founder: false }, false).push.startsWith('Bildirim iznin kapalı'));
  assertEquals(waitlistStatusLine({ joined: false, founder: false }), 'Listede değilsin');
  assertEquals(waitlistStatusLine({ joined: true, founder: false }), 'Listedesin');
  assertEquals(waitlistStatusLine({ joined: true, founder: true }), 'Kurucu Destekçi ön kaydın var');
});

Deno.test('yasaklı ifadeler: F2 metinlerinin hiçbirinde yok', () => {
  const texts = [
    ...Object.values(WAITLIST_TEXT),
    ...Object.values(SHOWCASE_LABEL).flatMap((l) => [l.text, l.kicker]),
    ...[true, false].flatMap((f) => [true, false].flatMap((p) => Object.values(waitlistCopy({ joined: true, founder: f }, p)))),
    waitlistStatusLine({ joined: true, founder: true }),
    bannerBody(item(1, 1)),
  ];
  for (const t of texts) assertEquals(bannedClaims(t), [], t);
  // Kurucu Destekçi seçeneği "ödeme yok" açıklamasını taşır (tasarım C-0)
  assert(WAITLIST_TEXT.optionFounderBody.includes('Ödeme yok; şimdi bir şey satın almıyorsun.'));
});

Deno.test('bannedClaims yakalar', () => {
  for (const t of ['₺59,99', '59 TL', 'Hemen abone ol', 'Satın al', 'şimdi öde', '%30 indirim', 'Ücretsiz Pro', 'ömür boyu Pro', 'fiyat', 'garanti', 'kesin kazanç']) {
    assert(bannedClaims(t).length > 0, t);
  }
  assertEquals(bannedClaims('Ödeme yok; şimdi bir şey satın almıyorsun.'), []);
});

Deno.test('bannedClaims: §8.1 kapısına bağlı ifadeler yalnız satış kapalıyken yasak (Döngü 12 bulgu 8)', () => {
  for (const t of ["Pro'ya geç", 'Pro’ya Geçerek Tüm Taktik Analizi Aç', 'PRO’YA GEÇ', '7 gün ücretsiz dene', 'ÜCRETSİZ DENE', 'Ücretsiz deneme başlat', 'deneme süresi']) {
    assert(bannedClaims(t).length > 0, t);
    assert(bannedClaims(t, { purchasesEnabled: false }).length > 0, t);
    assertEquals(bannedClaims(t, { purchasesEnabled: true }), [], t);
  }
  // Fiyat / abonelik çağrısı satış açıkken de F2 yüzeylerinde yasak (fiyat yalnız mağaza paywall'ında)
  assert(bannedClaims('Hemen abone ol', { purchasesEnabled: true }).length > 0);
  // Olağan metinler yakalanmaz
  for (const t of ['Tekrar dene', 'Kayıt şu an yapılamadı. Tekrar dene.', "Pro'yu incele", "Pro'yu yakından gör", 'Pro çıkınca bana haber ver']) {
    assertEquals(bannedClaims(t), [], t);
  }
});
