// Virtual clock: first visitor sees a snapshot aged 70s, then a goal arrives 1s later.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync(process.argv[2] ?? 'live-web/index.html','utf8');
const browser=await chromium.launch();
try {
 const page=await browser.newPage();
 const start=Date.UTC(2026,11,22,12);
 await page.clock.install({time:start-10000});
 await page.clock.pauseAt(start);
 const timeline=[];
 await page.route('https://skorplus-canli.expo.app/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await page.route('**/live-centre?league=*',async r=>{
   const t=await page.evaluate(()=>Date.now())-start;
   timeline.push(t);
   if (timeline.length===2) return r.fulfill({status:202,json:{}});
   const at=timeline.length===1?start-70000:start+t;
   return r.fulfill({json:{at,refreshMs:at+75250-start-t,
    rows:[{status:'live',home:'A',away:'B',time:new Date(start-600000).toISOString(),score:t>=1000?'1 – 0':'0 – 0',observedAt:at}]}});
 });
 await page.goto('https://skorplus-canli.expo.app/');
 await page.locator('article:has-text("0 – 0")').waitFor();
 const expected=process.argv[2]?76000:5250;
 await page.clock.runFor(expected);
 await page.locator('p:has-text("hazırlanıyor")').waitFor({timeout:3000});
 await page.clock.runFor(1000);
 await page.locator('article:has-text("1 – 0")').waitFor({timeout:3000});
 assert.deepEqual(timeline,[0,expected,expected+1000]);
 console.log({simulatedGoalToDisplayMs:timeline[2]-1000,requestsAtMs:timeline});
} finally { await browser.close(); }
