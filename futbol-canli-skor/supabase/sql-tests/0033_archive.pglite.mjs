import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const run = sql => db.exec(sql);
const migrate = name => run(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
const rows = async sql => (await db.query(sql)).rows;
const results = () => rows('select result from archive_results order by fixture_id');
const claim = async () => (await rows('select claim_nba_backup() ok'))[0].ok;
const f = {sport_type:'football',league_id:39,fixture_id:-1,backup_source:'openfootball',
  kickoff_at:'2020-01-01T22:00:00Z',home_team:'A',away_team:'B',home_score:1,away_score:0,
  status_short:'FT',secret:'private',events:['private'],summary_teaser:'private'};
try {
  await run(`create role anon; create role authenticated; create role service_role bypassrls;
    create table app_config(key text primary key,value jsonb);
    create table matches(fixture_id bigint,sport_type text,league_id int,kickoff_at timestamptz,
      home_team text,away_team text,home_score int,away_score int,status_short text,
      league_name text,league_country text,league_priority int,elapsed_minute int,status_detail text,
      period_scores jsonb,summary_teaser text,analysis_status text,preview_status text,
      halftime_status text,halftime_teaser text,home_team_id int,away_team_id int,
      home_logo text,away_logo text,updated_at timestamptz,secret text default 'private');
    grant select on matches to anon,authenticated,service_role;`);
  await migrate('0032_football_backup');
  const bad = [{fixture_id:2},{home_score:-1},{status_short:'NS'},{league_id:40},
    {kickoff_at:'2020-99-01T22:00:00Z'},{away_team:null},{home_score:'1'}];
  await db.query("insert into football_backup values(39,'2020-01-02','2020-01-03',$1)",
    [JSON.stringify([f,...bad.map((x,i)=>({...f,fixture_id:-10-i,...x}))])]);
  await migrate('0033_result_archive');
  await migrate('0033_result_archive');
  assert.equal((await results()).length,1);
  assert.ok(!JSON.stringify(await results()).includes('private'));
  await run('set role service_role');
  await db.query("update football_backup set fetched_at='2020-01-04',fixtures=$1",
    [JSON.stringify([{...f,fixture_id:-2,backup_source:'openliga'}])]);
  assert.deepEqual((await results()).map(x=>x.result.fixture_id),[-2]);
  await assert.rejects(run("update football_backup set fetched_at='2020-01-03'"),/Stale/);
  await db.query("insert into nba_backup values('2020-01-02',now(),$1)",
    [JSON.stringify([{...f,sport_type:'nba',league_id:null,backup_source:'nba',fixture_id:-3}])]);
  await run("insert into nba_backup values(current_date,now(),'[]'),(current_date-1,now()-interval '36 hours','[]')");
  assert.equal(await claim(),true);
  assert.equal(await claim(),false);
  assert.equal((await rows('select * from nba_backup')).length,2);
  await run(`reset role;
    update app_config set value=to_jsonb(now()-interval '4 minutes');
    insert into matches values(1,'football',39,'2020-01-02 12:00Z','X','Y',2,1,'PEN'),
      (2,'football',40,'2020-01-02 12:00Z','A','B',null,0,'FT');
    set role service_role;`);
  assert.equal(await claim(),true);
  for (const role of ['anon','authenticated']) {
    await run('set role '+role);
    assert.equal((await rows('select * from nba_backup')).length,1);
    const data = await results();
    assert.deepEqual(data.map(x=>x.result.fixture_id),[-3,1]);
    assert.ok(!JSON.stringify(data).includes('private'));
    await assert.rejects(claim,/permission denied/);
    for (const table of ['nba_backup','backup_results'])
      await assert.rejects(run('delete from '+table),/permission denied/);
  }
  console.log('0033 OK');
} finally { await db.close(); }
