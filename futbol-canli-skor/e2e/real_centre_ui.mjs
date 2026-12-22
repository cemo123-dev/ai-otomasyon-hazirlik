// Run only against a real-data Expo server. Never supply preview fixtures here.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[], seen=new Set();
 page.on('pageerror', err=>errors.push(err.name));
 page.on('response',r=>{
   if(r.url().includes('/functions/v1/live-centre?league=') && r.status()===200)
     seen.add(new URL(r.url()).searchParams.get('league'));
 });
 await page.goto(process.env.REAL_BASE_URL??'http://localhost:8085');
 await page.getByText('Dün',{exact:true}).first().waitFor({timeout:30000});
 const end=Date.now()+35000;
 while(seen.size<6 && Date.now()<end) await page.waitForTimeout(300);
 assert.equal(seen.size,6);
 for (const label of ['Bugün','Dün','Yarın']) {
   await page.getByText(label,{exact:true}).first().click();
   await page.waitForTimeout(950);
   const body=await page.locator('body').innerText();
   assert.doesNotMatch(body,/ÖNİZLEME|Anadolu Gücü|Karadeniz FK|Desert Vipers/i);
   const names=['Chelsea','Aston Villa','Trabzonspor','Kocaelispor','Athletic Club','Real Betis'].filter(n=>body.includes(n));
   console.log(label,names);
   if (label==='Dün' && new Date().toISOString().startsWith('2026-12-22')) assert.equal(names.length,6);
 }
 assert.deepEqual(errors,[]);
} finally {await browser.close();}
