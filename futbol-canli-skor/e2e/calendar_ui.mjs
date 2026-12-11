// Döngü 32 F8 "📅 Takvime ekle": görünürlük (yalnız NS + gelecek), Google Takvim şablon URL'si (window.open yakalanır),
// futbol 2 sa / NBA 2,5 sa, Play adresi yalnız ?dl=play iken, a11y etiketi, 360 px + x1.3 yazıda kırpılma yok.
// TBD / PST mock'ta yok: Deno testi (tests/calendar_d32.test.ts) kapsar.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`); };
const page = async (path, width = 390) => {
  const p = await b.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  // Linking.openURL (RN-web) → window.open(url, '_blank', 'noopener'): yeni sekme açılmasın, adres kaydedilsin
  await p.addInitScript(() => {
    globalThis.__opened = [];
    window.open = (url, target) => { globalThis.__opened.push({ url: String(url), target }); return null; };
  });
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  return p;
};
const btn = (p) => p.getByRole('button', { name: 'Maçı takvime ekle' });
const utc = (s) => Date.parse(s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
const openedUrl = async (p) => {
  await btn(p).click();
  await p.waitForTimeout(300);
  const o = await p.evaluate(() => globalThis.__opened);
  return o.length ? new URL(o[o.length - 1].url) : null;
};

{ // 1) Futbol NS (+3 sa): düğme + URL
  const p = await page('/match/9007');
  await p.getByText('Olympique Riviera').first().waitFor({ timeout: 150000 });
  await btn(p).waitFor({ timeout: 10000 }).catch(() => {});
  check('NS futbol: düğme görünür, etiket "Maçı takvime ekle"', (await btn(p).count()) === 1);
  check('görünen metin "📅 Takvime ekle"', (await p.getByText('📅 Takvime ekle').count()) === 1);
  const t0 = Date.now();
  const u = await openedUrl(p);
  check('window.open çağrıldı', u !== null);
  if (u) {
    check('adres calendar.google.com/calendar/render', u.origin === 'https://calendar.google.com' && u.pathname === '/calendar/render');
    check('action=TEMPLATE', u.searchParams.get('action') === 'TEMPLATE');
    check('başlık "⚽ Olympique Riviera – Stade Armorique"', u.searchParams.get('text') === '⚽ Olympique Riviera – Stade Armorique');
    const [s, e] = (u.searchParams.get('dates') ?? '').split('/');
    check(`dates UTC biçimi ${s}/${e}`, /^\d{8}T\d{6}Z$/.test(s) && /^\d{8}T\d{6}Z$/.test(e));
    check('süre 2 sa', utc(e) - utc(s) === 2 * 3600_000);
    check('başlangıç ≈ şimdi + 3 sa', Math.abs(utc(s) - (t0 + 3 * 3600_000)) < 15 * 60_000);
    const d = u.searchParams.get('details') ?? '';
    check('details: maç, lig, TSİ saati, Skor+', d.includes('Olympique Riviera – Stade Armorique') && d.includes('Ligue 1') && /Başlama: \d{1,2} \S+ \d{2}:\d{2} \(TSİ\)/.test(d) && d.includes('Skor+'));
    check('önizleme indirme adresi (.invalid) takvime yazılmaz', !d.includes('invalid'));
  }
  await p.screenshot({ path: OUT + 'cal1-ns-futbol.png' });
  await p.close();
}

{ // 2) ?dl=play: Play adresi details'te, kodlama bozulmadan
  const p = await page('/match/9007?dl=play');
  await btn(p).waitFor({ timeout: 150000 });
  const u = await openedUrl(p);
  check('?dl=play: details Play adresiyle biter', !!u && (u.searchParams.get('details') ?? '').endsWith('https://play.google.com/store/apps/details?id=com.skorplus.app'));
  await p.close();
}

{ // 3) NBA NS: 2,5 sa, 🏀
  const p = await page('/match/9000009103');
  await btn(p).waitFor({ timeout: 150000 }).catch(() => {});
  check('NBA NS: düğme görünür', (await btn(p).count()) === 1);
  const u = (await btn(p).count()) ? await openedUrl(p) : null;
  if (u) {
    const [s, e] = (u.searchParams.get('dates') ?? '').split('/');
    check('NBA süre 2,5 sa', utc(e) - utc(s) === 2.5 * 3600_000);
    check('NBA başlık 🏀', (u.searchParams.get('text') ?? '').startsWith('🏀 Capital Monarchs – Pacific Surfers'));
  } else check('NBA URL', false);
  await p.close();
}

for (const [id, name, label] of [['9002', 'canlı', 'İskoçya'], ['9004', 'biten', null]]) { // 4) canlı / biten: düğme yok
  const p = await page(`/match/${id}`);
  await p.getByRole('tab', { name: 'Özet' }).waitFor({ timeout: 150000 });
  if (label) await p.getByText(label).first().waitFor({ timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(800);
  check(`${name} maç (${id}): düğme yok`, (await btn(p).count()) === 0);
  await p.close();
}

{ // 5) 360 px + x1.3 yazı: düğme metni kırpılmıyor, dokunma alanı ≥ 44
  const p = await page('/match/9007', 360);
  await btn(p).waitFor({ timeout: 150000 });
  await scaleFonts(p, 1.3, { inputs: false });
  await p.waitForTimeout(300);
  const r = await btn(p).evaluate((el) => {
    const t = [...el.querySelectorAll('div[dir="auto"]')].find((x) => x.textContent.includes('Takvime ekle'));
    return { clip: t ? t.scrollWidth > t.clientWidth + 1 : true, h: el.getBoundingClientRect().height };
  });
  check('x1.3: metin kırpılmıyor', !r.clip);
  check(`dokunma alanı ≥ 44 (${r.h})`, r.h >= 44);
  await p.screenshot({ path: OUT + 'cal2-360-x1.3.png' });
  await p.close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
