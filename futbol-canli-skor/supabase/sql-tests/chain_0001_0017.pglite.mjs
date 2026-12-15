// Tüm migration zinciri (0001 → 0017) gerçek Postgres (PGlite, WASM PG16) üzerinde sırayla derlenir.
// Supabase'e / üretime dokunmaz. auth, cron, pg_net, vault, roller ve supabase_realtime yayını taklit edilir.
// Çalıştırma (proje kökünden):
//   npm i --no-save @electric-sql/pglite@0.2.17 && node supabase/sql-tests/chain_0001_0017.pglite.mjs
// Döngü 7 (docs/test-raporu.md): 0015 → 0016 → 0017 sırası, tekrar çalıştırma (idempotent) ve
// 0017'nin "0016'dan önce ya da sonra çalıştırılabilir" iddiası (0017 → 0016 sırası) ayrı veritabanlarında denenir.
// Döngü 7 geliştirici (GELISTIRMELER 3.34): dosya adı korunarak 0018 de zincire girdi (klasördeki tüm
// migration'lar okunur) + bölüm 6: 0018 plan/cron davranışı ve davet düzeltmeleri (bulgu 5–8).
// Döngü 8: zincir 0001 → 0019 (0019_paid_switch_safety); tekrar 0015–0019; bölüm 6h: 0019 (DELETE, gün sayısı).
// Döngü 10: zincir 0001 → 0020 (0020_ai_reports, F7 "Hata bildir"); tekrar 0015–0020; bölüm 6i: 0020 (RPC, sınır, yetki).
// Döngü 11: zincir 0001 → 0021 (0021_billing, RevenueCat webhook); tekrar 0015–0021; bölüm 6j: 0021 (idempotency,
// sıra dışı olay, yetki, hesap silme).
// Döngü 12 (GELISTIRMELER 3.40): zincir 0001 → 0023; tekrar 0015–0023; 6j SANDBOX yerine PRODUCTION (SANDBOX grant
// artık yalnız test hesabına) + tek imza; bölüm 6k: 0023 (report_ai_output genel 24 saat sınırı).
// Döngü 13 (GELISTIRMELER 3.41): zincir 0001 → 0024; tekrar 0015–0024; bölüm 6l: 0024 (puan durumu okuma/yazma
// yetkisi, claim_standings_fetch 6 saat kuralı).
// Döngü 15 (GELISTIRMELER 3.43, F2): zincir 0001 → 0025; tekrar 0015–0025; bölüm 6m: 0025 (vitrin RLS — vitrin dışı
// rapor hâlâ yalnız Pro —, kayan 7 günde 3 sınırı, otomatik kural, bekleme listesi RPC yetkileri, hesap silme).
// Döngü 17 (GELISTIRMELER 3.45, F12b NBA): zincir 0001 → 0026; tekrar 0015–0026; bölüm 6n: 0026 (yalnız NBA cron'u
// değişir, tablo/RPC yetkileri, claim / kayıt / aday RPC'leri, ücretli NBA alter_job notu, GERİ DÖNÜŞ bloğu).
// Döngü 19 (GELISTIRMELER 3.48, F1): zincir 0001 → 0027; tekrar 0015–0027; bölüm 6o: 0027 (sabah NBA özeti: claim,
// RLS, mark_opened, set_notification_prefs 5/6 adlı çağrı + R-a eski istemci false'u ezmez, report_ai_output
// 'nba_digest' + 0023 sınırı, cron adları, GERİ DÖNÜŞ bloğu).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../migrations/', import.meta.url);
const files = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
let fails = 0;

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema cron;
create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text, active boolean default true);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (n, s, c)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid::bigint $$;
create function cron.unschedule(n text) returns boolean language sql as
  $$ delete from cron.job where jobname = n returning true $$;
create function cron.unschedule(id bigint) returns boolean language sql as
  $$ delete from cron.job where jobid = id returning true $$;
create function cron.alter_job(job_id bigint, schedule text default null, command text default null,
  database text default null, username text default null, active boolean default null) returns void language sql as
  $$ update cron.job set schedule = coalesce(alter_job.schedule, cron.job.schedule),
       command = coalesce(alter_job.command, cron.job.command), active = coalesce(alter_job.active, cron.job.active)
     where jobid = job_id $$;
create schema net;
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
create function net.http_get(url text, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb,
  timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
create schema vault;
create table vault.secrets (name text primary key, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(s text, n text) returns uuid language sql as
  $$ insert into vault.secrets values (n, s) returning gen_random_uuid() $$;
create schema extensions;
create function extensions.gen_random_bytes(n int) returns bytea language sql volatile as
  $$ select substring(decode(md5(random()::text) || md5(random()::text) || md5(random()::text) || md5(random()::text), 'hex') from 1 for n) $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
create publication supabase_realtime;
`;

// pg_cron / pg_net uzantıları PGlite'ta yok: "create extension" satırları taklit şemalar varken atlanır.
const prep = (sql) => sql.replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, '-- (stub) $&');

async function applyAll(order, label) {
  const db = new PGlite();
  await db.exec(STUB);
  for (const f of order) {
    const sql = prep(readFileSync(new URL(f, DIR), 'utf8'));
    const r = await db.exec(sql).then(() => 'ok', (e) => e.message);
    const ok = r === 'ok';
    if (!ok) fails++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(10)} ${f.padEnd(34)} ${ok ? '' : r.slice(0, 200)}`);
    if (!ok) return db;
  }
  return db;
}

// 1) Tam zincir sırayla
const db = await applyAll(files, 'zincir');
// 2) 0015–0021 ikinci kez (idempotent)
if (!['0019_', '0020_', '0021_', '0023_', '0024_', '0025_', '0026_', '0027_', '0028_', '0029_', '0030_', '0031_'].every((p) => files.some((x) => x.startsWith(p)))) fails++;
for (const f of files.filter((x) => /^(001[5-9]|002[0-9]|003[0-9])_/.test(x))) {
  const r = await db.exec(prep(readFileSync(new URL(f, DIR), 'utf8'))).then(() => 'ok', (e) => e.message);
  if (r !== 'ok') fails++;
  console.log(`${r === 'ok' ? 'OK  ' : 'FAIL'} ${'tekrar'.padEnd(10)} ${f.padEnd(34)} ${r === 'ok' ? '' : r.slice(0, 200)}`);
}
// 3) cron işleri: her ad tek, 0017 temizliği kayıtlı
const jobs = (await db.query('select jobname, count(*)::int n from cron.job group by jobname order by 1')).rows;
const dup = jobs.filter((j) => j.n !== 1);
if (dup.length || !jobs.some((j) => j.jobname === 'skor-growth-cleanup') || !jobs.some((j) => j.jobname === 'skor-ai-reports-cleanup')
  || !jobs.some((j) => j.jobname === 'skor-billing-events-cleanup') || !jobs.some((j) => j.jobname === 'skor-ai-showcase-auto')) fails++;
console.log(`${dup.length ? 'FAIL' : 'OK  '} cron işleri tekil (${jobs.length}): ${jobs.map((j) => j.jobname).join(', ')}`);
// 4) Zincir sonunda 0017 fonksiyonları security definer + search_path = '' (yetki yükseltme yüzeyi)
const defs = (await db.query(`select proname, prosecdef, proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and prosecdef and not coalesce(proconfig::text like '%search_path=%', false)`)).rows;
if (defs.length) fails++;
console.log(`${defs.length ? 'FAIL' : 'OK  '} search_path'siz security definer yok ${JSON.stringify(defs.map((d) => d.proname))}`);
// 5) 0017 → 0016 sırası (başlık iddiası: 0016'ya bağımlı değil); 0018+ en sonda (0017'ye bağımlı)
const early = files.filter((x) => x < '0016');
const late = files.filter((x) => x >= '0018');
const rev = early.concat(files.filter((x) => /^0017_/.test(x)), files.filter((x) => /^0016_/.test(x)), late);
await applyAll(rev, '17→16');

// 6) 0018 (Pro API hazırlığı + Döngü 7 davet düzeltmeleri) davranışı — zincir veritabanında
const U = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
async function run(role, uid, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);${role ? ` set role ${role};` : ''}`);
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
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(52)} ${JSON.stringify(got).slice(0, 140)}`);
}
const denied = (g) => typeof g === 'string' && g.includes('permission denied');
const job = async (n) => (await run(null, null, `select schedule, command from cron.job where jobname = '${n}'`))[0];
const FREE_LIVE = ` select public.call_edge_function('sync-matches', '{"mode":"live"}'::jsonb) `;
const FREE_SCHED = ` select public.call_edge_function('sync-matches', '{"mode":"schedule"}'::jsonb) `;
const otherJobs = async () =>
  JSON.stringify(await run(null, null, `select jobname, schedule, command from cron.job where jobname like 'nba-%' or jobname = 'skor-sync-cleanup' order by 1`));

// 6a) plan bilgisi spor başına
expect('api_paid_for: futbol / nba / bilinmeyen = false',
  await run('authenticated', U(1), `select public.api_paid_for('football') f, public.api_paid_for('nba') n, public.api_paid_for('x') x`),
  (g) => Array.isArray(g) && g[0].f === false && g[0].n === false && g[0].x === false);
expect('api_paid_for: anon kapalı', await run('anon', null, `select public.api_paid_for('football')`), denied);
expect('nba_api_paid satırı false', await run(null, null, `select value from public.app_config where key = 'nba_api_paid'`), (g) => g[0]?.value === false);

// 6b) ücretsiz planda takvim 0004 ile BİREBİR (istek sayısı artmaz)
const before = await otherJobs();
expect('ücretsiz: skor-sync-live */30 12-22, gövde 0004 ile aynı', await job('skor-sync-live'),
  (g) => g?.schedule === '*/30 12-22 * * *' && g.command === FREE_LIVE);
expect('ücretsiz: skor-sync-schedule 0 9, gövde 0004 ile aynı', await job('skor-sync-schedule'),
  (g) => g?.schedule === '0 9 * * *' && g.command === FREE_SCHED);

// 6c) api_paid true → dakikalık + cadence 'paid'; NBA ve gece temizliği değişmez
await run(null, null, `update public.app_config set value = 'true'::jsonb where key = 'api_paid'`);
expect('ücretli: skor-sync-live * 9-23 + cadence paid', await job('skor-sync-live'),
  (g) => g?.schedule === '* 9-23 * * *' && g.command.includes('"cadence":"paid"'));
expect('ücretli: skor-sync-schedule 0 3,15 + cadence paid', await job('skor-sync-schedule'),
  (g) => g?.schedule === '0 3,15 * * *' && g.command.includes('"cadence":"paid"'));
expect('ücretli: api_paid_for football true, nba false',
  await run('authenticated', U(1), `select public.api_paid_for('football') f, public.api_paid_for('nba') n`),
  (g) => g[0]?.f === true && g[0]?.n === false);
expect('NBA işleri ve skor-sync-cleanup değişmedi', await otherJobs(), (g) => g === before);
const F18 = files.find((x) => /^0018_/.test(x));
const F19 = files.find((x) => /^0019_/.test(x));
await db.exec(prep(readFileSync(new URL(F18, DIR), 'utf8')));
await db.exec(prep(readFileSync(new URL(F19, DIR), 'utf8'))); // 0018 tekrarından sonra 0019 da (başlık notu)
expect('ücretliyken 0018 tekrar: takvim ücretli kalır', await job('skor-sync-live'), (g) => g?.schedule === '* 9-23 * * *');
// Geri dönüş: tek update
await run(null, null, `update public.app_config set value = 'false'::jsonb where key = 'api_paid'`);
expect('geri dönüş: takvim 0004 ile birebir', [await job('skor-sync-live'), await job('skor-sync-schedule')],
  (g) => g[0]?.schedule === '*/30 12-22 * * *' && g[0].command === FREE_LIVE && g[1]?.schedule === '0 9 * * *' && g[1].command === FREE_SCHED);
const jobs2 = (await db.query('select jobname, count(*)::int n from cron.job group by jobname')).rows;
expect('cron işleri tekil, skor-invite-recount kayıtlı', jobs2,
  (g) => g.every((j) => j.n === 1) && g.some((j) => j.jobname === 'skor-invite-recount'));
for (const fn of ['apply_football_sync_schedule()', 'invite_try_activate(null::uuid)', 'invite_recount_held()']) {
  expect(`authenticated çağıramaz: ${fn}`, await run('authenticated', U(1), `select public.${fn}`), denied);
}

// 6d) Bulgu 5: silinmiş hesabın süresi dolmamış oturumu → hata yok
const D = U(500);
// run() tek ifade çalıştırır (db.query): ekleme ve silme ayrı
await run(null, null, `insert into auth.users (id) values ('${D}')`);
expect('silinecek hesabın profili var (0001 tetikleyicisi)', await run(null, null, `select count(*)::int n from public.profiles where id = '${D}'`), (g) => g[0]?.n === 1);
await run('authenticated', D, 'select public.touch_activity()');
await run(null, null, `delete from auth.users where id = '${D}'`);
expect('silinmiş hesap: touch_activity hata vermez', await run('authenticated', D, 'select public.touch_activity()'), (g) => Array.isArray(g));
expect('silinmiş hesap: get_my_invite satır döndürmez', await run('authenticated', D, 'select * from public.get_my_invite()'),
  (g) => Array.isArray(g) && g.length === 0);
expect('silinmiş hesap: redeem_invite unauthenticated', await run('authenticated', D, `select public.redeem_invite('ABCDEF') r`),
  (g) => Array.isArray(g) && g[0]?.r === 'unauthenticated');
expect('silinmiş hesap: profil / gün satırı yazılmadı',
  await run(null, null, `select (select count(*) from public.profiles where id = '${D}')::int p, (select count(*) from public.user_activity_days where user_id = '${D}')::int d`),
  (g) => g[0]?.p === 0 && g[0]?.d === 0);

// 6e) Bulgu 6: 3'lü halka engelli, zincir (halka olmayan) serbest
const [A, B, C, E] = [U(601), U(602), U(603), U(604)];
await run(null, null, `insert into auth.users (id) values ('${A}'), ('${B}'), ('${C}'), ('${E}')`);
const code = async (u) => (await run('authenticated', u, 'select code from public.get_my_invite()'))[0]?.code;
const redeem = async (u, c) => (await run('authenticated', u, `select public.redeem_invite('${c}') r`))[0]?.r;
const [cA, cB, cC] = [await code(A), await code(B), await code(C)];
expect('B ← A kodu', await redeem(B, cA), (g) => g === 'ok');
expect('C ← B kodu', await redeem(C, cB), (g) => g === 'ok');
expect("A ← C kodu: 3'lü halka not_allowed", await redeem(A, cC), (g) => g === 'not_allowed');
expect('E ← C kodu: halka değil, ok', await redeem(E, cC), (g) => g === 'ok');
expect("A'nın kod girme hakkı duruyor (hata sayılmadı)", await run(null, null, `select invited_at, invite_fail_count from public.profiles where id = '${A}'`),
  (g) => g[0]?.invited_at === null && g[0]?.invite_fail_count === 0);

// 6f) Bulgu 7: lider tablosu 4 karakter önek
expect('lider tablosu öneki 4 karakter', await run(null, null, 'select * from public.admin_invite_leaderboard()'),
  (g) => Array.isArray(g) && g.length > 0 && g.every((r) => r.code_prefix.length === 4));

// 6g) Bulgu 8: sınırda bekleyen davetli saatlik turda sayılır (uygulamayı yeniden açmasa da)
const I = U(700);
const inv = [1, 2, 3, 4, 5, 6].map((i) => U(700 + i));
await run(null, null, `insert into auth.users (id) values ('${I}'), ${inv.map((u) => `('${u}')`).join(', ')}`);
const cI = await code(I);
const redeemed = []; for (const u of inv) redeemed.push(await redeem(u, cI));
expect('6 davetli I kodunu girdi', redeemed, (g) => g.every((r) => r === 'ok'));
// Kod 4 gün önce girilmiş; kod gününden sonra 2 gün arayla aktif (bugün + 2 gün önce)
await run(null, null, `update public.profiles set invited_at = now() - interval '4 days' where invited_by = '${I}'`);
await run(null, null, `insert into public.user_activity_days (user_id, day)
  select id, (now() at time zone 'Europe/Istanbul')::date - 2 from public.profiles where invited_by = '${I}'
  on conflict do nothing;`);
for (const u of inv) await run('authenticated', u, 'select public.touch_activity()');
const activeCount = async () =>
  (await run(null, null, `select count(*)::int n from public.profiles where invited_by = '${I}' and invite_active_at is not null`))[0]?.n;
expect('sınır: 6 uygun davetliden 5 aktif', await activeCount(), (g) => g === 5);
expect('sınır dolu: saatlik tur kimseyi eklemez', (await run(null, null, 'select public.invite_recount_held() n'))[0]?.n, (g) => g === 0);
await run(null, null, `update public.profiles set invite_active_at = now() - interval '25 hours' where invited_by = '${I}' and invite_active_at is not null`);
expect('24 saat sonra saatlik tur bekleyeni sayar', (await run(null, null, 'select public.invite_recount_held() n'))[0]?.n, (g) => g === 1);
expect('6 davetlinin hepsi aktif', await activeCount(), (g) => g === 6);
expect('tekdüze: tekrar tur kimseyi değiştirmez', (await run(null, null, 'select public.invite_recount_held() n'))[0]?.n, (g) => g === 0);

// 6h) 0019 (Döngü 8): fikstür gün sayısı tek kaynak, tetikleyici DELETE'i dinler
expect('0019: fixture_days_ahead varsayılan 7', await run('authenticated', U(1), 'select public.fixture_days_ahead() n'), (g) => Array.isArray(g) && g[0].n === 7);
expect('0019: fixture_days_ahead anon kapalı', await run('anon', null, 'select public.fixture_days_ahead()'), denied);
await run(null, null, `update public.app_config set value = '3'::jsonb where key = 'fixture_days_ahead'`);
expect('0019: fixture_days_ahead 3', (await run(null, null, 'select public.fixture_days_ahead() n'))[0]?.n, (g) => g === 3);
await run(null, null, `update public.app_config set value = '"5"'::jsonb where key = 'fixture_days_ahead'`);
expect('0019: sayı olmayan değer → 7 (hata yok)', (await run(null, null, 'select public.fixture_days_ahead() n'))[0]?.n, (g) => g === 7);
await run(null, null, `update public.app_config set value = '40'::jsonb where key = 'fixture_days_ahead'`);
expect('0019: 40 → 7 (kırpılır)', (await run(null, null, 'select public.fixture_days_ahead() n'))[0]?.n, (g) => g === 7);
await run(null, null, `update public.app_config set value = '7'::jsonb where key = 'fixture_days_ahead'`);
expect('0019: tetikleyici insert/update/delete', await run(null, null,
  `select (tgtype & 4) > 0 i, (tgtype & 8) > 0 d, (tgtype & 16) > 0 u from pg_trigger where tgname = 'app_config_api_paid_schedule'`),
  (g) => g[0]?.i === true && g[0]?.d === true && g[0]?.u === true);
expect('0019: on_api_paid_change authenticated çağıramaz', await run('authenticated', U(1), 'select public.on_api_paid_change()'),
  (g) => typeof g === 'string');

// 6i) 0020 (Döngü 10, F7): report_ai_output — yalnız authenticated, doğrulama, tekrar, günlük 20 sınırı, okuma yok
await run(null, null, `insert into auth.users (id) values ('${U(20)}'), ('${U(21)}') on conflict do nothing`);
const REP = (fx, surface, ref, reason, note) =>
  `select public.report_ai_output(${fx}, '${surface}', ${ref === null ? 'null' : `'${ref}'`}, '${reason}', ${note === null ? 'null' : `'${note}'`}) r`;
const r1 = async (uid, sql) => {
  const g = await run('authenticated', uid, sql);
  return Array.isArray(g) ? g[0]?.r : g;
};
const repCount = async (uid) => (await run(null, null, `select count(*)::int n from public.ai_reports where user_id = '${uid}'`))[0]?.n;
expect('0020: anon çağıramaz', await run('anon', null, REP(1, 'analysis', null, 'wrong_info', null)), denied);
expect('0020: oturumsuz → unauthenticated', await r1(null, REP(1, 'analysis', null, 'wrong_info', null)), (g) => g === 'unauthenticated');
expect('0020: geçersiz yüzey → invalid', await r1(U(20), REP(1, 'banner', null, 'wrong_info', null)), (g) => g === 'invalid');
expect('0020: geçersiz neden → invalid', await r1(U(20), REP(1, 'analysis', null, 'spam', null)), (g) => g === 'invalid');
expect('0020: ilk bildirim ok', await r1(U(20), REP(1, 'analysis', null, 'wrong_info', '  ' + 'x'.repeat(250) + '  ')), (g) => g === 'ok');
expect('0020: not 200 karaktere kırpıldı', await run(null, null, `select char_length(note) n from public.ai_reports where user_id = '${U(20)}'`),
  (g) => Array.isArray(g) && g[0]?.n === 200);
expect('0020: aynı öğe tekrar → ok', await r1(U(20), REP(1, 'analysis', null, 'other', null)), (g) => g === 'ok');
expect('0020: tekrar yeni satır açmaz', await repCount(U(20)), (g) => g === 1);
expect('0020: boş not ok', await r1(U(20), REP(1, 'assistant', '7', 'sport_mixup', '   ')), (g) => g === 'ok');
expect('0020: boş not null yazıldı', await run(null, null, `select note from public.ai_reports where user_id = '${U(20)}' and item_ref = '7'`),
  (g) => Array.isArray(g) && g[0]?.note === null);
for (let i = 0; i < 18; i++) await r1(U(20), REP(100 + i, 'preview', null, 'wrong_info', null));
expect('0020: 20 bildirim yazıldı', await repCount(U(20)), (g) => g === 20);
expect('0020: 21. bildirim → rate_limited', await r1(U(20), REP(999, 'halftime', null, 'inappropriate', null)), (g) => g === 'rate_limited');
expect('0020: sınır kullanıcı başına', await r1(U(21), REP(999, 'red_card', '42', 'inappropriate', null)), (g) => g === 'ok');
await run(null, null, `update public.ai_reports set created_at = now() - interval '25 hours' where user_id = '${U(20)}'`);
expect('0020: 24 saat sonra yeniden ok', await r1(U(20), REP(999, 'halftime', null, 'inappropriate', null)), (g) => g === 'ok');
expect('0020: istemci tabloyu okuyamaz', await run('authenticated', U(20), 'select * from public.ai_reports'), denied);
expect('0020: istemci doğrudan yazamaz', await run('authenticated', U(20),
  `insert into public.ai_reports (user_id, fixture_id, surface, reason) values ('${U(20)}', 1, 'analysis', 'other')`), denied);
expect('0020: admin görünümü authenticated kapalı', await run('authenticated', U(20), 'select * from public.admin_ai_reports'), denied);
expect('0020: özet görünümü anon kapalı', await run('anon', null, 'select * from public.admin_ai_report_summary'), denied);
expect('0020: admin görünümü SQL Editor okur', await run(null, null, 'select count(*)::int n from public.admin_ai_reports'),
  (g) => Array.isArray(g) && g[0]?.n === 22);
expect('0020: özet son 7 gün yüzey×neden', await run(null, null, `select reports from public.admin_ai_report_summary where surface = 'red_card'`),
  (g) => Array.isArray(g) && g[0]?.reports === 1);
expect('0020: check kısıtı (yüzey) doğrudan eklemede', await run(null, null,
  `insert into public.ai_reports (user_id, fixture_id, surface, reason) values ('${U(20)}', 1, 'x', 'other')`), (g) => typeof g === 'string' && g.includes('check'));
await run(null, null, `delete from auth.users where id = '${U(21)}'`);
expect('0020: hesap silinince bildirimler silinir', await repCount(U(21)), (g) => g === 0);
expect('0020: temizlik cron 90 gün', await job('skor-ai-reports-cleanup'), (g) => g?.schedule === '50 4 * * *' && /90 days/.test(g?.command ?? ''));
expect('0020: report_ai_output security definer + search_path', await run(null, null,
  `select prosecdef d, proconfig::text c from pg_proc where proname = 'report_ai_output'`), (g) => g[0]?.d === true && /search_path=/.test(g[0]?.c ?? ''));

// 6j) 0021 (Döngü 11, P2): apply_billing_event — yalnız service_role, idempotent, sıra dışı olay, is_premium_user
await run(null, null, `insert into auth.users (id) values ('${U(30)}'), ('${U(31)}') on conflict do nothing`);
const BILL = (id, type, at, actions, ignored = null) =>
  `select public.apply_billing_event('${id}', '${type}', '${at}'::timestamptz, 'PRODUCTION', 'skor_pro_monthly', '${JSON.stringify(actions)}'::jsonb, ${ignored ? `'${ignored}'` : 'null'}) r`;
const b1 = async (sql) => {
  const g = await run('service_role', null, sql);
  return Array.isArray(g) ? g[0]?.r : g;
};
const prof = async (uid) => (await run(null, null, `select is_premium p, subscription_expires_at e, billing_event_at b from public.profiles where id = '${uid}'`))[0];
const premiumAs = async (uid) => (await run('authenticated', uid, 'select public.is_premium_user() v'))[0]?.v;
const FUT = new Date(Date.now() + 7 * 86400_000).toISOString();
const T1 = new Date(Date.now() - 3600_000).toISOString();
const T0 = new Date(Date.now() - 7200_000).toISOString();
const T2 = new Date(Date.now() - 60_000).toISOString();
expect('0021: anon çağıramaz', await run('anon', null, BILL('e0', 'TEST', T1, [])), denied);
expect('0021: authenticated çağıramaz', await run('authenticated', U(30), BILL('e0', 'TEST', T1, [])), denied);
expect('0021: istemci olay tablosunu okuyamaz', await run('authenticated', U(30), 'select * from public.billing_events'), denied);
expect('0021: özet görünümü authenticated kapalı', await run('authenticated', U(30), 'select * from public.admin_billing_summary'), denied);
expect('0021: INITIAL_PURCHASE → ok', await b1(BILL('e1', 'INITIAL_PURCHASE', T1, [{ kind: 'grant', user_id: U(30), expires_at: FUT }])), (g) => g === 'ok');
expect('0021: profil Pro + bitiş', await prof(U(30)), (g) => g?.p === true && new Date(g.e).toISOString() === FUT);
expect('0021: is_premium_user true', await premiumAs(U(30)), (g) => g === true);
expect('0021: aynı olay → duplicate', await b1(BILL('e1', 'INITIAL_PURCHASE', T1, [{ kind: 'revoke', user_id: U(30), expires_at: T1 }])), (g) => g === 'duplicate');
expect('0021: duplicate profili değiştirmez', await prof(U(30)), (g) => g?.p === true);
expect('0021: eski (sıra dışı) EXPIRATION profili değiştirmez', await b1(BILL('e0x', 'EXPIRATION', T0, [{ kind: 'revoke', user_id: U(30), expires_at: T0 }])),
  (g) => g === 'ok');
expect('0021: sıra dışı olay sonrası hâlâ Pro', await prof(U(30)), (g) => g?.p === true);
expect('0021: sıra dışı olay kayda applied=0', await run(null, null, `select applied from public.billing_events where event_id = 'e0x'`), (g) => g[0]?.applied === 0);
expect('0021: yeni EXPIRATION → revoke', await b1(BILL('e2', 'EXPIRATION', T2, [{ kind: 'revoke', user_id: U(30), expires_at: T2 }])), (g) => g === 'ok');
expect('0021: is_premium_user false', await premiumAs(U(30)), (g) => g === false);
expect('0021: geçersiz eylem → invalid, kayıt yok', await b1(BILL('e3', 'RENEWAL', T2, [{ kind: 'grant', user_id: 'x', expires_at: FUT }])), (g) => g === 'invalid');
expect('0021: invalid olay yazılmadı', await run(null, null, `select count(*)::int n from public.billing_events where event_id = 'e3'`), (g) => g[0]?.n === 0);
expect('0021: bitişsiz eylem → invalid', await b1(BILL('e3b', 'RENEWAL', T2, [{ kind: 'grant', user_id: U(30) }])), (g) => g === 'invalid');
expect('0021: yok sayılan olay kaydedilir (eylemsiz)', await b1(BILL('e4', 'TEST', T2, [], 'info')), (g) => g === 'ok');
expect('0021: TEST tekrar → duplicate', await b1(BILL('e4', 'TEST', T2, [], 'info')), (g) => g === 'duplicate');
expect('0021: TRANSFER iki kullanıcı tek işlem', await b1(BILL('e5', 'TRANSFER', new Date().toISOString(),
  [{ kind: 'revoke', user_id: U(30), expires_at: T2 }, { kind: 'grant', user_id: U(31), expires_at: FUT }])), (g) => g === 'ok');
expect('0021: TRANSFER alıcı Pro', await premiumAs(U(31)), (g) => g === true);
expect('0021: bilinmeyen kullanıcı atlanır', await b1(BILL('e6', 'RENEWAL', new Date().toISOString(),
  [{ kind: 'grant', user_id: U(99), expires_at: FUT }])), (g) => g === 'ok');
expect('0021: bilinmeyen kullanıcıya profil açılmadı', await run(null, null, `select count(*)::int n from public.profiles where id = '${U(99)}'`), (g) => g[0]?.n === 0);
expect('0021: RENEWAL (U31 birincil)', await b1(BILL('e7', 'RENEWAL', new Date(Date.now() + 1000).toISOString(),
  [{ kind: 'grant', user_id: U(31), expires_at: FUT }])), (g) => g === 'ok');
await run(null, null, `delete from auth.users where id = '${U(31)}'`);
expect('0021: hesap silinince olay kalır, user_id boşalır', await run(null, null, `select user_id from public.billing_events where event_id = 'e7'`),
  (g) => Array.isArray(g) && g.length === 1 && g[0].user_id === null);
expect('0021: profiles UPDATE istemciye kapalı (0001)', await run('authenticated', U(30), `update public.profiles set is_premium = true where id = '${U(30)}' returning id`),
  (g) => g === 'ERR permission denied for table profiles' || (Array.isArray(g) && g.length === 0));
expect('0021: temizlik cron 400 gün', await job('skor-billing-events-cleanup'), (g) => g?.schedule === '55 4 * * *' && /400 days/.test(g?.command ?? ''));
expect('0021: apply_billing_event security definer + search_path', await run(null, null,
  `select prosecdef d, proconfig::text c from pg_proc where proname = 'apply_billing_event'`), (g) => g[0]?.d === true && /search_path=/.test(g[0]?.c ?? ''));

expect('0021: apply_billing_event tek imza (eski 7 parametreli kaldırıldı)', await run(null, null,
  `select count(*)::int n from pg_proc where proname = 'apply_billing_event'`), (g) => g[0]?.n === 1);
expect('0021: SANDBOX grant test hesabı olmayana uygulanmaz', await b1(`select public.apply_billing_event('sbx1', 'INITIAL_PURCHASE', now(), 'SANDBOX', 'skor_pro_monthly',
  '${JSON.stringify([{ kind: 'grant', user_id: U(30), expires_at: FUT }])}'::jsonb, null) r`), (g) => g === 'ok');
expect('0021: sbx1 applied 0 / sandbox_not_tester', await run(null, null, `select applied, ignored from public.billing_events where event_id = 'sbx1'`),
  (g) => Array.isArray(g) && g[0]?.applied === 0 && g[0]?.ignored === 'sandbox_not_tester');

// 6k) 0023 (Döngü 12): report_ai_output genel kayan 24 saat sınırı (app_config.ai_reports_daily_cap, varsayılan 2000)
expect('0023: varsayılan sınır 2000', await run(null, null, `select value::text v from public.app_config where key = 'ai_reports_daily_cap'`),
  (g) => Array.isArray(g) && g[0]?.v === '2000');
const total = (await run(null, null, `select count(*)::int n from public.ai_reports where created_at > now() - interval '24 hours'`))[0].n;
await run(null, null, `update public.app_config set value = '${total + 2}'::jsonb where key = 'ai_reports_daily_cap'`);
await run(null, null, `insert into auth.users (id) values ('${U(40)}'), ('${U(41)}'), ('${U(42)}') on conflict do nothing`);
expect('0023: sınır altı (1) → ok', await r1(U(40), REP(501, 'analysis', null, 'wrong_info', null)), (g) => g === 'ok');
expect('0023: sınır altı (2) → ok', await r1(U(41), REP(502, 'analysis', null, 'wrong_info', null)), (g) => g === 'ok');
expect('0023: genel sınır doldu, yeni kullanıcı → rate_limited', await r1(U(42), REP(503, 'analysis', null, 'wrong_info', null)), (g) => g === 'rate_limited');
expect('0023: sınırda aynı öğe tekrarı → ok (satır açmaz)', await r1(U(40), REP(501, 'analysis', null, 'other', null)), (g) => g === 'ok');
expect('0023: U42 satırı yok', await repCount(U(42)), (g) => g === 0);
expect('0023: admin_ai_report_cap doluluk', await run(null, null, 'select last_24h, cap from public.admin_ai_report_cap'),
  (g) => Array.isArray(g) && g[0]?.last_24h === total + 2 && g[0]?.cap === total + 2);
expect('0023: admin_ai_report_cap istemciye kapalı', await run('authenticated', U(40), 'select * from public.admin_ai_report_cap'), denied);
await run(null, null, `update public.app_config set value = '"bozuk"'::jsonb where key = 'ai_reports_daily_cap'`);
expect('0023: bozuk ayar → varsayılan 2000 → ok', await r1(U(42), REP(503, 'analysis', null, 'wrong_info', null)), (g) => g === 'ok');
await run(null, null, `update public.app_config set value = '0'::jsonb where key = 'ai_reports_daily_cap'`);
expect('0023: sınır 0 (acil durdurma) → rate_limited', await r1(U(42), REP(504, 'analysis', null, 'wrong_info', null)), (g) => g === 'rate_limited');
await run(null, null, `delete from public.app_config where key = 'ai_reports_daily_cap'`);
expect('0023: ayar silinmiş → varsayılan 2000 → ok', await r1(U(42), REP(505, 'analysis', null, 'wrong_info', null)), (g) => g === 'ok');
expect('0023: report_ai_output security definer + search_path', await run(null, null,
  `select prosecdef d, proconfig::text c from pg_proc where proname = 'report_ai_output'`), (g) => g.length === 1 && g[0]?.d === true && /search_path=/.test(g[0]?.c ?? ''));
expect('0023: anon hâlâ çağıramaz', await run('anon', null, REP(1, 'analysis', null, 'wrong_info', null)), denied);

// 6l) 0024 (Döngü 13, F10): standings herkese okunur, yazma yalnız service_role; claim 6 saat kuralı
await run(null, null, `insert into public.standings (league_id, season, group_name, rank, team_id, team_name, points)
  values (203, 2026, 'Süper Lig', 1, 645, 'Galatasaray', 36), (203, 2026, 'Süper Lig', 2, 611, 'Fenerbahce', 33)`);
expect('0024: anon okur', await run('anon', null, 'select team_id from public.standings order by rank'),
  (g) => Array.isArray(g) && g.length === 2 && Number(g[0].team_id) === 645);
expect('0024: authenticated okur', await run('authenticated', U(1), 'select count(*)::int n from public.standings'),
  (g) => Array.isArray(g) && g[0]?.n === 2);
expect('0024: anon yazamaz', await run('anon', null, `insert into public.standings (league_id, season, rank, team_id, team_name) values (1, 2026, 1, 1, 'x')`), denied);
expect('0024: authenticated güncelleyemez', await run('authenticated', U(1), 'update public.standings set points = 99'), denied);
expect('0024: authenticated silemez', await run('authenticated', U(1), 'delete from public.standings'), denied);
expect('0024: standings_fetches istemciye kapalı', await run('authenticated', U(1), 'select * from public.standings_fetches'), denied);
expect('0024: claim istemciye kapalı (anon)', await run('anon', null, 'select public.claim_standings_fetch(203, 2026)'), denied);
expect('0024: claim istemciye kapalı (authenticated)', await run('authenticated', U(1), 'select public.claim_standings_fetch(203, 2026)'), denied);
const claimSt = async (lg, s, min) => {
  const g = await run('service_role', null, `select public.claim_standings_fetch(${lg}, ${s}${min ? `, ${min}` : ''}) c`);
  return Array.isArray(g) ? g[0]?.c : g;
};
expect('0024: ilk claim → true', await claimSt(203, 2026), (g) => g === true);
expect('0024: 6 saat dolmadan → false', await claimSt(203, 2026), (g) => g === false);
expect('0024: başka lig ayrı hak → true', await claimSt(39, 2026), (g) => g === true);
expect('0024: aynı lig başka sezon ayrı hak → true', await claimSt(203, 2025), (g) => g === true);
await run(null, null, `update public.standings_fetches set fetched_at = now() - interval '361 minutes' where league_id = 203 and season = 2026`);
expect('0024: 6 saat geçince → true', await claimSt(203, 2026), (g) => g === true);
await run(null, null, `update public.standings_fetches set fetched_at = now() - interval '31 minutes' where league_id = 203 and season = 2026`);
expect('0024: özel aralık (30 dk) → true', await claimSt(203, 2026, 30), (g) => g === true);
expect('0024: geçersiz sezon → hata', await run('service_role', null, 'select public.claim_standings_fetch(203, 0)'),
  (g) => typeof g === 'string' && g.includes('geçersiz'));
// Supabase'de service_role BYPASSRLS'tir (Edge yazar); taklit rol burada aynı yapılır
await run(null, null, 'alter role service_role bypassrls');
expect('0024: service_role yazar (upsert)', await run('service_role', null, `insert into public.standings
  (league_id, season, group_name, rank, team_id, team_name, points) values (203, 2026, 'Süper Lig', 1, 645, 'Galatasaray', 39)
  on conflict (league_id, season, team_id, group_name) do update set points = excluded.points returning points`),
  (g) => Array.isArray(g) && g[0]?.points === 39);
expect('0024: claim security definer + search_path', await run(null, null,
  `select prosecdef d, proconfig::text c from pg_proc where proname = 'claim_standings_fetch'`),
  (g) => g.length === 1 && g[0]?.d === true && /search_path=/.test(g[0]?.c ?? '') && !/public/.test(g[0]?.c ?? ''));

// 6m) 0025 (Döngü 15, F2): AI vitrini + Pro bekleme listesi
await run(null, null, `insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type, league_priority) values
  (2501, 'L', now() - interval '1 day', 'A1', 'B1', 'FT', 'football', 1), (2502, 'L', now() - interval '1 day', 'A2', 'B2', 'FT', 'football', 1),
  (2503, 'L', now() - interval '1 day', 'A3', 'B3', 'AET', 'football', 1), (2504, 'L', now() - interval '1 day', 'A4', 'B4', 'PEN', 'football', 1),
  (2505, 'L', now() + interval '1 day', 'A5', 'B5', 'NS', 'football', 1), (2506, 'L', now() - interval '1 day', 'A6', 'B6', 'FT', 'football', 1),
  (2507, 'NBA', now() - interval '1 day', 'A7', 'B7', 'FT', 'nba', 5), (2508, 'L', now() - interval '1 day', 'A8', 'B8', 'FT', 'football', 1)`);
await run(null, null, `insert into public.match_analyses (fixture_id, tactical_payload) values
  (2501, '{"k":1}'), (2502, '{"k":2}'), (2503, '{"k":3}'), (2504, '{"k":4}'), (2505, '{"k":5}'), (2507, '{"k":7}'), (2508, '{"k":8}')`);
await run(null, null, `insert into auth.users (id) values ('${U(60)}'), ('${U(61)}') on conflict do nothing`);
await run(null, null, `update public.profiles set is_premium = true, subscription_expires_at = null where id = '${U(61)}'`);
const readA = async (uid, fx, role = 'authenticated') => {
  const g = await run(role, uid, `select fixture_id from public.match_analyses where fixture_id = ${fx}`);
  return Array.isArray(g) ? g.length : g;
};
const show = async (fx, on = true) => {
  const g = await run('service_role', null, `select public.set_ai_showcase(${fx}, ${on}) r`);
  return Array.isArray(g) ? g[0]?.r : g;
};
expect('0025: vitrin öncesi Pro olmayan raporu okuyamaz', await readA(U(60), 2501), (g) => g === 0);
expect('0025: Pro kullanıcı okur (0001 politikası)', await readA(U(61), 2501), (g) => g === 1);
expect('0025: set_ai_showcase authenticated çağıramaz', await run('authenticated', U(60), 'select public.set_ai_showcase(2501, true)'), denied);
expect('0025: set_ai_showcase anon çağıramaz', await run('anon', null, 'select public.set_ai_showcase(2501, true)'), denied);
expect('0025: pick_ai_showcase authenticated çağıramaz', await run('authenticated', U(60), 'select public.pick_ai_showcase(1)'), denied);
expect('0025: ai_showcase istemci yazamaz', await run('authenticated', U(60), `insert into public.ai_showcase (fixture_id, sport_type) values (2501, 'football')`), denied);
expect('0025: vitrine al → ok', await show(2501), (g) => g === 'ok');
expect('0025: Pro olmayan vitrin raporunu okur', await readA(U(60), 2501), (g) => g === 1);
expect('0025: vitrin DIŞI rapor hâlâ yalnız Pro', await readA(U(60), 2502), (g) => g === 0);
expect('0025: anon vitrin raporunu da okuyamaz', await readA(null, 2501, 'anon'), (g) => g === 0);
expect('0025: anon vitrin listesini okur', await run('anon', null, 'select fixture_id from public.ai_showcase'), (g) => Array.isArray(g) && g.length === 1);
expect('0025: başlamamış maç → not_finished', await show(2505), (g) => g === 'not_finished');
expect('0025: raporsuz maç → no_analysis', await show(2506), (g) => g === 'no_analysis');
expect('0025: olmayan maç → not_found', await show(987654), (g) => g === 'not_found');
expect('0025: 2. vitrin (AET) → ok', await show(2502), (g) => g === 'ok');
expect('0025: 3. vitrin (AET) → ok', await show(2503), (g) => g === 'ok');
expect('0025: 4. vitrin → weekly_limit', await show(2504), (g) => g === 'weekly_limit');
expect('0025: görünür vitrini tekrar almak hak harcamaz → ok', await show(2501), (g) => g === 'ok');
expect('0025: sınır veritabanında (service_role doğrudan insert)', await run('service_role', null,
  `insert into public.ai_showcase (fixture_id, sport_type) values (2504, 'football')`), (g) => typeof g === 'string' && g.includes('weekly_limit'));
expect('0025: vitrinden al → ok', await show(2503, false), (g) => g === 'ok');
expect('0025: gizlenen vitrin raporu yeniden yalnız Pro', await readA(U(60), 2503), (g) => g === 0);
expect('0025: gizlenen vitrin hakkı geri vermez → weekly_limit', await show(2504), (g) => g === 'weekly_limit');
// Zaman yolculuğu yalnız testte: tetikleyici geriye tarihi reddeder (Döngü 12 bulgu 1), replica modu onu atlar
const timeTravel = (sql) => db.exec(`reset role; set session_replication_role = replica; ${sql}; set session_replication_role = origin;`);
expect('0025: service_role showcased_at geriye alamaz', await run('service_role', null,
  `update public.ai_showcase set showcased_at = now() - interval '8 days' where fixture_id = 2501`), (g) => typeof g === 'string' && g.includes('backdate'));
expect('0025: service_role vitrin satırını silemez (hak iade yok)', await run('service_role', null,
  `delete from public.ai_showcase where fixture_id = 2501`), (g) => typeof g === 'string' && g.includes('delete_forbidden'));
expect('0025: service_role TRUNCATE edemez', await run('service_role', null, 'truncate public.ai_showcase'),
  (g) => typeof g === 'string' && /truncate_forbidden|permission denied/.test(g));
await timeTravel(`update public.ai_showcase set showcased_at = now() - interval '8 days' where fixture_id = 2501`);
expect('0025: 7 gün dolan vitrin raporu yeniden yalnız Pro', await readA(U(60), 2501), (g) => g === 0);
expect('0025: 7 gün dolunca hak açılır → ok', await show(2504), (g) => g === 'ok');
expect('0025: PEN vitrin Pro olmayan okur', await readA(U(60), 2504), (g) => g === 1);
// Otomatik kural: hak dolu → 0; pencere boşalınca en çok takip edilen (lig önceliği daha düşük olsa da) önce
expect('0025: otomatik kural hak doluyken 0', await run('service_role', null, 'select public.pick_ai_showcase(3) n'), (g) => Array.isArray(g) && g[0]?.n === 0);
await timeTravel(`update public.ai_showcase set showcased_at = now() - interval '8 days'`);
await run(null, null, `insert into public.match_follows (user_id, fixture_id) values ('${U(60)}', 2507), ('${U(61)}', 2507)`);
expect('0025: otomatik kural 1 seçer', await run('service_role', null, 'select public.pick_ai_showcase(1) n'), (g) => Array.isArray(g) && g[0]?.n === 1);
expect('0025: seçilen en çok takip edilen (NBA 2507, auto)', await run(null, null,
  `select fixture_id, sport_type, picked_by from public.ai_showcase where showcased_at > now() - interval '7 days'`),
  (g) => Array.isArray(g) && g.length === 1 && Number(g[0].fixture_id) === 2507 && g[0].sport_type === 'nba' && g[0].picked_by === 'auto');
expect('0025: kalan aday tek (2508); raporsuz / başlamamış seçilmez', await run('service_role', null, 'select public.pick_ai_showcase(5) n'),
  (g) => Array.isArray(g) && g[0]?.n === 1);
expect('0025: aday kalmadı → 0', await run('service_role', null, 'select public.pick_ai_showcase(5) n'), (g) => Array.isArray(g) && g[0]?.n === 0);
expect('0025: cron işi otomatik bayrağa bağlı', await job('skor-ai-showcase-auto'),
  (g) => g?.schedule === '30 22 * * 0,3,6' && g.command.includes('ai_showcase_auto') && g.command.includes('pick_ai_showcase(1)'));
expect('0025: otomatik kural varsayılan kapalı', await run(null, null, `select value::text v from public.app_config where key = 'ai_showcase_auto'`),
  (g) => Array.isArray(g) && g[0]?.v === 'false');
// Bekleme listesi
const wl = async (uid, sql, role = 'authenticated') => {
  const g = await run(role, uid, `select ${sql} r`);
  return Array.isArray(g) ? g[0]?.r : g;
};
expect('0025: anon listeye katılamaz', await run('anon', null, `select public.join_pro_waitlist('showcase', 'football', 2501, false)`), denied);
expect('0025: anon durum okuyamaz', await run('anon', null, 'select public.get_waitlist_status()'), denied);
expect('0025: oturumsuz katılma → unauthenticated', await wl(null, `public.join_pro_waitlist('paywall')`), (g) => typeof g === 'string' && g.includes('unauthenticated'));
expect('0025: katılmadan önce durum', await wl(U(60), 'public.get_waitlist_status()'), (g) => g?.joined === false && g?.founder === false);
expect('0025: vitrinden katıl', await wl(U(60), `public.join_pro_waitlist('showcase', 'football', 2501, false)`), (g) => g?.joined === true && g?.founder === false);
expect('0025: ikinci katılma çift satır açmaz, founder güncellenir', await wl(U(60), `public.join_pro_waitlist('paywall', null, null, true)`),
  (g) => g?.founder === true);
expect('0025: ilk kaynak ve vitrin atfı korunur', await run(null, null, `select source, sport, showcase_fixture_id, founder from public.pro_waitlist where user_id = '${U(60)}'`),
  (g) => Array.isArray(g) && g.length === 1 && g[0].source === 'showcase' && g[0].sport === 'football' && Number(g[0].showcase_fixture_id) === 2501 && g[0].founder === true);
expect('0025: founder geri alınır', await wl(U(60), `public.join_pro_waitlist('paywall', null, null, false)`), (g) => g?.founder === false);
expect('0025: geçersiz kaynak → hata', await wl(U(61), `public.join_pro_waitlist('paywall_founder')`), (g) => typeof g === 'string' && g.includes('invalid_source'));
expect('0025: vitrin olmayan maç kimliği saklanmaz', await wl(U(61), `public.join_pro_waitlist('ai_tab', 'nba', 2506, false)`), (g) => g?.joined === true);
expect('0025: U61 atfı null', await run(null, null, `select showcase_fixture_id from public.pro_waitlist where user_id = '${U(61)}'`),
  (g) => Array.isArray(g) && g[0]?.showcase_fixture_id === null);
expect('0025: başkasının kaydı okunmaz', await run('authenticated', U(61), 'select user_id from public.pro_waitlist'),
  (g) => Array.isArray(g) && g.length === 1 && g[0].user_id === U(61));
expect('0025: doğrudan yazma kapalı', await run('authenticated', U(61), `insert into public.pro_waitlist (user_id, source) values ('${U(61)}', 'paywall')`), denied);
expect('0025: doğrudan güncelleme kapalı', await run('authenticated', U(60), 'update public.pro_waitlist set founder = true'), denied);
expect('0025: listeden çık → true', await wl(U(60), 'public.leave_pro_waitlist()'), (g) => g === true);
expect('0025: çıkınca durum', await wl(U(60), 'public.get_waitlist_status()'), (g) => g?.joined === false);
expect('0025: tekrar çık → false', await wl(U(60), 'public.leave_pro_waitlist()'), (g) => g === false);
await run(null, null, `delete from auth.users where id = '${U(61)}'`);
expect('0025: hesap silinince kayıt silinir (cascade)', await run(null, null, `select count(*)::int n from public.pro_waitlist where user_id = '${U(61)}'`),
  (g) => Array.isArray(g) && g[0]?.n === 0);
expect('0025: RPC\'ler security definer + search_path boş', await run(null, null,
  `select proname, prosecdef d, proconfig::text c from pg_proc where proname in ('join_pro_waitlist', 'leave_pro_waitlist', 'get_waitlist_status',
   'set_ai_showcase', 'pick_ai_showcase', 'is_ai_showcase', 'ai_showcase_guard')`),
  (g) => Array.isArray(g) && g.length === 7 && g.every((r) => r.d === true && /search_path=/.test(r.c ?? '') && !/public/.test(r.c ?? '')));
expect('0025: founder belirtilmeden yeniden katılma işareti silmez', await (async () => {
  await run(null, null, `insert into auth.users (id) values ('${U(62)}') on conflict do nothing`);
  await wl(U(62), `public.join_pro_waitlist('paywall', null, null, true)`);
  return wl(U(62), `public.join_pro_waitlist('showcase')`);
})(), (g) => g?.founder === true);

// 6n) 0026 (Döngü 17, F12b — yalnız NBA): akıllı zamanlayıcı tabloları, RPC'ler, cron, geri dönüş
const F26 = files.find((x) => /^0026_/.test(x));
const cronOf = async (d) => Object.fromEntries((await d.query('select jobname, schedule, command from cron.job')).rows.map((r) => [r.jobname, r]));
// 0025'e kadar ve 0026 dahil iki ayrı veritabanı: yalnız NBA canlı işi değişir
const pre26 = await cronOf(await applyAll(files.filter((x) => x < '0026'), 'pre-0026'));
const post26db = await applyAll(files.filter((x) => x <= F26), 'zincir-26');
const post26 = await cronOf(post26db);
const changed = [...new Set([...Object.keys(pre26), ...Object.keys(post26)])]
  .filter((k) => JSON.stringify(pre26[k]) !== JSON.stringify(post26[k])).sort();
expect('0026: değişen cron işleri yalnız nba-sync-live/tick + log temizliği', changed,
  (g) => JSON.stringify(g) === '["nba-sync-live","nba-sync-tick","skor-poll-log-cleanup"]');
expect('0026: nba-sync-live kaldırıldı', post26['nba-sync-live'] ?? null, (g) => g === null);
expect('0026: nba-sync-tick 2-59/5, mode tick', post26['nba-sync-tick'],
  (g) => g?.schedule === '2-59/5 * * * *' && g.command.includes(`call_edge_function('sync-nba', '{"mode":"tick"}'::jsonb)`));
expect('0026: skor-poll-log-cleanup 52 4, 14 gün', post26['skor-poll-log-cleanup'],
  (g) => g?.schedule === '52 4 * * *' && g.command.includes("interval '14 days'"));
expect('0026: futbol ve fikstür işleri aynen (skor-sync-live/schedule/cleanup, nba-sync-schedule)',
  ['skor-sync-live', 'skor-sync-schedule', 'skor-sync-cleanup', 'nba-sync-schedule'].map((k) => JSON.stringify(pre26[k]) === JSON.stringify(post26[k]) && !!post26[k]),
  (g) => g.every(Boolean));
expect('0026: hiçbir iş mode=tick ile sync-matches çağırmaz', Object.values(post26).filter((j) => j.command.includes('sync-matches') && j.command.includes('tick')).length,
  (n) => n === 0);
expect('0026: tekrar (zincirde) cron tekil', (await db.query(`select count(*)::int n from cron.job where jobname in ('nba-sync-tick', 'skor-poll-log-cleanup')`)).rows[0].n,
  (n) => n === 2);
expect('0026: sync_state yalnız nba satırı', await run(null, null, 'select sport from public.sync_state order by 1'),
  (g) => Array.isArray(g) && g.length === 1 && g[0].sport === 'nba');
for (const t of ['sync_state', 'sync_poll_log']) {
  expect(`0026: ${t} RLS açık`, await run(null, null, `select relrowsecurity r from pg_class where oid = 'public.${t}'::regclass`), (g) => g[0]?.r === true);
  expect(`0026: ${t} anon okuyamaz`, await run('anon', null, `select * from public.${t}`), denied);
  expect(`0026: ${t} authenticated okuyamaz`, await run('authenticated', U(60), `select * from public.${t}`), denied);
  expect(`0026: ${t} authenticated yazamaz`, await run('authenticated', U(60), `delete from public.${t}`), denied);
}
const RPC26 = [
  `public.sync_candidates('nba', now())`,
  `public.claim_sync_poll('nba', 210, 'x')`,
  `public.claim_sync_enrich('nba', 1770)`,
  `public.record_sync_state('nba', 'x', 1, now(), 1)`,
  `public.log_sync_poll('nba', 'x', 1, 2, 1, 0)`,
];
for (const c of RPC26) {
  const name = c.slice(7, c.indexOf('('));
  expect(`0026: ${name} anon çağıramaz`, await run('anon', null, `select ${c}`), denied);
  expect(`0026: ${name} authenticated çağıramaz`, await run('authenticated', U(60), `select ${c}`), denied);
}
expect('0026: RPC\'ler security definer + search_path boş', await run(null, null,
  `select proname, prosecdef d, proconfig::text c from pg_proc where proname in
   ('sync_candidates', 'claim_sync_poll', 'claim_sync_enrich', 'record_sync_state', 'log_sync_poll')`),
  (g) => Array.isArray(g) && g.length === 5 && g.every((r) => r.d === true && /search_path=/.test(r.c ?? '') && !/public/.test(r.c ?? '')));
// claim: ilk tick sahiplenir, çakışan ikinci sahiplenemez; aralık dolunca yeniden
const sr = async (sql) => {
  const g = await run('service_role', null, `select ${sql} r`);
  return Array.isArray(g) ? g[0]?.r : g;
};
expect('0026: claim_sync_poll ilk → true', await sr(`public.claim_sync_poll('nba', 210, 'interval')`), (g) => g === true);
expect('0026: claim_sync_poll çakışan → false', await sr(`public.claim_sync_poll('nba', 210, 'interval')`), (g) => g === false);
await run(null, null, `update public.sync_state set last_poll_at = now() - interval '4 minutes' where sport = 'nba'`);
expect('0026: 4 dk sonra (min 210 sn) → true', await sr(`public.claim_sync_poll('nba', 210, 'milestone')`), (g) => g === true);
expect('0026: futbol satırı yok → claim false (futbol tick yok)', await sr(`public.claim_sync_poll('football', 0, 'interval')`), (g) => g === false);
expect('0026: claim_sync_enrich ilk → true, ikinci → false',
  [await sr(`public.claim_sync_enrich('nba', 1770)`), await sr(`public.claim_sync_enrich('nba', 1770)`)], (g) => g[0] === true && g[1] === false);
// record: remaining null ise eskisi korunur
await sr(`public.record_sync_state('nba', 'wait', 9.5, now() + interval '5 minutes', 42)`);
await sr(`public.record_sync_state('nba', 'no_window', null, null, null)`);
expect('0026: record_sync_state null kalan → 42 korunur, karar güncellenir', await run(null, null,
  `select remaining, remaining_at is not null a, last_reason, last_gap_min from public.sync_state where sport = 'nba'`),
  (g) => g[0]?.remaining === 42 && g[0].a === true && g[0].last_reason === 'no_window' && g[0].last_gap_min === null);
// log: requests = before − after (biliniyorsa), negatif olmaz
await sr(`public.log_sync_poll('nba', 'interval', 6.5, 50, 48, 3)`);
await sr(`public.log_sync_poll('nba', 'milestone', 6.5, null, 47, 2)`);
await sr(`public.log_sync_poll('nba', 'enrich', null, 10, 100, null)`);
expect('0026: log_sync_poll requests 2 / null / 0', await run(null, null, `select reason, requests from public.sync_poll_log order by id`),
  (g) => JSON.stringify(g.map((r) => [r.reason, r.requests])) === '[["interval",2],["milestone",null],["enrich",0]]');
// sync_candidates: pencere [şimdi − 8 sa, until], spor ayrımı, takip ve NBA detay ihtiyacı
await run(null, null, `insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type, stats, box_score) values
  (2601, 'NBA', now() + interval '2 hours', 'A', 'B', 'NS', 'nba', null, null),
  (2602, 'NBA', now() - interval '1 hour', 'A', 'B', 'LIVE', 'nba', null, null),
  (2603, 'NBA', now() - interval '3 hours', 'A', 'B', 'FT', 'nba', null, null),
  (2604, 'NBA', now() - interval '3 hours', 'A', 'B', 'FT', 'nba', '{"k":1}', '[]'),
  (2605, 'NBA', now() - interval '3 hours', 'A', 'B', 'FT', 'nba', '{"k":1}', null),
  (2606, 'NBA', now() - interval '9 hours', 'A', 'B', 'LIVE', 'nba', null, null),
  (2607, 'NBA', now() + interval '30 hours', 'A', 'B', 'NS', 'nba', null, null),
  (2608, 'L', now() + interval '1 hour', 'A', 'B', 'NS', 'football', null, null)`);
await run(null, null, `insert into public.match_follows (user_id, fixture_id) values ('${U(60)}', 2602)`);
const cands = await run('service_role', null, `select fixture_id, followed, needs_detail from public.sync_candidates('nba', now() + interval '1 day') order by 1`);
expect('0026: sync_candidates NBA penceresi (2601–2605; −9 sa, +30 sa, futbol yok)', Array.isArray(cands) ? cands.map((r) => Number(r.fixture_id)) : cands,
  (g) => JSON.stringify(g) === '[2601,2602,2603,2604,2605]');
expect('0026: takip ve detay ihtiyacı (FT + stats/box_score eksik)', Array.isArray(cands) ? cands.map((r) => [Number(r.fixture_id), r.followed, r.needs_detail]) : cands,
  (g) => JSON.stringify(g) === '[[2601,false,false],[2602,true,false],[2603,false,true],[2604,false,false],[2605,false,true]]');
// Başlık notu: ücretli NBA dakikalık alter_job (yalnız API_NBA_PAID=1 günü) — yorumdan birebir
const src26 = readFileSync(new URL(F26, DIR), 'utf8');
const paidLine = src26.match(/--\s+(select cron\.alter_job\(\(select jobid from cron\.job where jobname = 'nba-sync-tick'\)[^\n]*;)/)?.[1];
expect('0026: ücretli NBA alter_job notu bulundu', !!paidLine, (v) => v);
if (paidLine) {
  const r = await post26db.exec(paidLine).then(() => 'ok', (e) => e.message);
  const t = (await post26db.query(`select schedule from cron.job where jobname = 'nba-sync-tick'`)).rows[0]?.schedule;
  expect('0026: alter_job → nba-sync-tick dakikalık', [r, t], (g) => g[0] === 'ok' && g[1] === '* * * * *');
}
// GERİ DÖNÜŞ bloğu: yorumdan çıkarılır ve çalıştırılır → 0004 NBA ritmi (0025 sonrası ile birebir)
const rb = src26.slice(src26.lastIndexOf('GERİ DÖNÜŞ')).split('\n').slice(1)
  .filter((l) => /^-- (select|  \$\$)/.test(l)).map((l) => l.slice(3)).join('\n');
const rbRes = await post26db.exec(rb).then(() => 'ok', (e) => e.message);
const after = await cronOf(post26db);
expect('0026 GERİ DÖNÜŞ: hatasız, nba-sync-tick yok', [rbRes, after['nba-sync-tick']], (g) => g[0] === 'ok' && g[1] === undefined);
expect('0026 GERİ DÖNÜŞ: nba-sync-live 0004 ile birebir (*/30 23,0-6, mode live)', after['nba-sync-live'],
  (g) => JSON.stringify(g) === JSON.stringify(pre26['nba-sync-live']) && g?.schedule === '*/30 23,0-6 * * *' && g.command.includes('{"mode":"live"}'));
expect('0026 GERİ DÖNÜŞ: diğer işler 0025 sonrası ile aynı (+ zararsız log temizliği)',
  Object.keys({ ...pre26, ...after }).filter((k) => JSON.stringify(pre26[k]) !== JSON.stringify(after[k])).sort(),
  (g) => JSON.stringify(g) === '["skor-poll-log-cleanup"]');
expect('0026 geri dönüşten sonra yeniden uygulanabilir', await post26db.exec(prep(src26)).then(async () =>
  (await post26db.query(`select count(*)::int n from cron.job where jobname in ('nba-sync-live', 'nba-sync-tick')`)).rows[0].n, (e) => e.message),
  (n) => n === 1);

// 6o) 0027 (Döngü 19, F1 sabah NBA özeti): tercih, claim, RLS, RPC yetkileri, Hata bildir yüzeyi, cron, geri dönüş
const F27 = files.find((x) => /^0027_/.test(x));
const src27 = readFileSync(new URL(F27, DIR), 'utf8');
const pre27 = await cronOf(await applyAll(files.filter((x) => x < '0027'), 'pre-0027'));
const post27 = await cronOf(db);
const changed27 = [...new Set([...Object.keys(pre27), ...Object.keys(post27)])]
  .filter((k) => JSON.stringify(pre27[k]) !== JSON.stringify(post27[k])).sort();
expect('0027: değişen cron işleri yalnız skor-nba-digest(-cleanup)', changed27,
  (g) => JSON.stringify(g) === '["skor-nba-digest","skor-nba-digest-cleanup"]');
expect('0027: skor-nba-digest 5,35 6 UTC → send-nba-digest', post27['skor-nba-digest'],
  (g) => g?.schedule === '5,35 6 * * *' && g.command.includes(`call_edge_function('send-nba-digest', '{}'::jsonb)`));
expect('0027: temizlik 57 4, 60 gün TSİ', post27['skor-nba-digest-cleanup'],
  (g) => g?.schedule === '57 4 * * *' && g.command.includes("'Europe/Istanbul'") && g.command.includes('- 60'));
expect('0027: skor-sync-% sayısı 0027 öncesiyle aynı',
  [Object.keys(pre27).filter((k) => k.startsWith('skor-sync-')).length, Object.keys(post27).filter((k) => k.startsWith('skor-sync-')).length],
  (g) => g[0] === g[1] && g[0] > 0);
expect('0027: özellik KAPALI başlar, Gemini sınırı 20, öne çıkan liste boş', await run(null, null,
  `select key, value::text v from public.app_config where key in ('nba_digest_enabled', 'nba_recap_daily_cap', 'nba_featured_players') order by 1`),
  (g) => JSON.stringify(g) === '[{"key":"nba_digest_enabled","v":"false"},{"key":"nba_featured_players","v":"[]"},{"key":"nba_recap_daily_cap","v":"20"}]');
expect('0027: begin/commit tek işlem (R-b)', [/^begin;$/m.test(src27), /^commit;$/m.test(src27)], (g) => g[0] && g[1]);
// set_notification_prefs: tek fonksiyon (aşırı yükleme yok), 5 adlı ve 6 adlı çağrı
// Döngü 31: zincir 0030'u da içerir → tek tanım 9 parametre (0030 sonrası 3 yeni varsayılanlı); 5/6 adlı çağrılar aynen
expect('0027/0030: set_notification_prefs tek tanım (9 parametre, 4 varsayılan)', await run(null, null,
  `select pronargs n, pronargdefaults d from pg_proc where proname = 'set_notification_prefs'`),
  (g) => Array.isArray(g) && g.length === 1 && g[0].n === 9 && g[0].d === 4);
const P1 = U(2770);
const P2 = U(2771);
await run(null, null, `insert into auth.users (id) values ('${P1}'), ('${P2}') on conflict do nothing`);
const prefsOf = async (u) => (await run(null, null, `select kickoff, nba_digest from public.notification_prefs where user_id = '${u}'`))[0];
// PostgREST adlı çağrı = SQL adlı gösterim (=>): 5 adlı çağrı varsayılanlı 6 parametreli tek fonksiyonla eşleşir
const SET5 = (k) => `select public.set_notification_prefs(p_halftime => true, p_pressure => true, p_nba_run => true, p_red_card => true, p_kickoff => ${k})`;
const SET6 = (k, d) => `select public.set_notification_prefs(p_halftime => true, p_pressure => true, p_nba_run => true, p_red_card => true, p_kickoff => ${k}, p_nba_digest => ${d})`;
expect('0027: 5 adlı çağrı (eski istemci) ilk kayıt → nba_digest true', [await run('authenticated', P1, SET5('false')), await prefsOf(P1)],
  (g) => Array.isArray(g[0]) && g[1]?.kickoff === false && g[1]?.nba_digest === true);
expect('0027: 6 adlı çağrı false yazar', [await run('authenticated', P1, SET6('true', 'false')), await prefsOf(P1)],
  (g) => Array.isArray(g[0]) && g[1]?.kickoff === true && g[1]?.nba_digest === false);
expect('0027 R-a: 5 adlı çağrı mevcut false\'u KORUR (eski istemci ezmez)', [await run('authenticated', P1, SET5('false')), await prefsOf(P1)],
  (g) => Array.isArray(g[0]) && g[1]?.kickoff === false && g[1]?.nba_digest === false);
expect('0027: 6 adlı çağrı true\'ya geri açar', [await run('authenticated', P1, SET6('false', 'true')), await prefsOf(P1)],
  (g) => g[1]?.nba_digest === true);
expect('0027: 6 adlı çağrı null → ilk kayıtta true', [await run('authenticated', P2, SET6('true', 'null')), await prefsOf(P2)],
  (g) => Array.isArray(g[0]) && g[1]?.nba_digest === true);
expect('0027: 5 konumsal çağrı da çalışır', await run('authenticated', P2, `select public.set_notification_prefs(true, true, true, true, true)`), Array.isArray);
expect('0027: set_notification_prefs anon çağıramaz', await run('anon', null, SET6('true', 'true')), denied);
expect('0027: set_notification_prefs oturumsuz → unauthenticated', await run('authenticated', null, SET5('true')),
  (g) => typeof g === 'string' && g.includes('unauthenticated'));
expect('0027: varsayılan (satırsız kullanıcı) kolon default true', await run(null, null,
  `select column_default d from information_schema.columns where table_name = 'notification_prefs' and column_name = 'nba_digest'`),
  (g) => g[0]?.d === 'true');
// claim_nba_digest: yalnız service_role; aynı gün ikinci çağrı boş; yinelenen kullanıcı tek satır
const C1 = U(2772);
const C2 = U(2773);
await run(null, null, `insert into auth.users (id) values ('${C1}'), ('${C2}') on conflict do nothing`);
const CLAIM = (items, pass = 1, day = '2026-12-10') => `select u::text from public.claim_nba_digest('${day}'::date, ${pass}::smallint, '${JSON.stringify(items)}'::jsonb) u`;
expect('0027: claim anon çağıramaz', await run('anon', null, CLAIM([{ u: C1, f: [1] }])), denied);
expect('0027: claim authenticated çağıramaz', await run('authenticated', C1, CLAIM([{ u: C1, f: [1] }])), denied);
expect('0027: claim ilk → iki kullanıcı (yinelenen tek)', await run('service_role', null, CLAIM([{ u: C1, f: [11, 12] }, { u: C2, f: [] }, { u: C1, f: [11] }])),
  (g) => Array.isArray(g) && g.map((r) => r.u).sort().join() === [C1, C2].sort().join());
expect('0027: aynı gün ikinci claim (geçiş 2) boş', await run('service_role', null, CLAIM([{ u: C1, f: [11] }, { u: C2, f: [13] }], 2)),
  (g) => Array.isArray(g) && g.length === 0);
expect('0027: ertesi gün yeniden sahiplenir', await run('service_role', null, CLAIM([{ u: C1, f: [14] }], 1, '2026-12-11')),
  (g) => Array.isArray(g) && g.length === 1);
expect('0027: log satırları (fixture_ids, pass)', await run(null, null,
  `select fixture_ids::text f, pass from public.nba_digest_log where user_id = '${C1}' and digest_date = '2026-12-10'`),
  (g) => g[0]?.f === '{11,12}' && g[0]?.pass === 1);
expect('0027: claim null/boş liste → boş', await run('service_role', null, `select * from public.claim_nba_digest('2026-12-12', 1::smallint, null)`),
  (g) => Array.isArray(g) && g.length === 0);
// RLS
expect('0027: authenticated nba_digest_log okuyamaz', await run('authenticated', C1, 'select * from public.nba_digest_log'), denied);
expect('0027: anon nba_digest_log okuyamaz', await run('anon', null, 'select * from public.nba_digest_log'), denied);
await run(null, null, `insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type) values
  (2701, 'NBA', now() - interval '8 hours', 'Rockets', 'Lakers', 'FT', 'nba') on conflict do nothing`);
await run(null, null, `insert into public.nba_game_recaps (fixture_id, recap, source) values (2701, 'Rockets, Lakers karşısında 112-105 kazandı.', 'template')`);
expect('0027: authenticated nba_game_recaps okur', await run('authenticated', C1, 'select fixture_id from public.nba_game_recaps'),
  (g) => Array.isArray(g) && g.length === 1);
expect('0027: authenticated nba_game_recaps yazamaz', await run('authenticated', C1,
  `insert into public.nba_game_recaps (fixture_id, recap, source) values (2701, 'x', 'gemini')`), denied);
expect('0027: authenticated nba_game_recaps güncelleyemez', await run('authenticated', C1, `update public.nba_game_recaps set recap = 'x'`), denied);
expect('0027: recap uzunluk kısıtı (281) ', await run(null, null,
  `insert into public.nba_game_recaps (fixture_id, recap, source) values (2701, repeat('a', 281), 'gemini') on conflict (fixture_id) do update set recap = excluded.recap`),
  (g) => typeof g === 'string' && g.includes('check'));
expect('0027: maç silinince özet silinir', [await run(null, null, 'delete from public.matches where fixture_id = 2701'),
  (await run(null, null, 'select count(*)::int n from public.nba_game_recaps where fixture_id = 2701'))[0]?.n], (g) => g[1] === 0);
// mark_nba_digest_opened: yalnız kendi satırı, bir kez
const opened = async (u) => (await run(null, null, `select opened_at from public.nba_digest_log where user_id = '${u}' and digest_date = '2026-12-10'`))[0]?.opened_at;
expect('0027: mark_opened anon çağıramaz', await run('anon', null, `select public.mark_nba_digest_opened('2026-12-10')`), denied);
await run('authenticated', C1, `select public.mark_nba_digest_opened('2026-12-10')`);
const o1 = await opened(C1);
expect('0027: mark_opened kendi satırını yazar, başkasınınkini değil', [o1, await opened(C2)], (g) => !!g[0] && g[1] === null);
await run(null, null, `update public.nba_digest_log set opened_at = '2026-12-10T06:10:00Z' where user_id = '${C1}' and digest_date = '2026-12-10'`);
await run('authenticated', C1, `select public.mark_nba_digest_opened('2026-12-10')`);
expect('0027: mark_opened bir kez (ikinci çağrı değiştirmez)', new Date(await opened(C1)).toISOString(), (g) => g === '2026-12-10T06:10:00.000Z');
expect('0027: RPC\'ler security definer + search_path boş', await run(null, null,
  `select proname, prosecdef d, proconfig::text c from pg_proc where proname in ('claim_nba_digest', 'mark_nba_digest_opened', 'set_notification_prefs', 'report_ai_output')`),
  (g) => Array.isArray(g) && g.length === 4 && g.every((r) => r.d === true && /search_path=/.test(r.c ?? '') && !/public/.test(r.c ?? '')));
// Hata bildir: yeni yüzey + 0023 genel sınırı aynen
// Önceki bölümler ayarı silmiş olabilir: upsert
const setCap = (v) => run(null, null, `insert into public.app_config (key, value) values ('ai_reports_daily_cap', '${v}'::jsonb) on conflict (key) do update set value = excluded.value`);
await setCap('2000');
expect('0027: report_ai_output nba_digest → ok', await r1(C1, REP(2701, 'nba_digest', null, 'wrong_info', null)), (g) => g === 'ok');
expect('0027: report_ai_output bilinmeyen yüzey → invalid', await r1(C1, REP(2701, 'nba_digest2', null, 'wrong_info', null)), (g) => g === 'invalid');
await setCap('0');
expect('0027: genel sınır 0 → nba_digest de rate_limited (0023 aynen)', await r1(C2, REP(2702, 'nba_digest', null, 'wrong_info', null)), (g) => g === 'rate_limited');
await setCap('"bozuk"');
expect('0027: bozuk sınır → 2000 → ok', await r1(C2, REP(2702, 'nba_digest', null, 'wrong_info', null)), (g) => g === 'ok');
expect('0027: kişi başı 20 sınırı aynen', await (async () => {
  for (let i = 0; i < 25; i++) await r1(C2, REP(3000 + i, 'nba_digest', null, 'other', null));
  return repCount(C2);
})(), (n) => n === 20);
// Hesap silme: log satırları gider
await run(null, null, `delete from auth.users where id = '${C2}'`);
expect('0027: hesap silinince nba_digest_log satırı silinir', (await run(null, null, `select count(*)::int n from public.nba_digest_log where user_id = '${C2}'`))[0]?.n,
  (n) => n === 0);
// GERİ DÖNÜŞ bloğu (yorumdan çıkarılır) ayrı bir 0027 veritabanında: hatasız, 0026 sonrası ile aynı cron + 5 parametreli RPC
const post27db = await applyAll(files.filter((x) => x <= F27), 'zincir-27');
const rb27 = src27.slice(src27.lastIndexOf('GERİ DÖNÜŞ')).split('\n').slice(1)
  .filter((l) => /^-- (begin;|commit;|select|delete|alter|drop|create|revoke|grant|  )/.test(l)).map((l) => l.slice(3)).join('\n');
const rb27Res = await post27db.exec(rb27).then(() => 'ok', (e) => e.message);
const after27 = await cronOf(post27db);
expect('0027 GERİ DÖNÜŞ: hatasız', rb27Res, (g) => g === 'ok');
expect('0027 GERİ DÖNÜŞ: cron 0027 öncesiyle birebir', Object.keys({ ...pre27, ...after27 }).filter((k) => JSON.stringify(pre27[k]) !== JSON.stringify(after27[k])),
  (g) => g.length === 0);
expect('0027 GERİ DÖNÜŞ: set_notification_prefs 5 parametre, tablolar yok', (await post27db.query(
  `select (select string_agg(pronargs::text, ',') from pg_proc where proname = 'set_notification_prefs') n,
          to_regclass('public.nba_digest_log') is null a, to_regclass('public.nba_game_recaps') is null b,
          (select count(*)::int from public.app_config where key like 'nba_%digest%' or key like 'nba_recap%' or key = 'nba_featured_players') c`)).rows[0],
  (g) => g?.n === '5' && g.a && g.b && g.c === 0);
expect('0027 geri dönüşten sonra yeniden uygulanabilir', await post27db.exec(prep(src27)).then(async () =>
  (await post27db.query(`select count(*)::int n from cron.job where jobname like 'skor-nba-digest%'`)).rows[0].n, (e) => e.message), (n) => n === 2);

// ─────────────────────────────────────────────── 6p) 0028 tek anahtar + [K-API] bayrakları (Döngü 22, GELISTIRMELER 3.51)
const F28 = files.find((x) => /^0028_/.test(x));
const src28 = readFileSync(new URL(F28, DIR), 'utf8');
const U28 = U(2880);
const cfg28 = async () => (await run('authenticated', U28, 'select public.football_paid_config() c'))[0]?.c;
const setCfg = (k, v) => run(null, null, `insert into public.app_config (key, value) values ('${k}', '${v}'::jsonb)
  on conflict (key) do update set value = excluded.value, updated_at = now()`);
await run(null, null, `delete from public.app_config where key = 'football_plan_state'`);
expect('0028: anon çağıramaz', await run('anon', null, 'select public.football_paid_config()'), denied);
expect('0028: api_paid false → active false, bayraklar varsayılan açık', await cfg28(),
  (g) => g?.paid === false && g?.active === false && g?.plan_state === null && g?.features?.standings === true && g?.features?.live_detail === true);
await setCfg('api_paid', 'true');
expect('0028 (D24): api_paid true, plan_state yok → active false (Edge doğrulaması beklenir)', await cfg28(),
  (g) => g?.paid === true && g?.active === false && g?.plan_verified === false);
// Eski 'paid' kaydı (api_paid açılmadan önce yazılmış) yetmez
await run(null, null, `insert into public.app_config (key, value, updated_at) values ('football_plan_state', '{"state":"paid"}'::jsonb, now() - interval '1 hour')
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`);
expect('0028 (D24): api_paid\'den eski paid kaydı → active false', await cfg28(), (g) => g?.active === false && g?.plan_state === 'paid');
// Edge'in yolu: record_football_plan (service_role) → güncel kayıt → active true
expect('0028 (D24): record_football_plan sonrası active true', await (async () => {
  const r = await run('service_role', null, `select public.record_football_plan('{"state":"paid","reasons":[]}'::jsonb, null)`);
  return typeof r === 'string' ? r : cfg28();
})(), (g) => g?.active === true && g?.plan_verified === true);
// Döngü 25 (D19 bulgu 2): updated_at verilmeden api_paid açılsa da eski 'paid' kaydı geçerli sayılmaz (BEFORE tetikleyici)
await run(null, null, `update public.app_config set value = 'false'::jsonb where key = 'api_paid'`);
await run('service_role', null, `select public.record_football_plan('{"state":"paid","reasons":[]}'::jsonb, null)`);
await db.exec(`select pg_sleep(0.01)`);
await run(null, null, `update public.app_config set value = 'true'::jsonb where key = 'api_paid'`); // updated_at YOK
expect('0028 (D25): updated_at\'siz api_paid açılışı → eski paid kaydı geçersiz (active false)', await cfg28(),
  (g) => g?.paid === true && g?.active === false && g?.plan_verified === false);
expect('0028 (D25): aynı value ile güncelleme updated_at\'e dokunmaz', await (async () => {
  const t0 = (await run(null, null, `select updated_at::text u from public.app_config where key = 'api_paid'`))[0]?.u;
  await db.exec(`select pg_sleep(0.01)`);
  await run(null, null, `update public.app_config set value = 'true'::jsonb where key = 'api_paid'`);
  const t1 = (await run(null, null, `select updated_at::text u from public.app_config where key = 'api_paid'`))[0]?.u;
  return [String(t0), String(t1)];
})(), ([a, b]) => a === b);
expect('0028 (D25): diğer anahtar güncellemesi çalışır, updated_at tazelenir', await (async () => {
  await run(null, null, `update public.app_config set updated_at = '2000-01-01' where key = 'fixture_days_ahead'`);
  const r = await run(null, null, `update public.app_config set value = '5'::jsonb where key = 'fixture_days_ahead' returning value, updated_at > now() - interval '1 minute' fresh`);
  await run(null, null, `update public.app_config set value = '7'::jsonb where key = 'fixture_days_ahead'`);
  return r[0];
})(), (g) => g?.value === 5 && g?.fresh === true);
expect('0028 (D25): yalnız updated_at verilen güncelleme korunur (value aynı)', (await run(null, null,
  `select updated_at = '2000-01-01'::timestamptz ok from public.app_config where key = 'nba_api_paid'`)).length >= 0 && await (async () => {
  await run(null, null, `update public.app_config set updated_at = '2000-01-01' where key = 'nba_api_paid'`);
  return (await run(null, null, `select updated_at = '2000-01-01'::timestamptz ok from public.app_config where key = 'nba_api_paid'`))[0]?.ok;
})(), (g) => g === true);
await run('service_role', null, `select public.record_football_plan('{"state":"paid","reasons":[]}'::jsonb, null)`);
expect('0028 (D25): yeni Edge kaydı sonrası active true', await cfg28(), (g) => g?.active === true);
await setCfg('football_plan_state', '{"state":"degraded","reasons":["plan=Free"]}');
expect('0028: plan degraded → active false (istemci ücretsiz arayüz)', await cfg28(), (g) => g?.paid === true && g?.active === false && g?.plan_state === 'degraded');
await setCfg('football_plan_state', '{"state":"paid","reasons":[]}');
await run(null, null, `update public.app_config set value = value || '{"standings": false}'::jsonb where key = 'football_features'`);
expect('0028: plan paid + standings kapalı', await cfg28(), (g) => g?.active === true && g?.features?.standings === false && g?.features?.smart_alarm === true);
await setCfg('football_features', '"bozuk"');
expect('0028: bozuk football_features → {} (istemci/Edge açık sayar)', await cfg28(), (g) => JSON.stringify(g?.features) === '{}');
expect('0028: api_paid metin "true" yazılamaz (0018/0019 koruması; runbook Kural 5)', await setCfg('api_paid', '"true"'), (g) => typeof g === 'string' && g.startsWith('ERR'));
await setCfg('api_paid', 'false');
await run(null, null, `delete from public.app_config where key in ('football_plan_state', 'football_features')`);
expect('0028: 0028 cron\'a dokunmaz (yeniden uygulama öncesi/sonrası aynı)', await (async () => {
  const a = await cronOf(db);
  await db.exec(prep(src28));
  const b = await cronOf(db);
  return Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
})(), (g) => g.length === 0);
expect('0028: yeniden uygulama football_features satırını geri koyar', (await run(null, null, `select value from public.app_config where key = 'football_features'`))[0]?.value,
  (v) => v?.standings === true && v?.halftime_auto === true);
expect('0028 security definer + search_path boş', (await db.query(
  `select prosecdef, proconfig from pg_proc where proname = 'football_paid_config'`)).rows[0], (g) => g?.prosecdef === true && g?.proconfig?.[0] === 'search_path=""');
const rb28 = src28.slice(src28.lastIndexOf('GERİ DÖNÜŞ')).split('\n').slice(1)
  .filter((l) => /^--   (begin;|commit;|drop|delete)/.test(l)).map((l) => l.slice(5)).join('\n');
const db28 = await applyAll(files, 'zincir-28');
expect('0028 GERİ DÖNÜŞ: hatasız, fonksiyon ve satır yok', await db28.exec(rb28).then(async () => (await db28.query(
  `select to_regprocedure('public.football_paid_config()') is null f, (select count(*)::int from public.app_config where key = 'football_features') n,
          (select count(*)::int from pg_trigger where tgname = 'app_config_touch_updated_at') t`)).rows[0],
  (e) => e.message), (g) => g?.f === true && g?.n === 0 && g?.t === 0);
expect('0028 geri dönüşten sonra yeniden uygulanabilir', await db28.exec(prep(src28)).then(() => 'ok', (e) => e.message), (g) => g === 'ok');

// ─────────────────────────────────────────────── 6q) 0029 sunucu nabzı + takılı fikstür adayları (Döngü 30, GELISTIRMELER 3.59)
const F29 = files.find((x) => /^0029_/.test(x));
const src29 = readFileSync(new URL(F29, DIR), 'utf8');
await run(null, null, `insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type, updated_at) values
  (2990001, 'L', '2026-11-25T20:00:00Z', 'A', 'B', 'NS', 'football', '2026-11-24T09:00:00Z'),
  (2990002, 'L', '2026-11-25T18:00:00Z', 'A', 'B', 'NS', 'football', '2026-11-26T09:00:00Z'),
  (2990003, 'L', '2026-11-25T16:00:00Z', 'A', 'B', 'FT', 'football', '2026-11-24T09:00:00Z'),
  (2990004, 'L', '2026-11-24T03:00:00Z', 'A', 'B', 'FT', 'nba', '2026-11-24T06:00:29Z'),
  (2990005, 'L', '2026-11-20T03:00:00Z', 'A', 'B', 'TBD', 'nba', '2026-11-19T06:00:00Z'),
  (2990006, 'L', '2099-01-01T00:00:00Z', 'A', 'B', 'NS', 'football', '2026-11-24T08:00:00Z')`);
const maxUpd = async (sp) => (await run(null, null, `select max(updated_at) t from public.matches where sport_type = '${sp}'`))[0]?.t;
await run(null, null, `delete from public.app_config where key like 'sync_heartbeat_%'`);
await db.exec(prep(src29));
const hb = async (role = 'authenticated') => (await run(role, U(2990), 'select public.sync_heartbeat() h'))?.[0]?.h;
expect('0029: tohum = sporun son matches.updated_at (futbol ve NBA, yalnız anahtar yoksa)', await (async () => {
  const h = await hb();
  const f = await maxUpd('football'); const n = await maxUpd('nba');
  return [Date.parse(h?.football) === new Date(f).getTime(), Date.parse(h?.nba) === new Date(n).getTime()];
})(), (g) => g[0] === true && g[1] === true);
expect('0029: anon nabız okuyamaz', await run('anon', null, 'select public.sync_heartbeat()'), denied);
await run(null, null, `insert into public.app_config (key, value) values ('sync_heartbeat_nba', to_jsonb('2026-12-11T00:00:00Z'::text))
  on conflict (key) do update set value = excluded.value`);
await db.exec(prep(src29));
expect('0029: yeniden uygulama Edge nabzını ezmez (on conflict do nothing)', (await hb())?.nba, (v) => v === '2026-12-11T00:00:00Z');
await run(null, null, `delete from public.app_config where key = 'sync_heartbeat_football'`);
expect('0029: anahtar yoksa null (istemci eski kurala döner)', (await hb())?.football, (v) => v === null || v === undefined);
expect('0029: stuck adayları SQL süzgeci (damgasız NS/TBD, kickoff < p_before, yeniden eskiye)', (await run('service_role', null,
  `select fixture_id::int id from public.stuck_fixture_candidates('football', '2026-12-11T00:00:00Z', 100) where fixture_id between 2990001 and 2990006`))
  .map((r) => r.id), (g) => JSON.stringify(g) === JSON.stringify([2990001]));
expect('0029: stuck NBA TBD de aday', (await run('service_role', null,
  `select fixture_id::int id from public.stuck_fixture_candidates('nba', '2026-12-11T00:00:00Z', 100) where fixture_id between 2990001 and 2990006`))
  .map((r) => r.id), (g) => JSON.stringify(g) === JSON.stringify([2990005]));
expect('0029: stuck adayları authenticated çağıramaz', await run('authenticated', U(2990), `select * from public.stuck_fixture_candidates('nba', now(), 5)`), denied);
expect('0029 security definer + search_path boş', (await db.query(
  `select bool_and(prosecdef) d, bool_and(proconfig[1] = 'search_path=""') s from pg_proc where proname in ('sync_heartbeat', 'stuck_fixture_candidates')`)).rows[0],
  (g) => g?.d === true && g?.s === true);
const rb29 = src29.slice(src29.lastIndexOf('GERİ DÖNÜŞ')).split('\n').slice(1)
  .filter((l) => /^--   (begin;|commit;|drop|delete)/.test(l)).map((l) => l.slice(5)).join('\n');
const db29 = await applyAll(files, 'zincir-29');
expect('0029 GERİ DÖNÜŞ: hatasız, fonksiyonlar ve anahtarlar yok', await db29.exec(rb29).then(async () => (await db29.query(
  `select to_regprocedure('public.sync_heartbeat()') is null a, to_regprocedure('public.stuck_fixture_candidates(text, timestamptz, int)') is null b,
          (select count(*)::int from public.app_config where key like 'sync_heartbeat_%') n`)).rows[0],
  (e) => e.message), (g) => g?.a === true && g?.b === true && g?.n === 0);
expect('0029 geri dönüşten sonra yeniden uygulanabilir', await db29.exec(prep(src29)).then(() => 'ok', (e) => e.message), (g) => g === 'ok');

// ─────────────────────────────────────────────── 6r) 0030 sessiz saatler (Döngü 31, GELISTIRMELER 3.60)
const F30 = files.find((x) => /^0030_/.test(x));
const src30 = readFileSync(new URL(F30, DIR), 'utf8');
const Q1 = U(3001);
const Q2 = U(3002);
await run(null, null, `insert into auth.users (id) values ('${Q1}'), ('${Q2}') on conflict do nothing`);
const quietOf = async (u) => (await run(null, null,
  `select kickoff, nba_digest, quiet_enabled q, quiet_start s, quiet_end e from public.notification_prefs where user_id = '${u}'`))[0];
const SET9 = (q, st, en, d = 'null') => `select public.set_notification_prefs(p_halftime => true, p_pressure => true, p_nba_run => true,
  p_red_card => true, p_kickoff => true, p_nba_digest => ${d}, p_quiet_enabled => ${q}, p_quiet_start => ${st}, p_quiet_end => ${en})`;
expect('0030: varsayılan kapalı 23:00–08:00 (5 adlı ilk kayıt)', [await run('authenticated', Q1, SET5('true')), await quietOf(Q1)],
  (g) => Array.isArray(g[0]) && g[1]?.q === false && g[1]?.s === 1380 && g[1]?.e === 480);
expect('0030: 9 adlı çağrı açar ve aralığı yazar', [await run('authenticated', Q1, SET9('true', 1320, 420)), await quietOf(Q1)],
  (g) => Array.isArray(g[0]) && g[1]?.q === true && g[1]?.s === 1320 && g[1]?.e === 420);
expect('0030 uyum: 5 adlı çağrı (eski istemci) sessiz saati EZMEZ', [await run('authenticated', Q1, SET5('false')), await quietOf(Q1)],
  (g) => Array.isArray(g[0]) && g[1]?.kickoff === false && g[1]?.q === true && g[1]?.s === 1320 && g[1]?.e === 420);
expect('0030 uyum: 6 adlı çağrı (0027 istemcisi) sessiz saati EZMEZ', [await run('authenticated', Q1, SET6('true', 'false')), await quietOf(Q1)],
  (g) => Array.isArray(g[0]) && g[1]?.nba_digest === false && g[1]?.q === true && g[1]?.s === 1320);
expect('0030: kapatma (false) yazılır, aralık korunur', [await run('authenticated', Q1, SET9('false', 'null', 'null')), await quietOf(Q1)],
  (g) => g[1]?.q === false && g[1]?.s === 1320 && g[1]?.e === 420);
expect('0030: aralık dışı dakika reddedilir', await run('authenticated', Q2, SET9('true', 1440, 0)), (g) => typeof g === 'string' && g.includes('quiet_range'));
expect('0030: negatif dakika reddedilir', await run('authenticated', Q2, SET9('true', 0, -1)), (g) => typeof g === 'string' && g.includes('quiet_range'));
expect('0030: anon çağıramaz', await run('anon', null, SET9('true', 0, 60)), denied);
expect('0030: tablo kısıtı doğrudan yazımı da sınırlar', await run(null, null,
  `update public.notification_prefs set quiet_start = 2000 where user_id = '${Q1}'`), (g) => typeof g === 'string' && /quiet_range|check/.test(g));
expect('0030: security definer + search_path boş', (await db.query(
  `select prosecdef d, proconfig[1] c from pg_proc where proname = 'set_notification_prefs'`)).rows,
  (g) => g.length === 1 && g[0].d === true && g[0].c === 'search_path=""');
expect('0030: begin/commit tek işlem', [/^begin;$/m.test(src30), /^commit;$/m.test(src30)], (g) => g[0] && g[1]);
// Edge süzgecinin sorgusu: sessiz saati açık olanlar (service_role tabloyu okur)
await run('authenticated', Q1, SET9('true', 'null', 'null'));
await run('authenticated', Q2, SET5('true'));
expect('0030: Edge sorgusu (quiet_enabled = true) yalnız açanları döner', (await run('service_role', null,
  `select user_id::text u, quiet_start s, quiet_end e from public.notification_prefs where user_id in ('${Q1}', '${Q2}') and quiet_enabled`)),
  (g) => g.length === 1 && g[0].u === Q1 && g[0].s === 1320 && g[0].e === 420);
const rb30 = src30.slice(src30.lastIndexOf('GERİ DÖNÜŞ')).split('\n').slice(1)
  .filter((l) => l.startsWith('--   ')).map((l) => l.slice(5)).join('\n');
const db30 = await applyAll(files, 'zincir-30');
expect('0030 GERİ DÖNÜŞ: hatasız, 6 parametre, kolonlar yok', await db30.exec(rb30).then(async () => (await db30.query(
  `select (select string_agg(pronargs::text, ',') from pg_proc where proname = 'set_notification_prefs') n,
          (select count(*)::int from information_schema.columns where table_name = 'notification_prefs' and column_name like 'quiet_%') c`)).rows[0],
  (e) => e.message), (g) => g?.n === '6' && g?.c === 0);
expect('0030 geri dönüşten sonra yeniden uygulanabilir', await db30.exec(prep(src30)).then(async () => (await db30.query(
  `select string_agg(pronargs::text, ',') n from pg_proc where proname = 'set_notification_prefs'`)).rows[0]?.n, (e) => e.message), (n) => n === '9');

// ─────────────────────────────────────────────── 6s) 0031 taşıma kodu (F14, Döngü 33, GELISTIRMELER 3.62)
const F31 = files.find((x) => /^0031_/.test(x));
const src31 = readFileSync(new URL(F31, DIR), 'utf8');
const [TA, TB, TC, TI, TD, TE] = [3101, 3102, 3103, 3104, 3105, 3106].map(U);
await db.exec(`reset role; insert into auth.users (id) values ('${TA}'), ('${TB}'), ('${TC}'), ('${TI}'), ('${TD}'), ('${TE}') on conflict do nothing;
  insert into public.profiles (id, invite_code) values ('${TI}', 'QWERTY'), ('${TA}', 'ASDFGH'), ('${TB}', 'ZXCVBN') on conflict (id) do update set invite_code = excluded.invite_code;
  update public.profiles set invited_by = '${TI}', invited_at = now() - interval '3 days', invite_active_at = now() where id = '${TA}';
  insert into public.profiles (id, invited_by, invited_at) values ('${TC}', '${TA}', now()) on conflict (id) do update set invited_by = excluded.invited_by, invited_at = excluded.invited_at;
  insert into public.team_follows (user_id, sport_type, team_id, team_name) values ('${TA}', 'football', 10, 'T10'), ('${TA}', 'nba', 20, 'T20'), ('${TB}', 'football', 10, 'T10');
  insert into public.match_follows (user_id, fixture_id, source) values ('${TA}', 2990001, 'manual'), ('${TA}', 2990006, 'team');
  insert into public.match_unfollows (user_id, fixture_id) values ('${TA}', 2990002);
  insert into public.notification_prefs (user_id, kickoff, quiet_enabled, quiet_start, quiet_end) values ('${TA}', false, true, 1320, 420)`);
const CREATE = 'select public.create_follow_transfer() r';
const REDEEM = (c) => `select public.redeem_follow_transfer('${c}') r`;
const tr1 = async (role, uid, sql) => { const g = await run(role, uid, sql); return Array.isArray(g) ? g[0]?.r : g; };
const c1 = await tr1('authenticated', TA, CREATE);
expect('0031: kod 10 karakter (Döngü 34), karışan harf yok, 24 sa', c1, (g) => g?.status === 'ok' && /^[A-HJKMNP-Z2-9]{10}$/.test(g.code)
  && Math.abs(Date.parse(g.expires_at) - Date.now() - 24 * 3600_000) < 60_000);
expect('0031: kod düz metin saklanmaz, sha256 hex saklanır', (await run(null, null,
  `select (select count(*)::int from public.follow_transfers where code_hash = '${c1?.code}') plain,
          (select count(*)::int from public.follow_transfers where code_hash = encode(sha256(convert_to('${c1?.code}', 'UTF8')), 'hex')) hashed`))[0],
  (g) => g?.plain === 0 && g?.hashed === 1);
expect('0031: istemci tabloyu okuyamaz', await run('authenticated', TA, 'select * from public.follow_transfers'), denied);
expect('0031: anon kod üretemez', await run('anon', null, CREATE), denied);
expect('0031: oturumsuz → unauthenticated', await tr1('authenticated', null, CREATE), (g) => g?.status === 'unauthenticated');
const c2 = await tr1('authenticated', TA, CREATE);
expect('0031: yeni kod öncekini geçersiz kılar', await tr1('authenticated', TB, REDEEM(c1?.code)), (g) => g?.status === 'used');
for (let i = 0; i < 3; i++) await tr1('authenticated', TA, CREATE);
expect('0031: üretim 24 sa\'te en çok 5', await tr1('authenticated', TA, CREATE), (g) => g?.status === 'rate_limited');
// c2 artık geçersiz (sonraki üretimler iptal etti): son geçerli kodu yeniden üretmek yerine iptali geri al
await db.exec(`reset role; update public.follow_transfers set revoked_at = null where code_hash = encode(sha256(convert_to('${c2?.code}', 'UTF8')), 'hex');
  update public.follow_transfers set revoked_at = now() where user_id = '${TA}' and code_hash <> encode(sha256(convert_to('${c2?.code}', 'UTF8')), 'hex')`);
expect('0031: kendi kodu → self (deneme saymaz)', await tr1('authenticated', TA, REDEEM(c2?.code)), (g) => g?.status === 'self');
const fmt = `${c2?.code.slice(0, 5).toLowerCase()}-${c2?.code.slice(5)}`;
expect('0031: küçük harf + tire ile kullanım → ok (takım 1 yeni, maç 2, tercih)', await tr1('authenticated', TB, REDEEM(` ${fmt} `)),
  (g) => g?.status === 'ok' && g.teams === 1 && g.matches === 2 && g.prefs === true);
expect('0031: takipler, kaynak, bırakılanlar, tercihler kopyalandı', (await run(null, null,
  `select (select string_agg(sport_type || team_id, ',' order by sport_type) from public.team_follows where user_id = '${TB}') t,
          (select string_agg(fixture_id || source, ',' order by fixture_id) from public.match_follows where user_id = '${TB}') m,
          (select count(*)::int from public.match_unfollows where user_id = '${TB}' and fixture_id = 2990002) u,
          (select kickoff::text || quiet_enabled::text || quiet_start || '-' || quiet_end from public.notification_prefs where user_id = '${TB}') p`))[0],
  (g) => g?.t === 'football10,nba20' && g?.m === '2990001manual,2990006team' && g?.u === 1 && g?.p === 'falsetrue1320-420');
expect('0031: eski hesap değişmedi (kopya)', (await run(null, null,
  `select (select count(*)::int from public.team_follows where user_id = '${TA}') t, (select count(*)::int from public.match_follows where user_id = '${TA}') m`))[0],
  (g) => g?.t === 2 && g?.m === 2);
expect('0031: davet ilişkisi TAŞINDI (sayaç iki kez saymaz)', (await run(null, null,
  `select (select invited_by::text from public.profiles where id = '${TB}') b_by, (select invited_by::text from public.profiles where id = '${TA}') a_by,
          (select invited_at is not null from public.profiles where id = '${TA}') a_at, (select invited_by::text from public.profiles where id = '${TC}') c_by,
          (select invite_code from public.profiles where id = '${TB}') b_code, (select invite_code from public.profiles where id = '${TA}') a_code,
          (select count(*)::int from public.profiles where invited_by = '${TI}') i_total`))[0],
  (g) => g?.b_by === TI && g?.a_by === null && g?.a_at === true && g?.c_by === TB && g?.b_code === 'ASDFGH' && g?.a_code === null && g?.i_total === 1);
expect('0031: tek kullanımlık (ikinci kullanım → used)', await tr1('authenticated', TD, REDEEM(c2?.code)), (g) => g?.status === 'used');
const cE = await tr1('authenticated', TE, CREATE);
await run(null, null, `update public.follow_transfers set expires_at = now() - interval '1 second' where user_id = '${TE}'`);
expect('0031: süresi dolmuş → expired', await tr1('authenticated', TD, REDEEM(cE?.code)), (g) => g?.status === 'expired');
await run(null, null, `update public.follow_transfers set expires_at = now() + interval '1 hour' where user_id = '${TE}'`);
const bad = ['ABCDEFGH', 'ABCDEFGHJKM', 'ABCDE-FGHJI', '2222222222', '3333333333', '4444444444', '5555555555', '6666666666', '7777777777', '8888888888'];
const badRes = [];
for (const c of bad) badRes.push((await tr1('authenticated', TD, REDEEM(c)))?.status);
expect('0031: hatalı / biçim dışı kod → invalid (10 deneme)', badRes, (g) => g.every((x) => x === 'invalid'));
expect('0031: 10 hatadan sonra geçerli kod da rate_limited (kaba kuvvet)', await tr1('authenticated', TD, REDEEM(cE?.code)), (g) => g?.status === 'rate_limited');
await run(null, null, `update public.profiles set transfer_fail_at = now() - interval '25 hours' where id = '${TD}'`);
expect('0031: 24 sa sonra yeniden denenebilir', await tr1('authenticated', TD, REDEEM(cE?.code)), (g) => g?.status === 'ok');
expect('0031: başarıda hata sayacı sıfırlanır', (await run(null, null, `select transfer_fail_count n from public.profiles where id = '${TD}'`))[0]?.n, (n) => n === 0);
expect('0031: yeni hesap eski hesabın davet koduyla girmişse davet silinir (aynı kişi)', await (async () => {
  const [X, Y] = [U(3107), U(3108)];
  await db.exec(`reset role; insert into auth.users (id) values ('${X}'), ('${Y}') on conflict do nothing;
    insert into public.profiles (id, invite_code) values ('${X}', 'PXKMNB') on conflict (id) do update set invite_code = excluded.invite_code;
    insert into public.profiles (id, invited_by, invited_at) values ('${Y}', '${X}', now()) on conflict (id) do update set invited_by = excluded.invited_by`);
  const c = await tr1('authenticated', X, CREATE);
  const r = await tr1('authenticated', Y, REDEEM(c?.code));
  return [r?.status, (await run(null, null, `select invited_by::text b, invite_code k from public.profiles where id = '${Y}'`))[0]];
})(), (g) => g[0] === 'ok' && g[1]?.b === null && g[1]?.k === 'PXKMNB');
await run(null, null, `update public.follow_transfers set created_at = now() - interval '31 days' where user_id = '${TE}'`);
await tr1('authenticated', TC, CREATE);
// Döngü 34 P2-1: hesaptan bağımsız genel sınır (son 60 dk'da 100 hatalı kod → herkes için 'busy', doğru kod da)
const fails31 = async () => (await run(null, null, `select coalesce(sum(fails), 0)::int n from public.follow_transfer_fails where bucket > now() - interval '60 minutes'`))[0]?.n;
const before34 = await fails31();
await tr1('authenticated', TC, REDEEM('ZZZZZ-ZZZZZ'));
expect('0031 genel sayaç: hatalı kod hesaptan bağımsız sayılır (10 dk kova)', [before34, await fails31()], (g) => g[1] === g[0] + 1 && g[0] >= 10);
expect('0031 genel sayaç: istemci okuyamaz / yazamaz', await run('authenticated', TC, 'select * from public.follow_transfer_fails'), denied);
const cG = await tr1('authenticated', TE, CREATE);
await db.exec(`reset role; insert into public.follow_transfer_fails (bucket, fails) values (now() - interval '50 minutes', 200)`);
const [G1, G2] = [U(3109), U(3110)];
await db.exec(`reset role; insert into auth.users (id) values ('${G1}'), ('${G2}') on conflict do nothing`);
expect('0031 genel sınır: yeni anonim hesap da doğru kodla busy (kaba kuvvet kaçırma kapalı)', await tr1('authenticated', G1, REDEEM(cG?.code)), (g) => g?.status === 'busy');
expect('0031 genel sınır: hesap sayacı artmaz (deneme değerlendirilmedi)', (await run(null, null, `select transfer_fail_count n from public.profiles where id = '${G1}'`))[0]?.n ?? 0, (n) => n === 0);
await db.exec(`reset role; update public.follow_transfer_fails set bucket = now() - interval '61 minutes' where fails = 200`);
expect('0031 genel sınır: 60 dk sonra açılır', await tr1('authenticated', G1, REDEEM(cG?.code)), (g) => g?.status === 'ok');
await db.exec(`reset role; update public.follow_transfer_fails set bucket = now() - interval '25 hours' where fails = 200`);
await tr1('authenticated', G2, REDEEM('YYYYY-YYYYY'));
expect('0031 genel sayaç: 1 günden eski kova silinir', (await run(null, null, `select count(*)::int n from public.follow_transfer_fails where fails = 200`))[0]?.n, (n) => n === 0);
// Döngü 34 P3: yeni hesabın mevcut davet edeni korunur; karşılıklı davet aktarılmaz (0017)
expect('0031 P3: yeni hesabın mevcut davet edeni KORUNUR, eskininki silinir (tek sayım)', await (async () => {
  const [O, N, I1, I2] = [U(3111), U(3112), U(3113), U(3114)];
  await db.exec(`reset role; insert into auth.users (id) values ('${O}'), ('${N}'), ('${I1}'), ('${I2}') on conflict do nothing;
    insert into public.profiles (id) values ('${I1}'), ('${I2}') on conflict do nothing;
    insert into public.profiles (id, invited_by, invited_at) values ('${O}', '${I1}', now()), ('${N}', '${I2}', now())
      on conflict (id) do update set invited_by = excluded.invited_by, invited_at = excluded.invited_at`);
  const c = await tr1('authenticated', O, CREATE);
  const r = await tr1('authenticated', N, REDEEM(c?.code));
  const g = (await run(null, null, `select (select invited_by::text from public.profiles where id = '${N}') n, (select invited_by::text from public.profiles where id = '${O}') o`))[0];
  return [r?.status, g?.n === I2, g?.o === null];
})(), (g) => g[0] === 'ok' && g[1] && g[2]);
expect('0031 P3: karşılıklı davet aktarılmaz (eskinin davet edeni yeni hesabın davetlisi)', await (async () => {
  const [O, N, X] = [U(3115), U(3116), U(3117)];
  await db.exec(`reset role; insert into auth.users (id) values ('${O}'), ('${N}'), ('${X}') on conflict do nothing;
    insert into public.profiles (id) values ('${N}') on conflict do nothing;
    insert into public.profiles (id, invited_by, invited_at) values ('${X}', '${N}', now()) on conflict (id) do update set invited_by = excluded.invited_by;
    insert into public.profiles (id, invited_by, invited_at) values ('${O}', '${X}', now()) on conflict (id) do update set invited_by = excluded.invited_by`);
  const c = await tr1('authenticated', O, CREATE);
  const r = await tr1('authenticated', N, REDEEM(c?.code));
  const g = (await run(null, null, `select (select invited_by::text from public.profiles where id = '${N}') n, (select invited_by::text from public.profiles where id = '${O}') o`))[0];
  return [r?.status, g?.n, g?.o];
})(), (g) => g[0] === 'ok' && g[1] === null && g[2] === null);
expect('0031 P3: davetli yeni hesaba geçince oluşan karşılıklılık da sayılmaz', await (async () => {
  const [O, N, Y] = [U(3118), U(3119), U(3120)];
  await db.exec(`reset role; insert into auth.users (id) values ('${O}'), ('${N}'), ('${Y}') on conflict do nothing;
    insert into public.profiles (id, invite_code) values ('${O}', 'HJKMNP') on conflict (id) do update set invite_code = excluded.invite_code;
    insert into public.profiles (id, invited_by, invited_at) values ('${Y}', '${O}', now()) on conflict (id) do update set invited_by = excluded.invited_by;
    insert into public.profiles (id, invited_by, invited_at) values ('${N}', '${Y}', now()) on conflict (id) do update set invited_by = excluded.invited_by`);
  const c = await tr1('authenticated', O, CREATE);
  const r = await tr1('authenticated', N, REDEEM(c?.code));
  const g = (await run(null, null, `select (select invited_by::text from public.profiles where id = '${N}') n, (select invited_by::text from public.profiles where id = '${Y}') y`))[0];
  return [r?.status, g?.n, g?.y === N];
})(), (g) => g[0] === 'ok' && g[1] === null && g[2] === true);
expect('0031: KVKK 30 gün sonra satır silinir', (await run(null, null, `select count(*)::int n from public.follow_transfers where user_id = '${TE}' and created_at < now() - interval '30 days'`))[0]?.n, (n) => n === 0);
expect('0031: security definer + search_path boş; yardımcılar istemciye kapalı', (await db.query(
  `select bool_and(prosecdef) filter (where proname in ('create_follow_transfer', 'redeem_follow_transfer')) d,
          bool_and(proconfig[1] = 'search_path=""') s,
          bool_or(has_function_privilege('authenticated', p.oid, 'execute')) filter (where proname like 'follow_transfer_%') h
     from pg_proc p where proname in ('create_follow_transfer', 'redeem_follow_transfer', 'follow_transfer_random_code', 'follow_transfer_hash')`)).rows[0],
  (g) => g?.d === true && g?.s === true && g?.h === false);
expect('0031: begin/commit tek işlem', [/^begin;$/m.test(src31), /^commit;$/m.test(src31)], (g) => g[0] && g[1]);
const rb31 = src31.slice(src31.lastIndexOf('GERİ DÖNÜŞ')).split('\n').slice(1)
  .filter((l) => l.startsWith('--   ')).map((l) => l.slice(5)).join('\n');
const db31 = await applyAll(files, 'zincir-31');
expect('0031 GERİ DÖNÜŞ: hatasız, tablo / fonksiyon / kolon yok', await db31.exec(rb31).then(async () => (await db31.query(
  `select to_regclass('public.follow_transfers') is null and to_regclass('public.follow_transfer_fails') is null t, to_regprocedure('public.redeem_follow_transfer(text)') is null r,
          (select count(*)::int from information_schema.columns where table_name = 'profiles' and column_name like 'transfer_fail_%') c`)).rows[0],
  (e) => e.message), (g) => g?.t === true && g?.r === true && g?.c === 0);
expect('0031 geri dönüşten sonra yeniden uygulanabilir', await db31.exec(prep(src31)).then(() => 'ok', (e) => e.message), (g) => g === 'ok');

console.log(fails ? `\n${fails} BAŞARISIZ` : '\nTümü geçti');
process.exit(fails ? 1 : 0);
