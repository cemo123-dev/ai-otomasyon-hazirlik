-- Skor+ : F2 AI vitrini + Pro bekleme listesi / Kurucu Destekçi ön kaydı (GELISTIRMELER 3.43).
-- Supabase SQL Editor'de çalıştırın. Tekrar çalıştırılabilir (idempotent). Dayanır: 0001 (matches, match_analyses),
-- 0003 (matches.sport_type), 0006 (match_follows), 0011 (app_config). API-Sports kotası: 0; Gemini maliyeti: 0
-- (vitrine yalnız ZATEN üretilmiş maç sonu raporu alınır).
--
-- Kurallar (docs/inovasyon-onerileri.md §4.2, docs/tasarim-rehberi.md tur 4 §C):
--   * Vitrin = tamamlanmış maç sonu AI raporu (match_analyses; maç önü / devre arası raporu ALINMAZ) herkese açık.
--   * Kayan 7 günde en fazla 3 vitrin. Sınır VERİTABANINDA (tetikleyici): service_role ve SQL Editor'deki sıradan
--     INSERT / UPDATE / DELETE / TRUNCATE da aşamaz (Döngü 12 bulgu 1–2): showcased_at her yazımda now() olur, geriye
--     alınamaz; satır 30 günden önce silinemez (maçın kendisi silinirse cascade serbest); TRUNCATE reddedilir.
--     Yalnız tetikleyiciyi bilerek kapatan tablo sahibi (ALTER TABLE ... DISABLE TRIGGER) aşabilir.
--     Gizlenen vitrin hakkı geri vermez (gün içinde aç-kapa ile 3'ten fazla rapor açılamaz).
--   * Vitrin raporu yalnız 7 gün açık kalır; sonra rapor yeniden yalnız Pro'ya açıktır (gelecek tarih açık sayılmaz).
--   * anon / authenticated yalnız ETKİN vitrinleri görür (gizlenen / süresi dolan geçmiş ve picked_by görünmez).
--   * Vitrin DIŞI raporlar bugünkü gibi yalnız Pro (0001 politikası değişmez; yeni politika EK izindir).
--   * Seçim: set_ai_showcase (elle) ya da pick_ai_showcase (otomatik kural: en çok takip edilen biten maç).
--     Otomatik kural varsayılan KAPALI: app_config.ai_showcase_auto = true ile açılır (cron haftada 3 kez dener).
--   * Bekleme listesi anonimdir (e-posta yok). Hesap silinince kayıt cascade ile silinir.
--
-- Geliştirici raporu (SQL Editor):
--   select source, sport, founder, count(*) from public.pro_waitlist group by 1, 2, 3 order by 4 desc;
--   select showcase_fixture_id, count(*) from public.pro_waitlist where source = 'showcase' group by 1;
--   select s.*, m.home_team, m.away_team from public.ai_showcase s join public.matches m using (fixture_id)
--    order by s.showcased_at desc limit 10;
-- Elle vitrin:   select public.set_ai_showcase(<fixture_id>, true);   -- 'ok' | 'weekly_limit' | 'no_analysis' | ...
-- Vitrinden al:  select public.set_ai_showcase(<fixture_id>, false);
-- Otomatik kural: update public.app_config set value = 'true'::jsonb where key = 'ai_showcase_auto';

-- ─────────────────────────────────────────────── 1) Vitrin kaydı
create table if not exists public.ai_showcase (
  fixture_id bigint primary key references public.matches (fixture_id) on delete cascade,
  sport_type text not null check (sport_type in ('football', 'nba')),
  showcased_at timestamptz not null default now(),
  -- Vitrinden alındıysa dolu (satır silinmez: haftalık hak sayımında kalır)
  hidden_at timestamptz,
  picked_by text not null default 'admin' check (picked_by in ('admin', 'auto'))
);
create index if not exists ai_showcase_recent_idx on public.ai_showcase (showcased_at desc);
alter table public.ai_showcase enable row level security;

-- Vitrin listesi herkese açık bilgi (ana ekran bandı, maç satırı rozeti); yazma yalnız service_role.
-- Döngü 12 bulgu 9: yalnız etkin satırlar (is_ai_showcase ile aynı pencere) ve yalnız istemcinin okuduğu kolonlar
-- (picked_by görünmez; hidden_at istemci süzgecinde kullanılır, görünen satırda hep null).
drop policy if exists "ai_showcase: herkes okur" on public.ai_showcase;
drop policy if exists "ai_showcase: herkes etkin vitrini okur" on public.ai_showcase;
create policy "ai_showcase: herkes etkin vitrini okur"
  on public.ai_showcase for select to anon, authenticated
  using (hidden_at is null and showcased_at > now() - interval '7 days' and showcased_at <= now() + interval '5 minutes');
revoke insert, update, delete, truncate on table public.ai_showcase from public, anon, authenticated;
revoke select on table public.ai_showcase from public, anon, authenticated;
grant select (fixture_id, sport_type, showcased_at, hidden_at) on table public.ai_showcase to anon, authenticated;

insert into public.app_config (key, value) values ('ai_showcase_auto', 'false'::jsonb) on conflict (key) do nothing;

-- ─────────────────────────────────────────────── 2) Haftalık sınır + uygunluk (tetikleyici)
-- Yeni vitrin (INSERT) ya da yeniden vitrin (showcased_at / hidden_at değişimi) için: maç bitmiş, raporu var,
-- kayan 7 günde başka maçların vitrin sayısı < 3. Danışma kilidi eşzamanlı iki seçimi sıraya koyar.
-- Döngü 12 bulgu 1–2: hak sayımı showcased_at'e dayanır; bu yüzden zaman damgası yazana bırakılmaz (INSERT ve yeniden
-- vitrinde now()), geriye alınamaz ve satır silinerek hak iade edilemez.
create or replace function public.ai_showcase_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_count int;
begin
  if tg_op = 'DELETE' then
    -- Yalnız temizlik: 30 günden eski satır (hak sayımı 7 gün) ya da maçı silinmiş satır (matches cascade)
    if old.showcased_at < now() - interval '30 days'
       or not exists (select 1 from public.matches m where m.fixture_id = old.fixture_id) then
      return old;
    end if;
    raise exception 'ai_showcase: delete_forbidden';
  end if;
  if tg_op = 'INSERT' then
    new.showcased_at := now();  -- geri / ileri tarihli vitrin yazılamaz
  elsif new.showcased_at is distinct from old.showcased_at then
    if new.showcased_at < old.showcased_at then
      raise exception 'ai_showcase: backdate';  -- geriye tarih hakkı iade ederdi
    end if;
    new.showcased_at := now();  -- yeniden vitrin yalnız "şimdi" (gelecek tarih yok)
  end if;
  -- Yalnız gizleme (görünürden gizliye) ya da gizli satır üzerinde değişiklik: sayım değişmez, kontrol yok
  if tg_op = 'UPDATE' and new.hidden_at is not null and new.showcased_at = old.showcased_at then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('skor.ai_showcase'));
  select m.status_short into v_status from public.matches m where m.fixture_id = new.fixture_id;
  if v_status is null then
    raise exception 'ai_showcase: not_found';
  end if;
  if v_status not in ('FT', 'AET', 'PEN') then
    raise exception 'ai_showcase: not_finished';
  end if;
  if not exists (select 1 from public.match_analyses a where a.fixture_id = new.fixture_id) then
    raise exception 'ai_showcase: no_analysis';
  end if;
  select count(*) into v_count from public.ai_showcase s
   where s.showcased_at > now() - interval '7 days' and s.fixture_id <> new.fixture_id;
  if v_count >= 3 then
    raise exception 'ai_showcase: weekly_limit';
  end if;
  return new;
end $$;
revoke execute on function public.ai_showcase_guard() from public, anon, authenticated;

drop trigger if exists ai_showcase_guard on public.ai_showcase;
create trigger ai_showcase_guard
  before insert or update or delete on public.ai_showcase
  for each row execute function public.ai_showcase_guard();

-- TRUNCATE satır tetikleyicisini atlar: deyim düzeyinde reddedilir (hak sayımı sıfırlanamaz)
create or replace function public.ai_showcase_no_truncate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'ai_showcase: truncate_forbidden';
end $$;
revoke execute on function public.ai_showcase_no_truncate() from public, anon, authenticated;

drop trigger if exists ai_showcase_no_truncate on public.ai_showcase;
create trigger ai_showcase_no_truncate
  before truncate on public.ai_showcase
  for each statement execute function public.ai_showcase_no_truncate();

-- ─────────────────────────────────────────────── 3) match_analyses: vitrin raporu oturumlu herkese açık (EK izin)
create or replace function public.is_ai_showcase(p_fixture_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ai_showcase s
     where s.fixture_id = p_fixture_id and s.hidden_at is null and s.showcased_at > now() - interval '7 days'
       -- Üst sınır (Döngü 12 bulgu 2): gelecek tarihli satır (tetikleyici öncesi / saat kayması) açık sayılmaz
       and s.showcased_at <= now() + interval '5 minutes');
$$;
revoke execute on function public.is_ai_showcase(bigint) from public;
grant execute on function public.is_ai_showcase(bigint) to anon, authenticated, service_role;

drop policy if exists "match_analyses: vitrin raporu herkese açık" on public.match_analyses;
create policy "match_analyses: vitrin raporu herkese açık"
  on public.match_analyses for select to authenticated
  using (public.is_ai_showcase(fixture_id));

-- ─────────────────────────────────────────────── 4) Vitrine alma / çıkarma (yalnız SQL Editor / service_role)
create or replace function public.set_ai_showcase(p_fixture_id bigint, p_on boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_sport text;
  v_err text;
begin
  if not p_on then
    update public.ai_showcase set hidden_at = now() where fixture_id = p_fixture_id and hidden_at is null;
    return 'ok';
  end if;
  select coalesce(m.sport_type, 'football') into v_sport from public.matches m where m.fixture_id = p_fixture_id;
  if not found then return 'not_found'; end if;
  -- Zaten görünür ve 7 gün dolmadı: hak harcanmaz
  if public.is_ai_showcase(p_fixture_id) then return 'ok'; end if;
  begin
    insert into public.ai_showcase (fixture_id, sport_type, showcased_at, hidden_at, picked_by)
    values (p_fixture_id, v_sport, now(), null, 'admin')
    on conflict (fixture_id) do update
      set showcased_at = excluded.showcased_at, hidden_at = null, picked_by = 'admin';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err like 'ai_showcase: %' then return substr(v_err, 14); end if;
    raise;
  end;
  return 'ok';
end $$;
revoke execute on function public.set_ai_showcase(bigint, boolean) from public, anon, authenticated;
grant execute on function public.set_ai_showcase(bigint, boolean) to service_role;

-- Otomatik kural: son 3 günde biten, raporu hazır, vitrinde olmamış maçlardan en çok takip edilen(ler);
-- eşitlikte lig önceliği ve en yeni maç. Boş hak kadar (en fazla p_max) seçer; seçilen sayıyı döndürür.
create or replace function public.pick_ai_showcase(p_max int default 1)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_free int;
  v_picked int := 0;
  r record;
begin
  perform pg_advisory_xact_lock(hashtext('skor.ai_showcase'));
  select 3 - count(*) into v_free from public.ai_showcase s where s.showcased_at > now() - interval '7 days';
  v_free := least(greatest(v_free, 0), greatest(coalesce(p_max, 1), 0));
  if v_free = 0 then return 0; end if;
  for r in
    select m.fixture_id, coalesce(m.sport_type, 'football') as sport_type
      from public.matches m
      join public.match_analyses a on a.fixture_id = m.fixture_id
     where m.status_short in ('FT', 'AET', 'PEN')
       and m.kickoff_at > now() - interval '3 days'
       and not exists (select 1 from public.ai_showcase s where s.fixture_id = m.fixture_id)
     order by (select count(*) from public.match_follows f where f.fixture_id = m.fixture_id) desc,
              m.league_priority asc, m.kickoff_at desc
     limit v_free
  loop
    insert into public.ai_showcase (fixture_id, sport_type, picked_by) values (r.fixture_id, r.sport_type, 'auto');
    v_picked := v_picked + 1;
  end loop;
  return v_picked;
end $$;
revoke execute on function public.pick_ai_showcase(int) from public, anon, authenticated;
grant execute on function public.pick_ai_showcase(int) to service_role;

-- Haftada 3 deneme (Çar, Cmt, Paz 22:30 UTC = 01:30 TSİ; akşam maçlarının raporu hazır), her seferinde en
-- fazla 1 maç. Yalnız app_config.ai_showcase_auto = true iken seçer.
select cron.unschedule('skor-ai-showcase-auto')
 where exists (select 1 from cron.job where jobname = 'skor-ai-showcase-auto');
select cron.schedule('skor-ai-showcase-auto', '30 22 * * 0,3,6',
  $$ select public.pick_ai_showcase(1)
      where coalesce((select c.value = 'true'::jsonb from public.app_config c where c.key = 'ai_showcase_auto'), false) $$);

-- ─────────────────────────────────────────────── 5) Pro bekleme listesi + Kurucu Destekçi ön kaydı
create table if not exists public.pro_waitlist (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- İlk katıldığı ekran (atıf için; tekrar katılmada değişmez)
  source text not null check (source in ('showcase', 'paywall', 'ai_tab', 'settings')),
  sport text check (sport in ('football', 'nba')),
  showcase_fixture_id bigint,
  -- Kurucu Destekçi ön kaydı (ödeme yok; yalnız talep ölçümü). Kaynaktan ayrı tutulur
  founder boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.pro_waitlist enable row level security;
drop policy if exists "pro_waitlist: kendi kaydını okur" on public.pro_waitlist;
create policy "pro_waitlist: kendi kaydını okur"
  on public.pro_waitlist for select to authenticated using (user_id = (select auth.uid()));
-- Yazma yalnız RPC ile (security definer)
revoke insert, update, delete, truncate on table public.pro_waitlist from public, anon, authenticated;

create or replace function public.join_pro_waitlist(
  p_source text, p_sport text default null, p_fixture_id bigint default null, p_founder boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_fixture bigint;
  v_founder boolean;
begin
  if v_uid is null then raise exception 'unauthenticated'; end if;
  if p_source is null or p_source not in ('showcase', 'paywall', 'ai_tab', 'settings') then
    raise exception 'invalid_source';
  end if;
  if p_sport is not null and p_sport not in ('football', 'nba') then raise exception 'invalid_sport'; end if;
  -- Atıf yalnız gerçek bir vitrin maçına yazılır (serbest sayı saklanmaz)
  select s.fixture_id into v_fixture from public.ai_showcase s where s.fixture_id = p_fixture_id;
  insert into public.pro_waitlist as w (user_id, source, sport, showcase_fixture_id, founder)
  values (v_uid, p_source, p_sport, v_fixture, coalesce(p_founder, false))
  on conflict (user_id) do update
    -- İlk kaynak korunur, çift satır yok. p_founder null (vitrin / AI sekmesi "haber ver") mevcut Kurucu Destekçi
    -- işaretini SİLMEZ (Döngü 12 bulgu 4); yalnız açık true / false değiştirir
    set founder = coalesce(p_founder, w.founder), updated_at = now()
  returning w.founder into v_founder;
  return jsonb_build_object('joined', true, 'founder', v_founder);  -- saklanan değer
end $$;

create or replace function public.leave_pro_waitlist()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'unauthenticated'; end if;
  delete from public.pro_waitlist where user_id = auth.uid();
  return found;
end $$;

create or replace function public.get_waitlist_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'joined', exists (select 1 from public.pro_waitlist w where w.user_id = auth.uid()),
    'founder', coalesce((select w.founder from public.pro_waitlist w where w.user_id = auth.uid()), false));
$$;

revoke execute on function public.join_pro_waitlist(text, text, bigint, boolean) from public, anon;
revoke execute on function public.leave_pro_waitlist() from public, anon;
revoke execute on function public.get_waitlist_status() from public, anon;
grant execute on function public.join_pro_waitlist(text, text, bigint, boolean) to authenticated;
grant execute on function public.leave_pro_waitlist() to authenticated;
grant execute on function public.get_waitlist_status() to authenticated;

-- Geri dönüş (gerekirse, SQL Editor):
--   select cron.unschedule('skor-ai-showcase-auto');
--   drop policy if exists "match_analyses: vitrin raporu herkese açık" on public.match_analyses;
--   drop function if exists public.join_pro_waitlist(text, text, bigint, boolean), public.leave_pro_waitlist(),
--     public.get_waitlist_status(), public.set_ai_showcase(bigint, boolean), public.pick_ai_showcase(int),
--     public.is_ai_showcase(bigint);
--   drop table if exists public.pro_waitlist; drop table if exists public.ai_showcase;
--   drop function if exists public.ai_showcase_guard(), public.ai_showcase_no_truncate();
--   delete from public.app_config where key = 'ai_showcase_auto';
