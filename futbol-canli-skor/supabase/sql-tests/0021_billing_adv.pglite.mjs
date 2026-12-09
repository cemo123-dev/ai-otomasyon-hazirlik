// Döngü 10 (docs/test-raporu.md): 0021 apply_billing_event saldırgan / sınır durumları — PGlite (WASM PG16), üretime dokunmaz.
// Çalıştırma (proje kökünden):
//   npm i --no-save @electric-sql/pglite@0.2.17 && node supabase/sql-tests/0021_billing_adv.pglite.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../migrations/', import.meta.url);
const files = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const chainSrc = readFileSync(new URL('./chain_0001_0017.pglite.mjs', import.meta.url), 'utf8');
const STUB = chainSrc.match(/const STUB = `([\s\S]*?)`;/)[1];
const prep = (sql) => sql.replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, '-- (stub) $&');

let fails = 0;
function expect(label, got, test) {
  const ok = test(got);
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(70)} ${String(JSON.stringify(got)).slice(0, 160)}`);
}

const db = new PGlite();
await db.exec(STUB);
for (const f of files) await db.exec(prep(readFileSync(new URL(f, DIR), 'utf8')));

const A = '0b5f7c1e-2d3a-4e5f-8a9b-0c1d2e3f4a5b';
const B = '1c6a8d2f-3e4b-4f60-9bac-1d2e3f4a5b6c';
await db.exec(`insert into auth.users (id) values ('${A}'), ('${B}');`);

const as = async (role, uid) =>
  db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);${role ? ` set role ${role};` : ''}`);
const one = async (sql) => {
  try {
    return (await db.query(sql)).rows[0];
  } catch (e) {
    return 'ERR ' + e.message;
  }
};
const apply = (id, type, at, actions, ignored = null, env = 'PRODUCTION', allowSandbox = null) =>
  one(`select public.apply_billing_event('${id}', '${type}', '${at}'::timestamptz, '${env}', 'skor_pro',
         '${JSON.stringify(actions)}'::jsonb, ${ignored ? `'${ignored}'` : 'null'}${allowSandbox == null ? '' : `, ${allowSandbox}`}) r`).then((r) => r?.r ?? r);
const prof = (uid) => one(`select is_premium, subscription_expires_at::text e, billing_event_at::text b from public.profiles where id = '${uid}'`);

// billing_events RLS'li (politika yok): kayıt kontrolleri süper kullanıcıyla okunur
const ev = async (id) => {
  await as(null, null);
  const r = await one(`select applied, ignored from public.billing_events where event_id = '${id}'`);
  await as('service_role', null);
  return r;
};
await as(null, null);

// 1) İstemci profili kendisi değiştiremez (UPDATE / INSERT politikası yok)
await db.exec(`insert into public.profiles (id) values ('${A}') on conflict do nothing;`);
await as('authenticated', A);
expect('istemci UPDATE is_premium etkisiz', await one(`with u as (update public.profiles set is_premium = true, subscription_expires_at = null where id = '${A}' returning 1) select count(*)::int n from u`), (r) => r === 'ERR permission denied for table profiles' || r?.n === 0);
expect('istemci simulate_subscription (test değil) reddedilir', await one(`select public.simulate_subscription('yearly') r`), (r) => typeof r === 'string' && r.includes('not_allowed'));
expect('istemci apply_billing_event çağıramaz', await one(`select public.apply_billing_event('x','INITIAL_PURCHASE',now(),null,null,'[]'::jsonb) r`), (r) => typeof r === 'string' && r.startsWith('ERR permission denied'));
await as(null, null);
expect('profil hâlâ Pro değil', await prof(A), (r) => r.is_premium === false);

// 2) Döngü 10 #1 (düzeltildi): eylemsiz TRANSFER kaydedilmez → RevenueCat yeniden dener, ikinci deneme işlenir
await as('service_role', null);
expect('TRANSFER (alıcı eylemi düşmüş, boş eylem) → invalid', await apply('t1', 'TRANSFER', '2026-11-19T10:00:00Z', []), (r) => r === 'invalid');
expect('eylemsiz TRANSFER kaydedilmedi', await ev('t1'), (r) => r == null);
expect('aynı TRANSFER yeniden (REST anahtarıyla) → ok', await apply('t1', 'TRANSFER', '2026-11-19T10:00:00Z', [{ kind: 'grant', user_id: B, expires_at: '2027-11-19T10:00:00Z' }]), (r) => r === 'ok');
expect('sebepli eylemsiz TRANSFER (no_user) kaydedilir', await apply('t2', 'TRANSFER', '2026-11-19T10:00:00Z', [], 'no_user'), (r) => r === 'ok');
await as(null, null);
expect('alıcı (B) Pro aldı', await prof(B), (r) => r?.is_premium === true);

// 3) Sıra / zaman sınırları
await as('service_role', null);
expect('grant A (t=10:00)', await apply('g1', 'INITIAL_PURCHASE', '2026-11-19T10:00:00Z', [{ kind: 'grant', user_id: A, expires_at: '2026-11-26T10:00:00Z' }]), (r) => r === 'ok');
expect('aynı anlı revoke (t=10:00, <=) uygulanır', await apply('r1', 'EXPIRATION', '2026-11-19T10:00:00Z', [{ kind: 'revoke', user_id: A, expires_at: '2026-11-19T10:00:00Z' }]), (r) => r === 'ok');
await as(null, null);
expect('A revoke edildi', await prof(A), (r) => r.is_premium === false);
await as('service_role', null);
expect('geçersiz tarih → ERR ya da invalid, kayıt yok', await apply('bad1', 'RENEWAL', '2026-11-19T11:00:00Z', [{ kind: 'grant', user_id: A, expires_at: 'not-a-date' }]), (r) => r === 'invalid' || String(r).startsWith('ERR'));
expect('geçersiz tarih olayı kaydedilmedi (yeniden denenebilir)', await ev('bad1'), (r) => r == null);
expect('bilinmeyen kind → invalid', await apply('bad2', 'RENEWAL', '2026-11-19T11:00:00Z', [{ kind: 'lifetime', user_id: A, expires_at: '2027-01-01T00:00:00Z' }]), (r) => r === 'invalid');
expect('null expires_at → invalid (süresiz Pro yok)', await apply('bad3', 'RENEWAL', '2026-11-19T11:00:00Z', [{ kind: 'grant', user_id: A, expires_at: null }]), (r) => r === 'invalid');
expect('var olmayan kullanıcı → ok, applied 0, profil açılmaz', await apply('ghost', 'RENEWAL', '2026-11-19T11:00:00Z', [{ kind: 'grant', user_id: '9f9f9f9f-9f9f-4f9f-8f9f-9f9f9f9f9f9f', expires_at: '2027-01-01T00:00:00Z' }]), (r) => r === 'ok');
expect('hayalet profil yok', await one(`select count(*)::int n from public.profiles where id = '9f9f9f9f-9f9f-4f9f-8f9f-9f9f9f9f9f9f'`), (r) => r.n === 0);
expect('201 karakter olay kimliği → invalid', await apply('x'.repeat(201), 'RENEWAL', '2026-11-19T11:00:00Z', []), (r) => r === 'invalid');
await as(null, null);

// 4) Döngü 10 #3: SANDBOX grant yalnız test hesabına (app_config.test_user_ids) ya da p_allow_sandbox ile
const C = '2d7b9e30-4f5c-4a71-8cbd-2e3f4a5b6c7d';
const D = '3e8caf41-5a6d-4b82-9dce-3f4a5b6c7d8e';
await db.exec(`insert into auth.users (id) values ('${C}'), ('${D}');
  update public.app_config set value = '["${D}"]'::jsonb where key = 'test_user_ids';`);
await as('service_role', null);
const sg = (uid) => [{ kind: 'grant', user_id: uid, expires_at: '2027-01-01T00:00:00Z' }];
expect('SANDBOX grant (test hesabı değil) → ok', await apply('sb1', 'INITIAL_PURCHASE', '2026-11-20T10:00:00Z', sg(C), null, 'SANDBOX'), (r) => r === 'ok');
expect('kayıt: applied 0, ignored sandbox_not_tester', await ev('sb1'), (r) => r?.applied === 0 && r.ignored === 'sandbox_not_tester');
expect('SANDBOX grant (test hesabı) → ok', await apply('sb2', 'INITIAL_PURCHASE', '2026-11-20T10:00:00Z', sg(D), null, 'SANDBOX'), (r) => r === 'ok');
expect('SANDBOX + p_allow_sandbox=true (C) → ok', await apply('sb3', 'RENEWAL', '2026-11-20T11:00:00Z', sg(B), null, 'SANDBOX', true), (r) => r === 'ok');
expect('sandbox küçük harf de süzülür', await apply('sb4', 'RENEWAL', '2026-11-20T11:00:00Z', sg(C), null, 'sandbox'), (r) => r === 'ok');
expect('SANDBOX revoke test olmayan hesaba uygulanır', await apply('sb5', 'EXPIRATION', '2026-11-20T12:00:00Z', [{ kind: 'revoke', user_id: B, expires_at: '2026-11-20T12:00:00Z' }], null, 'SANDBOX'), (r) => r === 'ok');
expect('PRODUCTION grant C → ok', await apply('pr1', 'INITIAL_PURCHASE', '2026-11-20T13:00:00Z', sg(C)), (r) => r === 'ok');
await as(null, null);
expect('C: SANDBOX grant uygulanmadı, PRODUCTION uygulandı', await one(`select is_premium, billing_event_at::text b from public.profiles where id = '${C}'`), (r) => r.is_premium === true && r.b.startsWith('2026-11-20 13:00'));
expect('D (test hesabı) SANDBOX ile Pro', await prof(D), (r) => r?.is_premium === true);
expect('B: allow_sandbox ile grant sonra revoke', await one(`select is_premium, billing_event_at::text b from public.profiles where id = '${B}'`), (r) => r.is_premium === false && r.b.startsWith('2026-11-20 12:00'));
await as('service_role', null);
expect('sb4 kaydı: applied 0', await ev('sb4'), (r) => r?.applied === 0);
await as(null, null);

console.log(fails ? `\n${fails} başarısız` : '\nTümü geçti');
process.exit(fails ? 1 : 0);
