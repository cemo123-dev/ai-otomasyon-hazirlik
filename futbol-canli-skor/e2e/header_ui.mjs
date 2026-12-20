// Döngü 18 (GELISTIRMELER 3.46): ana ekran başlığı, tasarım tur 5 T5-2. 360 px, yazı x1 / x1.3 / x2.
// Kontroller: 1. satırda marka + çark + Pro hapı, 2. satırda tarih + ÖNİZLEME; marka tek satır ("Sko / r+" bölünmesi yok),
// tarih kırpılmıyor (önizleme biçimi "Per 10 Ara"), sayfa ve metin taşması yok. ?store=1: uzun tarih, rozet yok.
// Büyük yazı benzetimi fontSize ile birlikte lineHeight'ı da büyütür ve data-maxfontscale sınırına uyar (T5-6 notu).
import { chromium } from 'playwright-core';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const W = 360;
const b = await chromium.launch();
const errs = [];
const fails = [];
const check = (label, ok, info = '') => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${info ? ` — ${info}` : ''}`);
  if (!ok) fails.push(label);
};

const scale = (p, s) =>
  p.evaluate((s) => {
    for (const el of document.querySelectorAll('div[dir="auto"], span, input')) {
      if (el.dataset.scaled) continue;
      const cs = getComputedStyle(el);
      const fs = parseFloat(cs.fontSize);
      const lh = parseFloat(cs.lineHeight);
      const cap = Number(el.closest('[data-maxfontscale]')?.dataset.maxfontscale ?? Infinity);
      const k = Math.min(s, cap);
      if (fs) { el.style.fontSize = `${fs * k}px`; el.dataset.scaled = '1'; }
      if (lh) el.style.lineHeight = `${lh * k}px`;
    }
  }, s);

const measure = (p) =>
  p.evaluate(() => {
    const els = [...document.querySelectorAll('div[dir="auto"]')];
    const brand = els.find((e) => e.textContent === 'Skor+' && e.dataset.maxfontscale);
    const date = els.find((e) => /^(\S+ )?\d{1,2} \S+( \S+)?$/.test(e.textContent ?? '') && /Ara|Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas/.test(e.textContent ?? ''));
    const gear = document.querySelector('[aria-label="Bildirim ayarları"]');
    const pro = document.querySelector('[aria-label="Pro, yakında"], [aria-label="Pro\'ya geç"], [aria-label="Pro üyelik: aktif"]');
    const badge = els.find((e) => e.textContent === 'ÖNİZLEME');
    const r = (e) => (e ? e.getBoundingClientRect() : null);
    const lineH = (e) => parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.2;
    return {
      brand: brand && { ...r(brand).toJSON(), lines: Math.round(r(brand).height / lineH(brand)), clipped: brand.scrollWidth > brand.clientWidth + 1 },
      date: date && { text: date.textContent, ...r(date).toJSON(), lines: Math.round(r(date).height / lineH(date)), clipped: date.scrollWidth > date.clientWidth + 1 },
      gear: r(gear)?.toJSON(),
      pro: r(pro)?.toJSON(),
      badge: badge ? r(badge).toJSON() : null,
      scrollW: document.documentElement.scrollWidth,
    };
  });

async function run(label, url, s, expectBadge) {
  const p = await b.newPage({ viewport: { width: W, height: 780 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(url, { timeout: 180000 });
  await p.getByLabel('Bildirim ayarları').waitFor({ timeout: 150000 });
  await p.waitForTimeout(500);
  if (s !== 1) {
    await scale(p, s);
    await p.waitForTimeout(300);
  }
  const m = await measure(p);
  const tag = `${label} x${s}`;
  check(`${tag}: marka, tarih, çark, Pro hapı bulundu`, !!(m.brand && m.date && m.gear && m.pro), JSON.stringify(m.date?.text));
  if (m.brand && m.date && m.gear && m.pro) {
    check(`${tag}: marka tek satır, kırpılmıyor`, m.brand.lines === 1 && !m.brand.clipped, `lines=${m.brand.lines}`);
    check(`${tag}: tarih tek satır, kırpılmıyor`, m.date.lines === 1 && !m.date.clipped, `"${m.date.text}" w=${Math.round(m.date.width)}`);
    check(`${tag}: çark ve Pro hapı 1. satırda, ekranda`,
      m.gear.bottom <= m.date.top + 1 && m.pro.bottom <= m.date.top + 1 && m.pro.right <= W && m.gear.right <= m.pro.left + 1,
      `gear ${Math.round(m.gear.left)}-${Math.round(m.gear.right)}, pro ${Math.round(m.pro.left)}-${Math.round(m.pro.right)}`);
    check(`${tag}: tarih 2. satırda (markanın altında)`, m.date.top >= m.brand.bottom - 1);
    check(`${tag}: ÖNİZLEME ${expectBadge ? 'var, ekranda' : 'yok'}`, expectBadge ? !!m.badge && m.badge.right <= W : !m.badge);
    check(`${tag}: sayfa taşması yok`, m.scrollW <= W, `scrollWidth=${m.scrollW}`);
  }
  await p.screenshot({ path: `e2e/shots/h1-baslik-${label}-360-x${s}.png`, clip: { x: 0, y: 0, width: W, height: 160 } });
  await p.close();
  return m;
}

for (const s of [1, 1.3, 2]) {
  const m = await run('onizleme', `${BASE}/`, s, true);
  if (s === 1 && m.date) check('önizleme tarih biçimi "Gün G Ay" (ör. "Per 10 Ara")', /^\S{2,4} \d{1,2} \S{3,4}$/.test(m.date.text), m.date.text);
}
for (const s of [1, 1.3, 2]) {
  const m = await run('magaza', `${BASE}/?store=1`, s, false);
  // Döngü 39 (test turu 31 P3): gün adı 4 harfli olabilir (Salı, Cuma) — sabit "Perşembe" uzunluğu varsayılmaz
  if (s === 1 && m.date) {
    const exp = new Date().toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', weekday: 'long' });
    check('mağaza tarih biçimi uzun ("10 Aralık Perşembe")', /^\d{1,2} \S{4,} \S{4,}$/.test(m.date.text) && exp.includes(m.date.text.split(' ')[1]), `${m.date.text} (bugün: ${exp})`);
  }
}

await b.close();
console.log('hatalar:', errs.length ? errs.join(' | ') : 'yok');
if (fails.length || errs.length) {
  console.log('BAŞARISIZ:', fails.join(', '));
  process.exit(1);
}
console.log('header_ui: tümü geçti');
