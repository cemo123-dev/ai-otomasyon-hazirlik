// Döngü 13 (GELISTIRMELER 3.41): F10 Puan durumu — futbol maç ekranı Özet sekmesi, 360 px + büyük yazı (x1.3).
// Kontroller: ücretli planda tablo (#, takım, O, AV, P kaydırmadan görünür), iki takım vurgulu, kısa görünüm + "Tüm tablo",
// yatay taşma yok; ?paid=0 → kart hiç yok (Döngü 18, T5-1: istek yok, "ücretli veri" metni yok); tablosuz lig → "Puan durumu yok";
// NBA maçında bölüm yok. Önizleme verisi: src/lib/data/standingsMockData.ts (Süper Lig 18 takım).
import { chromium } from 'playwright-core';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const SCALE = Number(process.env.FONT_SCALE ?? 1.3);
const W = 360;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: W, height: 780 }, deviceScaleFactor: 2 });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
const fails = [];
const check = (label, ok, info = '') => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${info ? ` — ${info}` : ''}`);
  if (!ok) fails.push(label);
};

const scale = () =>
  scaleFonts(p, SCALE, { inputs: true });
const pageWidth = () => p.evaluate(() => document.documentElement.scrollWidth);
// Ekranın sağından taşan görünür metin (yatay kaydırmalı tablonun içi hariç)
const overflow = () =>
  p.evaluate((w) => {
    const out = [];
    for (const el of document.querySelectorAll('div[dir="auto"], span')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !el.textContent?.trim() || el.children.length > 1) continue;
      if (el.closest('[aria-label="Puan durumu tablosu"]')) continue;
      if (r.right > w + 1) out.push(`${el.textContent.trim().slice(0, 30)} → ${Math.round(r.right)}`);
    }
    return [...new Set(out)].slice(0, 10);
  }, W);
// Başlık hücresi kaydırmadan ekranda mı (sağ kenar ≤ 360)
const headerVisible = async (t) => {
  const box = await p.locator('[aria-label="Puan durumu tablosu"]').getByText(t, { exact: true }).first().boundingBox();
  return !!box && box.x >= 0 && box.x + box.width <= W;
};

// 1) Ücretli plan (varsayılan önizleme ve ?paid=1): Boğaziçi SK – Ege Yıldızı (Süper Lig)
await p.goto(`${BASE}/match/9001?paid=1`, { timeout: 180000 });
await p.getByText('Puan durumu', { exact: true }).waitFor({ timeout: 150000 });
await p.getByText('TAKIM', { exact: true }).waitFor({ timeout: 10000 });
await p.getByText('TAKIM', { exact: true }).scrollIntoViewIfNeeded();
check('360: #, takım, O, AV, P kaydırmadan görünür',
  (await Promise.all(['O', 'AV', 'P'].map(headerVisible))).every(Boolean));
const hl = await p.getByLabel(/\(bu maç\)/).all();
const hlLabels = await Promise.all(hl.map((x) => x.getAttribute('aria-label')));
check('iki takım vurgulu (Ege Yıldızı 1., Boğaziçi SK 6.)',
  hl.length === 2 && hlLabels.some((l) => l.startsWith('1. Ege Yıldızı')) && hlLabels.some((l) => l.startsWith('6. Boğaziçi SK')), JSON.stringify(hlLabels));
check('kısa görünüm: "… 10 takım daha" (T5-3) ve son sıradaki takım gizli',
  (await p.getByText('… 10 takım daha').count()) === 1 && (await p.getByLabel('10 takım daha, gizli').count()) === 1 && (await p.getByText('Kıyı Spor', { exact: true }).count()) === 0);
check('Döngü 14: başlıkta "Sezon 2026/27", güncel sezon notu yok (maç bu sezonda)',
  (await p.getByText('Sezon 2026/27', { exact: true }).count()) === 1 && (await p.getByText('Güncel sezon tablosu').count()) === 0);
check('Döngü 14: "Tüm tablo" aria-expanded=false',
  (await p.getByRole('button', { name: 'Tüm tablo (18 takım)' }).getAttribute('aria-expanded')) === 'false');
check('360 sayfa taşması yok', (await pageWidth()) <= W, `scrollWidth=${await pageWidth()}`);
const o1 = await overflow();
check('360 metin taşması yok', !o1.length, JSON.stringify(o1));
await p.screenshot({ path: 'e2e/shots/s1-puan-kisa-360.png' });

await p.getByRole('button', { name: 'Tüm tablo (18 takım)' }).click();
await p.getByText('Kıyı Spor', { exact: true }).waitFor({ timeout: 5000 });
check('Tüm tablo: 18 satır, "…" yok', (await p.getByText(/^… \d+ takım daha$/).count()) === 0);
await p.getByText('Kıyı Spor', { exact: true }).scrollIntoViewIfNeeded();
await p.screenshot({ path: 'e2e/shots/s2-puan-tam-360.png' });
check('Döngü 14: "Kısa görünüm" aria-expanded=true',
  (await p.getByRole('button', { name: 'Kısa görünüm' }).getAttribute('aria-expanded')) === 'true');
await p.getByRole('button', { name: 'Kısa görünüm' }).click();
await p.getByText('… 10 takım daha').waitFor({ timeout: 5000 });
check('Kısa görünüme dönüş', true);

// Yatay kaydırma: FORM sütunu sağda, kaydırmayla görünür
const scroller = p.locator('[aria-label="Puan durumu tablosu"]');
const sw = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
check('ayrıntı sütunları yatay kaydırmalı (G, B, M, AG, YG, FORM)', sw > 0, `kaydırma payı ${sw}px`);

// 2) Büyük yazı x1.3
await scale();
await p.waitForTimeout(300);
check(`x${SCALE}: sayfa taşması yok`, (await pageWidth()) <= W, `scrollWidth=${await pageWidth()}`);
check(`x${SCALE}: O, AV, P hâlâ kaydırmadan görünür`, (await Promise.all(['O', 'AV', 'P'].map(headerVisible))).every(Boolean));
const o2 = await overflow();
check(`x${SCALE}: metin taşması yok`, !o2.length, JSON.stringify(o2));
// Takım adı satırı sabit sütundan taşmaz (uzun adlar "…" ile kesilir)
const nameOverflow = await p.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('[aria-label*=" maç, averaj "] div[dir="auto"]')) {
    const row = el.closest('[aria-label*=" maç, averaj "]').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.right > row.right + 1) out.push(el.textContent);
  }
  return out;
});
check(`x${SCALE}: takım adları sütuna sığıyor`, !nameOverflow.length, JSON.stringify(nameOverflow));
await p.getByText('TAKIM', { exact: true }).scrollIntoViewIfNeeded();
await p.screenshot({ path: 'e2e/shots/s3-puan-buyukyazi-360.png' });

// 3) Ücretsiz veri planı (T5-1): kart hiç çizilmez, ödeme iması yok
await p.goto(`${BASE}/match/9001?paid=0`, { timeout: 60000 });
await p.getByRole('tab', { name: 'Özet' }).waitFor({ timeout: 30000 });
await p.waitForTimeout(1500);
check('?paid=0: puan durumu kartı yok', (await p.getByText(/^Puan durumu/).count()) === 0 && (await p.getByText('TAKIM', { exact: true }).count()) === 0);
check('?paid=0: "ücretli veri" metni yok', !(await p.evaluate(() => /ücretli veri/i.test(document.body.innerText))));
await p.screenshot({ path: 'e2e/shots/s4-puan-ucretsiz-360.png' });

// 3b) Döngü 22 [K-API] bayrakları: ücretli mod açık ama app_config.football_features.standings=false → kart yok;
//     smart_alarm kapalı + halftime_auto açık → takip bandı yalnız devre arası raporunu vaat eder
await p.goto(`${BASE}/match/9001?paid=1&featoff=standings,smart_alarm`, { timeout: 60000 });
await p.getByRole('tab', { name: 'Özet' }).waitFor({ timeout: 30000 });
await p.waitForTimeout(1500);
check('featoff=standings: puan durumu kartı yok', (await p.getByText(/^Puan durumu/).count()) === 0);
// takip bandı başlamamış maçta çizilir (9005)
await p.goto(`${BASE}/match/9005?paid=1&featoff=standings,smart_alarm`, { timeout: 60000 });
await p.getByText('🔔 Maçı takip et · devre arası raporu al', { exact: true }).waitFor({ timeout: 30000 });
check('featoff=smart_alarm: takip bandı alarm vaat etmez, devre arası raporunu vaat eder', (await p.getByText(/akıllı alarm/).count()) === 0);
await p.goto(`${BASE}/match/9005?paid=1`, { timeout: 60000 });
await p.getByText('🔔 Maçı takip et · akıllı alarm ve devre arası raporu al', { exact: true }).waitFor({ timeout: 30000 });
check('bayraklar açık: takip bandı iki özelliği vaat eder', true);
await p.goto(`${BASE}/match/9001?paid=1&featoff=live_detail`, { timeout: 60000 });
await p.getByText(/^Puan durumu/).first().waitFor({ timeout: 30000 });
check('ilgisiz bayrak kapalıyken puan durumu görünür', true);

// 4) Tablosu olmayan lig (önizlemede Premier League örneği): "Puan durumu yok"
await p.goto(`${BASE}/match/9002`, { timeout: 60000 });
await p.getByText('Puan durumu yok', { exact: true }).waitFor({ timeout: 30000 });
check('tablosuz lig: "Puan durumu yok"', true);

// 5) NBA maçında bölüm yok
await p.goto(`${BASE}/match/9000009101`, { timeout: 60000 });
await p.getByRole('tab', { name: 'Özet' }).waitFor({ timeout: 30000 });
await p.waitForTimeout(1200);
check('NBA: puan durumu bölümü yok', (await p.getByText(/^Puan durumu/).count()) === 0);

await b.close();
console.log('hatalar:', errs.length ? errs.join(' | ') : 'yok');
if (fails.length || errs.length) {
  console.log('BAŞARISIZ:', fails.join(', '));
  process.exit(1);
}
console.log('standings_ui: tümü geçti');
