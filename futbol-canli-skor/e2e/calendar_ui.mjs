// Döngü 32 F8 "📅 Takvime ekle": görünürlük (yalnız NS + gelecek), Google Takvim şablon URL'si (window.open yakalanır),
// futbol 2 sa / NBA 2,5 sa, Play adresi yalnız ?dl=play iken, a11y etiketi, 360 px + x1.3 yazıda kırpılma yok.
// Döngü 35: saat değişim tespiti (cihazdaki kayıt farklı saatteyse "Saat değişti — yeniden ekle" + eski saat).
// TBD / PST mock'ta yok: Deno testi (tests/calendar_d32.test.ts) kapsar.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
// Döngü 36 (test turu 28 P3-a): mock göreli saatli maçları bugüne sıkıştırır (clampToToday: yarına taşan → bugün
// 23:55 TSİ). Beklenen başlangıç aynı kuralla hesaplanır → saatten bağımsız. 23:50–24:00 TSİ arasında 9007'nin
// 23:55'i geçmiş/geçmek üzere olur (düğme haklı olarak kalkar): o zaman gece yarısını geçene kadar beklenir.
const TSI = 3 * 3600_000;
const tsiDayStart = (t) => Math.floor((t + TSI) / 86400_000) * 86400_000 - TSI;
const expectedKickoff = (t) => (tsiDayStart(t + 3 * 3600_000) === tsiDayStart(t) ? t + 3 * 3600_000 : tsiDayStart(t) + (23 * 60 + 55) * 60_000);
{
  const untilMidnight = tsiDayStart(Date.now()) + 86400_000 + 30_000 - Date.now();
  if (untilMidnight < 10 * 60_000) {
    console.log(`(23:50 TSİ sonrası: gece yarısına ${Math.ceil(untilMidnight / 1000)} sn bekleniyor)`);
    await new Promise((r) => setTimeout(r, untilMidnight));
  }
}
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`); };
const page = async (path, width = 390, init = null) => {
  const p = await b.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
  if (init) await p.addInitScript(init.fn, init.arg);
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
    check('başlangıç = şimdi + 3 sa (bugüne sıkıştırılmış, ±15 dk)', Math.abs(utc(s) - expectedKickoff(t0)) < 15 * 60_000);
    const d = u.searchParams.get('details') ?? '';
    check('details: maç, lig, TSİ saati, Skor+', d.includes('Olympique Riviera – Stade Armorique') && d.includes('Ligue 1') && /Başlama: \d{1,2} \S+ \d{2}:\d{2} \(TSİ\)/.test(d) && d.includes('Skor+'));
    check('önizleme indirme adresi (.invalid) takvime yazılmaz', !d.includes('invalid'));
  }
  // Döngü 35: ekleme sonrası "eklendi" durumu + cihaz kaydı
  await p.getByText('📅 Takvime eklendi ✓').waitFor({ timeout: 5000 }).catch(() => {});
  check('ekleme sonrası metin "📅 Takvime eklendi ✓"', (await p.getByText('📅 Takvime eklendi ✓').count()) === 1);
  const rec = await p.evaluate(() => JSON.parse(localStorage.getItem('skor.calendarAdded.v1') ?? '{}'));
  check('cihaz kaydı 9007 → { k: başlama, a: ekleme anı }', typeof rec['9007']?.k === 'string' && Number.isFinite(Date.parse(rec['9007'].k)) && rec['9007'].a >= t0);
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

{ // 6) Döngü 35: kayıtlı saat farklı → "Saat değişti — yeniden ekle", eski saat yazılır; 360 px x1.3; yeniden ekleyince kalkar
  const old = new Date(Date.now() + 5 * 3600_000).toISOString();
  const p = await page('/match/9007', 360, { fn: (iso) => localStorage.setItem('skor.calendarAdded.v1', JSON.stringify({ 9007: iso })), arg: old });
  const ch = p.getByRole('button', { name: 'Maçın saati değişti, takvime yeniden ekle' });
  await ch.waitFor({ timeout: 150000 }).catch(() => {});
  check('saat değişti: düğme etiketi', (await ch.count()) === 1);
  check('görünen metin "📅 Saat değişti — yeniden ekle"', (await p.getByText('📅 Saat değişti — yeniden ekle').count()) === 1);
  const info = (await p.getByTestId('calendar-changed').textContent().catch(() => '')) ?? '';
  check(`eski saat notu: "${info}"`, /^Takvimdeki kayıt eski saatte: \d{1,2} \S+ \d{2}:\d{2} \(TSİ\)\. Yenisini ekle, eskisini sil\.$/.test(info));
  await scaleFonts(p, 1.3, { inputs: false });
  await p.waitForTimeout(300);
  const r = await ch.evaluate((el) => {
    const t = [...el.querySelectorAll('div[dir="auto"]')].find((x) => x.textContent.includes('Saat değişti'));
    return { clip: t ? t.scrollWidth > t.clientWidth + 1 : true, h: el.getBoundingClientRect().height };
  }).catch(() => ({ clip: true, h: 0 }));
  check('saat değişti x1.3: metin kırpılmıyor', !r.clip);
  check(`saat değişti dokunma alanı ≥ 44 (${r.h})`, r.h >= 44);
  await p.screenshot({ path: OUT + 'cal3-saat-degisti.png' });
  await ch.click().catch(() => {});
  await p.waitForTimeout(400);
  check('yeniden ekleyince window.open', (await p.evaluate(() => globalThis.__opened.length)) === 1);
  check('yeniden ekleyince uyarı kalkar', (await p.getByTestId('calendar-changed').count()) === 0 && (await p.getByText('📅 Takvime eklendi ✓').count()) === 1);
  const rec = await p.evaluate(() => JSON.parse(localStorage.getItem('skor.calendarAdded.v1') ?? '{}'));
  check('Döngü 35 biçimli kayıt okunup yeni biçimde güncellendi', typeof rec['9007']?.k === 'string' && rec['9007'].k !== old && rec['9007'].a > 0);
  await p.close();
}

{ // 7) Döngü 36 P3-b: kayıtlı maç ertelendi / TBD / iptal → düğme yok, not var; kayıt yoksa hiçbir şey; T15-2 eylem stili
  const seed = { fn: () => localStorage.setItem('skor.calendarAdded.v1', JSON.stringify({ 9007: { k: new Date(Date.now() + 3600_000).toISOString(), a: Date.now() } })), arg: null };
  for (const [st, text] of [['PST', 'Maç ertelendi. Takvimdeki kaydı sil.'], ['TBD', 'Maç saati belirsiz. Takvimdeki kaydı sil.'], ['CANC', 'Maç iptal edildi. Takvimdeki kaydı sil.'], ['ABD', 'Maç yarıda kaldı. Takvimdeki kaydı sil.'], ['AWD', 'Maç hükmen sonuçlandı. Takvimdeki kaydı sil.']]) {
    const p = await page(`/match/9007?mockStatus=9007:${st}`, 360, seed);
    await p.getByText('Olympique Riviera').first().waitFor({ timeout: 150000 });
    await p.getByTestId('calendar-orphan').waitFor({ timeout: 10000 }).catch(() => {});
    const t = (await p.getByTestId('calendar-orphan').textContent().catch(() => '')) ?? '';
    check(`${st}: düğme yok`, (await p.getByTestId('calendar-add').count()) === 0);
    check(`${st}: not "${t}"`, t === text);
    if (st === 'PST') {
      await scaleFonts(p, 1.3, { inputs: false });
      await p.waitForTimeout(300);
      const r = await p.getByTestId('calendar-orphan').evaluate((el) => {
        const inner = [...el.querySelectorAll('span, div')].find((x) => x !== el && x.textContent === 'Takvimdeki kaydı sil.') ?? null;
        const cs = inner ? getComputedStyle(inner) : null;
        return { clip: el.scrollWidth > el.clientWidth + 1, color: cs?.color, size: cs ? parseFloat(cs.fontSize) : 0 };
      });
      check(`T15-2: eylem cümlesi metin rengi (${r.color}), ≥ 13 pt (${r.size})`, r.color === 'rgb(232, 237, 243)' && r.size >= 13);
      check('x1.3: not kırpılmıyor', !r.clip);
      await p.screenshot({ path: OUT + 'cal4-ertelendi.png' });
    }
    await p.close();
  }
  const p = await page('/match/9007?mockStatus=9007:PST', 360);
  await p.getByText('Olympique Riviera').first().waitFor({ timeout: 150000 });
  await p.waitForTimeout(800);
  check('PST, kayıt yok: düğme de not da yok', (await p.getByTestId('calendar-add').count()) === 0 && (await p.getByTestId('calendar-orphan').count()) === 0);
  await p.close();
}

{ // 8) T15-2: saat değişti notunda eylem cümlesi metin rengi 13 pt
  const p = await page('/match/9007', 390, { fn: (iso) => localStorage.setItem('skor.calendarAdded.v1', JSON.stringify({ 9007: iso })), arg: '2020-01-01T00:00:00Z' });
  await p.getByTestId('calendar-changed').waitFor({ timeout: 150000 }).catch(() => {});
  const r = await p.getByTestId('calendar-changed').evaluate((el) => {
    const inner = [...el.querySelectorAll('span, div')].find((x) => x !== el && x.textContent === 'Yenisini ekle, eskisini sil.') ?? null;
    const cs = inner ? getComputedStyle(inner) : null;
    return { color: cs?.color, size: cs ? parseFloat(cs.fontSize) : 0, outer: getComputedStyle(el).color };
  }).catch(() => ({}));
  check(`T15-2 saat değişti: eylem ${r.color} ${r.size}px, bilgi soluk ${r.outer}`, r.color === 'rgb(232, 237, 243)' && r.size === 13 && r.outer !== r.color);
  await p.close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
