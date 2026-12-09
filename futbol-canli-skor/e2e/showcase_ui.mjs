// Döngü 15 (GELISTIRMELER 3.43): F2 AI vitrini + Pro bekleme listesi / Kurucu Destekçi ön kaydı — 360 px + büyük yazı (x1.3).
// Önizleme bayrakları (src/lib/data/mockSource.ts): ?showcase=1 → AC Lombardia – Sporting Tirreno (9004) vitrinde;
// ?tester=0 → test hesabı değil (satış yok → bekleme listesi); ?waitlist=0 → 0025 kurulmamış; ?mockFail=waitlist → kayıt hatası.
// Kontroller: ana ekran bandı (pro tonu, dokun → AI sekmesi, × ile kapanır ve yeniden açılışta kapalı), satırda tek
// "✦ AI açık" rozeti, vitrin AI sekmesi kilitsiz + etiket + CTA (katıl / Listedesin / Listeden çık), vitrin dışı maçta
// PaywallGate "Pro'yu yakından gör" + kayıt bağlantısı, paywall radyo grubu + founder iki yönde + çık, hata bandı + Tekrar
// dene, Ayarlar kartı, 0025 yokken tüm yüzeyler gizli, test hesabında bugünkü düğme, yasaklı ifade yok, taşma yok.
// Döngü 16: durum okuma hatasında öne gelince yeniden deneme, test hesabında Ayarlar kartı yok, §8.1 ifadeleri.
import { chromium } from 'playwright-core';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const SCALE = Number(process.env.FONT_SCALE ?? 1.3);
const W = 360;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: W, height: 780 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
const fails = [];
const check = (label, ok, info = '') => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${info ? ` — ${info}` : ''}`);
  if (!ok) fails.push(label);
};
const scale = () =>
  p.evaluate((s) => {
    for (const el of document.querySelectorAll('div[dir="auto"], span, input')) {
      if (el.dataset.scaled) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      const cap = Number(el.closest('[data-maxfontscale]')?.dataset.maxfontscale ?? Infinity);
      if (fs) { el.style.fontSize = `${fs * Math.min(s, cap)}px`; el.dataset.scaled = '1'; }
    }
  }, SCALE);
const pageWidth = () => p.evaluate(() => document.documentElement.scrollWidth);
const overflow = () =>
  p.evaluate((w) => {
    const out = [];
    for (const el of document.querySelectorAll('div[dir="auto"], span')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !el.textContent?.trim() || el.children.length > 1) continue;
      if (el.closest('[role="tablist"]')) continue; // yatay kaydırmalı şeritler
      if (r.right > w + 1) out.push(`${el.textContent.trim().slice(0, 30)} → ${Math.round(r.right)}`);
    }
    return [...new Set(out)].slice(0, 10);
  }, W);
const bodyText = () => p.evaluate(() => document.body.innerText);
// Satış yokken F2 yüzeylerinde yasak (tasarım tur 4 C-0, pazarlama §8). "satın almıyorsun" açıklamadır.
// §8.1 kapısına bağlı "Pro'ya geç" / "ücretsiz dene" de satış yokken yasak (Döngü 12 bulgu 8). Tek başına "deneme"
// burada aranmaz: sayfadaki AI maç metni "şut denemesi" içerebilir (F2 metinleri Deno testinde tam listeyle taranır).
const banned = (t) => [/₺/, /\bTL\b/, /abone ol/i, /satın al(?!mıyorsun)/i, /indirim/i, /ömür boyu/i, /ücretsiz pro/i,
  /pro\s*['’]?\s*ya\s+geç/i, /ücretsiz\s+dene/i].filter((r) => r.test(t) || r.test(t.toLocaleLowerCase('tr-TR'))).map(String);
const layout = async (label) => {
  await scale();
  await p.waitForTimeout(250);
  check(`${label}: 360 sayfa taşması yok`, (await pageWidth()) <= W, `scrollWidth=${await pageWidth()}`);
  const o = await overflow();
  check(`${label}: metin taşması yok`, !o.length, JSON.stringify(o));
};
const BANNER = 'Haftanın açık AI analizi: AC Lombardia – Sporting Tirreno, herkese açık. AI analizini aç';

// 1) Ana ekran: bant + rozet
await p.goto(`${BASE}/?showcase=1&tester=0`, { timeout: 180000 });
await p.getByLabel(BANNER).waitFor({ timeout: 150000 });
check('bant: başlık ve gövde', (await p.getByText('Haftanın açık AI analizi').count()) === 1
  && (await p.getByText('AC Lombardia – Sporting Tirreno · herkese açık').count()) === 1);
await layout('ana ekran');
await p.screenshot({ path: 'e2e/shots/f2-bant-360.png' });
// Satır listesi sanallaştırılmış: vitrin maçı "Biten" filtresinde görünür alanda
await p.getByRole('tab', { name: 'Biten' }).click();
await p.getByText('✦ AI açık', { exact: true }).waitFor({ timeout: 10000 });
check('bant yalnız "Tümü" filtresinde', (await p.getByLabel(BANNER).count()) === 0);
check('satırda tek "✦ AI açık" rozeti', (await p.getByText('✦ AI açık', { exact: true }).count()) === 1);
check('vitrin satırında "AI Analiz Hazır" yok (en fazla bir AI rozeti)', (await p.getByText('✦ AI Analiz Hazır').count()) === 0);
check('satır erişilebilirlik etiketi ", AI analizi herkese açık"', (await p.getByLabel(/AI analizi herkese açık$/).count()) === 1);
await p.screenshot({ path: 'e2e/shots/f2-rozet-360.png' });
await p.getByRole('tab', { name: 'Tümü' }).click();
await p.getByLabel(BANNER).waitFor({ timeout: 5000 });

// 2) Banda dokun → vitrin AI sekmesi
await p.getByLabel(BANNER).click();
await p.getByText('PRO (YAKINDA) ÖRNEĞİ · HERKESE AÇIK').waitFor({ timeout: 30000 });
await p.getByText('Pro çıkınca haber al', { exact: true }).waitFor({ timeout: 10000 });
check('AI sekmesi açık: etiket ve açıklama', (await p.getByText('Bu analiz bu hafta herkese açık. AI tarafından üretildi, maç verisine dayanır.').count()) === 1);
check('kilit yok (PaywallGate çizilmedi)', (await p.getByText('Derin taktik rapor Pro üyelere özel').count()) === 0);
check('sohbet yerine CTA kartı', (await p.getByText('Pro çıkınca haber al', { exact: true }).count()) === 1
  && (await p.getByText('Taktik Asistana Sor').count()) === 0);
check('AI notu (Hata bildir) korunur', (await p.getByText('Hata bildir').count()) >= 1);
await p.getByRole('button', { name: 'Pro çıkınca bana haber ver' }).scrollIntoViewIfNeeded();
await layout('vitrin AI sekmesi');
await p.screenshot({ path: 'e2e/shots/f2-vitrin-ai-360.png' });
check('vitrin sayfasında yasaklı ifade yok', !banned(await bodyText()).length, JSON.stringify(banned(await bodyText())));
await p.getByRole('button', { name: 'Pro çıkınca bana haber ver' }).click();
await p.getByText('✓ Listedesin').waitFor({ timeout: 5000 });
const call = await p.evaluate(() => globalThis.__skorWaitlist?.at(-1));
check('join_pro_waitlist(showcase, football, 9004)', call?.source === 'showcase' && call?.sport === 'football' && call?.fixtureId === 9004, JSON.stringify(call));
check('kayıtlı: bildirim satırı (web: izin yok → Telegram)', (await p.getByText(/Telegram kanalından/).count()) === 1);
await p.screenshot({ path: 'e2e/shots/f2-vitrin-listede-360.png' });
await p.getByRole('link', { name: 'Listeden çık' }).click();
await p.getByRole('button', { name: 'Pro çıkınca bana haber ver' }).waitFor({ timeout: 5000 });
check('Listeden çık → düğme geri geldi', (await p.getByText('✓ Listedesin').count()) === 0);

// 3) Vitrin dışı biten maç: PaywallGate + kayıt bağlantısı (aynı oturum: önbellek ve vitrin listesi korunur)
await p.goto(`${BASE}/match/9001?showcase=1&tester=0&tab=ai`, { timeout: 60000 });
await p.getByText('Derin taktik rapor Pro üyelere özel').waitFor({ timeout: 30000 });
check('vitrin dışı: düğme "Pro\'yu yakından gör"', (await p.getByRole('button', { name: "Pro'yu yakından gör" }).count()) === 1);
check('vitrin dışı: etiket kutusu yok', (await p.getByText(/ÖRNEĞİ · HERKESE AÇIK/).count()) === 0);
await p.getByRole('link', { name: 'Pro çıkınca bana haber ver' }).click();
await p.getByText('✓ Listedesin').waitFor({ timeout: 5000 });
const call2 = await p.evaluate(() => globalThis.__skorWaitlist?.at(-1));
check('PaywallGate kaynağı ai_tab', call2?.source === 'ai_tab', JSON.stringify(call2));
check('PaywallGate sayfasında yasaklı ifade yok', !banned(await bodyText()).length);

// 4) Paywall: radyo grubu, founder iki yönde, çık
await p.goto(`${BASE}/paywall?showcase=1&tester=0`, { timeout: 60000 });
await p.getByText('Nasıl haber almak istersin?').waitFor({ timeout: 30000 });
const radios = p.getByRole('radio');
check('paywall: iki radyo', (await radios.count()) === 2);
check('varsayılan "Pro çıkınca haber ver" seçili', (await radios.nth(0).getAttribute('aria-checked')) === 'true');
check('düğme "Listeye katıl"', (await p.getByRole('button', { name: 'Listeye katıl' }).count()) === 1);
check('örnek bağlantısı (son 7 günde vitrin var)', (await p.getByRole('link', { name: 'Herkese açık örnek analizi gör →' }).count()) === 1);
check('Ödeme yok metni', (await p.getByText(/Ödeme yok; şimdi bir şey satın almıyorsun\./).count()) === 1);
check('paywall: yasaklı ifade / fiyat yok', !banned(await bodyText()).length, JSON.stringify(banned(await bodyText())));
await radios.nth(1).click();
check('founder seçilince "Ön kayıt ol"', (await p.getByRole('button', { name: 'Ön kayıt ol' }).count()) === 1);
await layout('paywall');
const badge = await p.getByText('ÖN KAYIT', { exact: true }).boundingBox();
check('"ÖN KAYIT" rozeti ekranda', !!badge && badge.x + badge.width <= W, JSON.stringify(badge));
await p.screenshot({ path: 'e2e/shots/f2-paywall-360.png', fullPage: true });
await p.getByRole('button', { name: 'Ön kayıt ol' }).click();
await p.getByText('✓ Kurucu Destekçi ön kaydın alındı').waitFor({ timeout: 5000 });
check('founder kaydı', (await p.evaluate(() => globalThis.__skorWaitlist?.at(-1)?.founder)) === true);
await p.getByRole('link', { name: 'Yalnız haber almak istiyorum' }).click();
await p.getByText('✓ Listedesin').waitFor({ timeout: 5000 });
check('founder geri alındı', (await p.evaluate(() => globalThis.__skorWaitlist?.at(-1)?.founder)) === false);
await p.getByRole('link', { name: 'Kurucu Destekçi ön kaydı yap' }).waitFor({ timeout: 3000 });
await p.getByRole('link', { name: 'Listeden çık' }).click();
await p.getByText('Listeden çıktın.').waitFor({ timeout: 5000 });
check('çıkınca seçim düzenine döndü', (await p.getByRole('radio').count()) === 2);

// 5) Hata bandı + Tekrar dene
await p.goto(`${BASE}/paywall?tester=0&mockFail=waitlist`, { timeout: 60000 });
await p.getByRole('button', { name: 'Listeye katıl' }).waitFor({ timeout: 30000 });
await p.getByRole('button', { name: 'Listeye katıl' }).click();
await p.getByText('⚠ Kaydedilemedi').waitFor({ timeout: 5000 });
check('hata bandı + friendlyError', (await p.getByText(/Bağlantı kurulamadı/).count()) >= 1);
await p.evaluate(() => { globalThis.__skorMockOk = true; });
await p.getByRole('button', { name: 'Tekrar dene' }).click();
await p.getByText('✓ Listedesin').waitFor({ timeout: 5000 });
check('Tekrar dene → kaydedildi', true);

// 6) Ayarlar kartı
await p.goto(`${BASE}/settings?tester=0`, { timeout: 60000 });
await p.getByText('Pro bekleme listesi', { exact: true }).waitFor({ timeout: 30000 });
check('ayarlar: "Listede değilsin" + Katıl', (await p.getByText('Listede değilsin').count()) === 1
  && (await p.getByRole('button', { name: 'Pro bekleme listesine katıl' }).count()) === 1);

// 6b) Durum okunamadı (ağ): kart gizli kalır ama "0025 yok" sayılmaz; öne gelince yeniden denenir (Döngü 12 bulgu 6)
await p.goto(`${BASE}/settings?tester=0&mockFail=waitlistRead`, { timeout: 60000 });
await p.getByText('Gizlilik ve hesap').waitFor({ timeout: 30000 });
await p.waitForTimeout(800);
check('okuma hatası: ayarlar kartı gizli', (await p.getByText('Pro bekleme listesi', { exact: true }).count()) === 0);
await p.evaluate(() => {
  globalThis.__skorMockOk = true;
  const set = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); };
  set('hidden');
  set('visible');
});
await p.getByText('Pro bekleme listesi', { exact: true }).waitFor({ timeout: 10000 });
check('öne gelince yeniden okundu: kart göründü', (await p.getByText('Listede değilsin').count()) === 1);

// 6c) Test hesabı: ayarlar kartı yok (paywall'da liste yok → çıkmaz yol olmasın; Döngü 12 bulgu 7)
await p.goto(`${BASE}/settings`, { timeout: 60000 });
await p.getByText('Gizlilik ve hesap').waitFor({ timeout: 30000 });
await p.waitForTimeout(800);
check('test hesabı: ayarlar bekleme listesi kartı yok', (await p.getByText('Pro bekleme listesi', { exact: true }).count()) === 0);

// 7) 0025 kurulmamış: tüm F2 yüzeyleri gizli, paywall bugünkü hâlinde
await p.goto(`${BASE}/?showcase=1&tester=0&waitlist=0`, { timeout: 60000 });
await p.getByRole('tab', { name: 'Biten' }).click({ timeout: 30000 });
await p.getByText('AC Lombardia').first().waitFor({ timeout: 30000 });
await p.waitForTimeout(800);
check('0025 yok: bant ve rozet yok', (await p.getByLabel(BANNER).count()) === 0 && (await p.getByText('✦ AI açık').count()) === 0);
await p.goto(`${BASE}/paywall?tester=0&waitlist=0`, { timeout: 60000 });
await p.getByText('Pro abonelik çok yakında').waitFor({ timeout: 30000 });
await p.waitForTimeout(600);
check('0025 yok: paywall bugünkü metin, seçim yok', (await p.getByText(/Abonelik satışı Google Play/).count()) === 1 && (await p.getByRole('radio').count()) === 0);
await p.goto(`${BASE}/match/9001?tester=0&waitlist=0&tab=ai`, { timeout: 60000 });
await p.getByText('Derin taktik rapor Pro üyelere özel').waitFor({ timeout: 30000 });
await p.waitForTimeout(600);
check('0025 yok: PaywallGate kayıt bağlantısı yok', (await p.getByRole('link', { name: 'Pro çıkınca bana haber ver' }).count()) === 0);
await p.goto(`${BASE}/settings?tester=0&waitlist=0`, { timeout: 60000 });
await p.getByText('Gizlilik ve hesap').waitFor({ timeout: 30000 });
await p.waitForTimeout(600);
check('0025 yok: ayarlar kartı yok', (await p.getByText('Pro bekleme listesi', { exact: true }).count()) === 0);

// 8) Test hesabı (regresyon): PaywallGate bugünkü düğme, kayıt satırı yok
await p.goto(`${BASE}/match/9001?tab=ai`, { timeout: 60000 });
await p.getByText('Derin taktik rapor Pro üyelere özel').waitFor({ timeout: 30000 });
await p.waitForTimeout(600);
check('test hesabı: bugünkü düğme', (await p.getByRole('button', { name: 'Pro’ya Geçerek Tüm Taktik Analizi Aç' }).count()) === 1
  && (await p.getByRole('link', { name: 'Pro çıkınca bana haber ver' }).count()) === 0);

// 9) Bant kapatma kalıcı (AsyncStorage = web'de localStorage, aynı bağlam)
await p.goto(`${BASE}/?showcase=1&tester=0`, { timeout: 60000 });
await p.getByLabel(BANNER).waitFor({ timeout: 30000 });
await p.getByRole('button', { name: 'Bandı kapat' }).click();
await p.waitForTimeout(300);
check('× ile kapandı', (await p.getByLabel(BANNER).count()) === 0);
await p.goto(`${BASE}/?showcase=1&tester=0`, { timeout: 60000 });
await p.getByText('Bugün').first().waitFor({ timeout: 30000 });
await p.waitForTimeout(1500);
check('yeniden açılışta kapalı kalır', (await p.getByLabel(BANNER).count()) === 0);

await b.close();
console.log('hatalar:', errs.length ? errs.join(' | ') : 'yok');
if (fails.length || errs.length) {
  console.log('BAŞARISIZ:', fails.join(', '));
  process.exit(1);
}
console.log('showcase_ui: tümü geçti');
