import { chromium } from 'playwright-core';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript(() => localStorage.setItem('skor.onboarding.seen', '1'));
  await page.goto((process.env.BASE_URL ?? 'http://localhost:8084') + '/', { timeout: 180000 });
  const tab = name => page.getByRole('tab', { name }).click();
  async function checkScope(scope) {
    await page.getByRole('button', { name: 'Maç ara' }).click();
    await page.getByText(scope + ' listesinde aranıyor').waitFor();
    await page.getByRole('button', { name: 'Aramayı kapat' }).click();
  }

  await tab(/^Canlı(?:,|$)/);
  await tab(/^Dün,/);
  await page.getByText('Karadeniz Spor', { exact: true }).first().waitFor();
  await checkScope('Dün · Tümü');
  await tab(/^Biten$/);
  await tab(/^Yarın,/);
  await checkScope('Yarın · Tümü');
  await tab(/^Takip$/);
  await tab(/^Dün,/);
  await checkScope('Dün · Takip');
  console.log('OK  Gün değişiminde maç filtreleri');
} finally {
  await browser.close();
}
