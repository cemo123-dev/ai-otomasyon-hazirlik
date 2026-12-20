// Döngü 37: kart varsayılan TEK SATIR (T16-3) → dokununca açılır, durum oturum içinde; "Attı · Yedi" (T16-1); bayat
// kartta başlık takım adı (T16-2); PEN → rozet "B" + ayrı küçük "pen." (Döngü 38 T17-4: rozet sabit genişlik); ?teamweekfull=1 → "eksik olabilir"; 360 x1.3'te ilk maç görünür.
// F15 "Takımının haftası" kartı (Döngü 36; push yok). ?teamweek=1 → Olympique Riviera takipte, son 7 günde 3 biten maç
// (1-3 M, 0-0 B, 2-1 G) + sıradaki 9007 (Stade Armorique, iç saha). ?teamweek=stale → 3 gün önce NS kalmış maç → nötr
// not, yarım özet yok. Takım takibi yok → kart yok. Satır maç ekranını açar. NBA'ye geçince futbol kartı kalkar.
// 360 px + x1.3: kırpılma yok, dokunma alanı ≥ 44. ?mockFail=teamweek → kart sessizce gizli, liste etkilenmez.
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
  const p = await b.newPage({ viewport: { width, height: 1100 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`${path}: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}${path}`, { timeout: 180000 });
  await p.getByRole('tab', { name: '⚽ Futbol' }).waitFor({ timeout: 150000 });
  return p;
};
const card = (p) => p.getByTestId('team-week-card');

{ // 1) Kart içeriği
  const p = await page('/?teamweek=1');
  await card(p).waitFor({ timeout: 20000 }).catch(() => {});
  check('kart görünür', (await card(p).count()) === 1);
  const tg = p.getByTestId('team-week-toggle');
  const collapsed = (await tg.innerText()).replace(/\s+/g, ' ');
  check(`daraltılmış tek satır "${collapsed}"`, collapsed === 'Olympique Riviera 1G 1B 1M ▾' && (await p.getByTestId('team-week-body').count()) === 0);
  check('daraltılmış: aria-expanded false + tam a11y cümlesi', (await tg.getAttribute('aria-expanded')) === 'false'
    && (await tg.getAttribute('aria-label')) === 'Olympique Riviera, takımının haftası. Son 7 gün: 1 galibiyet, 1 beraberlik, 1 mağlubiyet. Atılan gol 3, yenilen 4.');
  const h = (await card(p).boundingBox())?.height ?? 999;
  check(`daraltılmış kart yüksekliği ≤ 60 (${Math.round(h)})`, h <= 60);
  await tg.click();
  await p.getByTestId('team-week-body').waitFor({ timeout: 5000 }).catch(() => {});
  check('dokununca açılır (aria-expanded true, ▴)', (await tg.getAttribute('aria-expanded')) === 'true' && (await tg.innerText()).includes('▴'));
  const txt = (await card(p).innerText().catch(() => '')).replace(/\s+/g, ' ');
  const sum = (await p.getByTestId('team-week-summary').textContent()) ?? '';
  check(`özet "${sum}" (T16-1)`, sum === 'Son 7 gün · Attı 3 · Yedi 4');
  const rows = await p.locator('[data-testid^="team-week-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  check(`3 maç, eskiden yeniye (${rows})`, JSON.stringify(rows) === '["team-week-row-9601","team-week-row-9602","team-week-row-9603"]');
  const r1 = (await p.getByTestId('team-week-row-9601').innerText()).replace(/\s+/g, ' ');
  const r2 = (await p.getByTestId('team-week-row-9602').innerText()).replace(/\s+/g, ' ');
  check(`satır 1 "${r1}"`, r1 === 'M vs Stade Armorique 1-3');
  check(`satır 2 "${r2}" (deplasman, kendi golü önce)`, r2 === 'B @ Massif Central FC 0-0');
  check('satır a11y', (await p.getByTestId('team-week-row-9603').getAttribute('aria-label')) === 'galibiyet: Olympique Riviera 2-1 Port Lumière, ayrıntı için dokun');
  const nx = (await p.getByTestId('team-week-next').textContent().catch(() => '')) ?? '';
  check(`sıradaki "${nx}"`, /^Sıradaki: (Bugün|Yarın) \d{2}:\d{2} · vs Stade Armorique$/.test(nx));
  check('yasaklı ifade yok (oyuncusu / sezon / wrapped)', !/oyuncusu|sezon|wrapped/i.test(txt));
  await p.screenshot({ path: OUT + 'tw1-kart.png' });
  // satıra dokun → maç ekranı (liste dışı maç da açılır)
  await p.getByTestId('team-week-row-9603').click();
  await p.waitForURL(/\/match\/9603/, { timeout: 15000 }).catch(() => {});
  check('satır maç ekranını açar', /\/match\/9603/.test(p.url()));
  await p.getByText('Port Lumière').first().waitFor({ timeout: 15000 }).catch(() => {});
  check('maç ekranı yüklendi', (await p.getByText('Port Lumière').count()) > 0);
  await p.goBack();
  await p.getByTestId('team-week-toggle').waitFor({ timeout: 15000 }).catch(() => {});
  check('geri dönünce açık kalır (oturum içi)', (await p.getByTestId('team-week-toggle').getAttribute('aria-expanded').catch(() => null)) === 'true');
  await p.close();
}

{ // 2) 360 px + x1.3 (T16-3: daraltılmış kart ilk canlı maçı ekran dışına itmez; açıkken de kırpılma yok)
  const p = await b.newPage({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => errs.push(`360: PAGEERROR ${e.message}`));
  await p.goto(`${BASE}/?teamweek=1`, { timeout: 180000 });
  await card(p).waitFor({ timeout: 150000 });
  await scaleFonts(p, 1.3, { inputs: false });
  await p.waitForTimeout(300);
  const first = await p.getByText('Anadolu Gücü').first().boundingBox();
  check(`daraltılmış x1.3: ilk canlı maç ekranda (alt ${Math.round(first?.y + first?.height)} ≤ 740)`, !!first && first.y + first.height <= 740);
  const head = await p.getByTestId('team-week-toggle').evaluate((el) => ({ h: el.getBoundingClientRect().height, clip: [...el.querySelectorAll('div[dir="auto"]')].some((t) => t.scrollHeight > t.clientHeight + 2) }));
  check(`daraltılmış satır ≥ 44 ve tek satır (${head.h})`, head.h >= 44 && head.h < 70 && !head.clip);
  await p.getByTestId('team-week-toggle').click();
  await p.getByTestId('team-week-body').waitFor({ timeout: 5000 });
  await scaleFonts(p, 1.3, { inputs: false });
  await p.waitForTimeout(300);
  const r = await card(p).evaluate((el) => {
    const clipped = [...el.querySelectorAll('div[dir="auto"]')].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent);
    const box = el.getBoundingClientRect();
    const over = [...el.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > box.right + 1);
    const hits = [...el.querySelectorAll('[role="button"]')].map((x) => x.getBoundingClientRect().height);
    return { clipped, over, minHit: Math.min(...hits), n: hits.length };
  });
  check(`x1.3: kırpılan metin yok (${r.clipped})`, r.clipped.length === 0);
  check('x1.3: kart dışına taşma yok', !r.over);
  check(`dokunma alanları ≥ 44 (${r.n} öğe, en küçük ${r.minHit})`, r.n === 5 && r.minHit >= 44);
  await p.screenshot({ path: OUT + 'tw2-360-x1.3.png' });
  await p.close();
}

{ // 3) Bayat veri → nötr not, özet yok
  const p = await page('/?teamweek=stale');
  await p.getByTestId('team-week-stale').waitFor({ timeout: 20000 }).catch(() => {});
  check('bayat: nötr not görünür', (await p.getByTestId('team-week-stale').count()) === 1);
  check('bayat: özet kartı yok', (await card(p).count()) === 0);
  const t = (await p.getByTestId('team-week-stale').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`bayat metni "${t}" (T16-2: kicker kısa, takım adı başlıkta)`, t.startsWith('TAKIMININ HAFTASI Olympique Riviera') && !t.includes('·') && t.includes('Son maç sonuçları henüz güncellenmedi. Haftalık özet veri gelince görünür.'));
  const title = await p.getByTestId('team-week-stale').evaluate((el) => { const d = [...el.querySelectorAll('div[dir="auto"]')].find((x) => x.textContent === 'Olympique Riviera'); return d ? parseFloat(getComputedStyle(d).fontSize) : 0; });
  check(`bayat: takım adı başlık boyutunda (${title})`, title >= 17);
  const color = await p.getByTestId('team-week-stale').evaluate((el) => getComputedStyle([...el.querySelectorAll('div[dir="auto"]')].find((x) => x.textContent.startsWith('Son maç'))).color);
  check(`bayat: soluk metin (turuncu/kırmızı değil) ${color}`, color === 'rgb(138, 151, 168)');
  await p.screenshot({ path: OUT + 'tw3-bayat.png' });
  await p.close();
}

{ // 4) Takım takibi yok → kart yok; NBA'ye geçince futbol kartı kalkar; hata → gizli, liste çalışır
  const p = await page('/');
  await p.waitForTimeout(1500);
  check('takip yok: kart yok', (await card(p).count()) === 0 && (await p.getByTestId('team-week-stale').count()) === 0);
  await p.close();
  const q = await page('/?teamweek=1');
  await card(q).waitFor({ timeout: 20000 });
  await q.getByRole('tab', { name: '🏀 NBA' }).click();
  await q.waitForTimeout(800);
  check('NBA sekmesi: futbol takımı kartı yok', (await card(q).count()) === 0);
  await q.getByRole('tab', { name: '⚽ Futbol' }).click();
  await card(q).waitFor({ timeout: 10000 }).catch(() => {});
  check('futbola dönünce kart geri', (await card(q).count()) === 1);
  // başka gün (Yarın) seçilince kart yok
  const tomorrow = q.getByRole('tab', { name: /Yarın/ }).first();
  if (await tomorrow.count()) {
    await tomorrow.click();
    await q.waitForTimeout(500);
    check('Yarın şeridinde kart yok', (await card(q).count()) === 0);
  }
  await q.close();
  const r = await page('/?teamweek=1&mockFail=teamweek');
  await r.getByText('Anadolu Gücü').first().waitFor({ timeout: 20000 }).catch(() => {});
  await r.waitForTimeout(1000);
  check('hata: kart sessizce gizli, liste duruyor', (await card(r).count()) === 0 && (await r.getByTestId('team-week-stale').count()) === 0 && (await r.getByText('Anadolu Gücü').count()) > 0);
  await r.close();
}

{ // 5) PEN → rozet "B", ayrı "pen." etiketi (T17-4); satır sınırına ulaşınca "eksik olabilir"
  const p = await page('/?teamweek=pen');
  await card(p).waitFor({ timeout: 20000 });
  if ((await p.getByTestId('team-week-toggle').getAttribute('aria-expanded')) !== 'true') await p.getByTestId('team-week-toggle').click();
  await p.getByTestId('team-week-row-9602').waitFor({ timeout: 5000 }).catch(() => {});
  const r = (await p.getByTestId('team-week-row-9602').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`PEN satırı "${r}"`, r === 'B @ Massif Central FC pen. 1-1');
  check('T17-4: "pen." ayrı etiket', ((await p.getByTestId('team-week-pen-9602').textContent().catch(() => '')) ?? '') === 'pen.');
  const geo = await p.evaluate(() => [9601, 9602, 9603].map((id) => {
    const row = document.querySelector(`[data-testid="team-week-row-${id}"]`);
    const [badge, opp] = row.children;
    return { bw: Math.round(badge.getBoundingClientRect().width), ox: Math.round(opp.getBoundingClientRect().left) };
  }));
  check(`T17-4: rozetler aynı genişlikte, rakip sütunu hizalı (${JSON.stringify(geo)})`, geo.every((g) => g.bw === geo[0].bw && g.ox === geo[0].ox));
  check('PEN a11y: kazanan bilinmiyor', ((await p.getByTestId('team-week-row-9602').getAttribute('aria-label')) ?? '').startsWith('penaltılarla bitti, kazanan bilgisi yok:'));
  check('PEN yokken "eksik olabilir" yok', (await p.getByTestId('team-week-partial').count()) === 0);
  await p.close();
  const q = await page('/?teamweek=1&teamweekfull=1');
  await card(q).waitFor({ timeout: 20000 });
  if ((await q.getByTestId('team-week-toggle').getAttribute('aria-expanded')) !== 'true') await q.getByTestId('team-week-toggle').click();
  await q.getByTestId('team-week-partial').waitFor({ timeout: 5000 }).catch(() => {});
  check('kesilmiş liste: "Liste eksik olabilir" notu', ((await q.getByTestId('team-week-partial').textContent().catch(() => '')) ?? '').startsWith('Liste eksik olabilir'));
  check('kesilmiş liste: a11y etiketinde de', ((await q.getByTestId('team-week-toggle').getAttribute('aria-label')) ?? '').endsWith('Liste eksik olabilir.'));
  await q.close();
}

console.log('hatalar:', errs.length ? errs : 'yok');
await b.close();
if (fails || errs.length) process.exit(1);
