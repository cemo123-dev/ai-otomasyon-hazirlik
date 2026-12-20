import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
try{
  await db.exec('create role anon;create role authenticated;create role service_role bypassrls;');
  const sql=readFileSync(new URL('../migrations/0034_live_centre.sql',import.meta.url),'utf8');
  await db.exec(sql);await db.exec(sql);
  const check=async(expr,want)=>assert.equal((await db.query('select '+expr+' as v')).rows[0].v,want);
  await check("has_function_privilege('anon','public.reserve_live_centre()','execute')",false);
  await check("has_table_privilege('authenticated','public.live_centre_cache','select')",false);
  await check("claim_live_centre('invalid')",false);
  await check("claim_live_centre('bundesliga')",true);
  await check("claim_live_centre('bundesliga')",false);
  await db.exec('insert into live_centre_calls(requested_at) select now() from generate_series(1,7999)');
  await db.exec('set role service_role');
  await check('reserve_live_centre()',true);
  await check('reserve_live_centre()',false);
  console.log('0034 OK');
}finally{await db.close()}
