import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:360,height:800}});
  const html = readFileSync('live-web/index.html','utf8');
  await page.route('https://skorplus-canli.expo.app/**', r=>r.fulfill({contentType:'text/html',body:html}));
  let calls=0;
  await page.route('**/live-centre?league=*', r=>{
    calls++;
    if (calls===1) return r.fulfill({status:202,json:{}});
    if (calls>2) return r.fulfill({status:503,json:{}});
    const at=Date.now();
    const fixture={home:'A',away:'B',time:new Date(at-600000).toISOString(),score:'1 – 0'};
    return r.fulfill({json:{at,rows:[
      {...fixture,status:'finished'},
      {...fixture,status:'live',observedAt:at-76000},
      {...fixture,status:'live',observedAt:at-73000},
    ]}});
  });
  await page.goto('https://skorplus-canli.expo.app/');
  await page.waitForSelector('article.live',{timeout:4500});
  assert.equal(await page.locator('article').count(),2);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('p:has-text("alınamadı")',{timeout:2500});
  await page.waitForSelector('article.live',{state:'detached',timeout:3500});
  assert.equal(await page.locator('article').count(),1);
  await page.click('nav a[href="#bundesliga"]');
  await page.waitForSelector('article',{state:'detached',timeout:2000});
  console.log('OK: 202, expiry, 503 retention, league switch');
} finally { await browser.close(); }
