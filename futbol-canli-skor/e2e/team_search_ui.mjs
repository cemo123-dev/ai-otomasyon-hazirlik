import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL ?? 'http://localhost:8084';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(10000);
  const search = page.getByLabel('Takım ara', { exact: true });
  const chip = page.getByRole('button', { name: 'Seçimden çıkar: Türkiye', exact: true });
  const checkWidth = async (step) => {
    const width = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    assert.ok(width <= 360, step + ' aşamasında yatay taşma (' + width + ' px)');
  };

  await page.goto(base + '/?onboarding=1', { timeout: 180000 });
  await search.waitFor({ timeout: 150000 });
  await page.getByRole('checkbox').first().waitFor({ timeout: 30000 });
  await search.fill('turkiye');
  const team = page.getByRole('checkbox', { name: /^Türkiye(?:,|$)/ });
  await team.click();
  await chip.waitFor();
  assert.ok(await team.isChecked());
  assert.equal(await search.inputValue(), 'turkiye');
  await checkWidth('Futbol');

  await page.getByRole('tab', { name: /NBA/ }).click();
  await page.getByRole('checkbox', { name: /NBA/ }).first().waitFor();
  assert.equal(await search.inputValue(), '');
  await chip.waitFor();
  await checkWidth('NBA');

  await chip.click();
  await chip.waitFor({ state: 'detached' });
  const submit = page.getByRole('button', { name: 'Devam için takım seç' });
  await submit.waitFor();
  assert.ok(await submit.isDisabled(), 'Seçim kaldırılınca gönderim devre dışı olmalı');
  await checkWidth('Boş seçim');
  console.log('Takım arama ve spor değişimi (360 px) OK');
} finally {
  await browser.close();
}
