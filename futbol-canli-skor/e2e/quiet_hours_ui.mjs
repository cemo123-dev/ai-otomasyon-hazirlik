// Döngü 31 N2 "Sessiz saatler": ayarlar satırı (aç/kapa, 30 dk adımlı başlangıç/bitiş, özet, kayıt),
// 0030'suz sunucu (?quiet=0) satırı gizler, dar ekranda taşma yok. Kayıtlı tercih globalThis.__skorPrefs ile okunur.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const OUT = 'e2e/shots/'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const errs = [];
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`); };
const page = async (path, width = 390) => {
  const p = await b.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  return p;
};
const saved = (p) => p.evaluate(() => globalThis.__skorPrefs);
const val = async (p, id) => (await p.getByTestId(`quiet-${id}-value`).innerText()).trim();

{ // 1) Varsayılan kapalı; açınca 23:00–08:00 adımları görünür ve kaydedilir
  const p = await page('/settings');
  await p.getByTestId('quiet-hours').waitFor({ timeout: 150000 });
  const sw = p.getByRole('switch', { name: 'Sessiz Saatler' });
  check('varsayılan kapalı', !(await sw.isChecked()));
  check('kapalıyken adım düğmeleri yok', (await p.getByTestId('quiet-start-value').count()) === 0);
  check('kapsam metni: maç başladı, alarmlar, sabah özeti', (await p.getByText('maç başladı, alarmlar ve sabah özeti', { exact: false }).count()) > 0);
  await sw.click();
  await p.getByTestId('quiet-start-value').waitFor({ timeout: 5000 });
  check('açınca 23:00 / 08:00', (await val(p, 'start')) === '23:00' && (await val(p, 'end')) === '08:00');
  check('özet "23:00–08:00 (9 sa) · Türkiye saati"', (await p.getByTestId('quiet-summary').innerText()).includes('23:00–08:00 (9 sa) · Türkiye saati'));
  // Tasarım tur 13 T13-1: özet text renginde (#E8EDF3), üstünde boşluk; T13-2 kısa ikinci cümle
  const sumStyle = await p.getByTestId('quiet-summary').evaluate((el) => ({ c: getComputedStyle(el).color, mt: parseFloat(getComputedStyle(el).marginTop) }));
  check(`T13-1: özet rengi text ${sumStyle.c}`, sumStyle.c === 'rgb(232, 237, 243)');
  check(`T13-1: özet üst boşluğu > 0 (${sumStyle.mt})`, sumStyle.mt > 0);
  check('T13-2: "Kaçan bildirim sonra gelmez."', (await p.getByText('Kaçan bildirim sonra gelmez.', { exact: false }).count()) === 1
    && (await p.getByText('Sessizde kaçan', { exact: false }).count()) === 0);
  await p.waitForTimeout(300);
  let s = await saved(p);
  check('kaydedildi: quiet_enabled true, 1380/480', s?.quiet_enabled === true && s.quiet_start === 1380 && s.quiet_end === 480);
  check('diğer tercihler korunur', s?.kickoff === true && s?.nba_digest === true);
  // 30 dk adımlar; hızlı art arda dokunuşlar sırayla kaydedilir
  await p.getByTestId('quiet-start-minus').click();
  await p.getByTestId('quiet-start-minus').click();
  await p.getByTestId('quiet-end-plus').click();
  await p.waitForTimeout(400);
  check('başlangıç 22:00, bitiş 08:30', (await val(p, 'start')) === '22:00' && (await val(p, 'end')) === '08:30');
  s = await saved(p);
  check('son kayıt 1320 / 510', s?.quiet_start === 1320 && s.quiet_end === 510);
  check('özet 10 sa 30 dk', (await p.getByTestId('quiet-summary').innerText()).includes('22:00–08:30 (10 sa 30 dk)'));
  // gece yarısı sarması: bitiş 00:00'dan geri → 23:30
  for (let i = 0; i < 17; i++) await p.getByTestId('quiet-end-minus').click();
  check('bitiş 00:00', (await val(p, 'end')) === '00:00');
  await p.getByTestId('quiet-end-minus').click();
  check('bitiş 23:30 (gece yarısı sarması)', (await val(p, 'end')) === '23:30');
  // başlangıçla çakışma atlanır (boş aralık olmaz): başlangıç 22:00 → bitiş 22:30'dan geri 21:30'a
  await p.getByTestId('quiet-end-minus').click();
  check('bitiş 23:00', (await val(p, 'end')) === '23:00');
  await p.getByTestId('quiet-end-minus').click();
  await p.getByTestId('quiet-end-minus').click();
  check('başlangıçla çakışma atlandı (22:00 değil 21:30)', (await val(p, 'end')) === '21:30');
  const ab = await p.getByRole('button', { name: 'Başlangıç 30 dakika erken' }).count();
  check('a11y: adım düğmesi etiketleri', ab === 1);
  await p.screenshot({ path: OUT + 'q1-sessiz-saatler.png' });
  await sw.click();
  await p.waitForTimeout(300);
  s = await saved(p);
  check('kapatınca kaydedildi, aralık korunur', s?.quiet_enabled === false && s.quiet_start === 1320 && s.quiet_end === 1290);
  check('kapatınca adımlar gizli', (await p.getByTestId('quiet-start-value').count()) === 0);
  await p.close();
}

{ // 2) 0030'suz sunucu: satır çizilmez, diğer anahtarlar çalışır
  const p = await page('/settings?quiet=0');
  await p.getByText('🌅 Sabah NBA Özeti').waitFor({ timeout: 150000 });
  await p.waitForTimeout(500);
  check('?quiet=0: sessiz saat satırı yok', (await p.getByTestId('quiet-hours').count()) === 0);
  await p.getByRole('switch', { name: '⚽ Maç Başladı' }).click();
  await p.waitForTimeout(300);
  const s = await saved(p);
  check('?quiet=0: diğer tercih kaydedilir, quiet null kalır', s?.kickoff === false && s.quiet_enabled === null);
  await p.close();
}

{ // 3) Dar ekran (320) + büyük yazı yok: taşma yok
  const p = await page('/settings', 320);
  await p.getByTestId('quiet-hours').waitFor({ timeout: 150000 });
  await p.getByRole('switch', { name: 'Sessiz Saatler' }).click();
  await p.getByTestId('quiet-start-value').waitFor({ timeout: 5000 });
  const over = await p.getByTestId('quiet-hours').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [...el.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > r.right + 1);
  });
  check('320 px: satır taşmıyor', !over);
  await p.screenshot({ path: OUT + 'q2-sessiz-saatler-320.png' });
  await p.close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
