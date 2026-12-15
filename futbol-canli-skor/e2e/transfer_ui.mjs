// Döngü 33 F14 "Takiplerini yeni telefona taşı": Ayarlar kartı — kod oluşturma (biçim, uyarı, yenisi öncekini
// değiştirir), kod girme (kendi kodu / süresi dolmuş / kullanılmış / ok → takipler ve bildirim ayarları yenilenir),
// kaba kuvvet sınırı, 0031 yok (?transfer=0), üretim sınırı (?transfer=limit), 360 px + x1.3 yazı.
// Mock kodları (Döngü 34: 10 karakter): KARTA-23456 ok, EXPDA-23456 expired, USEDA-23456 used (src/lib/data/mockSource.ts).
// Döngü 34 tasarım tur 14: Kopyala (T14-2), kicker TAŞIMA (T14-1), uyarı kod kutusunun hemen altında (T14-3),
// pasif Taşı renkli (T14-4), başarıda "eski telefon da tutar" notu; ?transfer=busy genel sınır.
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
  // Pano yakalanır (headless izin yok): navigator.clipboard.writeText → __copied
  await p.addInitScript(() => {
    globalThis.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { globalThis.__copied.push(t); return Promise.resolve(); } }, configurable: true });
  });
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  await p.getByTestId('transfer-card').waitFor({ timeout: 150000 });
  await p.getByTestId('transfer-card').scrollIntoViewIfNeeded();
  return p;
};
const result = async (p) => {
  await p.getByTestId('transfer-result').waitFor({ timeout: 5000 }).catch(() => {});
  return (await p.getByTestId('transfer-result').count()) ? (await p.getByTestId('transfer-result').innerText()).trim() : '';
};
const enter = async (p, code) => {
  await p.getByTestId('transfer-input').fill(code);
  await p.getByTestId('transfer-redeem').click();
  await p.waitForTimeout(400);
  return result(p);
};

{ // 1) Kod oluşturma + kod girme yolları
  const p = await page('/settings');
  check('kart başlığı "Takiplerini yeni telefona taşı"', (await p.getByText('Takiplerini yeni telefona taşı').count()) === 1);
  check('T14-1: kicker TAŞIMA', (await p.getByText('TAŞIMA', { exact: true }).count()) === 1);
  const off = await p.getByTestId('transfer-redeem').evaluate((el) => {
    const t = [...el.querySelectorAll('div[dir="auto"]')].find((x) => x.textContent === 'Taşı');
    return { bg: getComputedStyle(el).backgroundColor, op: getComputedStyle(el).opacity, c: t ? getComputedStyle(t).color : null };
  });
  check(`T14-4: pasif Taşı renkli (surfaceAlt + textDim, opaklık 1) ${JSON.stringify(off)}`,
    off.bg === 'rgb(24, 32, 43)' && off.op === '1' && off.c === 'rgb(125, 138, 156)');
  check('Pro taşınmaz diye söyler', (await p.getByText('Pro aboneliği taşınmaz', { exact: false }).count()) === 1);
  const cardText = await p.getByTestId('transfer-card').innerText();
  check('yasak ifade yok (yedek / bulut / güvende)', !/yedek|bulut|güvende/i.test(cardText));
  await p.getByRole('button', { name: 'Taşıma kodu oluştur' }).click();
  await p.getByTestId('transfer-code').waitFor({ timeout: 5000 });
  const code1 = (await p.getByTestId('transfer-code').innerText()).trim();
  check(`kod "ABCDE-FGHJK" biçimi (10 karakter), karışan harf yok (${code1})`, /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/.test(code1));
  const gap = await p.evaluate(() => {
    const code = document.querySelector('[data-testid="transfer-code"]');
    const warn = document.querySelector('[data-testid="transfer-warn"]');
    const box = code?.parentElement?.getBoundingClientRect();
    return box && warn ? warn.getBoundingClientRect().top - box.bottom : null;
  });
  check(`T14-3: uyarı kod kutusunun hemen altında (aralık ${gap} px ≤ 8)`, gap !== null && gap >= 0 && gap <= 8);
  const cb = await p.getByTestId('transfer-copy').boundingBox();
  check(`T14-2: Kopyala düğmesi ≥ 44 px (${cb?.height})`, (cb?.height ?? 0) >= 44);
  await p.getByRole('button', { name: 'Taşıma kodunu kopyala' }).click();
  await p.waitForTimeout(200);
  check('T14-2: kod panoya "ABCDE-FGHJK" biçiminde kopyalandı', (await p.evaluate(() => globalThis.__copied))?.[0] === code1);
  check('T14-2: geri bildirim "Kopyalandı ✓"', (await p.getByText('Kopyalandı ✓').count()) === 1);
  check('uyarı: kimseyle paylaşma', (await p.getByText('Bu kodu kimseyle paylaşma; takiplerini kopyalar.').count()) === 1);
  check('son geçerlilik + tek kullanımlık', (await p.getByText(/Son geçerlilik: \d{1,2} \S+ \d{2}:\d{2} \(TSİ\) · tek kullanımlık/).count()) === 1);
  check('a11y: kod harf harf okunur', (await p.getByTestId('transfer-code').getAttribute('aria-label'))?.startsWith('Taşıma kodu M Y K D A'));
  await p.getByRole('button', { name: 'Yeni kod oluştur' }).click();
  await p.waitForTimeout(400);
  const code2 = (await p.getByTestId('transfer-code').innerText()).trim();
  check('yeni kod öncekinden farklı + "önceki geçersiz" notu', code2 !== code1 && (await p.getByText('önceki kod geçersiz olur', { exact: false }).count()) === 1);
  await p.screenshot({ path: OUT + 'tr1-kod.png' });
  // Kod girme
  check('geçersiz uzunlukta "Taşı" kapalı', await (async () => { await p.getByTestId('transfer-input').fill('ABC'); return p.getByTestId('transfer-redeem').isDisabled(); })());
  await p.getByTestId('transfer-input').fill('ab0');
  check('alfabe dışı harf ipucu', (await p.getByText('Kodlarda 0, 1, I, L ve O harfi yoktur.').count()) === 1);
  await p.getByTestId('transfer-input').fill('karta23456');
  check('yazarken büyük harf + tire', (await p.getByTestId('transfer-input').inputValue()) === 'KARTA-23456');
  check('kendi kodu → self', (await enter(p, code2)).includes('bu telefonda oluşturuldu'));
  check('süresi dolmuş', (await enter(p, 'expda-23456')).includes('süresi dolmuş'));
  check('kullanılmış', (await enter(p, 'USEDA 23456')).includes('kullanılmış'));
  check('bilinmeyen kod', (await enter(p, 'ABCDE-FGHJK')).includes('Kod bulunamadı'));
  const ok = await enter(p, 'karta-23456');
  check(`ok metni + eski telefon notu (${ok})`, ok === 'Takiplerin bu telefona taşındı: 1 takım, 1 maç ve bildirim ayarların. Eski telefon da takipleri tutmaya devam eder.');
  check('giriş temizlendi', (await p.getByTestId('transfer-input').inputValue()) === '');
  await p.waitForTimeout(500);
  check('takip edilen takımlar yenilendi (Olympique Riviera)', (await p.getByText('Olympique Riviera').count()) > 0);
  check('bildirim ayarları yeniden okundu (Maç Başladı kapalı)', !(await p.getByRole('switch', { name: '⚽ Maç Başladı' }).isChecked()));
  check('sessiz saat 22:00–07:00 geldi', (await p.getByTestId('quiet-summary').count()) === 1
    && (await p.getByTestId('quiet-summary').innerText()).includes('22:00–07:00'));
  check('aynı kod ikinci kez → kullanılmış', (await enter(p, 'KARTA-23456')).includes('kullanılmış'));
  await p.screenshot({ path: OUT + 'tr2-tasindi.png', fullPage: true });
  await p.close();
}

{ // 2) Kaba kuvvet: 10 hatadan sonra sınır
  const p = await page('/settings');
  const codes = 'ABCDEFGHJK'.split('').map((c) => `${c.repeat(5)}-${c.repeat(5)}`);
  let allInvalid = true;
  for (const c of codes) allInvalid = allInvalid && (await enter(p, c)).includes('Kod bulunamadı');
  check('10 hatalı kod → bulunamadı', allInvalid);
  check('11. deneme (doğru kod da) → 24 saat sınırı', (await enter(p, 'KARTA-23456')).includes('Çok fazla hatalı deneme'));
  await p.close();
}

{ // 3) 0031 yok: ilk istekte kart kalkar; üretim sınırı metni
  const p = await page('/settings?transfer=0');
  await p.getByRole('button', { name: 'Taşıma kodu oluştur' }).click();
  await p.getByTestId('transfer-card').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  check('?transfer=0: kart gizlendi', (await p.getByTestId('transfer-card').count()) === 0);
  await p.close();
  const q = await page('/settings?transfer=limit');
  await q.getByRole('button', { name: 'Taşıma kodu oluştur' }).click();
  await q.waitForTimeout(400);
  check('?transfer=limit: üretim sınırı metni', (await q.getByText('Bugün çok fazla kod oluşturdun', { exact: false }).count()) === 1);
  await q.close();
  const w = await page('/settings?transfer=busy');
  check('?transfer=busy: genel sınır metni (doğru kod da)', (await enter(w, 'KARTA-23456')).includes('geçici olarak kapalı'));
  await w.close();
}

{ // 4) 360 px + x1.3: kart metinleri kırpılmıyor, giriş satırı taşmıyor
  const p = await page('/settings', 360);
  await p.getByRole('button', { name: 'Taşıma kodu oluştur' }).click();
  await p.getByTestId('transfer-code').waitFor({ timeout: 5000 });
  await scaleFonts(p, 1.3, { inputs: false });
  await p.waitForTimeout(300);
  const r = await p.getByTestId('transfer-card').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const over = [...el.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > box.right + 1);
    const clip = [...el.querySelectorAll('div[dir="auto"]')].some((t) => getComputedStyle(t).textOverflow === 'ellipsis' && t.scrollWidth > t.clientWidth + 1);
    return { over, clip };
  });
  check('x1.3: taşma yok', !r.over);
  check('x1.3: kırpılan metin yok', !r.clip);
  await p.screenshot({ path: OUT + 'tr3-360-x1.3.png' });
  await p.close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
