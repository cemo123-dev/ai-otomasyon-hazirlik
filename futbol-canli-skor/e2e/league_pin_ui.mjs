// N6 Lig sabitle / gizle (Döngü 40; inovasyon Sürüm 7). Cihazda (localStorage = AsyncStorage web, 'skor.leaguePrefs.v1').
// Lig başlığında ⋯ (44×44) ya da uzun basış → menü: "Üste sabitle" / "Bu ligi gizle" / "Vazgeç". Sabit / gizli yoksa
// sıra birebir aynı. Sabit lig en üstte (📌), yeniden yüklemede kalır. Gizli lig düşer; "Geri al" şeridi + altta
// "N lig gizli" → Ayarlar'da "Gizlenen ligler" listesi ve geri alma. Gizli ligde takip edilen maç yine görünür
// ("gizli lig" etiketi). Arama gizli ligleri de bulur (etiketli). 360 px + x1.3: taşma yok, dokunma alanları ≥ 44.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const KEY = 'skor.leaguePrefs.v1';
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`); };
const SL = 'Süper Lig';
const WC = 'Dünya Kupası Avrupa Elemeleri';
const page = async (path = '/', { width = 390, height = 1400, seed = null } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  if (seed) await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, seed]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  await p.getByText('Anadolu Gücü').first().waitFor({ timeout: 150000 });
  await p.waitForTimeout(300);
  return p;
};
const order = (p) => p.locator('[data-testid^="league-header-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace('league-header-', '')));
const openMenu = async (p, name) => {
  await p.getByTestId(`league-menu-btn-${name}`).click();
  await p.getByTestId('league-menu').waitFor({ timeout: 5000 });
};
const vis = async (p, t) => (await p.getByText(t, { exact: true }).count()) > 0;

let base;
{ // 1) Varsayılan sıra; boş tercihle birebir aynı
  const p = await page('/');
  base = await order(p);
  check(`varsayılan sıra (${base.length} lig, ilk "${base[0]}")`, base.length >= 2 && base[0] === SL);
  check('başlıkta ⋯ düğmesi, etiket lig adını söyler', (await p.getByTestId(`league-menu-btn-${SL}`).getAttribute('aria-label')) === `${SL} seçenekleri: üste sabitle ya da gizle`);
  await p.context().close();
  const q = await page('/', { seed: JSON.stringify({ pinned: [], hidden: [] }) });
  check('boş tercih → sıra birebir aynı', JSON.stringify(await order(q)) === JSON.stringify(base));
  await q.context().close();
}

{ // 2) Sabitle: ⋯ → "Üste sabitle" → en üstte 📌; yeniden yüklemede kalır; kaldırınca varsayılan sıra
  const p = await page('/');
  await openMenu(p, WC);
  check('menü: başlık lig adı, üç seçenek', (await p.getByTestId('league-menu').getByText(WC).count()) === 1
    && (await p.getByTestId('league-menu-pin').textContent()) === '📌 Üste sabitle' && (await p.getByTestId('league-menu-hide').count()) === 1 && (await p.getByTestId('league-menu-cancel').count()) === 1);
  await p.getByTestId('league-menu-cancel').click();
  check('Vazgeç → menü kapanır, sıra aynı', (await p.getByTestId('league-menu').count()) === 0 && JSON.stringify(await order(p)) === JSON.stringify(base));
  await openMenu(p, WC);
  await p.getByTestId('league-menu-pin').click();
  await p.waitForTimeout(300);
  const o = await order(p);
  check(`sabit lig en üstte (${o.slice(0, 2)})`, o[0] === WC && JSON.stringify(o.slice(1)) === JSON.stringify(base.filter((x) => x !== WC)));
  check('📌 işareti ve a11y "üste sabitli"', (await p.getByTestId(`league-header-${WC}`).getByTestId('league-pinned').count()) === 1
    && ((await p.getByTestId(`league-header-${WC}`).getAttribute('aria-label')) ?? '').includes('üste sabitli'));
  const stored = await p.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), KEY);
  check('cihazda kaydedildi', stored?.pinned?.[0]?.name === WC);
  await p.reload();
  await p.getByText('Anadolu Gücü').first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(500);
  check('yeniden yüklemede sabit kalır', (await order(p))[0] === WC);
  await openMenu(p, WC);
  check('menü: "Sabitlemeyi kaldır"', (await p.getByTestId('league-menu-pin').textContent()) === '📌 Sabitlemeyi kaldır');
  await p.getByTestId('league-menu-pin').click();
  await p.waitForTimeout(300);
  check('kaldırınca varsayılan sıra', JSON.stringify(await order(p)) === JSON.stringify(base));
  // uzun basış da menüyü açar
  const h = await p.getByTestId(`league-header-${SL}`).boundingBox();
  await p.mouse.move(h.x + 20, h.y + h.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(800);
  await p.mouse.up();
  const lp = await p.getByTestId('league-menu').waitFor({ timeout: 2000 }).then(() => true).catch(() => false);
  check('uzun basış → menü', lp);
  if (lp) await p.getByTestId('league-menu-cancel').click();
  await p.context().close();
}

{ // 3) Gizle: lig düşer, Geri al şeridi, alt not; takip edilen maç kalır; arama bulur; Ayarlar'dan geri alma
  const p = await page('/');
  // Önce Süper Lig'den bir maçı takibe al (Anadolu Gücü – Karadeniz)
  await p.getByRole('button', { name: /^Anadolu Gücü - Karadeniz FK maçını takip et$/ }).click();
  await p.waitForTimeout(500);
  await openMenu(p, SL);
  await p.getByTestId('league-menu-hide').click();
  await p.waitForTimeout(300);
  check('gizlenen ligin takipsiz maçı yok (Boğaziçi SK)', !(await vis(p, 'Boğaziçi SK')));
  check('takip edilen maç yine görünür (takip önceliği)', await vis(p, 'Anadolu Gücü'));
  check('kalan grup "gizli lig" etiketli', (await p.getByTestId(`league-header-${SL}`).getByTestId('league-hidden-tag').count()) === 1);
  check('Geri al şeridi', ((await p.getByTestId('league-hidden-undo').textContent()) ?? '').startsWith(`“${SL}” gizlendi.`));
  await p.screenshot({ path: OUT + 'league1-gizlendi.png' });
  // gizli lig menüsünde yalnız "Gizlemeyi kaldır"
  await openMenu(p, SL);
  check('gizli lig menüsü: "Gizlemeyi kaldır", sabitle yok', (await p.getByTestId('league-menu-unhide').count()) === 1 && (await p.getByTestId('league-menu-pin').count()) === 0);
  await p.getByTestId('league-menu-cancel').click();
  // takibi bırak → lig tamamen düşer, alt not çıkar
  await p.getByRole('button', { name: /^Anadolu Gücü - Karadeniz FK maçının takibini bırak$/ }).click();
  await p.waitForTimeout(500);
  check('takip yokken lig tamamen gizli', (await p.getByTestId(`league-header-${SL}`).count()) === 0 && !(await vis(p, 'Anadolu Gücü')));
  check(`alt not "${await p.getByTestId('hidden-leagues-note').textContent().catch(() => '')}"`, ((await p.getByTestId('hidden-leagues-note').textContent().catch(() => '')) ?? '') === '1 lig gizli · Ayarlar’da geri alabilirsin');
  // arama gizli ligi de bulur
  await p.getByTestId('search-toggle').click();
  await p.getByTestId('search-input').fill('bogazici');
  await p.waitForTimeout(300);
  check('arama gizli ligdeki maçı bulur, "gizli lig" etiketiyle', (await vis(p, 'Boğaziçi SK')) && (await p.getByTestId(`league-header-${SL}`).getByTestId('league-hidden-tag').count()) === 1);
  await p.getByTestId('search-toggle').click();
  await p.waitForTimeout(300);
  // Geri al şeridi
  await p.getByTestId('league-hidden-undo-btn').click();
  await p.waitForTimeout(300);
  const o3 = await order(p);
  check(`Geri al → lig döner, varsayılan sıra, şerit ve not kalkar (${JSON.stringify(o3)} vs ${JSON.stringify(base)} / ${await p.getByTestId('league-hidden-undo').count()} / ${await p.getByTestId('hidden-leagues-note').count()})`, o3.length >= 5 && JSON.stringify(o3) === JSON.stringify(base.slice(0, o3.length)) /* liste penceresi son ligi çizmemiş olabilir */
    && (await p.getByTestId('league-hidden-undo').count()) === 0 && (await p.getByTestId('hidden-leagues-note').count()) === 0);
  // yeniden gizle → Ayarlar'da listelenir, oradan geri al
  await openMenu(p, SL);
  await p.getByTestId('league-menu-hide').click();
  await p.waitForTimeout(300);
  await p.getByTestId('hidden-leagues-note').click();
  await p.getByTestId('hidden-leagues').waitFor({ timeout: 60000 });
  check('Ayarlar: gizlenen lig listede (ülkesiyle)', ((await p.getByTestId(`hidden-league-${SL}`).innerText().catch(() => '')) ?? '').includes('Türkiye'));
  await p.getByTestId(`unhide-${SL}`).click();
  await p.waitForTimeout(300);
  check('Ayarlar: Geri al → liste boş metni', (await p.getByTestId('hidden-leagues-empty').count()) === 1);
  await p.goBack();
  await p.getByText('Boğaziçi SK').first().waitFor({ timeout: 10000 }).catch(() => {});
  check('ana ekranda lig geri geldi', (await vis(p, 'Boğaziçi SK')) && (await p.getByTestId(`league-header-${SL}`).count()) === 1);
  await p.context().close();
}

{ // 4) 360 px + x1.3: başlık, ⋯, menü, şerit ve not taşmıyor; dokunma alanları ≥ 44
  const seed = JSON.stringify({ pinned: [{ id: `football:Milli Takımlar|${WC}`, name: WC, country: 'Milli Takımlar' }], hidden: [] });
  const p = await page('/', { width: 360, height: 800, seed });
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  const r = await p.evaluate(() => [...document.querySelectorAll('[data-testid^="league-header-"]')].map((h) => {
    const btn = h.querySelector('[data-testid^="league-menu-btn-"]').getBoundingClientRect();
    const texts = [...h.querySelectorAll('div[dir="auto"]')].filter((t) => !t.closest('[data-testid^="league-menu-btn-"]')).map((t) => ({ clip: t.scrollWidth > t.clientWidth + 1, right: t.getBoundingClientRect().right }));
    return { bw: btn.width, bh: btn.height, over: btn.right > window.innerWidth - 16 + 1, clip: texts.some((t) => t.clip), bump: texts.some((t) => t.right > btn.left + 1), br: btn.right, w: window.innerWidth };
  }));
  check(`x1.3 başlıklar: ⋯ ≥ 44×44, metin kırpılmıyor / düğmeye binmiyor (${JSON.stringify(r)})`, r.length > 0 && r.every((x) => x.bw >= 44 && x.bh >= 44 && !x.over && !x.clip && !x.bump));
  check('x1.3: sabit lig 📌 ile en üstte', (await order(p))[0] === WC);
  await p.screenshot({ path: OUT + 'league2-360-x1.3.png' });
  await openMenu(p, SL);
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(200);
  const m = await p.evaluate(() => [...document.querySelectorAll('[data-testid^="league-menu-"]:not([data-testid="league-menu"]):not([data-testid^="league-menu-btn-"])')]
    .filter((e) => e.closest('[data-testid="league-menu"]')).map((e) => { const x = e.getBoundingClientRect(); return { h: x.height, over: x.right > window.innerWidth + 1 }; }));
  check(`x1.3 menü: ${m.length} seçenek ≥ 44, taşma yok`, m.length === 3 && m.every((x) => x.h >= 44 && !x.over));
  await p.screenshot({ path: OUT + 'league3-menu-360-x1.3.png' });
  await p.getByTestId('league-menu-hide').click();
  await p.waitForTimeout(300);
  await scaleFonts(p, 1.3);
  const u = await p.evaluate(() => {
    const s = document.querySelector('[data-testid="league-hidden-undo"]').getBoundingClientRect();
    const btn = document.querySelector('[data-testid="league-hidden-undo-btn"]').getBoundingClientRect();
    return { over: s.right > window.innerWidth + 1, bh: btn.height, bw: btn.width };
  });
  check(`x1.3 Geri al şeridi taşmıyor, düğme ≥ 44 (${Math.round(u.bw)}×${Math.round(u.bh)})`, !u.over && u.bh >= 44 && u.bw >= 44);
  await p.screenshot({ path: OUT + 'league4-geri-al-360-x1.3.png' });
  await p.context().close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
