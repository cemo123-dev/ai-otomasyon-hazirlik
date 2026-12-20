import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {estimate,limit,openBudget,backoff} from './live-budget.mjs';
import {createFallback,fromStore,fromLiga} from './live-fallback.mjs';
import {resolvePage} from './live-centre.mjs';
const now=Date.parse('2026-12-20T17:00:00Z');
const time=new Date(now-3600000).toISOString();
const slug='turkish-super-league';
const item={sport_type:'football',league_id:203,home_team:'A',away_team:'B',kickoff_at:time,updated_at:new Date(now).toISOString(),status_short:'2H',home_score:2,away_score:0};
test('full round capacity and archive peak',()=>{
  assert.equal(estimate(30).total,4350);
  assert.equal(estimate(57,65).total,8370);
  assert.equal(estimate(57).total,7401);
  assert.equal(estimate(62).headroom,34);
  assert.ok(estimate(63).headroom<0);
});
test('hard cutoff on request 8001 and rolling recovery',()=>{
  const b=openBudget(':memory:');
  try {
    for(let i=0;i<limit;i++) assert.ok(b.reserve(now+i));
    assert.equal(b.reserve(now+86399999),false);
    assert.equal(b.remaining(now+86400000),1);
  }finally{ b.close() }
});
test('restart retains usage and Retry-After pause',()=>{
  const dir=mkdtempSync(join(tmpdir(),'skor-'));
  const path=join(dir,'test.db');
  let b=openBudget(path);
  try {
    b.reserve(now);
    b.pause('sportscore',backoff('1800',now));
    b.close(); b=openBudget(path);
    assert.equal(b.reserve(now+1000000),false);
    assert.equal(b.remaining(now+1000000),limit-1);
    assert.ok(b.reserve(now+1800000));
    assert.equal(backoff(new Date(now+3600000).toUTCString(),now),now+3600000);
  }finally{ b.close();unlinkSync(path);rmdirSync(dir) }
});
test('same request falls through on 429, recovers on success, no stale live',async()=>{
  const b=openBudget(':memory:');
  let reads=0;
  const fallback=createFallback(b,()=>{throw Error('unexpected')},async league=>{
    reads++;
    return fromStore([item],league,now);
  });
  const fail=()=>{throw Error('429')};
  const result=await resolvePage(slug,fail,fallback,()=>[]);
  assert.equal(result.rows[0].score,'2 – 0');
  assert.ok(result.backup);
  assert.equal(fromStore([item],203,now+180001).length,0);
  await resolvePage(slug,()=>({rows:[item]}),fallback);
  assert.equal(reads,1);
  b.close();
});
test('alternate site: real goals required, final is not live, rate limit isolated',async()=>{
  const b=openBudget(':memory:');
  const match={leagueShortcut:'bl1',team1:{teamName:'A'},team2:{teamName:'B'},matchDateTimeUTC:time,
    matchIsFinished:false,matchResults:[],goals:[{scoreTeam1:1,scoreTeam2:0}]};
  const fallback=createFallback(b,async()=>Response.json([match]),async()=>[]);
  assert.equal((await fallback(78,now))[0].score,'1 – 0');
  assert.ok(b.blocked('bl1',now));
  assert.ok(!b.blocked('pl',now));
  assert.equal(fromLiga([{...match,goals:[]}],'bl1',now).length,0);
  assert.equal(fromLiga([{...match,matchResults:[{resultTypeID:2}]}],'bl1',now).length,0);
  b.close();
});
