import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: {width:390,height:850} });
  page.setDefaultTimeout(10000);
  await page.goto('http://localhost:8085/archive?sport=football');
  const count = page.getByTestId('archive-count');
  const search = page.getByTestId('archive-search');
  await page.getByText('Tüm tarihler').waitFor();
  console.log(await count.innerText());
  for (const league of ['Premier League','Eredivisie','UEFA Şampiyonlar Ligi']) {
    await search.fill(league);
    await page.getByText(league,{exact:true}).first().waitFor();
    await page.getByText('Gecikmeli ⓘ',{exact:true}).first().waitFor();
    console.log(league,await count.innerText());
    assert.ok(Number((await count.innerText()).match(/\d+/)[0])>0);
  }
  await search.fill('zzxy987654321');
  await page.getByText('Daha eski maçları yükle').click();
  await page.getByText('Daha eski maçları yükle').waitFor({state:'hidden'});
  await search.fill('');
  await count.filter({hasText: /· (10[1-9]|1[1-9]\d|[2-9]\d\d) maç/}).waitFor();
  console.log(await count.innerText());
} finally { await browser.close(); }
