import { chromium } from 'playwright-core';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => localStorage.setItem('skor.onboarding.seen', '1'));
  await page.goto('http://localhost:8085/', { waitUntil: 'domcontentloaded', timeout: 180000 });

  const tab = name => page.getByRole('tab', { name });
  await tab(/NBA/).click();
  await tab(/^Canlı(?:,|$)/).click();
  await tab(/^Dün, /).click();
  const latest = page.getByTestId('last-results');
  await latest.waitFor({ timeout: 15000 });
  console.log((await latest.innerText()).slice(0, 160));

  const open = page.getByTestId('archive-open');
  await open.waitFor({ state: 'visible' });
  await open.click();

  const archive = page.getByTestId('archive-screen');
  const count = archive.getByTestId('archive-count').filter({ hasText: /^NBA\s*·\s*[1-9]\d* maç(?:\s|$)/u });
  await count.waitFor();
  const date = archive.getByText(/^\d{2}\.\d{2}\.\d{4}$/).first();
  await date.waitFor();
  const team = archive.getByText(/\b(Hawks|Celtics|Nets|Hornets|Bulls|Cavaliers|Mavericks|Nuggets|Pistons|Warriors|Rockets|Pacers|Clippers|Lakers|Grizzlies|Heat|Bucks|Timberwolves|Pelicans|Knicks|Thunder|Magic|76ers|Suns|Trail Blazers|Kings|Spurs|Raptors|Jazz|Wizards)\b/i).first();
  await team.waitFor();
  console.log(await count.innerText(), await date.innerText(), await team.innerText());

  await archive.getByRole('button', { name: 'Kapat', exact: true }).click();
  await archive.waitFor({ state: 'hidden' });
  await open.waitFor();
  console.log('OK  NBA → Canlı → Dün → Maç arşivi → geri');
} finally {
  await browser.close();
}
