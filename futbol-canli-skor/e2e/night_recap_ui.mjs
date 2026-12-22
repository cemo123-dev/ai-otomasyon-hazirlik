// F1 "Gece ne oldu?" ana ekran kartı + NbaRecapCard (tasarım tur 7, Döngü 20). Önizleme: ?digest=1 → Desert Vipers
// takipte, senaryo maçı (9000009101) FT + Gemini özeti; saat kapısı önizlemede kalkar.
// Durumlar: hazır (360 px, x1 ve x1.3), özet bekliyor (?mockSlow=recaps; iskelet yok, Döngü 16), hata (?mockFail=recaps → Yeniden dene), boş
// (digest yok → kart yok). Taşma ve 44 px dokunma alanı check() ile.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (label, ok, info = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${info ? ` — ${info}` : ''}`); };
async function page(path) {
  const p = await b.newPage({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  return p;
}
const card = (p) => p.getByTestId('night-recap-card');
// Kart içindeki düğmelerin dokunma yüksekliği (hitSlop web'de yok: kutunun kendisi ≥ 44 olmalı)
const smallHits = (p) => p.evaluate(() => {
  const c = document.querySelector('[data-testid="night-recap-card"]');
  return [...(c?.querySelectorAll('[role="button"]') ?? [])]
    .map((el) => ({ t: (el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 30), h: el.getBoundingClientRect().height }))
    .filter((x) => x.h < 44);
});
// Tasarım tur 9 T9-1: kart içindeki üst düzey metin kutuları birbirine binmesin ("COM" + "104" kesişmesi;
// overflow kontrolü komşu kutuya binmeyi yakalamaz). İç içe metin (skorun parçaları) hariç.
const overlaps = (p) => p.evaluate(() => {
  const c = document.querySelector('[data-testid="night-recap-card"]');
  if (!c) return ['kart yok'];
  const els = [...c.querySelectorAll('div[dir="auto"]')].filter((el) => !el.parentElement?.closest('div[dir="auto"]') && el.textContent?.trim());
  const boxes = els.map((el) => ({ t: el.textContent.trim().slice(0, 12), r: el.getBoundingClientRect() })).filter((b) => b.r.width && b.r.height);
  const out = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r;
      const b = boxes[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 0.5 && h > 0.5) out.push(`${boxes[i].t} × ${boxes[j].t}`);
    }
  }
  return out;
});
const overflow = (p) => p.evaluate(() => {
  const c = document.querySelector('[data-testid="night-recap-card"]');
  if (!c) return ['kart yok'];
  const cr = c.getBoundingClientRect();
  const out = [];
  for (const el of c.querySelectorAll('div[dir="auto"], span')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !el.textContent?.trim()) continue;
    if (r.right > cr.right + 1 || r.left < cr.left - 1 || el.scrollWidth > el.clientWidth + 1) out.push(el.textContent.trim().slice(0, 30));
  }
  return [...new Set(out)];
});

for (const start of ['Yarın', 'Biten']) {
  const p = await page('/?digest=1');
  await card(p).waitFor({ timeout: 150000 });
  await p.getByText(start, { exact: true }).first().click();
  if (start === 'Biten') await p.getByTestId('search-toggle').click();
  await card(p).getByRole('button', { name: 'Tüm NBA maçlarını gör' }).click();
  await p.getByText('Northgate Titans').first().waitFor({ timeout: 10000 });
  check(start + ' → NBA Bugün / Tümü, arama kapalı', await p.getByLabel('Maç ara', { exact: true }).isVisible());
  await p.close();
}
// Bugünkü altı sonuç dünün kaydını ilk sayfanın dışına iter.
{
  const p = await page('/?digest=1&digestmore=6&mockArchive=1');
  await p.getByRole('tab', { name: /NBA/ }).click();
  await p.getByText('Dün', { exact: true }).first().click();
  await p.getByRole('tab', { name: /^Canlı/ }).click();
  const results = p.getByTestId('last-results');
  await results.getByText(/^Son 6 sonuç arasında /).waitFor({ timeout: 10000 });
  await results.getByRole('button', { name: 'Sonuç arşivini aç' }).click();
  await p.waitForURL(/archive.*sport=nba/, { timeout: 10000 });
  await p.getByText('Arşiv SK').first().waitFor({ timeout: 10000 });
  check('Dün → Canlı → NBA arşivinde eski maç bulundu', true);
  await p.close();
}
{ // 1) Hazır: başlık, AI etiketi, skor satırı, özet, Hata bildir, Tümünü gör
  const p = await page('/?digest=1');
  await card(p).waitFor({ timeout: 150000 });
  check('kart: başlık "🌙 Gece ne oldu?"', (await card(p).getByText('🌙 Gece ne oldu?').count()) === 1);
  check('kart: AI etiketi (Gemini özeti var)', (await card(p).getByText('AI', { exact: true }).count()) === 1);
  check('kart: "Dün gece · Final"', (await card(p).getByText('Dün gece · Final').count()) === 1);
  check('kart: özet metni', (await card(p).getByText('115\u2011104 kazandı', { exact: false }).count()) >= 1);
  const row = card(p).getByRole('button', { name: 'Desert Vipers, Lakeshore Comets karşısında 115-104 kazandı, ayrıntı için dokun' });
  check('satır etiketi sonuç cümlesi (özet değil)', (await row.count()) === 1);
  // Döngü 16 bulgu 5: her AI özeti kendi butonu (etiket maçı söyler)
  check('kart: satır başına ⚑ Hata bildir', (await card(p).getByRole('button', { name: 'Lakeshore Comets–Desert Vipers özeti: Hata bildir' }).count()) === 1);
  check('kart: AI hapı erişilebilir', (await card(p).getByLabel('Yapay zekâ özeti içerir').count()) === 1);
  check('kart: Tümünü gör', (await card(p).getByRole('button', { name: 'Tüm NBA maçlarını gör' }).count()) === 1);
  // T8-1: maç ≤ 2 iken sayı yok, ayrı "+N maç daha" bağlantısı yok
  check('T8-1: ≤2 maçta "Tümünü gör" sayısız, "+N maç daha" yok',
    (await card(p).getByText('Tümünü gör', { exact: true }).count()) === 1 && (await card(p).getByText(/maç daha$/).count()) === 0);
  check('360 px x1: taşma yok', (await overflow(p)).length === 0, JSON.stringify(await overflow(p)));
  check('dokunma alanı ≥ 44 (düğmeler)', (await smallHits(p)).length === 0, JSON.stringify(await smallHits(p)));
  await card(p).screenshot({ path: OUT + 'gk1-gece-kart-360.png' });
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  check('360 px x1.3: taşma yok', (await overflow(p)).length === 0, JSON.stringify(await overflow(p)));
  check('360 px x1.3: sayfa yatay taşmıyor', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 360);
  check('T9-1: x1.3 metin kutuları kesişmiyor (kısaltma × skor)', (await overlaps(p)).length === 0, JSON.stringify(await overlaps(p)));
  check('T9-2: kısaltma İngilizce büyük harf ("VIP", "VİP" değil)', (await card(p).getByText('VIP', { exact: true }).count()) >= 1 && (await card(p).getByText('VİP').count()) === 0);
  check('T9-4: skor aralığı bölünmez çizgiyle ("34‑22")', (await card(p).getByText('34\u201122', { exact: false }).count()) >= 1);
  check('T9-3: Hata bildir sol kenarı satır metniyle hizalı (±1 px)', await p.evaluate(() => {
    const c = document.querySelector('[data-testid="night-recap-card"]');
    const meta = [...c.querySelectorAll('div[dir="auto"]')].find((e) => e.textContent?.startsWith('Dün gece'));
    const rep = [...c.querySelectorAll('div[dir="auto"]')].find((e) => e.textContent?.includes('Hata bildir'));
    return !!meta && !!rep && Math.abs(meta.getBoundingClientRect().left - rep.getBoundingClientRect().left) <= 1;
  }));
  await card(p).screenshot({ path: OUT + 'gece-kart-360-x1.3.png' });
  // Tümünü gör → NBA sekmesi
  await card(p).getByRole('button', { name: 'Tüm NBA maçlarını gör' }).click();
  // RN-web sekmede aria-selected yazmıyor: NBA listesine geçildiği karttaki olmayan canlı NBA maçından anlaşılır
  await p.getByText('Northgate Titans').first().waitFor({ timeout: 10000 }).then(() => check('Tümünü gör → NBA listesi', true), () => check('Tümünü gör → NBA listesi', false));
  // Satıra dokun → maç ekranı
  await card(p).getByRole('button', { name: /ayrıntı için dokun$/ }).click();
  await p.waitForURL(/\/match\/9000009101/, { timeout: 20000 }).then(() => check('satır → maç ekranı', true), () => check('satır → maç ekranı', false, p.url()));
  await p.close();
}
{ // 1b) Tasarım tur 8 T8-1: 2'den fazla maç → tek bağlantı "Tümünü gör (+N)"; ayrı "+N maç daha" yok
  const p = await page('/?digest=1&digestmore=3');
  await card(p).waitFor({ timeout: 150000 });
  check('T8-1: 4 maç → 2 satır + "Tümünü gör (+2)"', (await card(p).getByText('Tümünü gör (+2)', { exact: true }).count()) === 1);
  check('T8-1: ayrı "+2 maç daha" bağlantısı yok', (await card(p).getByText(/maç daha$/).count()) === 0);
  check('T8-1: kartta tek "tümünü gör" düğmesi, etiket sayıyı söyler',
    (await card(p).getByRole('button', { name: /^Tüm NBA maçlarını gör/ }).count()) === 1 &&
      (await card(p).getByRole('button', { name: 'Tüm NBA maçlarını gör, 2 maç daha' }).count()) === 1);
  check('T8-1: 360 px taşma yok', (await overflow(p)).length === 0, JSON.stringify(await overflow(p)));
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  check('T8-1: x1.3 taşma yok', (await overflow(p)).length === 0, JSON.stringify(await overflow(p)));
  await card(p).screenshot({ path: OUT + 'gk-tumunu-gor-arti-360-x1.3.png' });
  await card(p).getByRole('button', { name: 'Tüm NBA maçlarını gör, 2 maç daha' }).click();
  await p.getByText('Northgate Titans').first().waitFor({ timeout: 10000 }).then(() => check('T8-1: Tümünü gör (+2) → NBA listesi', true), () => check('T8-1: Tümünü gör (+2) → NBA listesi', false));
  await p.close();
}
{ // 2) Döngü 16 bulgu 3: iskelet yok — skor önce, özet sonra (?mockSlow=recaps); NBA sekmesinde ek maç sorgusu yok
  const p = await page('/?digest=1&mockSlow=recaps');
  await card(p).waitFor({ timeout: 150000 });
  check('özet beklerken kart skorla çizili, iskelet yok',
    (await p.getByLabel('Gece sonuçları yükleniyor').count()) === 0 && (await card(p).getByText('Dün gece · Final').count()) === 1);
  check('özet henüz yok (AI hapı yok)', (await card(p).getByText('AI', { exact: true }).count()) === 0);
  await card(p).screenshot({ path: OUT + 'gk2-gece-kart-ozet-bekliyor.png' });
  await p.evaluate(() => { globalThis.__skorMockOk = true; });
  await card(p).getByText('115\u2011104 kazandı', { exact: false }).first().waitFor({ timeout: 15000 })
    .then(() => check('özet sonradan geldi', true), () => check('özet sonradan geldi', false));
  // NBA sekmesine geç: kart ekranın verisini kullanır, listNightNba çağrı sayısı artmaz
  const before = await p.evaluate(() => globalThis.__skorNightNbaCalls ?? 0);
  await p.getByRole('tab', { name: '🏀 NBA' }).click();
  await p.getByText('Northgate Titans').first().waitFor({ timeout: 15000 });
  await p.waitForTimeout(800);
  const after = await p.evaluate(() => globalThis.__skorNightNbaCalls ?? 0);
  check('NBA sekmesinde ek maç sorgusu yok (listNightNba)', after === before, `${before}→${after}`);
  check('NBA sekmesinde kart yine görünür', (await card(p).count()) === 1);
  await p.close();
}
{ // 3) Hata: satır içi metin + Yeniden dene (48 px), toparlanınca kart
  const p = await page('/?digest=1&mockFail=recaps');
  const msg = p.getByText('Gece sonuçları alınamadı.');
  await msg.waitFor({ timeout: 150000 });
  const retry = p.getByRole('button', { name: 'Gece sonuçlarını yeniden yükle' });
  const h = (await retry.boundingBox())?.height ?? 0;
  check('hata: Yeniden dene ≥ 48 px', h >= 48, String(h));
  await p.screenshot({ path: OUT + 'gk3-gece-kart-hata.png' });
  await p.evaluate(() => { globalThis.__skorMockOk = true; });
  await retry.click();
  await card(p).waitFor({ timeout: 15000 }).then(() => check('hata → Yeniden dene → kart', true), () => check('hata → Yeniden dene → kart', false));
  await p.close();
}
{ // 4) Boş: takip edilen NBA takımı yok → kart da boşluk da yok
  const p = await page('/');
  await p.getByText('İskoçya').first().waitFor({ timeout: 150000 });
  await p.waitForTimeout(800);
  check('boş: kart yok', (await card(p).count()) === 0 && (await p.getByText('🌙 Gece ne oldu?').count()) === 0);
  check('boş: iskelet / boşluk yok', (await p.getByLabel('Gece sonuçları yükleniyor').count()) === 0);
  await p.screenshot({ path: OUT + 'gk4-gece-kart-bos.png' });
  await p.close();
}
check('sayfa hatası yok', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} BAŞARISIZ` : '\nTümü geçti');
process.exit(fails ? 1 : 0);
