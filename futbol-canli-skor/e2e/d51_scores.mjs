// PC smoke check for the December 20 batch on real Supabase data.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport:{width:390,height:920} });
  await page.addInitScript(()=>localStorage.setItem('skor.onboarding.seen','1'));
  await page.goto(process.env.BASE_URL ?? 'http://localhost:8085/');
  const todayKey = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul'}).format(new Date());
  if (todayKey === '2026-12-20') {
  page.setDefaultTimeout(15000);
  const tab = name => page.getByRole('tab',{name});
  await tab(/^Biten/).click();
  await page.getByText('Gençlerbirliği',{exact:true}).first().waitFor();
  const today = await page.locator('body').innerText();
  assert.match(today,/Gençlerbirliği[\s\S]*Çorum FK[\s\S]*?\n2\n1/);
  assert.match(today,/Samsunspor[\s\S]*Gaziantep FK[\s\S]*?\n1\n1/);
  assert.match(today,/Rayo Vallecano[\s\S]*Málaga[\s\S]*?\n3\n2/);
  await tab(/^Dün, /).click();
  await page.getByText('Galatasaray',{exact:true}).first().waitFor();
  const yesterday = await page.locator('body').innerText();
  assert.match(yesterday,/Galatasaray[\s\S]*Alanyaspor[\s\S]*?\n1\n1/);
  await page.getByText('Serie A',{exact:true}).first().waitFor();
  console.log('D51 Süper Lig today + yesterday OK');
  }
  await page.getByTestId('archive-open').click();
  const search=page.getByTestId('archive-search');
  for(const name of ['Gençlerbirliği','Celta Vigo','Frosinone','Auxerre']){
    await search.fill(name);
    await page.getByText(name, {exact:true}).first().waitFor();
    console.log('Archive OK',name);
  }
} finally {await browser.close()}
