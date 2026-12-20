import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:390,height:930}});
  await page.addInitScript(() => localStorage.setItem('skor.onboarding.seen','1'));
  let main = 0, backups = 0;
  const now = Date.now();
  const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul'}).format(now);
  const real = process.env.REAL_D52 === '1';
  await page.route('**/rest/v1/matches?*', async route => {
    main++;
    await route.fulfill({status:400,json:{message:'Simulated unavailable primary'}});
  });
  await page.route('**/rest/v1/football_backup?*', async route => {
    backups++;
    if (real) return route.continue();
    const match = {sport_type:'football',fixture_id:-17,league_id:203,league_country:'Türkiye',
      league_priority:1,league_name:'Süper Lig',home_team:'Yedek SK',away_team:'Konuk FK',
      home_score:3,away_score:0,status_short:'FT',backup_source:'verified',
      kickoff_at:new Date(now-86400000).toISOString()};
    await route.fulfill({json:[{fixtures:[match],fetched_at:new Date(now).toISOString()}]});
  });
  await page.goto(process.env.BASE_URL ?? 'http://localhost:8085/');
  await page.getByRole('tab',{name:/^Dün,/}).click();
  if(real) assert.equal(day,'2026-12-21');
  for (const name of real ? ['Beşiktaş','Alavés','Getafe'] : ['Yedek SK']) {
    await page.getByText(name,{exact:true}).first().waitFor({timeout:15000});
  }
  assert.ok(main && backups);
  console.log('Backup visible after primary error', {main,backups,real});
} finally {await browser.close()}
