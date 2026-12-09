// 3.39 (GELISTIRMELER): 0022_football_plan_state.sql — PGlite (WASM PG16). Üretime dokunmaz.
// Zincir 0001–0022 (tümü) + 0022 tekrar (idempotent). Kapsam: record_football_plan yalnız service_role,
// app_config satırları, football_plan_end yalnız değişince güncellenir, api_paid tetikleyicisi/cron takvimi
// etkilenmez (ücretli/ücretsiz), net.http_post çağrısı yok, docs/ucretli-gecis.md bölüm D sorgusu.
// Çalıştırma (proje kökünden):
//   npm i --no-save @electric-sql/pglite@0.2.17 && node supabase/sql-tests/0022_football_plan.pglite.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../migrations/', import.meta.url);
const files = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const chainSrc = readFileSync(new URL('./chain_0001_0017.pglite.mjs', import.meta.url), 'utf8');
const STUB = chainSrc.match(/const STUB = `([\s\S]*?)`;/)[1];
const prep = (sql) => sql.replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, '-- (stub) $&');
const read = (f) => prep(readFileSync(new URL(f, DIR), 'utf8'));
const doc = readFileSync(new URL('../../docs/ucretli-gecis.md', import.meta.url), 'utf8');
const dBlock = [...doc.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => b.includes('football_plan_state'));
let fails = 0;

const db = new PGlite();
await db.exec(STUB);
await db.exec(`
create table net.calls (id serial primary key, url text, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language sql as
  $$ insert into net.calls (url, body) values (url, body) returning id::bigint $$;
insert into vault.secrets values ('project_url', 'https://x.supabase.co'), ('internal_secret', 's');`);

async function run(role, sql) {
  await db.exec(`reset role;${role ? ` set role ${role};` : ''}`);
  try {
    return (await db.query(sql)).rows;
  } catch (e) {
    return 'ERR ' + e.message;
  } finally {
    await db.exec('reset role;');
  }
}
function expect(label, got, test) {
  const ok = test(got);
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(64)} ${JSON.stringify(got).slice(0, 150)}`);
}
const cfg = async (k) => (await run(null, `select value, updated_at from public.app_config where key = '${k}'`))[0] ?? null;
const live = async () => (await run(null, `select schedule from cron.job where jobname = 'skor-sync-live'`))[0]?.schedule;
const calls = async () => (await run(null, 'select count(*)::int n from net.calls'))[0].n;

const f22 = files.find((f) => f.startsWith('0022_'));
expect('0022 dosyası var', f22, (f) => !!f);
let chainErr = null;
for (const f of files) {
  try {
    await db.exec(read(f));
  } catch (e) {
    chainErr = `${f}: ${e.message}`;
    break;
  }
}
expect('zincir 0001–0022 hatasız', chainErr, (e) => e === null);
expect('0022 tekrar hatasız (idempotent)', await db.exec(read(f22)).then(() => 'ok', (e) => 'ERR ' + e.message), (v) => v === 'ok');
expect('0022 tek başına plan satırı oluşturmaz', await cfg('football_plan_state'), (v) => v === null);
expect('dokümanda tek bölüm D sorgusu', dBlock.length, (n) => n === 1);

// Yetki: yalnız service_role
const S1 = `'{"state":"paid","reasons":[],"plan":"Pro","end":"2027-01-09T09:15:00+00:00","limit_day":7500}'::jsonb`;
for (const role of ['anon', 'authenticated']) {
  expect(`${role} RPC çağıramaz`, await run(role, `select public.record_football_plan(${S1}, '2027-01-09T09:15:00+00:00')`), (v) =>
    typeof v === 'string' && /permission denied/.test(v));
  expect(`${role} app_config okuyamaz/yazamaz`, await run(role, `select key from public.app_config where key like 'football_plan%'`), (v) =>
    (typeof v === 'string' && /permission denied/.test(v)) || (Array.isArray(v) && v.length === 0));
}
expect('service_role RPC çağırır', await run('service_role', `select public.record_football_plan(${S1}, '2027-01-09T09:15:00+00:00')`), (v) => Array.isArray(v));
expect('football_plan_state yazıldı', (await cfg('football_plan_state'))?.value, (v) => v?.state === 'paid' && v?.limit_day === 7500);
const end1 = await cfg('football_plan_end');
expect('football_plan_end yazıldı (metin)', end1?.value, (v) => v === '2027-01-09T09:15:00+00:00');

// Aynı bitiş → updated_at değişmez; yeni bitiş (yenileme) → güncellenir
await db.exec(`update public.app_config set updated_at = '2020-01-01' where key = 'football_plan_end'`);
await run('service_role', `select public.record_football_plan(${S1}, '2027-01-09T09:15:00+00:00')`);
expect('aynı end: updated_at korunur', String((await cfg('football_plan_end')).updated_at), (v) => v.includes('2020'));
await run('service_role', `select public.record_football_plan(${S1}, '2027-02-09T09:15:00+00:00')`);
expect('yeni end: değer güncellenir', (await cfg('football_plan_end')).value, (v) => v === '2027-02-09T09:15:00+00:00');
await run('service_role', `select public.record_football_plan('{"state":"degraded","reasons":["plan=Free"]}'::jsonb, null)`);
expect('degraded yazılır; p_end null end\'i silmez', [(await cfg('football_plan_state')).value.state, (await cfg('football_plan_end')).value], (g) =>
  g[0] === 'degraded' && g[1] === '2027-02-09T09:15:00+00:00');

// Geçersiz girdi
for (const bad of [`null`, `'[]'::jsonb`, `'{"x":1}'::jsonb`]) {
  expect(`geçersiz p_state reddedilir (${bad})`, await run('service_role', `select public.record_football_plan(${bad}, null)`), (v) =>
    typeof v === 'string' && v.includes('record_football_plan'));
}

// Tetikleyici / takvim etkilenmez (ücretsiz ve ücretli)
expect('ücretsiz: takvim 0004, çağrı yok', [await live(), await calls()], (g) => g[0] === '*/30 12-22 * * *' && g[1] === 0);
await db.exec(`update public.app_config set value = 'true'::jsonb, updated_at = now() where key = 'api_paid'`);
await db.exec('delete from net.calls');
await run('service_role', `select public.record_football_plan('{"state":"degraded","reasons":["active=false"]}'::jsonb, '2026-01-01T00:00:00+00:00')`);
expect('ücretli: RPC takvimi/api_paid değiştirmez, çağrı yok', [await live(), (await cfg('api_paid')).value, await calls()], (g) =>
  g[0] === '* 9-23 * * *' && g[1] === true && g[2] === 0);

// Bölüm D sorgusu
const d = await run(null, dBlock[0]);
expect('D: tek satır; degraded, sebepler, geçmiş bitiş → negatif kalan_gun', d, (g) =>
  Array.isArray(g) && g.length === 1 && g[0].api_paid === true && g[0].plan_durumu === 'degraded' &&
  JSON.stringify(g[0].sebepler) === '["active=false"]' && g[0].plan_bitis === '2026-01-01T00:00:00+00:00' && Number(g[0].kalan_gun) < 0);

// GERİ DÖNÜŞ satırları (dosya sonundaki yorumlar)
const rollback = readFileSync(new URL(f22, DIR), 'utf8').split('GERİ DÖNÜŞ')[1].split('\n')
  .filter((l) => /^--\s+(drop|delete)/.test(l)).map((l) => l.replace(/^--\s+/, '')).join('\n');
expect('geri dönüş satırları hatasız', await db.exec(rollback).then(() => 'ok', (e) => 'ERR ' + e.message), (v) => v === 'ok');
expect('geri dönüş sonrası: fonksiyon ve satırlar yok', [
  (await run(null, `select count(*)::int n from pg_proc where proname = 'record_football_plan'`))[0].n,
  await cfg('football_plan_state'), await cfg('football_plan_end')], (g) => g[0] === 0 && g[1] === null && g[2] === null);

console.log(fails ? `\n${fails} FAIL` : '\nhepsi OK');
process.exit(fails ? 1 : 0);
