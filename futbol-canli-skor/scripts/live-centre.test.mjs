import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checked, html } from './live-centre.mjs';
import { singleFlight } from '../src/hooks/matchRequests.ts';
const slug='turkish-super-league';
const now=Date.parse('2026-12-20T17:00Z');
const game={time:'2026-12-20T16:00Z',home:'A',away:'B',home_score:'0',away_score:'0',
  competition_slug:slug,url:'/football/match/a-vs-b/id123/',status:'live'};
test('only supplied live scores, time window, transitions',()=>{
  const read=(update={},at=now)=>checked({...game,...update},slug,at)?.score;
  assert.equal(read(),'0 – 0');
  assert.equal(read({home_score:1}),'1 – 0');
  for (const home_score of [null,undefined,'',-1,'1.2','?']) assert.equal(read({home_score}),undefined);
  assert.equal(read({status:'upcoming'}),undefined);
  assert.equal(read({competition_slug:'other'}),undefined);
  assert.equal(read({},now+90*60000),undefined);
  assert.equal(read({status:'finished',home_score:3},now+60*60000),'3 – 0');
});
test('static attribution and escaped team name',()=>{
  const text=html(slug,{at:now,rows:[checked({...game,home:'<X>'},slug,now)]});
  assert.ok(text.includes('&lt;X&gt;')&&!text.includes('<X>'));
  assert.ok(text.includes('<a href="https://sportscore.com/" rel="dofollow" title="Sports data by SportScore">Powered by SportScore</a>'));
});
test('concurrent reads coalesce per sport, recover after rejection',async()=>{
  let n=0;
  const run=singleFlight();
  const read=()=>++n;
  assert.deepEqual(await Promise.all([run('nba',read),run('nba',read),run('football',read)]),[1,1,2]);
  await assert.rejects(run('nba',()=>Promise.reject(Error('timeout'))));
  assert.equal(await run('nba',read),3);
});
