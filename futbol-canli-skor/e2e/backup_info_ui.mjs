import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL ?? 'http://localhost:8084';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/?mockBackup=1`, { timeout: 180000 });
  const row = page.getByText('Yedek Spor', { exact: true });
  await row.waitFor({ timeout: 150000 });
  const listUrl = page.url();
  const heading = page.getByText('Yedek maç bilgisi', { exact: true });
  const close = page.getByRole('button', { name: 'Kapat', exact: true });
  const modal = heading.locator('xpath=ancestor::*[.//*[@aria-label="Kapat" or normalize-space(.)="Kapat"]][1]');

  for (const action of ['Kapat', 'Escape']) {
    await row.click();
    await heading.waitFor();
    await close.waitFor();
    assert.equal(page.url(), listUrl);
    const content = await modal.innerText();
    assert.match(content, /open\s*football/i);
    assert.match(content, /TSİ/);
    assert.doesNotMatch(content, /\b4(?:\s*[-–—:]\s*|\s+)2\b/);
    if (action === 'Kapat') await close.click();
    else await page.keyboard.press('Escape');
    await heading.waitFor({ state: 'hidden' });
    await row.waitFor();
    assert.equal(page.url(), listUrl);
  }
  console.log('Yedek maç bilgisi OK');
} finally {
  await browser.close();
}
