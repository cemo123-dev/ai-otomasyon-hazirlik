import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

// No production writes: exercise the same archive rendering path via preview fixtures.
const browser = await chromium.launch();
try {
  for (const [sport, source] of [['football','OpenLigaDB'],['nba','BALLDONTLIE']]) {
    const p = await browser.newPage({viewport:{width:360,height:800}});
    await p.goto('http://localhost:8084/archive?sport=' + sport + '&mockArchive=1',{timeout:120000});
    const search = p.getByTestId('archive-search');
    await search.fill('arsiv');
    await p.getByText('Arşiv SK', {exact:true}).click({timeout:10000});
    await p.getByText('Yedek maç bilgisi',{exact:true}).waitFor();
    await p.getByText(new RegExp('Kaynak: ' + source)).waitFor();
    assert.equal(new URL(p.url()).pathname, '/archive');
    await p.getByRole('button',{name:'Kapat',exact:true}).last().click();
    await p.getByText('Yedek maç bilgisi',{exact:true}).waitFor({state:'hidden'});
    assert.equal(await search.inputValue(),'arsiv');
    console.log(sport, source, 'OK');
    await p.close();
  }
} finally { await browser.close(); }
