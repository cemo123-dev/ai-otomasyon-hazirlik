import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch();
try {
  await Promise.all(['football', 'nba', 'hidden'].map(async mode => {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    if (mode === 'hidden') await page.addInitScript(() => localStorage.setItem('skor.spoiler.v1', '1'));
    await page.goto('http://localhost:8085/archive?sport=' + (mode === 'nba' ? 'nba' : 'football'), { timeout: 60000 });
    await page.getByText('Tüm tarihler', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'AI hazır' }).click();
    await page.getByRole('button', { name: 'AI hazır', pressed: true }).waitFor();
    await page.getByText(/AI Analiz Hazır/).first().click();
    await page.waitForURL(/\/match\//);
    if (mode === 'hidden') {
      await page.getByTestId('spoiler-gate').waitFor();
      assert.equal(await page.getByRole('tab').count(), 0);
      assert.equal(new URL(page.url()).searchParams.has('tab'), false);
    } else {
      await page.getByRole('tab', { name: /AI Taktik/, selected: true }).waitFor();
    }
    await page.close();
  }));
} finally {
  await browser.close();
}
