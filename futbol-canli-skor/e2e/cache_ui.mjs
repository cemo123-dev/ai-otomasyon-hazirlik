// N3 Son listeyi önbellekten göster (Döngü 28). Aynı tarayıcı bağlamında (localStorage = AsyncStorage web) önce başarılı
// yükleme önbelleği yazar; sonra ?mockSlow=list (ağ yanıtı __skorMockOk'a kadar bekler) açılışında liste önbellekten
// "önbellek · HH:MM" etiketiyle gelir, iskelet görünmez; ağ yanıtı gelince etiket kalkar. ?mockFail=list → önbellekli
// liste + "Liste yenilenemedi" (tam ekran hata yok). Önbellek gösterilirken N1 tazelik şeridi çıkmaz.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const errs = [];
const fails = [];
const check = (label, ok) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) fails.push(label); };
const LABEL = /^önbellek · \d{2}[:.]\d{2}$/;

const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));

// 1) Önbellek yokken ilk açılış: ağdan liste, etiket yok
await p.goto(`${BASE}/`, { timeout: 180000 });
await p.getByText('İskoçya').first().waitFor({ timeout: 150000 });
await p.waitForTimeout(1000);
check('ağdan yükleme: etiket yok', (await p.getByTestId('cache-label').count()) === 0);
check('önbellek yazıldı', await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('skor:listCache:v2:preview:football'))));

// 2) Yavaş ağ: önbellekten liste + etiket, iskelet yok, N1 şeridi yok
await p.goto(`${BASE}/?mockSlow=list&mockStale=1`, { timeout: 180000 });
const label = p.getByTestId('cache-label');
await label.waitFor({ timeout: 150000 }).catch(() => {});
const shown = (await label.count()) > 0;
check('yavaş ağ: "önbellek · HH:MM" etiketi', shown && LABEL.test((await label.innerText()).trim()));
check('yavaş ağ: önbellekteki liste görünür', (await p.getByText('İskoçya').count()) > 0);
check('yavaş ağ: tazelik şeridi yok (tek uyarı)', (await p.getByText('Skorlar gecikmiş olabilir', { exact: false }).count()) === 0);
await p.screenshot({ path: OUT + 'c1-onbellek.png' });
// Döngü 29 (test-raporu Döngü 21 bulgu 4): önbellekteki canlı satır canlı rozeti/sayısı göstermez
check('yavaş ağ: Canlı çipinde sayı yok', (await p.getByText(/Canlı · \d/).count()) === 0);
check('yavaş ağ: canlı satırlar "önbellek" durumunda', (await p.getByText('önbellek', { exact: true }).count()) >= 1);
check("yavaş ağ: canlı dakika rozeti yok (ör. 41')", (await p.getByText(/^\d{1,3}'$/).count()) === 0);
// Döngü 30 (test-raporu Döngü 22 bulgu 4): önbellekte Canlı filtresi "maç yok" demez
await p.getByText('Canlı', { exact: true }).first().click();
check('yavaş ağ: Canlı filtresi "Güncel durum yükleniyor"', (await p.getByText('Güncel durum yükleniyor', { exact: true }).count()) === 1
  && (await p.getByText('Şu an canlı maç yok', { exact: false }).count()) === 0);
await p.screenshot({ path: OUT + 'c3-onbellek-canli.png' });
await p.getByText('Tümü', { exact: true }).first().click();

// 3) Ağ yanıtı gelince etiket kalkar
await p.evaluate(() => { globalThis.__skorMockOk = true; });
await label.waitFor({ state: 'detached', timeout: 15000 }).then(() => check('ağ yanıtı: etiket kalktı', true), () => check('ağ yanıtı: etiket kalktı', false));
check('ağ yanıtı: Canlı sayısı ve satır durumları geri geldi', (await p.getByText(/Canlı · \d/).count()) === 1 && (await p.getByText('önbellek', { exact: true }).count()) === 0);

// 4) Ağ hatası: önbellekli liste + "Liste yenilenemedi", tam ekran hata yok
await p.goto(`${BASE}/?mockFail=list`, { timeout: 180000 });
await p.getByText('Liste yenilenemedi', { exact: false }).first().waitFor({ timeout: 150000 }).catch(() => {});
check('ağ hatası: "Liste yenilenemedi" şeridi', (await p.getByText('Liste yenilenemedi', { exact: false }).count()) > 0);
check('ağ hatası: tam ekran hata yok', (await p.getByText('Maçlar yüklenemedi', { exact: false }).count()) === 0);
check('ağ hatası: önbellekli liste + etiket', (await p.getByText('İskoçya').count()) > 0 && (await p.getByTestId('cache-label').count()) === 1);
await p.screenshot({ path: OUT + 'c2-onbellek-hata.png' });
await ctx.close();

// 5) Önbellek olmayan yeni bağlamda yavaş ağ: iskelet (mevcut davranış), etiket yok
{
  const q = await b.newPage({ viewport: { width: 390, height: 844 } });
  q.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
  await q.goto(`${BASE}/?mockSlow=list`, { timeout: 180000 });
  await q.waitForTimeout(4000);
  check('önbelleksiz yavaş açılış: etiket yok, liste yok', (await q.getByTestId('cache-label').count()) === 0 && (await q.getByText('İskoçya').count()) === 0);
  await q.close();
}

await b.close();
console.log('hatalar:', errs.length ? errs : 'yok');
if (fails.length || errs.length) process.exit(1);
