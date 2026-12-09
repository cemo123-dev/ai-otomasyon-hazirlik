// Döngü 12 (docs/test-raporu.md): 0025 AI vitrini / Pro bekleme listesi saldırgan RLS ve sınır durumları — PGlite
// (WASM PG16), üretime dokunmaz. Çalıştırma (proje kökünden):
//   npm i --no-save @electric-sql/pglite@0.2.17 && node supabase/sql-tests/0025_showcase_adv.pglite.mjs
//
// `expect` = güvenlik değişmezi (bozulursa çıkış kodu 1). Döngü 12 bulguları (B1, B2, B6, B9) Döngü 16'da düzeltildi;
// eski `known` ("BULGU" / "DÜZELDİ?") satırları `expect`e çevrildi.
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
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(78)} ${String(JSON.stringify(got)).slice(0, 140)}`);
}

const db = new PGlite();
await db.exec(STUB);
// Supabase'te service_role BYPASSRLS'tir: Döngü 16'dan beri chain STUB'ında da var; eski STUB'a karşı emniyet
await db.exec('alter role service_role bypassrls;');
for (const f of files) await db.exec(prep(readFileSync(new URL(f, DIR), 'utf8')));
if (!files.some((f) => f.startsWith('0025_'))) {
  console.log('FAIL 0025 migration bulunamadı');
  process.exit(1);
}

const U = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const FREE = U(1); // Pro değil
const PRO = U(2); // Pro (süresiz)
const EXP = U(3); // Pro süresi dolmuş
const W = U(4); // bekleme listesi
async function run(role, uid, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);${role ? ` set role ${role};` : ''}`);
  try {
    // Çok ifadeli metin: exec, son ifadenin satırları
    const res = await db.exec(sql);
    return res[res.length - 1]?.rows ?? [];
  } catch (e) {
    return 'ERR ' + e.message;
  } finally {
    await db.exec('reset role;');
  }
}
const sup = (sql) => run(null, null, sql);
// Yalnız test düzeneği: tetikleyici DELETE / geriye tarihi reddeder (Döngü 12 bulgu 1); replica modu (süper kullanıcı)
// onu atlar. Üretimde service_role / SQL Editor'deki sıradan yazma bunu yapamaz.
const timeTravel = (sql) => sup(`set session_replication_role = replica; ${sql}; set session_replication_role = origin;`);
const wipe = () => timeTravel('delete from public.ai_showcase');
const val = async (role, uid, sql) => {
  const g = await run(role, uid, `select ${sql} as r`);
  return Array.isArray(g) ? g[0]?.r : g;
};
const denied = (g) => typeof g === 'string' && /permission denied/.test(g);
const ids = (g) => (Array.isArray(g) ? g.map((r) => Number(r.fixture_id)).sort((a, b) => a - b) : g);

// ── Veri: 3101–3110 bitmiş + raporlu; 3111 başlamamış; 3112 bitmiş raporsuz (yalnız önizleme / devre arası var)
await sup(`insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type, league_priority)
  select g, 'L', now() - interval '1 day', 'H' || g, 'A' || g, 'FT', 'football', 1 from generate_series(3101, 3110) g;
  insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type, league_priority) values
   (3111, 'L', now() + interval '1 day', 'H', 'A', 'NS', 'football', 1),
   (3112, 'L', now() - interval '1 day', 'H', 'A', 'FT', 'football', 1),
   (3113, 'L', now() - interval '2 hours', 'H', 'A', 'HT', 'football', 1);`);
await sup(`insert into public.match_analyses (fixture_id, tactical_payload) select g, jsonb_build_object('k', g) from generate_series(3101, 3110) g;
  insert into public.match_analyses (fixture_id, tactical_payload) values (3113, '{"k":"ht-ama-analiz"}');
  insert into public.match_previews (fixture_id, preview_payload) values (3101, '{"p":1}'), (3112, '{"p":12}');
  insert into public.match_halftime_reports (fixture_id, report_payload) values (3101, '{"h":1}'), (3112, '{"h":12}');
  insert into public.match_alerts (fixture_id, kind, title, body, dedupe_key) values (3101, 'red_card', 't', 'b', 'adv-3101');
  insert into public.match_alert_analyses (alert_id, fixture_id, payload)
    select id, 3101, '{"a":1}' from public.match_alerts where dedupe_key = 'adv-3101';`);
await sup(`insert into auth.users (id) values ('${FREE}'), ('${PRO}'), ('${EXP}'), ('${W}') on conflict do nothing;
  update public.profiles set is_premium = true, subscription_expires_at = null where id = '${PRO}';
  update public.matches set analysis_status = 'completed' where fixture_id between 3101 and 3110;
  update public.profiles set is_premium = true, subscription_expires_at = now() - interval '1 minute' where id = '${EXP}';`);
const show = (fx, on = true) => val('service_role', null, `public.set_ai_showcase(${fx}, ${on})`);
const readAll = (role, uid) => run(role, uid, 'select fixture_id, tactical_payload from public.match_analyses');

// ── 1) Vitrin yokken: Pro olmayan / anon / süresi dolmuş Pro hiçbir rapor okumaz
expect('1a anon tüm tablo → 0 satır', await readAll('anon', null), (g) => Array.isArray(g) && g.length === 0);
expect('1b Pro olmayan tüm tablo → 0 satır', await readAll('authenticated', FREE), (g) => Array.isArray(g) && g.length === 0);
expect('1c süresi dolmuş Pro → 0 satır', await readAll('authenticated', EXP), (g) => Array.isArray(g) && g.length === 0);
expect('1d Pro → 11 satır', await readAll('authenticated', PRO), (g) => Array.isArray(g) && g.length === 11);
expect('1e jwt sub boş authenticated → 0 satır', await readAll('authenticated', null), (g) => Array.isArray(g) && g.length === 0);

// ── 2) Tek vitrin (3101): yalnız o satır açılır; önizleme / devre arası / alarm analizi açılmaz
expect('2a vitrin 3101 → ok', await show(3101), (g) => g === 'ok');
expect('2b Pro olmayan tüm tablo → yalnız 3101', ids(await readAll('authenticated', FREE)), (g) => JSON.stringify(g) === '[3101]');
expect('2c anon vitrin raporunu okumaz (politika yalnız authenticated)', await readAll('anon', null), (g) => Array.isArray(g) && g.length === 0);
expect('2d süresi dolmuş Pro yalnız vitrini okur', ids(await readAll('authenticated', EXP)), (g) => JSON.stringify(g) === '[3101]');
expect('2e OR / IN ile vitrin dışı satır çekilemez', ids(await run('authenticated', FREE,
  'select fixture_id from public.match_analyses where fixture_id in (3101, 3102, 3103) or true')), (g) => JSON.stringify(g) === '[3101]');
expect('2f join ile vitrin dışı satır çekilemez', ids(await run('authenticated', FREE,
  'select a.fixture_id from public.matches m join public.match_analyses a using (fixture_id)')), (g) => JSON.stringify(g) === '[3101]');
expect('2g önizleme (vitrin maçı) yalnız Pro', await run('authenticated', FREE, 'select 1 from public.match_previews'), (g) => Array.isArray(g) && g.length === 0);
expect('2h devre arası raporu (vitrin maçı) yalnız Pro', await run('authenticated', FREE, 'select 1 from public.match_halftime_reports'), (g) => Array.isArray(g) && g.length === 0);
expect('2i kırmızı kart / alarm analizi (vitrin maçı) yalnız Pro', await run('authenticated', FREE, 'select 1 from public.match_alert_analyses'), (g) => Array.isArray(g) && g.length === 0);
expect('2j Pro olmayan UPDATE match_analyses etkisiz', await run('authenticated', FREE,
  `update public.match_analyses set tactical_payload = '{}' where fixture_id = 3101 returning 1`), (g) => denied(g) || (Array.isArray(g) && g.length === 0));
expect('2k request_match_analysis (vitrin, Pro değil) → paywall_blocked', await val('authenticated', FREE, 'public.request_match_analysis(3101)'), (g) => g === 'paywall_blocked');
expect('2l request_match_preview (vitrin maçı) → Pro değil', await val('authenticated', FREE, 'public.request_match_preview(3101)'), (g) => g !== 'completed' && g !== 'generating');
expect('2m request_halftime_report (vitrin maçı) → Pro değil', await val('authenticated', FREE, 'public.request_halftime_report(3101)'), (g) => g !== 'completed' && g !== 'generating');
// ask_assistant (0015) önce maç durumuna bakar: analysis_status 'completed' değilse paywall'dan ÖNCE 'not_ready'
// döner (o da sızıntı değildir). Veri kurulumunda 3101–3110 'completed' yapılır; böylece paywall dalı sınanır.
expect('2n ask_assistant (vitrin maçı, Pro değil) → üretim / kuyruk yok', await val('authenticated', FREE, `public.ask_assistant(3101, 'Neden kazandılar?')::text`),
  (g) => g === 'paywall_blocked');
expect('2o asistan kaydı açılmadı', await sup(`select count(*)::int n from public.match_chat where fixture_id = 3101`),
  (g) => Array.isArray(g) && g[0]?.n === 0);
expect('2p is_ai_showcase anon yalnız boolean döner', await val('anon', null, 'public.is_ai_showcase(3101)'), (g) => g === true);
expect('2q anon ai_showcase yazamaz', await run('anon', null, `update public.ai_showcase set hidden_at = null returning 1`), denied);
expect('2r authenticated ai_showcase silemez', await run('authenticated', FREE, `delete from public.ai_showcase returning 1`), denied);
expect('2s authenticated ai_showcase_guard çağıramaz', await run('authenticated', FREE, 'select public.ai_showcase_guard()'), (g) => typeof g === 'string' && /ERR/.test(g));

// ── 3) Gizlenen / süresi dolan vitrin
expect('3a gizle → ok', await show(3101, false), (g) => g === 'ok');
expect('3b gizlenen vitrin → Pro olmayan 0', await readAll('authenticated', FREE), (g) => Array.isArray(g) && g.length === 0);
expect('3c tekrar vitrine al (gizli satır, 1/3) → ok', await show(3101), (g) => g === 'ok');
await timeTravel(`update public.ai_showcase set showcased_at = now() - interval '7 days' - interval '1 second' where fixture_id = 3101`);
expect('3d 7 gün + 1 sn → Pro olmayan 0', await readAll('authenticated', FREE), (g) => Array.isArray(g) && g.length === 0);
expect('3e süresi dolan vitrin is_ai_showcase false', await val('anon', null, 'public.is_ai_showcase(3101)'), (g) => g === false);
await wipe();

// ── 4) Haftalık sınır ve uygunluk
expect('4a raporsuz maç (yalnız önizleme + devre arası) → no_analysis', await show(3112), (g) => g === 'no_analysis');
expect('4b devre arasındaki maç (match_analyses satırı olsa da) → not_finished', await show(3113), (g) => g === 'not_finished');
expect('4c service_role doğrudan insert HT maç → reddedilir', await run('service_role', null,
  `insert into public.ai_showcase (fixture_id, sport_type) values (3113, 'football')`), (g) => typeof g === 'string' && g.includes('not_finished'));
for (const fx of [3102, 3103, 3104]) await show(fx);
expect('4d 4. vitrin → weekly_limit', await show(3105), (g) => g === 'weekly_limit');
expect('4e tek ifadede 2 satır insert → weekly_limit (satır başına tetikleyici)', await run('service_role', null,
  `insert into public.ai_showcase (fixture_id, sport_type) values (3105, 'football'), (3106, 'football')`), (g) => typeof g === 'string' && g.includes('weekly_limit'));
expect('4f gizle + aynı satırı başka maça taşı (fixture_id değişimi) → tetikleyici kontrol eder', await run('service_role', null,
  `update public.ai_showcase set fixture_id = 3105, hidden_at = null where fixture_id = 3104 returning fixture_id`),
  (g) => Array.isArray(g) || (typeof g === 'string' && g.includes('weekly_limit')));
// 4f bir satırı taşıdıysa (sayı değişmez: 3 görünür) durum tutarlı; geri al
await wipe();
for (const fx of [3102, 3103, 3104]) await show(fx);
expect('4g gizli satırı (hidden_at korunarak) başka maça taşı → izin var ama görünmez', await run('service_role', null,
  `update public.ai_showcase set hidden_at = now() where fixture_id = 3104; update public.ai_showcase set fixture_id = 3111 where fixture_id = 3104 returning 1`),
  (g) => true);
expect('4h başlamamış maçın satırı görünür yapılamaz', await run('service_role', null,
  `update public.ai_showcase set hidden_at = null where fixture_id = 3111 returning 1`), (g) => typeof g === 'string' && /not_finished/.test(g));
expect('4i başlamamış maç (3111) raporu yok, Pro olmayan okumaz', ids(await readAll('authenticated', FREE)), (g) => JSON.stringify(g) === '[3102,3103]');
await wipe();
for (const fx of [3102, 3103, 3104]) await show(fx);
expect('4j istemci showcased_at geri alamaz', await run('authenticated', FREE, `update public.ai_showcase set showcased_at = now() - interval '8 days' returning 1`), denied);

// Bulgu 1 (ORTA, Döngü 16'da düzeltildi): DELETE ve geriye tarihli UPDATE hakkı iade etmez
expect('B1a service_role DELETE (7 gün içinde) → delete_forbidden', await run('service_role', null,
  `delete from public.ai_showcase where fixture_id = 3102`), (g) => typeof g === 'string' && g.includes('delete_forbidden'));
expect('B1a2 silme denemesinden sonra 4. vitrin → weekly_limit', await show(3105), (g) => g === 'weekly_limit');
expect('B1b gizli satırı geriye tarihle → backdate', await run('service_role', null,
  `select public.set_ai_showcase(3103, false); update public.ai_showcase set showcased_at = now() - interval '8 days' where fixture_id = 3103`),
  (g) => typeof g === 'string' && g.includes('backdate'));
expect('B1b2 gizlenen hak geri gelmez → weekly_limit', await show(3106), (g) => g === 'weekly_limit');
expect('B1b3 görünür satırı geriye tarihle → backdate', await run('service_role', null,
  `update public.ai_showcase set showcased_at = showcased_at - interval '1 second' where fixture_id = 3104`),
  (g) => typeof g === 'string' && g.includes('backdate'));
expect('B1c yine de aynı anda en çok 3 görünür vitrin', await sup(`select count(*)::int n from public.ai_showcase where hidden_at is null and showcased_at > now() - interval '7 days'`),
  (g) => Array.isArray(g) && g[0]?.n <= 3);
expect('B1d service_role TRUNCATE → reddedilir', await run('service_role', null, 'truncate public.ai_showcase'),
  (g) => typeof g === 'string' && /truncate_forbidden|permission denied/.test(g));
expect('B1e süper kullanıcı TRUNCATE de → truncate_forbidden', await sup('truncate public.ai_showcase'),
  (g) => typeof g === 'string' && g.includes('truncate_forbidden'));
await timeTravel(`update public.ai_showcase set showcased_at = now() - interval '31 days' where fixture_id = 3102`);
expect('B1f 30 günden eski satır temizlenebilir', await run('service_role', null, `delete from public.ai_showcase where fixture_id = 3102 returning 1`),
  (g) => Array.isArray(g) && g.length === 1);
expect('B1g ileri tarihe güncelleme → showcased_at now() olur', await run('service_role', null,
  `update public.ai_showcase set showcased_at = now() + interval '365 days' where fixture_id = 3104 returning showcased_at <= now() + interval '1 second' as ok`),
  (g) => Array.isArray(g) && g[0]?.ok === true);
await sup(`insert into public.matches (fixture_id, league_name, kickoff_at, home_team, away_team, status_short, sport_type, league_priority)
  values (3120, 'L', now() - interval '1 day', 'H', 'A', 'FT', 'football', 1);
  insert into public.match_analyses (fixture_id, tactical_payload) values (3120, '{"k":3120}')`);
await wipe();
expect('B1h vitrin 3120 → ok', await show(3120), (g) => g === 'ok');
expect('B1i maç silinince vitrin satırı cascade ile silinir', await (async () => {
  const r = await sup('delete from public.matches where fixture_id = 3120');
  if (typeof r === 'string') return r;
  return sup('select count(*)::int n from public.ai_showcase where fixture_id = 3120');
})(), (g) => Array.isArray(g) && g[0]?.n === 0);
await wipe();
// Bulgu 2 (ORTA, Döngü 16'da düzeltildi): gelecek tarihli showcased_at yazılamaz; is_ai_showcase üst sınırlı
expect('B2a service_role showcased_at = now() + 1 yıl insert → now() ile yazılır', await run('service_role', null,
  `insert into public.ai_showcase (fixture_id, sport_type, showcased_at) values (3107, 'football', now() + interval '365 days')
   returning showcased_at <= now() + interval '1 second' as ok`),
  (g) => Array.isArray(g) && g[0]?.ok === true);
// Tetikleyici öncesi kalmış / saat kaymalı gelecek satır (yalnız testte yazılabilir)
await timeTravel(`update public.ai_showcase set showcased_at = now() + interval '365 days' where fixture_id = 3107`);
expect('B2b gelecek tarihli satır açık sayılmaz (is_ai_showcase üst sınır)', await val('anon', null, 'public.is_ai_showcase(3107)'), (g) => g === false);
expect('B2b2 gelecek tarihli vitrin raporunu Pro olmayan okumaz', await readAll('authenticated', FREE), (g) => Array.isArray(g) && g.length === 0);
expect('B2b3 anon listede gelecek tarihli satırı görmez', await run('anon', null, 'select fixture_id from public.ai_showcase'), (g) => Array.isArray(g) && g.length === 0);
await timeTravel(`update public.ai_showcase set showcased_at = now() + interval '4 minutes' where fixture_id = 3107`);
expect('B2c 5 dakikalık saat kayması toleransı içinde açık', await val('anon', null, 'public.is_ai_showcase(3107)'), (g) => g === true);
await wipe();

// ── Bulgu 9 (Döngü 16): anon / authenticated yalnız etkin satırları ve istemci kolonlarını görür
await show(3102);
await show(3103);
await show(3103, false);
await timeTravel(`insert into public.ai_showcase (fixture_id, sport_type, showcased_at, picked_by) values (3104, 'football', now() - interval '8 days', 'auto')`);
expect('B9a anon yalnız etkin vitrini görür (gizli / süresi dolan geçmiş yok)', ids(await run('anon', null, 'select fixture_id from public.ai_showcase')),
  (g) => JSON.stringify(g) === '[3102]');
expect('B9b authenticated da yalnız etkin vitrin', ids(await run('authenticated', FREE, 'select fixture_id from public.ai_showcase')),
  (g) => JSON.stringify(g) === '[3102]');
expect('B9c anon picked_by okuyamaz', await run('anon', null, 'select picked_by from public.ai_showcase'), denied);
expect('B9d anon select * → izin yok (picked_by gizli)', await run('anon', null, 'select * from public.ai_showcase'), denied);
expect('B9e istemci sorgusu (supabaseSource.getShowcase) çalışır', ids(await run('anon', null,
  `select s.fixture_id, s.sport_type, s.showcased_at, m.home_team, m.away_team from public.ai_showcase s
     left join public.matches m on m.fixture_id = s.fixture_id
    where s.hidden_at is null and s.showcased_at >= now() - interval '7 days' order by s.showcased_at desc limit 6`)),
  (g) => JSON.stringify(g) === '[3102]');
await wipe();

// ── 5) Otomatik seçim (cron) — varsayılan kapalı, yalnız bitmiş + raporlu maç
expect('5a ai_showcase_auto varsayılan false', await sup(`select value::text v from public.app_config where key = 'ai_showcase_auto'`), (g) => Array.isArray(g) && g[0]?.v === 'false');
const cmd = (await sup(`select command from cron.job where jobname = 'skor-ai-showcase-auto'`))[0]?.command;
expect('5b cron komutu bayrak kapalıyken hiç seçmez', await sup(cmd), (g) => Array.isArray(g) && g.length === 0);
expect('5c bayrak kapalıyken vitrin yok', await sup('select count(*)::int n from public.ai_showcase'), (g) => g[0]?.n === 0);
expect('5d bozuk bayrak ("yes") → kapalı sayılır', await sup(`update public.app_config set value = '"yes"'::jsonb where key = 'ai_showcase_auto'; ${cmd}`),
  (g) => Array.isArray(g) && g.length === 0);
expect('5e cron komutu net / http / API çağırmaz', cmd, (c) => typeof c === 'string' && !/net\.|http|invoke|functions/i.test(c));
await sup(`update public.app_config set value = 'true'::jsonb where key = 'ai_showcase_auto'`);
// 3113 (HT, raporlu) ve 3112 (raporsuz) en çok takip edilen olsa da seçilmemeli
await sup(`insert into public.match_follows (user_id, fixture_id) values ('${FREE}', 3113), ('${PRO}', 3113), ('${EXP}', 3113), ('${FREE}', 3112), ('${PRO}', 3112)`);
expect('5f bayrak açık → 1 seçer', await sup(cmd), (g) => Array.isArray(g) && g[0]?.pick_ai_showcase === 1);
expect('5g seçilen bitmiş + raporlu (HT / raporsuz değil)', ids(await sup('select fixture_id from public.ai_showcase')),
  (g) => Array.isArray(g) && g.length === 1 && g[0] >= 3101 && g[0] <= 3110);
expect('5h p_max negatif / null → 0 ya da 1, sınır aşılmaz', await val('service_role', null, 'public.pick_ai_showcase(-5)'), (g) => g === 0);
expect('5i p_max 100 → yalnız boş hak kadar (2)', await val('service_role', null, 'public.pick_ai_showcase(100)'), (g) => g === 2);
expect('5j sonra 0', await val('service_role', null, 'public.pick_ai_showcase(null)'), (g) => g === 0);
expect('5k authenticated pick_ai_showcase çağıramaz', await run('authenticated', FREE, 'select public.pick_ai_showcase(1)'), denied);
await sup(`update public.app_config set value = 'false'::jsonb where key = 'ai_showcase_auto'`);
await wipe();

// ── 6) Bekleme listesi
expect('6a anon join → permission denied', await run('anon', null, `select public.join_pro_waitlist('paywall')`), denied);
expect('6b anon leave → permission denied', await run('anon', null, 'select public.leave_pro_waitlist()'), denied);
expect('6c anon tablo okuma → 0 satır / izin yok', await run('anon', null, 'select * from public.pro_waitlist'), (g) => denied(g) || (Array.isArray(g) && g.length === 0));
expect('6d tablo sütunlarında PII yok (e-posta / ad / telefon / cihaz)', await sup(
  `select string_agg(column_name, ',' order by ordinal_position) c from information_schema.columns where table_schema = 'public' and table_name = 'pro_waitlist'`),
  (g) => Array.isArray(g) && !/mail|name|phone|device|token|ip/.test(g[0]?.c ?? 'x'));
expect('6e founder ön kaydı', await val('authenticated', W, `public.join_pro_waitlist('paywall', 'football', null, true)`), (g) => g?.founder === true);
expect('6f founder null → false (coalesce)', await val('authenticated', U(5), `public.join_pro_waitlist('settings', null, null, null)`),
  (g) => typeof g === 'string' ? /foreign key|violates/.test(g) : g?.founder === false);
expect('6g 100 kez tekrar katılma → tek satır', await (async () => {
  for (let i = 0; i < 100; i++) await run('authenticated', W, `select public.join_pro_waitlist('showcase', 'nba', 3101, true)`);
  return sup(`select count(*)::int n, min(source) s, min(sport) sp from public.pro_waitlist where user_id = '${W}'`);
})(), (g) => Array.isArray(g) && g[0]?.n === 1 && g[0].s === 'paywall' && g[0].sp === 'football');
expect('6h SQL enjeksiyonu kaynak olarak → invalid_source', await val('authenticated', W, `public.join_pro_waitlist($$paywall'); delete from public.pro_waitlist; --$$)`),
  (g) => typeof g === 'string' && g.includes('invalid_source'));
expect('6i başkası adına katılma yolu yok (imza user_id almaz)', await sup(
  `select pg_get_function_identity_arguments('public.join_pro_waitlist(text,text,bigint,boolean)'::regprocedure) a`), (g) => Array.isArray(g) && !/uuid/.test(g[0]?.a ?? ''));
expect('6j get_waitlist_status yalnız kendi kaydı (FREE listede değil)', await val('authenticated', FREE, 'public.get_waitlist_status()'), (g) => g?.joined === false && g?.founder === false);
expect('6k FREE başkasının satırını göremez', await run('authenticated', FREE, 'select * from public.pro_waitlist'), (g) => Array.isArray(g) && g.length === 0);
expect('6l FREE başkasını silemez (leave yalnız kendini)', await val('authenticated', FREE, 'public.leave_pro_waitlist()'), (g) => g === false);
expect('6m W hâlâ listede + founder', await val('authenticated', W, 'public.get_waitlist_status()'), (g) => g?.joined === true && g?.founder === true);
// Bulgu 4 (DÜŞÜK, Döngü 16'da düzeltildi): founder belirtilmeden tekrar katılma (vitrin / AI sekmesi "haber ver")
// Kurucu Destekçi işaretini silmez; yanıt saklanan değeri döner
expect('B6 founder W, varsayılan parametreyle yeniden katılınca founder korunur', await val('authenticated', W, `public.join_pro_waitlist('ai_tab')`),
  (g) => g?.founder === true);
expect('B6b açık false founder işaretini kaldırır', await val('authenticated', W, `public.join_pro_waitlist('paywall', null, null, false)`),
  (g) => g?.founder === false);
expect('B6c null founder false işaretini de korur', await val('authenticated', W, `public.join_pro_waitlist('showcase', null, 3101, null)`),
  (g) => g?.founder === false);
await run('authenticated', W, `select public.join_pro_waitlist('paywall', null, null, true)`);
expect('6n delete_my_account → bekleme listesi kaydı silinir', await (async () => {
  const r = await run('authenticated', W, 'select public.delete_my_account()');
  if (typeof r === 'string') return r;
  return sup(`select count(*)::int n from public.pro_waitlist where user_id = '${W}'`);
})(), (g) => Array.isArray(g) && g[0]?.n === 0);
expect('6o silinen hesabın jwt\'si ile katılma → hata (FK), satır açılmaz', await val('authenticated', W, `public.join_pro_waitlist('paywall')`),
  (g) => typeof g === 'string' && /foreign key|violates/.test(g));

// ── 7) Yetki yüzeyi: 0025 fonksiyonlarının EXECUTE hakları
const acl = async (fn) => (await sup(`select proacl::text a from pg_proc where oid = '${fn}'::regprocedure`))[0]?.a ?? '';
for (const fn of ['public.set_ai_showcase(bigint,boolean)', 'public.pick_ai_showcase(integer)', 'public.ai_showcase_guard()']) {
  const a = await acl(fn);
  expect(`7 ${fn} anon/authenticated/PUBLIC EXECUTE yok`, a, (s) => !/(^|[{,])(anon|authenticated)?=X/.test(s) && !/(^|[{,])=X/.test(s));
}
for (const fn of ['public.join_pro_waitlist(text,text,bigint,boolean)', 'public.leave_pro_waitlist()', 'public.get_waitlist_status()']) {
  const a = await acl(fn);
  expect(`7 ${fn} anon / PUBLIC EXECUTE yok`, a, (s) => !/(^|[{,])anon=X/.test(s) && !/(^|[{,])=X/.test(s));
}
expect('7 match_analyses için ek politika yalnız 0001 + 0025', await sup(
  `select policyname, roles::text r, cmd from pg_policies where tablename = 'match_analyses' order by 1`),
  (g) => Array.isArray(g) && g.length === 2 && g.every((p) => p.cmd === 'SELECT' && p.r === '{authenticated}'));

console.log(fails ? `${fails} BAŞARISIZ` : 'Tüm güvenlik değişmezleri geçti');
process.exit(fails ? 1 : 0);
