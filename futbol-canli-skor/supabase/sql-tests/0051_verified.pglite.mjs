import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { snapshots,sqlFor } from '../../scripts/verified-results.mjs';

const db = new PGlite();
const now = Date.parse('2026-12-20T17:00Z');
const game = {league:203,home:"Team's A",away:'B',kickoff:'2026-12-19T19:00:00+03:00',score:[0,0],
  sources:['https://example.com/match','https://example.org/results']};
const prepare = entries => sqlFor(snapshots(entries,now));
const insert = async entries => (await db.query(prepare(entries))).rows;
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table app_config(key text primary key,value jsonb);
    create table matches(fixture_id bigint,sport_type text,league_id int,kickoff_at timestamptz,
      home_team text,away_team text,home_score int,away_score int,status_short text,
      league_name text,league_country text,league_priority int,elapsed_minute int,status_detail text,
      period_scores jsonb,summary_teaser text,analysis_status text,preview_status text,
      halftime_status text,halftime_teaser text,home_team_id int,away_team_id int,
      home_logo text,away_logo text,updated_at timestamptz);
    grant select on matches to anon,authenticated,service_role;`);
  for (const m of ['0032_football_backup','0033_result_archive']) {
    await db.exec(readFileSync(new URL('../migrations/'+m+'.sql',import.meta.url),'utf8'));
  }
  for (const patch of [{league:1},{kickoff:'2026-12-22T12:00:00Z'},{score:[-1,0]},{score:null},
    {away:game.home},{sources:game.sources.slice(0,1)}]) assert.throws(()=>prepare([{...game,...patch}]));
  assert.throws(()=>prepare([game,game]));
  assert.equal((await insert([game])).length,1);
  assert.equal((await insert([game])).length,0);
  assert.equal((await insert([{...game,score:[2,0]}])).length,0);
  assert.equal((await insert([{...game,away:'D'}])).length,0);
  assert.equal((await insert([game,{...game,home:'C',away:'D'}]))[0].finals,2);
  await db.exec("insert into matches(fixture_id,sport_type,league_id,kickoff_at,status_short) values(32,'football',140,'2026-12-19 20:00+03','FT')");
  assert.equal((await insert([{...game,league:140}])).length,0);
  await db.exec("delete from football_backup; set role anon");
  const results=(await db.query("select result from archive_results")).rows;
  assert.equal(results.length,2);
  assert.equal(results[0].result.home_score,0);
  assert.equal(results[0].result.backup_source,'verified');
  await db.exec('reset role; truncate matches, backup_results');
  const batch = ['tr','es','it','fr'].flatMap(code => JSON.parse(readFileSync(
    new URL('../../docs/verified/2026-12-20-'+code+'.json',import.meta.url),'utf8')));
  await insert(batch);
  assert.equal((await insert(batch)).length,0);
  const saved=(await db.query('select result from archive_results')).rows;
  assert.equal(saved.length,batch.length);
  for (const item of batch) {
    const found=saved.find(({result:r})=>r.home_team===item.home && r.away_team===item.away);
    assert.ok(found);
    assert.equal(Date.parse(found.result.kickoff_at),Date.parse(item.kickoff));
    assert.deepEqual([found.result.home_score,found.result.away_score],item.score);
  }
  console.log('Archive round-trip:', saved.length);
  console.log('D51 validation, idempotency, conflict protection and archive OK');
} finally { await db.close(); }
