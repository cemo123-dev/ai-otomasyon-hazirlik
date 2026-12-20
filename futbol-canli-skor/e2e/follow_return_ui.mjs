// Döngü 43 — Boş Takip filtresinden takım seçimine ve listeye dönüş.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8084';
const b = await chromium.launch();
const errs = [];
try {
  for (const sport of ['⚽ Futbol', '🏀 NBA']) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errs.push(`${sport} ${e.message}`));
    const selected = p.getByRole('tab', { name: sport, exact: true, selected: true });
    const follow = p.getByText('★ Takip', { exact: true });

    await p.goto(BASE, { timeout: 180000 });
    await p.getByText('Boğaziçi SK').first().waitFor({ timeout: 150000 });
    if (sport === '🏀 NBA') await p.getByRole('tab', { name: sport, exact: true }).click();
    await selected.waitFor();
    await follow.click();
    await p.getByText('Takip ettiğin maç yok', { exact: true }).waitFor();
    await p.getByRole('button', { name: 'Takım seç', exact: true }).click();

    await p.waitForURL(url => url.pathname === '/welcome');
    await p.getByText('Takım ekle', { exact: true }).waitFor();
    await selected.waitFor();
    await p.getByRole('button', { name: 'Kapat', exact: true }).click();
    await p.waitForURL(url => url.pathname === '/');
    await follow.waitFor();
    await selected.waitFor();
    if (sport === '⚽ Futbol') {
      await p.getByRole('button', { name: 'Takım seç', exact: true }).click();
      await p.getByRole('checkbox', { name: /^Türkiye,/ }).first().click();
      await p.getByRole('button', { name: 'Takip et (1/5)' }).click();
      await p.waitForURL(url => url.pathname === '/');
      await p.getByText('İskoçya', { exact: true }).first().waitFor({ timeout: 5000 });
      await p.getByText('Boğaziçi SK', { exact: true }).first().waitFor({ state: 'hidden', timeout: 5000 });
      console.log('Seçimden sonra yalnız takip edilen maçlar: OK');
    }
    await p.close();
    console.log(`${sport} Takip → Takım seç → liste: OK`);
  }
  assert.deepEqual(errs, []);
} finally {
  await b.close();
}
