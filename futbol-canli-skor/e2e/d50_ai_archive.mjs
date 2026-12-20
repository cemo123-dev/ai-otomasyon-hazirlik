import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const sport of ['football', 'nba']) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    page.setDefaultTimeout(8000);
    await page.goto('http://localhost:8085/archive?sport=' + sport, { timeout: 45000 });
    const search = page.getByTestId('archive-search');
    const filter = pressed => page.getByRole('button', { name: 'AI hazır', pressed });
    const backup = page.getByText(/Gecikmeli/).first();

    await page.getByText(/Pro taktik asistanı/).waitFor();
    const count = page.getByTestId('archive-count');
    await page.getByText('Tüm tarihler', { exact: true }).waitFor();
    if (sport === 'football') await backup.waitFor();
    const total = await count.innerText();
    await filter(false).click();
    await filter(true).waitFor();
    await backup.waitFor({ state: 'hidden' });
    await page.getByText(/AI Analiz Hazır/).first().waitFor();
    const ready = Number((await count.innerText()).match(/\d+/)[0]);
    assert.ok(ready > 0 && ready < Number(total.match(/\d+/)[0]));
    console.log(sport, total, ready);
    await search.fill('zzxy987654321');
    await page.getByText('Filtreleri temizle').click();
    await filter(false).waitFor();

    assert.equal(await search.inputValue(), '');
    await page.getByText(total, {exact:true}).waitFor();
    if (sport === 'football') {
      await backup.click();
      await page.getByRole('button', { name: 'AI analizi hazır maçları aç' }).click();
      await filter(true).waitFor();
      await page.getByText(/AI Analiz Hazır/).first().waitFor();
      assert.equal(Number((await count.innerText()).match(/\d+/)[0]), ready);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
