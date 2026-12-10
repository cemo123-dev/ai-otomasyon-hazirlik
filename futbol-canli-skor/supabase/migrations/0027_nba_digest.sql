-- Skor+ : F1 Sabah NBA özeti ("Gece ne oldu?"). Spec: docs/inovasyon-onerileri.md §0.9. GELISTIRMELER 3.48.
-- Takip edilen NBA takımı gece oynadıysa günde en fazla 1 push (09:05 / 09:35 TSİ) + maç başına 1 kısa özet
-- (Gemini; yalnız uygulama içi, push metni deterministik). API-Sports kotası: 0 (yalnız matches/box_score okunur;
-- API-NBA 100/gün korunur). Gemini: kayan 24 saatte en çok nba_recap_daily_cap (varsayılan 20) özet.
-- Supabase SQL Editor'de çalıştırın. Tekrar çalıştırılabilir (idempotent). Tüm dosya TEK İŞLEMDE (begin … commit):
-- set_notification_prefs drop + create arasında PGRST202 penceresi olmaz (Döngü 14 R-b).
-- Dayanır: 0001 (matches), 0002 (call_edge_function), 0003 (sport_type), 0007 (notification_prefs), 0010 (team_follows,
-- set_notification_prefs), 0011 (app_config), 0014 (box_score), 0020 + 0023 (ai_reports, report_ai_output).
-- 0026'ya SQL olarak bağımlı değil (box_score'u nba-sync-tick doldurur; tick kapalıyken bildirim çoğunlukla yalnız skor).
--
-- SIRA: ÖNCE `npm run deploy:functions` (send-nba-digest), SONRA bu dosya, SONRA OTA. Ters sırada zararsız:
--   cron fonksiyonu bulamazsa 404 döner (bildirim yok); fonksiyon 0027'den önce çağrılırsa `no_schema` döner.
-- Özellik KAPALI başlar. Açmak (elle uçtan uca testten sonra):
--   update public.app_config set value = 'true'::jsonb where key = 'nba_digest_enabled';
-- Cron adları 'skor-' önekli ama 'skor-sync-%' DEĞİL (ödeme runbook'u B9 ve 0018 testi o öneki yalnız futbol
-- senkronu sayar; 0026:146).

begin;

-- ─────────────────────────────────────────────── 1) tercih (satırı olmayan = açık; _shared/pushUsers.ts kuralı)
alter table public.notification_prefs add column if not exists nba_digest boolean not null default true;

-- ─────────────────────────────────────────────── 2) ayarlar
insert into public.app_config (key, value) values
  ('nba_digest_enabled', 'false'::jsonb),   -- acil kapatma: false → fonksiyon hiçbir şey yapmaz
  ('nba_recap_daily_cap', '20'::jsonb),     -- kayan 24 saatte en çok Gemini özeti; 0 = yalnız şablon
  ('nba_featured_players', '[]'::jsonb)     -- ["Alperen Sengun"] (API yazımıyla) ⚠ güncel kadro
on conflict (key) do nothing;

-- ─────────────────────────────────────────────── 3) maç başına özet (herkese aynı; istemci okur)
create table if not exists public.nba_game_recaps (
  fixture_id bigint primary key references public.matches (fixture_id) on delete cascade,
  recap text not null check (char_length(recap) between 1 and 280),
  source text not null check (source in ('gemini', 'template')),
  model text,
  input_tokens int,
  output_tokens int,
  created_at timestamptz not null default now()
);
create index if not exists nba_game_recaps_time_idx on public.nba_game_recaps (created_at);
alter table public.nba_game_recaps enable row level security;
drop policy if exists "nba_game_recaps: herkes okur" on public.nba_game_recaps;
create policy "nba_game_recaps: herkes okur"
  on public.nba_game_recaps for select to authenticated using (true);
revoke insert, update, delete, truncate on public.nba_game_recaps from anon, authenticated;

-- ─────────────────────────────────────────────── 4) gönderim kaydı (yalnız service role)
create table if not exists public.nba_digest_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  digest_date date not null,                     -- TSİ (Europe/Istanbul) günü
  fixture_ids bigint[] not null default '{}',
  pass smallint not null check (pass in (1, 2)),
  sent_at timestamptz not null default now(),    -- sahiplenme anı (tercih + token filtresinden sonra, gönderimden hemen önce)
  opened_at timestamptz,                         -- bildirime dokunuldu (KPI)
  primary key (user_id, digest_date)
);
create index if not exists nba_digest_log_date_idx on public.nba_digest_log (digest_date);
alter table public.nba_digest_log enable row level security;  -- politika yok
revoke all on public.nba_digest_log from anon, authenticated;

-- ─────────────────────────────────────────────── 5) RPC'ler
-- Atomik sahiplenme: yalnız yeni eklenen kullanıcılar döner (aynı gün ikinci bildirim yok). Edge Function bunu
-- tercih (nba_digest=false) ve token filtresinden SONRA çağırır (Döngü 14 R-c): kapalı kullanıcı loga yazılmaz.
create or replace function public.claim_nba_digest(p_date date, p_pass smallint, p_items jsonb)
returns setof uuid language sql security definer set search_path = '' as $$
  insert into public.nba_digest_log (user_id, digest_date, fixture_ids, pass)
  select distinct on ((i ->> 'u')::uuid) (i ->> 'u')::uuid, p_date,
         coalesce((select array_agg(x.v::bigint) from jsonb_array_elements_text(i -> 'f') as x(v)), '{}'),
         p_pass
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as i
   where i ->> 'u' is not null
  on conflict (user_id, digest_date) do nothing
  returning user_id;
$$;
revoke execute on function public.claim_nba_digest(date, smallint, jsonb) from public, anon, authenticated;
grant execute on function public.claim_nba_digest(date, smallint, jsonb) to service_role;

-- İstemci: bildirime dokunuldu (yalnız kendi satırı, bir kez)
create or replace function public.mark_nba_digest_opened(p_date date)
returns void language sql security definer set search_path = '' as $$
  update public.nba_digest_log set opened_at = now()
   where user_id = (select auth.uid()) and digest_date = p_date and opened_at is null;
$$;
revoke execute on function public.mark_nba_digest_opened(date) from public, anon;
grant execute on function public.mark_nba_digest_opened(date) to authenticated;

-- Tercih RPC'si: 6. parametre varsayılanı NULL (Döngü 14 R-a). OTA almamış istemci 5 adla çağırır:
--   * insert (ilk kayıt): coalesce(p_nba_digest, true) → açık;
--   * update: p_nba_digest null ise ESKİ değer korunur (eski istemci kullanıcının false seçimini ezmez).
-- Eski 5 parametreli sürüm düşürülür: ikisi birden kalırsa 5 adlı çağrı belirsiz olur (PGRST203). Tek fonksiyon
-- kalınca PostgREST 5 adlı çağrıyı varsayılanlı 6 parametreli sürümle eşleştirir (R-b; prod'da eski APK ile doğrula).
drop function if exists public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean);
create or replace function public.set_notification_prefs(
  p_halftime boolean, p_pressure boolean, p_nba_run boolean, p_red_card boolean, p_kickoff boolean,
  p_nba_digest boolean default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'unauthenticated';
  end if;
  insert into public.notification_prefs
    (user_id, halftime, pressure, nba_run, red_card, kickoff, nba_digest, updated_at)
  values (auth.uid(), p_halftime, p_pressure, p_nba_run, p_red_card, p_kickoff, coalesce(p_nba_digest, true), now())
  on conflict (user_id) do update
    set halftime = excluded.halftime, pressure = excluded.pressure, nba_run = excluded.nba_run,
        red_card = excluded.red_card, kickoff = excluded.kickoff,
        nba_digest = coalesce(p_nba_digest, public.notification_prefs.nba_digest),
        updated_at = now();
end $$;
revoke execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;

-- ─────────────────────────────────────────────── 6) F7 "Hata bildir": yeni yüzey 'nba_digest'
-- Genel sınır (ai_reports_daily_cap, 0023; varsayılan 2000) AYNEN geçerli ve paylaşılır; yeni sınır yok.
alter table public.ai_reports drop constraint if exists ai_reports_surface_check;
alter table public.ai_reports add constraint ai_reports_surface_check
  check (surface in ('analysis', 'nba_analysis', 'preview', 'halftime', 'assistant', 'red_card', 'nba_digest'));

-- report_ai_output: 0023 §2 gövdesi BİREBİR; tek fark yüzey listesinde 'nba_digest'.
create or replace function public.report_ai_output(
  p_fixture_id bigint,
  p_surface text,
  p_item_ref text,
  p_reason text,
  p_note text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ref text := nullif(btrim(coalesce(p_item_ref, '')), '');
  v_cap int;
begin
  if v_uid is null then
    return 'unauthenticated';
  end if;
  if p_fixture_id is null
     or p_surface is null or p_surface not in ('analysis', 'nba_analysis', 'preview', 'halftime', 'assistant', 'red_card', 'nba_digest')
     or p_reason is null or p_reason not in ('wrong_info', 'inappropriate', 'sport_mixup', 'other')
     or char_length(coalesce(v_ref, '')) > 64 then
    return 'invalid';
  end if;
  v_note := left(v_note, 200);

  -- Aynı kullanıcının eşzamanlı çağrıları sırayla sayılır (sınır yarışla aşılmasın)
  perform pg_advisory_xact_lock(hashtextextended('ai_reports:' || v_uid::text, 0));

  if exists (
    select 1 from public.ai_reports r
     where r.user_id = v_uid and r.fixture_id = p_fixture_id and r.surface = p_surface
       and r.item_ref is not distinct from v_ref and r.created_at > now() - interval '24 hours'
  ) then
    return 'ok';
  end if;

  if (select count(*) from public.ai_reports r
       where r.user_id = v_uid and r.created_at > now() - interval '24 hours') >= 20 then
    return 'rate_limited';
  end if;

  -- Genel sınır: tüm eklemeler tek kilitte sayılır (bildirim hacmi düşük; kilit kısa sürer). Sayım
  -- ai_reports_time_idx (0020) ile yapılır.
  perform pg_advisory_xact_lock(hashtextextended('ai_reports:global', 0));
  select case when jsonb_typeof(c.value) = 'number' then (c.value)::text::numeric::int end
    into v_cap from public.app_config c where c.key = 'ai_reports_daily_cap';
  v_cap := coalesce(v_cap, 2000);
  if (select count(*) from public.ai_reports r where r.created_at > now() - interval '24 hours') >= v_cap then
    return 'rate_limited';
  end if;

  insert into public.ai_reports (user_id, fixture_id, surface, item_ref, reason, note)
  values (v_uid, p_fixture_id, p_surface, v_ref, p_reason, v_note);
  return 'ok';
end;
$$;
revoke execute on function public.report_ai_output(bigint, text, text, text, text) from public, anon;
grant execute on function public.report_ai_output(bigint, text, text, text, text) to authenticated;

-- ─────────────────────────────────────────────── 7) cron (UTC): 06:05 ve 06:35 = 09:05 / 09:35 TSİ
-- :05/:35 → nba-sync-tick'in :02/:32 çalıştırmasından sonra (biten maçın box'ı yazılmış olur).
select cron.unschedule(jobname) from cron.job
 where jobname in ('skor-nba-digest', 'skor-nba-digest-cleanup');
select cron.schedule('skor-nba-digest', '5,35 6 * * *',
  $$ select public.call_edge_function('send-nba-digest', '{}'::jsonb) $$);
-- 04:57: 04:50/04:52/04:55 temizlikleriyle çakışmaz. 60 gün: D30 KPI'ı için.
select cron.schedule('skor-nba-digest-cleanup', '57 4 * * *',
  $$ delete from public.nba_digest_log
      where digest_date < (now() at time zone 'Europe/Istanbul')::date - 60 $$);

commit;

-- ─────────────────────────────────────────────── GERİ DÖNÜŞ (elle, SQL Editor)
-- Yumuşak (önerilen, anında): update public.app_config set value = 'false'::jsonb where key = 'nba_digest_enabled';
-- Tam (ÖNCE OTA'yı geri al ya da istemcinin PGRST202/42703 yedeğine güven: yeni istemci p_nba_digest yollar):
-- begin;
-- select cron.unschedule(jobname) from cron.job where jobname in ('skor-nba-digest', 'skor-nba-digest-cleanup');
-- delete from public.ai_reports where surface = 'nba_digest';
-- alter table public.ai_reports drop constraint if exists ai_reports_surface_check;
-- alter table public.ai_reports add constraint ai_reports_surface_check check (surface in ('analysis', 'nba_analysis', 'preview', 'halftime', 'assistant', 'red_card'));
-- drop function if exists public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean);
-- create or replace function public.set_notification_prefs(p_halftime boolean, p_pressure boolean, p_nba_run boolean, p_red_card boolean, p_kickoff boolean)
--   returns void language plpgsql security definer set search_path = '' as $$
--   begin
--     if auth.uid() is null then raise exception 'unauthenticated'; end if;
--     insert into public.notification_prefs (user_id, halftime, pressure, nba_run, red_card, kickoff, updated_at)
--     values (auth.uid(), p_halftime, p_pressure, p_nba_run, p_red_card, p_kickoff, now())
--     on conflict (user_id) do update set halftime = excluded.halftime, pressure = excluded.pressure,
--       nba_run = excluded.nba_run, red_card = excluded.red_card, kickoff = excluded.kickoff, updated_at = now();
--   end $$;
-- revoke execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean) from public, anon;
-- grant execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean) to authenticated;
-- drop function if exists public.claim_nba_digest(date, smallint, jsonb);
-- drop function if exists public.mark_nba_digest_opened(date);
-- drop table if exists public.nba_digest_log;
-- drop table if exists public.nba_game_recaps;
-- alter table public.notification_prefs drop column if exists nba_digest;
-- delete from public.app_config where key in ('nba_digest_enabled', 'nba_recap_daily_cap', 'nba_featured_players');
-- commit;
-- Ardından 0023 §2 report_ai_output tanımını yeniden çalıştırın (yüzey listesinden 'nba_digest' çıkar; ayrı çalıştırma,
-- 'nba_digest' satırı kalmadığından güvenli). Edge: send-nba-digest kalabilir (cron yoksa çağrılmaz; çağrılırsa
-- nba_digest_enabled anahtarı olmadığından `no_schema` döner).
