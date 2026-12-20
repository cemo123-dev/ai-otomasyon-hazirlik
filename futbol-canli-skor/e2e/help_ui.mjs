import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL ?? 'http://localhost:8084';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', { name, exact: true });
  const heading = name => page.getByRole('heading', { name, exact: true });

  async function checkHelp(trigger, escape) {
    const url = page.url();
    await trigger.click();
    const title = heading('Yardım ve SSS');
    await title.waitFor();
    assert.equal(page.url(), url);
    for (const question of [
      'Skorlar neden gecikebilir?',
      'Yedek liste neyi gösterir?',
      'Bildirim gelmiyorsa ne yapabilirim?',
      'Takiplerimi yeni telefona nasıl taşırım?',
      'Hesabımı nasıl silerim?',
    ]) {
      await heading(question).scrollIntoViewIfNeeded();
    }
    await page.getByText(/yalnızca maç listesini/).waitFor();
    if (escape) await page.keyboard.press('Escape');
    else await button('Yardımı kapat').click();
    await title.waitFor({ state: 'hidden' });
    await trigger.waitFor();
    assert.equal(page.url(), url);
  }

  await page.goto(base + '/?mockStale=1', { timeout: 180000 });
  const banner = page.getByTestId('freshness-banner');
  await banner.waitFor({ timeout: 150000 });
  assert.equal(await banner.getAttribute('role'), 'alert');
  await checkHelp(button('Neden? Skor gecikmesi hakkında yardım'), true);
  await banner.getByLabel('Bandı kapat').click();
  await banner.waitFor({ state: 'hidden' });
  await page.getByLabel('Bildirim ayarları').click();
  await page.waitForURL('**/settings');
  await checkHelp(button('Yardım ve SSS'), false);
  assert.deepEqual(errors, []);
  console.log('N7 yardım: OK');
} finally {
  await browser.close();
}
