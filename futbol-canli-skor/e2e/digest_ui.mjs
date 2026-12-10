// F1 sabah NBA özeti (Döngü 19): Ayarlar'da "Sabah NBA Özeti" anahtarı (kapat/aç, yenileyince korunur — önizleme
// kaynağında oturum içi), bildirim hedefi `?tab=box` NBA maçında Box Score'u açar, futbol maçında Özet'te kalır.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
let fails = 0;
const check = (label, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); };

await p.goto(`${BASE}`, { timeout: 180000 });
await p.getByLabel('Bildirim ayarları').click({ timeout: 150000 });
const sw = p.getByRole('switch', { name: '🌅 Sabah NBA Özeti' });
await sw.waitFor({ timeout: 120000 });
check('ayarlar: anahtar var, varsayılan açık, etkin (ücretsiz; paidOnly yok)', (await sw.isChecked()) && !(await sw.isDisabled()));
check('ayarlar: açıklama 09:00–09:35 (T7-1, en dash)', (await p.getByText('gece maçı olduysa sabah 09:00–09:35 arası tek bildirim', { exact: false }).count()) === 1);
await sw.click();
await p.waitForTimeout(400);
check('ayarlar: kapatıldı', !(await sw.isChecked()));
// Uygulama içi gezinme sonrası (veri kaynağı aynı) tercih korunur
await p.goBack();
await p.getByLabel('Bildirim ayarları').click();
await p.getByRole('switch', { name: '🌅 Sabah NBA Özeti' }).waitFor({ timeout: 10000 });
check('ayarlar: geri dönünce kapalı kalır', !(await p.getByRole('switch', { name: '🌅 Sabah NBA Özeti' }).isChecked()));
await p.screenshot({ path: OUT + 'd1-digest-ayar.png' });
await p.getByRole('switch', { name: '🌅 Sabah NBA Özeti' }).click();
await p.waitForTimeout(300);
check('ayarlar: yeniden açıldı', await p.getByRole('switch', { name: '🌅 Sabah NBA Özeti' }).isChecked());

// Bildirim hedefi: NBA maçı ?tab=box → Box Score
await p.goto(`${BASE}/match/9000009101?tab=box`, { timeout: 180000 });
await p.getByText('TOPLAM').first().waitFor({ timeout: 60000 }).catch(() => {});
check('NBA ?tab=box → Box Score açık', (await p.getByText('TOPLAM').count()) > 0);
await p.screenshot({ path: OUT + 'd2-digest-box.png' });
// Futbol maçı ?tab=box yok sayılır (Özet)
await p.goto(`${BASE}/match/9001?tab=box`, { timeout: 180000 });
await p.getByText('Özet').first().waitFor({ timeout: 60000 });
await p.waitForTimeout(800);
check('futbol ?tab=box → Box Score yok', (await p.getByText('TOPLAM').count()) === 0 && (await p.getByText('Box Score').count()) === 0);

check('sayfa hatası yok', errs.length === 0);
if (errs.length) console.log(errs.join('\n'));
await b.close();
console.log(fails ? `\n${fails} BAŞARISIZ` : '\nTümü geçti');
process.exit(fails ? 1 : 0);
