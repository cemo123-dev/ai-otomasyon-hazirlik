import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.addInitScript(() => localStorage.setItem('skor.onboarding.seen', '1'));
  await page.goto('http://localhost:8085/');
  // Revisit the same fixture through the permanent archive after the original matchday.
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
  if (today !== '2026-12-20') {
    await page.goto('http://localhost:8085/archive?sport=football');
    const more = page.getByText('Daha eski maçları yükle').first();
    await page.getByText(/Tüm tarihler/).waitFor();
    for (let i = 0; i < 20 && !(await page.getByText('19.12.2026').count()); i++) {
      await more.click({timeout:5000});
    }
    await page.getByText('19.12.2026').first().click();
  } else {
    await page.getByRole('tab', { name: /^Dün, / }).click();
    await page.getByRole('tab', { name: /^Biten/ }).click();
  }
  const first = page.getByText(/Leverkusen/).first();
  await first.waitFor({timeout:12000});
  const body = await page.locator('body').innerText();
  console.log(body.slice(-550));
  assert.match(body, /Leverkusen[\s\S]*Frankfurt\s+Gecikmeli ⓘ\s+OpenLigaDB · ODbL\s+4\s+1/);
  await page.getByRole('link', { name: 'OpenLigaDB ODbL 1.0 lisansı' }).first().waitFor({timeout:3000});
  await first.click();
  await page.getByText('Yedek maç bilgisi').waitFor();
  await page.getByText('Kaynak: OpenLigaDB · ODbL 1.0').waitFor({timeout:3000});
  await page.getByText(/AI analizi için yeterli.*AI hazır.*Pro asistanı/).waitFor({timeout:3000});
  await page.getByText('Kapat',{exact:true}).last().click();
  if (today === '2026-12-20') await page.getByTestId('archive-open').click();
  await page.getByTestId('archive-screen').getByText(/Leverkusen/).first().waitFor();
  console.log(await page.getByTestId('archive-count').innerText());
} finally { await browser.close(); }
