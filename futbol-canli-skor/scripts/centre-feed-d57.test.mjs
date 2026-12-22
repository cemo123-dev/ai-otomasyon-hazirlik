import test from 'node:test';
import assert from 'node:assert/strict';
import { centreRow, competitions, mergeCentre } from '../src/lib/centreFeed.ts';

const now=Date.UTC(2026,11,22,12);
const raw={home:'A',away:'B',time:new Date(now-3600000).toISOString(),score:'1 – 0',status:'live'};
const row=(patch={},league=competitions[0])=>centreRow(league,{...raw,...patch},now,now);

test('D57 six leagues create separate, stable score-only records',()=>{
  const records=competitions.map(league=>row({},league));
  assert.equal(new Set(records.map(m=>m.fixture_id)).size,6);
  assert.equal(mergeCentre(new Map(),records,now).size,6);
  for (const m of records) {
    assert.ok(m.fixture_id<0 && Number.isSafeInteger(m.fixture_id));
    assert.equal(m.backup_source,'centre');
  }
  assert.equal(row().fixture_id,row({score:'2 – 0'}).fixture_id);
});
test('D57 invalid, future and expired live results are rejected',()=>{
  for (const patch of [{score:'x'}, {home:'B'},{observedAt:now-75000},{status:'unknown'},
    {time:new Date(now+1000).toISOString()}]) assert.equal(row(patch),null);
  assert.equal(mergeCentre(new Map(),[row()],now+75000).size,0);
});
test('D57 primary identities survive fresh updates and finals cannot regress',()=>{
  const old={...row(),fixture_id:42,backup_source:undefined,status_short:'NS',home_team_id:2};
  const one=mergeCentre(new Map([[42,old]]),[row()],now);
  assert.equal(one.size,1);
  assert.equal(one.get(42).status_short,'LIVE');
  assert.equal(one.get(42).home_team_id,2);
  const final=mergeCentre(one,[row({status:'finished',score:'3 – 0'})],now);
  assert.equal(mergeCentre(final,[row()],now).get(42).home_score,3);
});
test('D57 upcoming fixture hides results and expires at kickoff',()=>{
  const m=row({time:new Date(now+15000).toISOString(),status:'upcoming'});
  assert.equal(m.home_score,null);
  assert.equal(mergeCentre(new Map(),[m],now+15000).size,0);
});
