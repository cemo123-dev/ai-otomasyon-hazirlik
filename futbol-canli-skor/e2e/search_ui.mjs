// N4 Liste araması (Döngü 37): 🔍 çipi → arama kutusu; takım / lig / ülke adı, Türkçe karakter duyarsız (ı/i, ş/s,
// ğ/g, ç/c, ö/o, ü/u; büyük İ/I), çok sözcük (hepsi geçmeli), boş durum metni + "Aramayı temizle", kapatınca tam
// liste; NBA'de de çalışır; 360 px + x1.3: filtre satırı ve arama kutusu sığar, dokunma alanları ≥ 44.
// Döngü 38 (tasarım tur 17): T17-1 🔍 başlıkta (⚙️ yanında) — 320/360 px, x1/x1.3'te başlık ve filtre satırı TEK satır;
// T17-2 web kutusunda tek çerçeve (outline yok); T17-3 arama açıkken gün şeridi + filtre çipleri gizli, kapsam notu var.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`); };
const page = async (path, width = 390, height = 1400) => {
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  await p.getByText('Anadolu Gücü').first().waitFor({ timeout: 150000 });
  return p;
};
const vis = async (p, t) => (await p.getByText(t, { exact: true }).count()) > 0;
const type = async (p, q) => {
  await p.getByTestId('search-input').fill(q);
  await p.waitForTimeout(250);
};

{
  const p = await page('/');
  const tg = p.getByTestId('search-toggle');
  check('🔍 düğmesi: "Maç ara", kapalı', (await tg.getAttribute('aria-label')) === 'Maç ara' && (await tg.getAttribute('aria-expanded')) === 'false');
  check('kutu başta yok', (await p.getByTestId('search-input').count()) === 0);
  await tg.click();
  await p.getByTestId('search-input').waitFor({ timeout: 5000 });
  check('açılınca kutu odakta, etiket "Takım ya da lig ara"', await p.getByTestId('search-input').evaluate((el) => document.activeElement === el && el.getAttribute('aria-label') === 'Takım ya da lig ara' && el.placeholder === 'Takım ya da lig ara'));
  check('düğme "Aramayı kapat", açık', (await tg.getAttribute('aria-label')) === 'Aramayı kapat' && (await tg.getAttribute('aria-expanded')) === 'true');
  // T18-2 (Döngü 39): açıkken ✕ koyu dairede okunur (kontrast ≥ 4.5:1)
  const ratio = await p.evaluate(() => {
    const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const fg = lum(rgb(getComputedStyle(document.querySelector('[data-testid="search-toggle-icon"]')).color));
    const bg = lum(rgb(getComputedStyle(document.querySelector('[data-testid="search-toggle"]')).backgroundColor));
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  check(`T18-2: ✕ kontrastı ${ratio.toFixed(1)}:1 (≥ 4.5)`, ratio >= 4.5);
  check('T17-1: 🔍 başlık satırında (filtre satırında değil)', await tg.evaluate((el) => !!el.closest('[data-testid="header-top"]')));
  check('T17-3: arama açıkken filtre çipleri ve gün şeridi gizli', (await p.getByTestId('filter-row').count()) === 0 && (await p.getByRole('tab', { name: /^Bugün/ }).count()) === 0);
  const scope = (await p.getByTestId('search-scope').textContent()) ?? '';
  check(`T17-3: kapsam notu "${scope}"`, scope === 'Bugün · Tümü listesinde aranıyor');
  const outline = await p.getByTestId('search-input').evaluate((el) => getComputedStyle(el).outlineStyle);
  check(`T17-2: kutuda odak çerçevesi (outline) yok → "${outline}"`, outline === 'none');

  await type(p, 'bogazici');
  check('"bogazici" → Boğaziçi SK var, Anadolu Gücü yok', (await vis(p, 'Boğaziçi SK')) && !(await vis(p, 'Anadolu Gücü')));
  await type(p, 'ISKOCYA');
  check('"ISKOCYA" → İskoçya maçı (Türkiye – İskoçya)', (await vis(p, 'İskoçya')) && (await vis(p, 'Türkiye')) && !(await vis(p, 'Boğaziçi SK')));
  await type(p, 'süper LİG');
  check('"süper LİG" (lig adı) → Süper Lig maçları, milli maç yok', (await vis(p, 'Anadolu Gücü')) && (await vis(p, 'Boğaziçi SK')) && !(await vis(p, 'İskoçya')));
  await type(p, 'ege yildizi');
  check('"ege yildizi" (iki sözcük, ı → i) → Ege Yıldızı', (await vis(p, 'Ege Yıldızı')) && !(await vis(p, 'Anadolu Gücü')));
  await type(p, 'milli takimlar');
  check('"milli takimlar" (ülke alanı) → milli maçlar', (await vis(p, 'İskoçya')) && !(await vis(p, 'Ege Yıldızı')));
  await type(p, 'ege anadolu');
  check('"ege anadolu" → iki sözcük aynı maçta değil → sonuç yok', !(await vis(p, 'Ege Yıldızı')) && !(await vis(p, 'Anadolu Gücü')));
  const empty = (await p.getByText(/için maç bulunamadı$/).first().textContent().catch(() => '')) ?? '';
  check(`boş durum başlığı "${empty}"`, empty === '“ege anadolu” için maç bulunamadı');
  check('boş durum açıklaması', await vis(p, 'Yüklü günlerde eşleşme yok. Takım ya da lig adını kontrol et.'));
  await p.screenshot({ path: OUT + 'search1-bos.png' });
  await p.getByRole('button', { name: 'Aramayı temizle' }).first().click();
  await p.waitForTimeout(250);
  check('"Aramayı temizle" → kutu boş, tam liste', (await p.getByTestId('search-input').inputValue()) === '' && (await vis(p, 'Anadolu Gücü')) && (await vis(p, 'İskoçya')));
  await type(p, 'kara');
  check('✕ düğmesi yalnız metin varken', (await p.getByTestId('search-clear').count()) === 1);
  await p.getByTestId('search-clear').click();
  await p.waitForTimeout(200);
  check('✕ → kutu boş, ✕ kalkar', (await p.getByTestId('search-input').inputValue()) === '' && (await p.getByTestId('search-clear').count()) === 0);
  await type(p, 'karadeniz');
  await tg.click();
  await p.waitForTimeout(300);
  check('🔍 kapatınca kutu kalkar, sorgu silinir, tam liste', (await p.getByTestId('search-input').count()) === 0 && (await vis(p, 'Anadolu Gücü')) && (await vis(p, 'Ege Yıldızı')));
  check('kapatınca filtre satırı geri gelir, kapsam notu kalkar', (await p.getByTestId('filter-row').count()) === 1 && (await p.getByTestId('search-scope').count()) === 0);
  await tg.click();
  check('yeniden açınca kutu boş', (await p.getByTestId('search-input').inputValue()) === '');
  // NBA'de de çalışır
  await p.getByRole('tab', { name: '🏀 NBA' }).click();
  await p.waitForTimeout(800);
  await type(p, 'monarchs');
  await p.waitForTimeout(300);
  const nba = await p.locator('text=/Monarchs/').count();
  check(`NBA: "monarchs" → ${nba} eşleşme, ilgisiz takım yok`, nba > 0 && !(await vis(p, 'Desert Vipers')));
  await p.close();
}

{
  const p = await page('/');
  await p.getByText('Biten', { exact: true }).first().click();
  await p.getByTestId('search-toggle').click();
  await type(p, 'anadolu gucu');
  await p.getByTestId('search-day-0').click({ timeout: 5000 });
  check('Filtreyi genişletince sorgu korunur', await p.getByTestId('search-input').inputValue() === 'anadolu gucu');
  check('Canlı maç Tümü listesinde görünür', await vis(p, 'Anadolu Gücü'));
  await p.getByTestId('search-toggle').click();
  await p.getByRole('tab', { name: /^Yarın/ }).click();
  await p.getByTestId('search-toggle').click();
  await type(p, 'anadolu gucu');
  await p.getByTestId('search-day-0').click({ timeout: 5000 });
  check('Yarın listesinden bugünkü eşleşmeye geçilir', await vis(p, 'Anadolu Gücü'));
  await p.close();
}

// T17-1: 320 / 360 px, x1 / x1.3 — başlık satırı (marka + 🔍 + ⚙️ + Pro) ve filtre satırı tek satır, taşma yok
for (const [w, scale] of [[320, 1], [320, 1.3], [360, 1], [360, 1.3]]) {
  const p = await page('/', w, 800);
  if (scale !== 1) await scaleFonts(p, scale);
  await p.waitForTimeout(300);
  const r = await p.evaluate(() => {
    const one = (el) => {
      const kids = [...el.children].map((c) => c.getBoundingClientRect()).filter((x) => x.width > 0);
      // tek satır: tüm öğeler dikeyde örtüşür (ortalanmış farklı yükseklikler olabilir)
      const bottom = Math.min(...kids.map((x) => x.bottom));
      return { single: kids.every((x) => x.top < bottom), over: kids.some((x) => x.right > window.innerWidth + 1 || x.left < -1) };
    };
    const head = one(document.querySelector('[data-testid="header-top"]'));
    const filt = one(document.querySelector('[data-testid="filter-row"]'));
    const t = document.querySelector('[data-testid="search-toggle"]').getBoundingClientRect();
    const brand = document.querySelector('[data-testid="brand"]');
    return { head, filt, tw: t.width, th: t.height, brandClip: brand.scrollWidth > brand.clientWidth + 1 };
  });
  check(`${w}px x${scale}: başlık tek satır, taşma yok`, r.head.single && !r.head.over);
  check(`${w}px x${scale}: marka "Skor+" kırpılmıyor`, !r.brandClip);
  check(`${w}px x${scale}: filtre satırı tek satır, taşma yok`, r.filt.single && !r.filt.over);
  check(`${w}px x${scale}: 🔍 ≥ 44×44 (${Math.round(r.tw)}×${Math.round(r.th)})`, r.tw >= 44 && r.th >= 44);
  await p.screenshot({ path: OUT + `search0-${w}-x${scale}.png` });
  await p.close();
}

{ // 360 px + x1.3: başlık (🔍 + kutu) sığar
  const p = await page('/', 360, 800);
  await p.getByTestId('search-toggle').click();
  await p.getByTestId('search-input').waitFor({ timeout: 5000 });
  await p.getByTestId('search-input').fill('Ege Yıldızı');
  await scaleFonts(p, 1.3, { inputs: true });
  await p.waitForTimeout(300);
  const r = await p.evaluate(() => {
    const q = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    const t = q('search-toggle');
    const i = q('search-input');
    const c = q('search-clear');
    // gün şeridi yatay kaydırılır (tasarım gereği taşar) → yalnız spor sekmeleri ve filtre çipleri
    const tabs = [...document.querySelectorAll('[role="tab"]')].filter((e) => !/\d{1,2} [A-ZÇĞİÖŞÜ][a-zçğıöşü]{2}$/.test(e.textContent)).map((e) => e.getBoundingClientRect());
    const over = [t, i, c, ...tabs].some((x) => x.right > window.innerWidth + 1 || x.left < -1);
    const input = document.querySelector('[data-testid="search-input"]');
    return { tw: t.width, th: t.height, ih: i.height, cw: c.width, ch: c.height, over, inputClip: input.scrollHeight > input.clientHeight + 2 };
  });
  check(`x1.3: hiçbir başlık öğesi ekran dışına taşmıyor`, !r.over);
  check(`🔍 ≥ 44×40 (${Math.round(r.tw)}×${Math.round(r.th)})`, r.tw >= 44 && r.th >= 40);
  check(`kutu ≥ 44 yükseklik, metin kırpılmıyor (${Math.round(r.ih)})`, r.ih >= 44 && !r.inputClip);
  check(`✕ ≥ 44×44 (${Math.round(r.cw)}×${Math.round(r.ch)})`, r.cw >= 44 && r.ch >= 44);
  const ege = await p.getByText('Ege Yıldızı', { exact: true }).first().boundingBox();
  check('x1.3: sonuç ekranda görünür', !!ege && ege.y + ege.height <= 800);
  // T17-3: klavye açıkken (~%45 ekran) sonuç alanı: kutunun altından ekranın %55'ine kadar
  const box = await p.getByTestId('search-input').boundingBox();
  const room = 800 * 0.55 - (box.y + box.height);
  check(`T17-3: klavye payıyla sonuç alanı ≥ 180 px (${Math.round(room)})`, room >= 180);
  await p.screenshot({ path: OUT + 'search2-360-x1.3.png' });
  await p.close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
