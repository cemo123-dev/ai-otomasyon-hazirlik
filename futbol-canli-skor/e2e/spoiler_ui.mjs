// N5 "Skor gizle" modu (Döngü 38; inovasyon Sürüm 7). Ayar cihazda (localStorage = AsyncStorage web, 'skor.spoiler.v1').
// Açıkken: liste satırı, maç başlığı (+ sekmeler kapıda), takımının haftası, gece özeti ve paylaşım düğmesinde skor yok;
// "Skoru göster" yalnız o maçı açar (oturum içi; yeniden yüklemede yine gizli). Ayarlar'da push metninin kapsam dışı
// olduğu yazılı. Kapalıyken (varsayılan) hiçbir şey değişmez. 360 px + x1.3: düğmeler ≥ 44, taşma yok.
// Döngü 39: satırda tek simge düğmesi 👁 (T18-3, canlı / biten aynı sütun T18-4), başlıkta düğme yok (T18-5), takımının
// haftasında tek "Tümünü göster" (T18-6), ayar metni ≤ 7 satır (T18-7); dolaylı sızıntı yok (dakika / ET / PEN / UZ →
// "Canlı" / "Bitti" / "Final"); kapalıyken ilk karede düğme titremesi yok; okuma hatasında gizli.
// Döngü 40: NBA'de her canlı maç "Canlı" (çeyrek / saat yok); bitiş etiketi her durumda "MS" (okuma sırasında
// titremesin); 👁️ görünür genişliği skor sütunu kadar (28), dokunma 44 (hitSlop); okuma sırasında durum etiketi sabit.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { scaleFonts } from './lib/fontScale.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const KEY = 'skor.spoiler.v1';
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`); };
// on: true → ayar sayfa açılmadan önce yazılır (yalnız ilk yüklemede; sonraki yüklemelerde kullanıcının değeri kalır)
const page = async (path, { on = true, width = 390, height = 1100, init = null } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  if (init) await ctx.addInitScript(init);
  if (on) await ctx.addInitScript(([k]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, '1'); sessionStorage.setItem('seeded', '1'); } }, [KEY]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  return p;
};
const waitList = (p) => p.getByText('Anadolu Gücü').first().waitFor({ timeout: 150000 });
// skor kalıbı: "0-1", "0 - 1", "0 : 1", "115‑104" (saat "17:22" iki basamak:iki basamak → ayrı tutulur)
const SCORE_RE = /(^|[^\d:])\d{1,3}\s*[-–‑]\s*\d{1,3}(?!\d)|\b\d{1,3} : \d{1,3}\b/;
// satır etiketi kalıbı: "Boğaziçi SK 0, Ege Yıldızı 1, maç bitti"
const LABEL_RE = /[^\d\s] \d{1,3}, [^,]+ \d{1,3}(,|$)/;
const labels = (p, sel) => p.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));

{ // 1) Kapalıyken (varsayılan) değişiklik yok; ilk karede de düğme çizilmez (titreme yok — test turu 31 P3)
  const seen = () => {
    window.__spoilerSeen = 0;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid^="spoiler-row-"]')) window.__spoilerSeen++;
    }).observe(document, { childList: true, subtree: true });
  };
  const p = await page('/', { on: false, init: seen });
  await waitList(p);
  check('kapalı: "Skoru göster" yok', (await p.locator('[data-testid^="spoiler-"]').count()) === 0);
  check('kapalı: yükleme boyunca hiç "Skoru göster" çizilmedi', (await p.evaluate(() => window.__spoilerSeen)) === 0);
  check('kapalı: skorlar görünür', (await p.locator('[aria-label^="Boğaziçi SK 0, Ege Yıldızı 1,"]').count()) === 1);
  await p.context().close();
}

{ // 1b) AsyncStorage okuma hatası → gizli say (test turu 31 P3)
  const boom = ([k]) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === k) throw new Error('okuma hatası');
      return orig.call(this, key);
    };
  };
  const ctx = await b.newContext({ viewport: { width: 390, height: 1100 } });
  await ctx.addInitScript(boom, [KEY]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`okuma hatası: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}/`, { timeout: 180000 });
  await waitList(p);
  await p.waitForTimeout(300);
  check('okuma hatası: satırlar gizli', (await p.getByTestId('spoiler-row-9001').count()) === 1);
  await ctx.close();
}

{ // 2) Liste: canlı + biten satırlarda skor yok; satır başına "Skoru göster"; açılan yalnız o maç
  const p = await page('/');
  await waitList(p);
  const ids = await p.locator('[data-testid^="spoiler-row-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
  check(`gizli satırlar: canlı 9006 + biten 9001 dahil (${ids.length})`, ids.includes('spoiler-row-9001') && ids.includes('spoiler-row-9006'));
  const leak = (await labels(p, '[aria-label]')).filter((l) => SCORE_RE.test(l) || LABEL_RE.test(l));
  check(`a11y etiketlerinde skor yok (${leak.slice(0, 2)})`, leak.length === 0);
  // web'de satırın rolü yok (iç içe <button> olmasın) → aria-label ile
  const rowLabel = (await p.locator('[aria-label^="Boğaziçi SK - Ege Yıldızı,"]').first().getAttribute('aria-label').catch(() => '')) ?? '';
  check(`satır etiketi "skor gizli" (${rowLabel.slice(0, 50)})`, rowLabel.includes('skor gizli'));
  const btn = p.getByTestId('spoiler-row-9001');
  check(`T18-3: simge düğmesi 👁, etiket "Skoru göster: …" (${await btn.getAttribute('aria-label')})`, (await btn.innerText()).trim().startsWith('👁') && ((await btn.getAttribute('aria-label')) ?? '').startsWith('Skoru göster: Boğaziçi SK'));
  const xs = await p.evaluate(() => ['9001', '9006'].map((id) => Math.round(document.querySelector(`[data-testid="spoiler-row-${id}"]`).getBoundingClientRect().left)));
  check(`T18-4: canlı (9006) ve biten (9001) satırda aynı sütun (${xs})`, xs[0] === xs[1]);
  const st = await p.evaluate(() => [...document.querySelectorAll('[aria-label^="Anadolu Gücü - "]:not([role="button"]), [aria-label^="Boğaziçi SK - "]:not([role="button"])')].map((e) => e.innerText.split('\n')[0].trim()));
  check(`dolaylı sızıntı: durum sütunu "Canlı" / "MS" (${st})`, JSON.stringify(st) === '["MS","Canlı"]' || JSON.stringify(st) === '["Canlı","MS"]');
  const bw = await btn.evaluate((e) => Math.round(e.getBoundingClientRect().width));
  check(`👁️ görünür genişlik skor sütunu kadar (${bw} = 28)`, bw === 28);
  await p.screenshot({ path: OUT + 'spoiler1-liste.png' });
  await p.getByTestId('spoiler-row-9001').click();
  await p.waitForTimeout(300);
  check('"Skoru göster" → maç ekranı açılmaz, yalnız 9001 açılır', new URL(p.url()).pathname === '/' && (await p.getByTestId('spoiler-row-9001').count()) === 0 && (await p.getByTestId('spoiler-row-9006').count()) === 1);
  check('açılan satırda skor geri geldi (etiket "Boğaziçi SK 0, Ege Yıldızı 1")', (await p.locator('[aria-label^="Boğaziçi SK 0, Ege Yıldızı 1,"]').count()) === 1);
  // oturum içi: maç ekranına gidip dönünce açık kalır; yeniden yüklemede yine gizli
  await p.locator('[aria-label^="Boğaziçi SK 0, Ege Yıldızı 1,"]').first().click(); // uygulama içi gezinme (tam yükleme değil)
  await p.waitForURL(/\/match\/9001/, { timeout: 10000 }).catch(() => {});
  await p.getByRole('tab').first().waitFor({ timeout: 10000 }).catch(() => {});
  check('açılmış maç: maç ekranında da kapı yok', (await p.getByTestId('spoiler-gate').count()) === 0 && (await p.getByRole('tab').count()) > 0);
  await p.reload();
  await p.getByTestId('spoiler-gate').waitFor({ timeout: 60000 }).catch(() => {});
  check('yeniden yükleme → yine gizli (açma yalnız oturum içi)', (await p.getByTestId('spoiler-gate').count()) === 1);
  await p.context().close();
}

{ // 3) Maç ekranı: başlıkta skor yok, sekmeler kapıda, paylaşım yok; "Skoru göster" açar
  const off = await page('/match/9001', { on: false });
  await off.getByRole('tab').first().waitFor({ timeout: 150000 });
  const shareOff = await off.getByRole('button', { name: 'Maçı paylaş' }).count();
  await off.context().close();
  const p = await page('/match/9001');
  await p.getByTestId('spoiler-gate').waitFor({ timeout: 150000 });
  check('kapı: "Skor gizli" kartı; başlıkta düğme yok, nötr yer tutucu (T18-5)', (await p.getByText('🙈 Skor gizli').count()) === 1 && (await p.getByTestId('spoiler-reveal-header').count()) === 0 && (await p.getByTestId('spoiler-header-mask').count()) === 1);
  check('kapı: sekmeler / olay akışı çizilmez', (await p.getByRole('tab').count()) === 0);
  check(`paylaş düğmesi yok (kapalıyken ${shareOff})`, (await p.getByRole('button', { name: 'Maçı paylaş' }).count()) === 0);
  const body = await p.evaluate(() => document.body.innerText);
  check('sayfa metninde skor kalıbı yok', !SCORE_RE_TEST(body));
  await p.screenshot({ path: OUT + 'spoiler2-mac.png' });
  await p.getByTestId('spoiler-reveal-gate').click();
  await p.getByRole('tab').first().waitFor({ timeout: 5000 }).catch(() => {});
  check('"Skoru göster" → kapı kalkar, sekmeler gelir', (await p.getByTestId('spoiler-gate').count()) === 0 && (await p.getByRole('tab').count()) > 0);
  check('açınca paylaş düğmesi kapalıyken olduğu gibi', (await p.getByRole('button', { name: 'Maçı paylaş' }).count()) === shareOff);
  await p.context().close();
}
function SCORE_RE_TEST(t) { return t.split('\n').some((l) => SCORE_RE.test(l)); }

{ // 4) Takımının haftası: kayıt / özet / G-B-M / skor gizli; satır başına açma; sıradaki maç görünür
  const p = await page('/?teamweek=1');
  await p.getByTestId('team-week-card').waitFor({ timeout: 150000 });
  const rec = (await p.getByTestId('team-week-record').textContent()) ?? '';
  check(`başlık kaydı "${rec}" (T18-6)`, rec === '🙈');
  check('başlık a11y: sonuç yok', ((await p.getByTestId('team-week-toggle').getAttribute('aria-label')) ?? '') === 'Olympique Riviera, takımının haftası. Sonuçlar gizli.');
  await p.getByTestId('team-week-toggle').click();
  await p.getByTestId('team-week-body').waitFor({ timeout: 5000 });
  check(`özet "${await p.getByTestId('team-week-summary').textContent()}"`, (await p.getByTestId('team-week-summary').textContent()) === 'Son 7 gün · sonuçlar gizli');
  const r1 = (await p.getByTestId('team-week-row-9601').innerText()).replace(/\s+/g, ' ');
  check(`satır gizli "${r1}"`, r1 === '? vs Stade Armorique');
  check('satır a11y skor yok', ((await p.getByTestId('team-week-row-9601').getAttribute('aria-label')) ?? '') === 'Olympique Riviera - Stade Armorique, skor gizli, ayrıntı için dokun');
  check('sıradaki maç görünür', (await p.getByTestId('team-week-next').count()) === 1);
  check('T18-6: satır başına düğme yok, tek "Tümünü göster"', (await p.locator('[data-testid^="spoiler-teamweek-9"]').count()) === 0 && (await p.getByTestId('spoiler-teamweek-all').count()) === 1);
  await p.getByTestId('spoiler-teamweek-all').click();
  await p.waitForTimeout(200);
  const r1b = (await p.getByTestId('team-week-row-9601').innerText()).replace(/\s+/g, ' ');
  check(`"Tümünü göster" → satır "${r1b}", kayıt "${await p.getByTestId('team-week-record').textContent()}", düğme kalkar`, r1b === 'M vs Stade Armorique 1-3'
    && (await p.getByTestId('team-week-record').textContent()) === '1G 1B 1M' && (await p.getByTestId('spoiler-teamweek-all').count()) === 0);
  check('açma maç ekranına gitmedi', new URL(p.url()).pathname === '/');
  await p.context().close();
}

{ // 5) Gece özeti: skor, kazanan vurgusu ve AI özeti (skor içerir) gizli; satır başına açma
  const p = await page('/?digest=1');
  await p.getByTestId('night-recap-card').waitFor({ timeout: 150000 });
  const card = p.getByTestId('night-recap-card');
  check('özet metni (115‑104) yok', (await card.getByText('115‑104', { exact: false }).count()) === 0);
  const txt = await card.innerText();
  check('kartta skor kalıbı yok', !SCORE_RE_TEST(txt));
  const leak = (await card.locator('[role="button"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))).filter((l) => SCORE_RE.test(l));
  check(`kart a11y etiketlerinde skor yok (${leak.slice(0, 1)})`, leak.length === 0);
  const btns = card.locator('[data-testid^="spoiler-recap-"]');
  const n = await btns.count();
  check(`satır başına "Skoru göster" (${n})`, n >= 1);
  await btns.first().click();
  await p.waitForTimeout(300);
  check('açınca bir satırın skoru + özeti gelir', (await card.locator('[data-testid^="spoiler-recap-"]').count()) === n - 1 && SCORE_RE_TEST(await card.innerText()));
  await p.context().close();
}

{ // 6) Ayarlar: anahtar, push kapsam dışı notu, kalıcılık
  const p = await page('/settings', { on: false });
  await p.getByTestId('spoiler-settings').waitFor({ timeout: 150000 });
  const sw = p.getByTestId('spoiler-switch');
  const note = (await p.getByTestId('spoiler-push-note').textContent()) ?? '';
  check(`not: kilit ekranı bildirimleri gizlenmez ("${note}")`, note.includes('Kilit ekranı bildirimleri skor içerebilir') && note.includes('bu ayar onları gizlemez'));
  const isOn = () => sw.evaluate((el) => (el.querySelector('input') ?? el).checked === true || el.getAttribute('aria-checked') === 'true');
  check('başta kapalı', !(await isOn()));
  await sw.click();
  await p.waitForTimeout(300);
  check(`açınca kaydedildi (${await p.evaluate((k) => localStorage.getItem(k), KEY)})`, (await p.evaluate((k) => localStorage.getItem(k), KEY)) === '1');
  await p.reload();
  await p.getByTestId('spoiler-settings').waitFor({ timeout: 60000 });
  await p.waitForTimeout(300);
  check('yeniden yüklemede açık', await isOn());
  await p.goto(`${BASE}/`);
  await waitList(p);
  check('ayar açınca listede satırlar gizli', (await p.getByTestId('spoiler-row-9001').count()) === 1);
  await p.goto(`${BASE}/settings`);
  await p.getByTestId('spoiler-settings').waitFor({ timeout: 60000 });
  await p.waitForTimeout(300);
  await p.getByTestId('spoiler-switch').click();
  await p.waitForTimeout(300);
  check('kapatınca "0"', (await p.evaluate((k) => localStorage.getItem(k), KEY)) === '0');
  await p.screenshot({ path: OUT + 'spoiler3-ayarlar.png', fullPage: true });
  await p.context().close();
}

{ // 7) 360 px + x1.3: satır düğmesi ≥ 44, taşma yok; maç kapısı düğmesi ≥ 44
  const p = await page('/', { width: 360, height: 800 });
  await waitList(p);
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  const r = await p.evaluate(() => [...document.querySelectorAll('[data-testid^="spoiler-row-"]')].map((e) => {
    const x = e.getBoundingClientRect();
    const t = e.querySelector('div[dir="auto"]');
    return { w: x.width, h: x.height, over: x.right > window.innerWidth + 1, clip: t ? t.scrollWidth > t.clientWidth + 1 : false };
  }));
  // görünür 28 px + hitSlop 8 + 8 → dokunma alanı 44
  check(`x1.3 liste: ${r.length} düğme 28×44 (+ hitSlop → 44×44), taşma/kırpma yok`, r.length > 0 && r.every((x) => x.w >= 28 && x.h >= 44 && !x.over && !x.clip));
  await p.screenshot({ path: OUT + 'spoiler4-360-x1.3.png' });
  await p.goto(`${BASE}/match/9001`);
  await p.getByTestId('spoiler-gate').waitFor({ timeout: 60000 });
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  const g = await p.evaluate(() => ['spoiler-reveal-gate'].map((id) => {
    const x = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    return { w: x.width, h: x.height, over: x.right > window.innerWidth + 1 };
  }));
  check(`x1.3 maç: perde düğmesi ≥ 44 yükseklik, taşma yok (${JSON.stringify(g.map((x) => [Math.round(x.w), Math.round(x.h)]))})`, g.every((x) => x.h >= 44 && x.w >= 44 && !x.over));
  await p.screenshot({ path: OUT + 'spoiler5-mac-360-x1.3.png' });
  await p.context().close();
}

{ // 8) x1.3: satır düğmesi takım adlarını kesmiyor (T18-3); takımının haftası adı kırpılmıyor (T18-6); ayar ≤ 7 satır (T18-7)
  const lineCount = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].reduce((n, e) => {
    const cs = getComputedStyle(e);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
    return n + Math.round(e.getBoundingClientRect().height / lh);
  }, 0), sel);
  const p = await page('/?teamweek=1', { width: 360, height: 800 });
  await waitList(p);
  await p.getByTestId('team-week-card').waitFor({ timeout: 20000 });
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  const clip = await p.evaluate(() => {
    const names = ['Boğaziçi SK', 'Ege Yıldızı'].map((t) => [...document.querySelectorAll('div[dir="auto"]')].find((e) => e.textContent === t));
    const team = document.querySelector('[data-testid="team-week-toggle"] div[dir="auto"]');
    return { rows: names.map((e) => (e ? e.scrollWidth > e.clientWidth + 1 : true)), team: team.scrollWidth > team.clientWidth + 1, teamText: team.textContent };
  });
  check(`x1.3 liste: 9001 takım adları kesilmiyor (${clip.rows})`, clip.rows.every((x) => !x));
  check(`x1.3 takımının haftası: "${clip.teamText}" kırpılmıyor`, !clip.team);
  await p.getByTestId('team-week-toggle').click();
  await p.getByTestId('team-week-body').waitFor({ timeout: 5000 });
  await scaleFonts(p, 1.3);
  const all = await p.getByTestId('spoiler-teamweek-all').boundingBox();
  check(`x1.3 "Tümünü göster" ≥ 44 yükseklik (${Math.round(all?.height ?? 0)})`, (all?.height ?? 0) >= 44);
  await p.screenshot({ path: OUT + 'spoiler6-haftasi-360-x1.3.png' });
  await p.goto(`${BASE}/settings`);
  await p.getByTestId('spoiler-settings').waitFor({ timeout: 60000 });
  await scaleFonts(p, 1.3);
  await p.waitForTimeout(300);
  const lines = await lineCount(p, '[data-testid="spoiler-settings"] div[dir="auto"]:not(:first-child)');
  check(`T18-7: x1.3 açıklama + not ${lines} satır (≤ 7)`, lines > 0 && lines <= 7);
  await p.getByTestId('spoiler-settings').screenshot({ path: OUT + 'spoiler7-ayar-360-x1.3.png' });
  await p.context().close();
}

{ // 9) Dolaylı sızıntı (test turu 31 P2): ET / PEN / AET ve NBA uzatması gizliyken yazılmaz
  const p = await page('/?mockStatus=9006:ET&mockStatus=9001:PEN');
  await waitList(p);
  const st = await p.evaluate(() => Object.fromEntries(['Anadolu Gücü - ', 'Boğaziçi SK - '].map((k) => {
    const e = document.querySelector(`[aria-label^="${k}"]`);
    return [k.trim(), e ? [e.innerText.split('\n')[0].trim(), e.getAttribute('aria-label')] : null];
  })));
  check(`futbol ET → "Canlı", a11y "canlı" (${JSON.stringify(st['Anadolu Gücü -'])})`, st['Anadolu Gücü -']?.[0] === 'Canlı' && /, canlı(,|$)/.test(st['Anadolu Gücü -']?.[1] ?? ''));
  check(`futbol PEN → "MS", a11y "maç sonu" (${JSON.stringify(st['Boğaziçi SK -'])})`, st['Boğaziçi SK -']?.[0] === 'MS' && /maç sonu/.test(st['Boğaziçi SK -']?.[1] ?? ''));
  await p.goto(`${BASE}/match/9006?mockStatus=9006:ET`);
  await p.getByTestId('spoiler-gate').waitFor({ timeout: 60000 });
  const body = await p.evaluate(() => document.body.innerText);
  check('maç başlığı ET: dakika yok, "Canlı"', body.includes('Canlı') && !/\d+'/.test(body));
  await p.context().close();

  const n = await page('/?mockNbaOt=1&digest=1');
  await n.getByTestId('night-recap-card').waitFor({ timeout: 150000 });
  const recap = await n.getByTestId('night-recap-card').innerText();
  check('gece özeti: "Final/UZ" yok, "Final" var', !recap.includes('UZ') && recap.includes('Final'));
  await n.getByRole('tab', { name: '🏀 NBA' }).click();
  await n.waitForTimeout(800);
  const nb = await n.evaluate(() => document.body.innerText);
  const lbl = (await labels(n, '[aria-label]')).filter((l) => /uzatma|UZ/.test(l));
  check(`NBA listesi: "UZ" yok (canlı uzatma → "Canlı"), a11y "uzatma" yok (${lbl.slice(0, 1)})`, !/UZ\d/.test(nb) && lbl.length === 0);
  await n.context().close();
  // Döngü 40 (test turu 32 P2): normal sürede de çeyrek / saat yok ("Q3 04:12" → "Canlı"), a11y "canlı"
  const q = await page('/?digest=1');
  await q.getByTestId('night-recap-card').waitFor({ timeout: 150000 });
  await q.getByRole('tab', { name: '🏀 NBA' }).click();
  await q.waitForTimeout(800);
  const qb = await q.evaluate(() => document.body.innerText);
  const ql = (await labels(q, '[aria-label]')).filter((l) => /çeyrek|Q\d/.test(l));
  check(`NBA normal süre: "Q3" yok, "Canlı" var; a11y çeyrek yok (${ql.slice(0, 1)})`, !/Q\d \d/.test(qb) && qb.includes('Canlı') && ql.length === 0);
  await q.goto(`${BASE}/match/9000009102`);
  await q.getByTestId('spoiler-gate').waitFor({ timeout: 60000 });
  const hb = await q.evaluate(() => document.body.innerText);
  check('NBA maç başlığı: "Q3" yok, "Canlı"', !/Q\d \d/.test(hb) && hb.includes('Canlı'));
  await q.context().close();
}

{ // 10) Okuma sırasında (pending) durum etiketi titremez: kapalı modda biten maç baştan sona "MS" (test turu 32 P3)
  const watch = () => {
    window.__labels = new Set();
    new MutationObserver(() => {
      const e = document.querySelector('[aria-label^="Boğaziçi SK"]:not([role="button"])');
      if (e) window.__labels.add(e.innerText.split('\n')[0].trim());
    }).observe(document, { childList: true, subtree: true, characterData: true });
  };
  const p = await page('/', { on: false, init: watch });
  await waitList(p);
  await p.waitForTimeout(500);
  const seen = await p.evaluate(() => [...window.__labels]);
  check(`kapalı mod, yükleme boyunca biten maç etiketi yalnız "MS" (${seen})`, seen.length === 1 && seen[0] === 'MS');
  await p.context().close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
