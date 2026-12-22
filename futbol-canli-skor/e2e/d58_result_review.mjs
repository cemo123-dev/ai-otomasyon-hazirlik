import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser=await chromium.launch();
try {
 for(const pro of [true,false,'recover']) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  let calls=0;
  let offline=pro==='recover';
  await page.route('**/rest/v1/rpc/is_premium_user',route=>offline?
    route.fulfill({status:400,json:{message:'temporary'}}):route.fulfill({json:!!pro}));
  await page.route('**/rest/v1/rpc/*_result_review',route=>{
    assert.ok(route.request().url().endsWith(calls===0?'request_result_review':'read_result_review'));
    const input=route.request().postDataJSON();
    assert.ok(input.p_fixture_id<0);
    assert.equal(input.p_home,0);
    assert.equal(input.p_away,1);
    calls++;
    return route.fulfill({json:calls===1?{status:'pending'}:{status:'done',review:'Örnek test önerisi'}});
  });
  await page.goto('http://localhost:8085/archive?sport=football',{timeout:45000});
  await page.getByText('Trabzonspor',{exact:true}).first().click();
  await page.getByText('Maç sonu · 0 – 1',{exact:true}).waitFor();
  if(pro){
    if(offline){
      const retry=page.getByText('Üyelik doğrulanamadı. Tekrar kontrol et');
      await retry.waitFor();
      assert.equal(calls,0);
      offline=false;
      await retry.click();
    }
    await page.getByRole('button',{name:'AI taktik önerisini aç'}).click();
    await page.getByText('Örnek test önerisi').waitFor();
    assert.equal(calls,2);
  }else{
    await page.getByText('AI önerisi Pro üyeliğine dahildir.').waitFor();
    assert.equal(calls,0);
  }
  console.log(pro?'Pro pending → done':'Free no request');
  await page.close();
 }
} finally {await browser.close()}
