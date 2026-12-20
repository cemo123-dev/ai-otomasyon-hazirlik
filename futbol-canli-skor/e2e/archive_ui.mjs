// Döngü 46 • Skor+ • Mock önizlemede futbol ve NBA maç arşivi
import { chromium } from 'playwright-core';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 1100 } });
  page.setDefaultTimeout(10000);
  await page.goto(process.env.BASE_URL ?? 'http://localhost:8084/', { timeout: 180000 });
  await page.getByText('Anadolu Gücü').first().waitFor({ timeout: 150000 });

  const title = page.getByText('Maç arşivi', { exact: true });
  const search = page.getByTestId('archive-search');
  const close = page.getByRole('button', { name: 'Kapat', exact: true });
  async function openArchive() {
    await page.getByRole('tab', { name: 'Biten' }).click();
    await page.getByTestId('archive-open').click();
    await title.waitFor();
    await search.waitFor();
  }
  async function closeArchive() {
    await close.click();
    await title.waitFor({ state: 'hidden' });
    await search.waitFor({ state: 'hidden' });
  }

  await openArchive();
  // Ana listedeki aynı takım arşiv sonucuyla karışmasın.
  const results = page.getByTestId('archive-screen');
  const team = results.getByText('Boğaziçi SK', { exact: true }).first();
  await team.waitFor();
  await search.fill('bogazici');
  await team.waitFor();
  await search.fill('zzxy987654321');
  await team.waitFor({ state: 'hidden' });
  await search.clear();
  await team.waitFor();
  await closeArchive();
  console.log('OK  Futbol arşivi açıldı, arandı, temizlendi ve kapandı.');

  await page.getByRole('tab', { name: '🏀 NBA' }).click();
  await openArchive();
  await closeArchive();
  const time = new Date().toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul' });
  console.log(`OK  NBA arşivi açıldı ve kapandı. ${time} TSİ`);
} finally {
  await browser.close();
}
