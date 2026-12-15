-- 0031: F14 "Takiplerini yeni telefona taşı" — taşıma kodu (Döngü 33, GELISTIRMELER 3.62; docs/inovasyon-onerileri.md
-- F14 + pazarlama görüşü "F14 — Takip yedeği / taşıma kodu").
--
-- Döngü 34 (test turu 26 P2-1, P3): kod 10 karakter, hesaptan bağımsız genel hata sınırı, davet ilişkisinde karşılıklı
-- davet kontrolü ve yeni hesabın mevcut davet edenini koruma (GELISTIRMELER 3.63).
--
-- Akış: eski telefonda create_follow_transfer() → 10 karakterlik kod (istemci "ABCDE-FGHJK" gösterir), 24 saat geçerli,
-- tek kullanımlık. Yeni telefonda (yeni anonim hesap) redeem_follow_transfer(kod) → eski hesabın
--   * takip ettiği takımlar (team_follows), maçlar (match_follows, kaynak korunur), elle bırakılan maçlar
--     (match_unfollows) ve bildirim tercihleri (notification_prefs) yeni hesaba KOPYALANIR (eski hesap değişmez;
--     yeni hesapta zaten olanlar korunur);
--   * davet ilişkisi TAŞINIR, kopyalanmaz (pazarlama Değişiklik 2): eski hesabın "davet eden"i eskide HER ZAMAN
--     silinir (invited_at kalır → eski hesap yeniden kod giremez) ve yeni hesaba geçer; ANCAK
--       - yeni hesabın zaten bir davet edeni varsa (eski hesap değil) o KORUNUR, ezilmez (kişi tek kez sayılır);
--       - karşılıklı davet oluşacaksa (0017 kuralı: A→B, B→A sayılmaz) aktarılmaz / yeni hesabınki silinir;
--       - yeni hesap eski hesabın koduyla girmişse (aynı kişi) silinir.
--     Eski hesabın davet kodu ve davetlileri yeni hesaba geçer. Böylece kimse davet sayacında iki kez sayılmaz.
--   * Taşınmayanlar: Pro / abonelik, bekleme listesi, push token'ları (cihaza özel), AI deneme hakları.
-- Güvenlik:
--   * Kod düz metin SAKLANMAZ: sha256 (hex) birincil anahtar. Alfabe 31 karakter (0, 1, I, L, O yok) → 31^10 ≈ 8,2·10^14.
--     Rastgelelik gen_random_uuid() (güçlü kaynak) üzerinden; random() kullanılmaz.
--   * Hatalı kod hesap başına 24 saatte en fazla 10 kez (davet kodunun invite_fail_count deseni; ayrı sayaç).
--   * GENEL sınır (anonim hesap çoğaltmaya karşı): tüm hesaplarda son 60 dakikada 100 hatalı kod → taşıma girişi
--     herkes için geçici kapalı ('busy'; doğru kod da). Sayaç follow_transfer_fails (10 dk kovalar, yalnız RPC yazar).
--     Gerekçe: saatte en çok 100 tahmin → günde 2 400; 1 000 geçerli kod açıkken bir yılda isabet olasılığı
--     ≈ 1 000 · 2 400 · 365 / 31^10 ≈ 1·10^-6. Normal kullanımda saatte 100 hatalı giriş beklenmez (yazım hatası
--     başına 1–2). Bedel: saldırgan girişi en çok 1 saat kilitleyebilir (kod üretimi ve takipler etkilenmez).
--     Kendi kodu, süresi dolmuş / kullanılmış kod deneme saymaz (kodun tamamını bilmeyi gerektirir).
--   * Kod üretimi hesap başına 24 saatte en fazla 5; yeni kod öncekini geçersiz kılar (aynı anda tek geçerli kod).
--   * Tablo RLS açık, politika yok; yalnız security definer RPC'ler (search_path = '').
--   * KVKK: satırlar 30 gün sonra silinir (RPC'ler çağrıldıkça; cron yok).
-- Prod'a henüz UYGULANMADI. Tek işlem. Dayanır: 0006, 0007, 0010, 0015, 0017, 0027, 0030.
begin;

alter table public.profiles add column if not exists transfer_fail_count smallint not null default 0;
alter table public.profiles add column if not exists transfer_fail_at timestamptz;

create table if not exists public.follow_transfers (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz
);
-- Genel hata sayacı (10 dakikalık kovalar; 1 günden eski kovalar RPC'de silinir)
create table if not exists public.follow_transfer_fails (
  bucket timestamptz primary key,
  fails int not null default 0
);
alter table public.follow_transfer_fails enable row level security;  -- politika yok
revoke all on public.follow_transfer_fails from anon, authenticated;

create index if not exists follow_transfers_user_idx on public.follow_transfers (user_id, created_at);
create index if not exists follow_transfers_created_idx on public.follow_transfers (created_at);
alter table public.follow_transfers enable row level security;  -- politika yok
revoke all on public.follow_transfers from anon, authenticated;

-- Yardımcı: 10 karakter, güçlü rastgele (karakter başına 16 bit → mod 31 sapması ihmal edilebilir)
create or replace function public.follow_transfer_random_code()
returns text language sql volatile set search_path = '' as $$
  with b as (select sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')) as v)
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789',
                           1 + ((get_byte(b.v, 2 * i) * 256 + get_byte(b.v, 2 * i + 1)) % 31), 1), '' order by i)
    from b, generate_series(0, 9) as i;
$$;
revoke execute on function public.follow_transfer_random_code() from public, anon, authenticated;

create or replace function public.follow_transfer_hash(p_code text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_code, 'UTF8')), 'hex');
$$;
revoke execute on function public.follow_transfer_hash(text) from public, anon, authenticated;

-- Dönüş: {status: 'ok', code, expires_at} | {status: 'rate_limited'} | {status: 'unauthenticated'}
create or replace function public.create_follow_transfer()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_exp timestamptz := now() + interval '24 hours';
  v_try int := 0;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;
  delete from public.follow_transfers where created_at < now() - interval '30 days';
  -- Aynı hesabın eşzamanlı iki çağrısı sırayla (sınır ve "tek geçerli kod" kuralı)
  perform pg_advisory_xact_lock(hashtextextended('skor.follow_transfer:' || v_uid::text, 0));
  if (select count(*) from public.follow_transfers t
       where t.user_id = v_uid and t.created_at > now() - interval '24 hours') >= 5 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update public.follow_transfers set revoked_at = now()
   where user_id = v_uid and used_at is null and revoked_at is null and expires_at > now();
  loop
    v_try := v_try + 1;
    if v_try > 10 then
      raise exception 'transfer_code_unavailable';
    end if;
    v_code := public.follow_transfer_random_code();
    begin
      insert into public.follow_transfers (code_hash, user_id, expires_at)
      values (public.follow_transfer_hash(v_code), v_uid, v_exp);
      exit;
    exception when unique_violation then
      null; -- çakışma: yeni kodla tekrar dene
    end;
  end loop;
  return jsonb_build_object('status', 'ok', 'code', v_code, 'expires_at', v_exp);
end $$;
revoke execute on function public.create_follow_transfer() from public, anon;
grant execute on function public.create_follow_transfer() to authenticated;

-- Dönüş: {status: 'ok', teams, matches, prefs} | {status: 'invalid' | 'expired' | 'used' | 'self' | 'rate_limited' |
--   'busy' | 'unauthenticated'}. Kod büyük/küçük harf, boşluk ve tire duyarsız. 'busy' = genel sınır (herkes için).
create or replace function public.redeem_follow_transfer(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles%rowtype;
  v_old public.profiles%rowtype;
  v_t public.follow_transfers%rowtype;
  v_code text;
  v_teams int := 0;
  v_matches int := 0;
  v_prefs int := 0;
  v_invite text;
  v_cand public.profiles%rowtype;
  v_by uuid;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;
  delete from public.follow_transfers where created_at < now() - interval '30 days';
  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  select * into v_me from public.profiles where id = v_uid for update;
  if v_me.transfer_fail_count >= 10 and v_me.transfer_fail_at > now() - interval '24 hours' then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  delete from public.follow_transfer_fails where bucket < now() - interval '1 day';
  if coalesce((select sum(f.fails) from public.follow_transfer_fails f where f.bucket > now() - interval '60 minutes'), 0) >= 100 then
    return jsonb_build_object('status', 'busy');
  end if;

  v_code := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  -- Biçim dışı kod da hatalı deneme sayılır
  if v_code ~ '^[A-HJKMNP-Z2-9]{10}$' then
    select * into v_t from public.follow_transfers where code_hash = public.follow_transfer_hash(v_code) for update;
  end if;
  if v_t.code_hash is null then
    update public.profiles
       set transfer_fail_count = case when transfer_fail_at > now() - interval '24 hours'
                                      then transfer_fail_count + 1 else 1 end,
           transfer_fail_at = now()
     where id = v_uid;
    insert into public.follow_transfer_fails as f (bucket, fails)
    values (to_timestamp(floor(extract(epoch from now()) / 600) * 600), 1)
    on conflict (bucket) do update set fails = f.fails + 1;
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_t.user_id = v_uid then
    return jsonb_build_object('status', 'self');
  end if;
  if v_t.used_at is not null or v_t.revoked_at is not null then
    return jsonb_build_object('status', 'used');
  end if;
  if v_t.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;

  -- Kopyalama (eski hesap değişmez; yenide zaten olan korunur)
  insert into public.team_follows (user_id, sport_type, team_id, team_name, team_logo, created_at)
  select v_uid, f.sport_type, f.team_id, f.team_name, f.team_logo, f.created_at
    from public.team_follows f where f.user_id = v_t.user_id
  on conflict do nothing;
  get diagnostics v_teams = row_count;
  insert into public.match_unfollows (user_id, fixture_id, created_at)
  select v_uid, u.fixture_id, u.created_at from public.match_unfollows u where u.user_id = v_t.user_id
  on conflict do nothing;
  insert into public.match_follows (user_id, fixture_id, created_at, source)
  select v_uid, f.fixture_id, f.created_at, f.source
    from public.match_follows f
   where f.user_id = v_t.user_id
     and not exists (select 1 from public.match_unfollows u where u.user_id = v_uid and u.fixture_id = f.fixture_id)
  on conflict do nothing;
  get diagnostics v_matches = row_count;
  insert into public.notification_prefs
    (user_id, halftime, pressure, nba_run, red_card, kickoff, nba_digest, quiet_enabled, quiet_start, quiet_end, updated_at)
  select v_uid, p.halftime, p.pressure, p.nba_run, p.red_card, p.kickoff, p.nba_digest,
         p.quiet_enabled, p.quiet_start, p.quiet_end, now()
    from public.notification_prefs p where p.user_id = v_t.user_id
  on conflict (user_id) do update
    set halftime = excluded.halftime, pressure = excluded.pressure, nba_run = excluded.nba_run,
        red_card = excluded.red_card, kickoff = excluded.kickoff, nba_digest = excluded.nba_digest,
        quiet_enabled = excluded.quiet_enabled, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
        updated_at = now();
  get diagnostics v_prefs = row_count;

  -- Davet ilişkisi TAŞINIR (sayaç iki kez saymasın). Davet RPC'leriyle aynı kilit ailesi: çift kilidi.
  perform pg_advisory_xact_lock(hashtextextended(
    'skor.invite_pair:' || least(v_uid, v_t.user_id)::text || greatest(v_uid, v_t.user_id)::text, 0));
  insert into public.profiles (id) values (v_t.user_id) on conflict (id) do nothing;
  select * into v_old from public.profiles where id = v_t.user_id for update;
  -- 1) Davet eden: eski hesapta her zaman silinir (invited_at kalır: yeniden kod giremez); kişi tek kez sayılır.
  if v_old.invited_by is not null then
    update public.profiles set invited_by = null, invite_active_at = null where id = v_t.user_id;
  end if;
  if v_me.invited_by = v_t.user_id then
    -- Yeni hesap eski hesabın davet koduyla girmiş: aynı kişi, davet sayılmaz
    update public.profiles set invited_by = null, invite_active_at = null where id = v_uid;
    v_me.invited_by := null;
  end if;
  if v_me.invited_by is null and v_old.invited_by is not null and v_old.invited_by <> v_uid then
    -- Yeni hesabın davet edeni yoksa eskininki aktarılır; karşılıklı davet olacaksa (0017) aktarılmaz
    select * into v_cand from public.profiles where id = v_old.invited_by;
    if v_cand.id is not null and v_cand.invited_by is distinct from v_uid and v_cand.invited_by is distinct from v_t.user_id then
      update public.profiles
         set invited_by = v_old.invited_by, invited_at = coalesce(invited_at, v_old.invited_at),
             invite_active_at = v_old.invite_active_at
       where id = v_uid;
    end if;
  end if;
  -- (Yeni hesabın mevcut davet edeni varsa KORUNUR: sessizce ezilmez.)
  -- 2) Eski hesabın davet kodu ve davetlileri → yeni hesap
  if v_old.invite_code is not null then
    v_invite := v_old.invite_code;
    update public.profiles set invited_by = v_uid where invited_by = v_t.user_id and id <> v_uid;
    update public.profiles set invite_code = null where id in (v_uid, v_t.user_id);
    update public.profiles set invite_code = v_invite where id = v_uid;
  end if;
  -- 3) Karşılıklı davet bekçisi (0017): yeni hesabın davet edeni artık yeni hesabın davetlisiyse ilişki sayılmaz
  select p.invited_by into v_by from public.profiles p where p.id = v_uid;
  if v_by is not null and exists (select 1 from public.profiles p where p.id = v_by and p.invited_by = v_uid) then
    update public.profiles set invited_by = null, invite_active_at = null where id = v_uid;
  end if;

  update public.follow_transfers set used_at = now(), used_by = v_uid where code_hash = v_t.code_hash;
  update public.profiles set transfer_fail_count = 0, transfer_fail_at = null where id = v_uid;
  return jsonb_build_object('status', 'ok', 'teams', v_teams, 'matches', v_matches, 'prefs', v_prefs > 0);
end $$;
revoke execute on function public.redeem_follow_transfer(text) from public, anon;
grant execute on function public.redeem_follow_transfer(text) to authenticated;

commit;

-- GERİ DÖNÜŞ (kopyalanan takipler ve taşınan davet ilişkileri yerinde kalır; yalnız kod altyapısı kalkar):
--   begin;
--   drop function if exists public.redeem_follow_transfer(text);
--   drop function if exists public.create_follow_transfer();
--   drop function if exists public.follow_transfer_hash(text);
--   drop function if exists public.follow_transfer_random_code();
--   drop table if exists public.follow_transfers;
--   drop table if exists public.follow_transfer_fails;
--   alter table public.profiles drop column if exists transfer_fail_count, drop column if exists transfer_fail_at;
--   commit;
