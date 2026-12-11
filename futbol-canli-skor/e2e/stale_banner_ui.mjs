// N1 Veri tazelik bandı (Döngü 27; docs/inovasyon-onerileri.md §0.11.7).
// ?mockStale=1: canlı maçların son kontrolü 50 dk önce → "Skorlar gecikmiş olabilir" şeridi; __skorMockOk = true + öne gelme → tazelenir, şerit kalkar.
// ?mockStale=empty: Dün–Yarın listesi boş, son veri yazımı 17 gün önce, sonraki maç NS (askı taklidi) → şerit boş listede de çıkar.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const TITLE = 'Skorlar gecikmiş olabilir';
const b = await chromium.launch();
const errs = [];
const fails = [];
const check = (label, ok) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) fails.push(label); };
const foreground = (p, ok) => p.evaluate((v) => {
  globalThis.__skorMockOk = v;
  const set = (s) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => s === 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); };
  set('hidden'); set('visible');
}, ok);
async function page(path, { width = 390, height = 844, clock = false } = {}) {
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  if (clock) await p.clock.install();
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  return p;
}
const banner = (p) => p.getByText(TITLE, { exact: false });

{ // 1) Normal mock (son kontrol 7 dk önce): şerit görünmez (yanlış alarm yok)
  const p = await page('/');
  await p.getByText('İskoçya').first().waitFor({ timeout: 150000 });
  await p.waitForTimeout(1500);
  check('normal mock: şerit yok', (await banner(p).count()) === 0);
  await p.getByText('🏀 NBA', { exact: true }).first().click();
  await p.getByText('Northgate Titans').first().waitFor({ timeout: 10000 });
  await p.waitForTimeout(2000);
  check('normal mock NBA: şerit yok', (await banner(p).count()) === 0);
  await p.close();
}

{ // 2) ?mockStale=1: şerit + metin + alert rolü; kapat → 2 dk sonra geri gelmez; tazelenince kalkar
  const p = await page('/?mockStale=1', { clock: true });
  await banner(p).first().waitFor({ timeout: 150000 });
  const strip = p.getByTestId('freshness-banner');
  const text = await strip.innerText();
  check('şerit gövdesi "Veri kaynağı en son HH:MM güncellendi."', /Veri kaynağı en son \d{2}[:.]\d{2} güncellendi\. Düzelince liste kendiliğinden yenilenir\./.test(text));
  check('neden/iddia yok', !/askı|kota|API|anlık|garanti/i.test(text));
  check('ekran okuyucu: alert', (await strip.getAttribute('role')) === 'alert');
  // Tasarım tur 12 T12-2: tazelik şeridi nötr (🕒, gri şerit, beyaz başlık); turuncu ⚠ yalnız gerçek hatada
  check('T12-2: simge 🕒, ⚠ yok', text.includes('🕒 Skorlar gecikmiş olabilir') && !text.includes('⚠'));
  const look = await strip.evaluate((el) => {
    const t = [...el.querySelectorAll('div[dir="auto"]')].find((x) => x.textContent.includes('Skorlar gecikmiş'));
    return { bar: getComputedStyle(el).borderLeftColor, title: t ? getComputedStyle(t).color : null };
  });
  check(`T12-2: şerit nötr (borderStrong) ${look.bar}`, look.bar === 'rgb(58, 70, 86)');
  check(`T12-2: başlık turuncu değil ${look.title}`, look.title !== null && look.title !== 'rgb(255, 162, 58)');
  check('liste görünür', (await p.getByText('İskoçya').count()) > 0);
  await p.screenshot({ path: OUT + 'fr1-stale.png' });
  // Yenileme hatası ile birlikte: tek şerit kuralı (aşağıda ayrı sayfa)
  await p.getByRole('button', { name: 'Bandı kapat' }).first().click();
  check('kapatınca şerit kalktı', (await banner(p).count()) === 0);
  await p.clock.fastForward('02:30');
  await p.waitForTimeout(500);
  check('kapatıldı, 2,5 dk sonra geri gelmedi (lastSyncMs ilerlemedi)', (await banner(p).count()) === 0);
  await p.close();
}

{ // 3) Tazelenince kalkar (kapatmadan)
  const p = await page('/?mockStale=1');
  await banner(p).first().waitFor({ timeout: 150000 });
  await foreground(p, true);
  await banner(p).first().waitFor({ state: 'detached', timeout: 10000 }).then(() => check('veri tazelenince şerit kalktı', true), () => check('veri tazelenince şerit kalktı', false));
  await p.close();
}

{ // 4) Yenileme hatası varken yalnız "Liste yenilenemedi" (tek şerit kuralı; index.tsx'te else-if).
  // mockFail ve mockStale aynı __skorMockOk bayrağına bağlı: taze yükle, sonra ağ kopar + öne gelme.
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`fail+stale: PAGEERROR ${e.message}`));
  await p.addInitScript(() => { globalThis.__skorMockOk = true; });
  await p.goto(`${BASE}/?mockStale=1&mockFail=list`, { timeout: 180000 });
  await p.getByText('İskoçya').first().waitFor({ timeout: 150000 });
  await foreground(p, false);
  await p.getByText('Liste yenilenemedi', { exact: false }).first().waitFor({ timeout: 10000 });
  await p.waitForTimeout(1000);
  check('yenileme hatasıyla birlikte yalnız "Liste yenilenemedi"', (await banner(p).count()) === 0);
  check('T12-2: gerçek hata turuncu ⚠ kalır', (await p.getByText('⚠ Liste yenilenemedi', { exact: false }).count()) > 0);
  await p.close();
}

{ // 5) Maç ekranı: canlı maç "Son güncelleme HH:MM (gecikmiş)" uyarı renginde
  const p = await page('/match/9002?mockStale=1');
  const line = p.getByText(/Son güncelleme \d{2}[:.]\d{2} \(gecikmiş\)/).first();
  await line.waitFor({ timeout: 150000 }).catch(() => {});
  const ok = (await line.count()) > 0;
  check('maç ekranı: "(gecikmiş)" eki', ok);
  if (ok) check('maç ekranı: uyarı rengi (#FFA23A)', (await line.evaluate((el) => getComputedStyle(el).color)) === 'rgb(255, 162, 58)');
  await p.screenshot({ path: OUT + 'fr2-mac-gecikmis.png' });
  await p.close();
  const q = await page('/match/9002');
  await q.getByText(/Son güncelleme \d{2}[:.]\d{2}/).first().waitFor({ timeout: 150000 });
  check('maç ekranı taze: "(gecikmiş)" yok', (await q.getByText('(gecikmiş)', { exact: false }).count()) === 0);
  await q.close();
}

{ // 6) ?mockStale=empty: liste boş (askı taklidi) → şerit boş listede de çıkar; tarih "24 Kas 03:39" (T12-1)
  const p = await page('/?mockStale=empty');
  await banner(p).first().waitFor({ timeout: 150000 }).catch(() => {});
  const shown = (await banner(p).count()) > 0;
  check('boş liste yedeği: şerit görünür', shown);
  if (shown) check('T12-1 başka gün: "en son 24 Kas 03:39" (Türkçe kısa ay)', /en son \d{1,2} (Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas|Ara) \d{2}[:.]\d{2} güncellendi/.test(await p.getByTestId('freshness-banner').innerText()));
  await p.screenshot({ path: OUT + 'fr3-bos-liste.png' });
  await p.close();
}

{ // 6b) Döngü 30: nabız yok (eski sunucu / 0029 uygulanmadı) → Döngü 29 kuralı (son yazımdan sonra NS satır) yine şerit
  const p = await page('/?mockStale=empty&heartbeat=none');
  await banner(p).first().waitFor({ timeout: 150000 }).catch(() => {});
  check('nabız yok: eski kural boş listede şerit', (await banner(p).count()) > 0);
  await p.close();
}

{ // 7) Büyük yazı (x1.3, 360 px): şerit taşmaz
  const p = await page('/?mockStale=1', { width: 360, height: 780 });
  await banner(p).first().waitFor({ timeout: 150000 });
  await scaleFonts(p, Number(process.env.FONT_SCALE ?? 1.3), { inputs: false });
  await p.waitForTimeout(500);
  const box = await p.getByTestId('freshness-banner').boundingBox();
  const over = await p.getByTestId('freshness-banner').evaluate((el) => [...el.querySelectorAll('div[dir="auto"]')].some((t) => t.scrollWidth > t.clientWidth + 1));
  check('büyük yazı: şerit ekran içinde, metin taşmıyor', !!box && box.x >= 0 && box.x + box.width <= 360 && !over);
  await p.screenshot({ path: OUT + 'fr1-stale-buyukyazi.png' });
  await p.close();
}

await b.close();
console.log('hatalar:', errs.length ? errs : 'yok');
if (fails.length || errs.length) process.exit(1);
