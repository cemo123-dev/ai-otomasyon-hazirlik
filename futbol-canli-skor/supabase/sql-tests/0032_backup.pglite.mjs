import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table public.app_config(key text primary key,value jsonb not null);`);
  const sql = readFileSync(new URL('../migrations/0032_football_backup.sql',import.meta.url),'utf8');
  await db.exec(sql);
  await db.exec(sql);
  const claim = async () => (await db.query('select public.claim_football_backup() as ok')).rows[0].ok;
  await db.exec('set role service_role');
  assert.equal(await claim(),true);
  assert.equal(await claim(),false);
  await db.exec(`insert into public.football_backup values (78,current_date,now(),'[]'),(39,current_date,now()-interval '37 hours','[]');`);
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    assert.deepEqual((await db.query('select league_id from public.football_backup')).rows,[{league_id:78}]);
    await assert.rejects(claim,/permission denied/);
    await assert.rejects(db.exec('delete from public.football_backup'),/permission denied/);
  }
  console.log('0032 OK');
} finally { await db.close(); }
