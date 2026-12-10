-- Skor+ : F12b — NBA akıllı zamanlayıcı (DB kapılı, bütçeye göre hızlanan canlı senkron: "tick"). GELISTIRMELER 3.45.
-- Spec: docs/inovasyon-onerileri.md §4.4 + Sürüm 4 kapsam notu (§0.4): YALNIZ NBA. Futbol Pro API ile dakikalık
-- `skor-sync-live` işinde (0018/0019) kalır; bu dosya futbol işlerine (skor-sync-*) DOKUNMAZ ve futbol satırı eklemez.
-- API-NBA ücretsiz 100 istek/gün (futboldan ayrı). Tick her 5 dk uyanır; maç penceresi yoksa 0 API isteği.
-- Supabase SQL Editor'de çalıştırın. Tekrar çalıştırılabilir (idempotent). Dayanır: 0001 (matches), 0002
-- (call_edge_function), 0003 (sport_type), 0006 (match_follows), 0014 (box_score).
--
-- SIRA ÖNEMLİ: ÖNCE `npm run deploy:functions` (mode=tick bilen sync-nba), SONRA bu dosya.
-- Ters sırada eski sync-nba {"mode":"tick"}'i 'live' sayar ve 24 saat boyunca 5 dk'da bir API çağırır
-- (~288 çağrı/gün; NBA kotası birkaç saatte biter). Yeni sürüm 0026'dan önce deploy edilirse zararsızdır:
-- cron hâlâ mode=live gönderir (0004 ritmi); mode=tick gelirse `no_state` döner ve API çağırmaz.
-- DOĞRULAMA (Döngü 13 bulgu 1; docs/ucretli-gecis.md D2): deploy'dan sonra, bu dosyadan ÖNCE elle bir tick:
--   select public.call_edge_function('sync-nba','{"mode":"tick"}'::jsonb);
-- Edge Functions → sync-nba → Logs'ta `[sync-nba] tick ok {"tick":"no_state"}` görülmeli. `tick` anahtarı yoksa eski
-- sürüm çalışıyordur: bu dosyayı ÇALIŞTIRMAYIN, önce deploy'u tekrarlayın.
-- Bu dosyadan sonra 0003/0004'ü yeniden çalıştırmayın: `nba-sync-live` geri gelir, iki NBA canlı işi olur (bulgu 6).
--
-- Ücretli NBA (API_NBA_PAID=1, bugün KAPALI): tick maç penceresinde her çağrıda yoklar; pencere yoksa yoklamaz
-- (Döngü 19, Döngü 13 bulgu 8: no_window önce gelir; yalnız yorum değişti). Kota bekçisi yine korur. Dakikalık ritim
-- YALNIZ API-NBA ücretli plana geçtiği gün (ücretsizde ÇALIŞTIRMAYIN):
--   select cron.alter_job((select jobid from cron.job where jobname = 'nba-sync-tick'), schedule := '* * * * *');
-- API-Football Pro geçişi (docs/ucretli-gecis.md) bu işe dokunmaz.
-- Geri dönüş: dosya sonundaki GERİ DÖNÜŞ bloğu (0004 NBA ritmine döner; Edge değişikliği gerekmez).

-- ─────────────────────────────────────────────── 1) zamanlayıcı durumu
create table if not exists public.sync_state (
  sport text primary key check (sport in ('football', 'nba')),
  last_poll_at timestamptz,          -- son API yoklaması (claim anı)
  last_enrich_at timestamptz,        -- NBA: son "yalnız zenginleştirme" çalıştırması
  last_reason text,                  -- son karar: no_window | wait | interval | milestone | ...
  last_gap_min numeric,              -- son hesaplanan aralık (dk)
  next_due_at timestamptz,           -- tahmini sonraki yoklama (F12c "Sonraki güncelleme" için)
  remaining int,                     -- son bilinen kalan kota (x-ratelimit-requests-remaining)
  remaining_at timestamptz,          -- remaining'in öğrenildiği an
  updated_at timestamptz not null default now()
);
alter table public.sync_state enable row level security; -- politika yok: yalnız service role
revoke all on public.sync_state from anon, authenticated;
-- Sürüm 4: yalnız NBA satırı (futbol tick'i yazılmadı; satır yoksa futbol hiçbir şey yapmaz)
insert into public.sync_state (sport) values ('nba') on conflict (sport) do nothing;

-- Yoklama günlüğü (KPI 13 tazelik ölçümü ve log kontrolü). 14 gün tutulur.
create table if not exists public.sync_poll_log (
  id bigserial primary key,
  sport text not null check (sport in ('football', 'nba')),
  polled_at timestamptz not null default now(),
  reason text not null,              -- interval | milestone | detail | paid | enrich | manual
  gap_min numeric,
  remaining_before int,
  remaining_after int,
  live_count int,                    -- yoklamada canlı dönen maç sayısı
  requests int                       -- remaining_before - remaining_after (biliniyorsa)
);
create index if not exists sync_poll_log_sport_time_idx on public.sync_poll_log (sport, polled_at desc);
alter table public.sync_poll_log enable row level security; -- politika yok
revoke all on public.sync_poll_log from anon, authenticated;

-- ─────────────────────────────────────────────── 2) service-role RPC'leri
-- Aday maçlar: [şimdi − 8 sa, p_until] arasında başlayanlar + takip ve detay ihtiyacı (tek sorgu)
create or replace function public.sync_candidates(p_sport text, p_until timestamptz)
returns table (fixture_id bigint, kickoff_at timestamptz, status_short text, followed boolean, needs_detail boolean)
language sql stable security definer set search_path = '' as $$
  select m.fixture_id,
         m.kickoff_at,
         m.status_short,
         exists (select 1 from public.match_follows f where f.fixture_id = m.fixture_id),
         case
           when p_sport = 'football' then m.status_short in ('FT', 'AET', 'PEN') and m.summary_teaser is null
           else m.status_short = 'FT' and (m.stats is null or m.box_score is null)
         end
    from public.matches m
   where m.sport_type = p_sport
     and m.kickoff_at between now() - interval '8 hours' and p_until;
$$;

-- Atomik sahiplenme: son yoklamadan bu yana p_min_gap_sec geçtiyse last_poll_at'i yazar ve true döner.
-- Çakışan iki tick'ten yalnız biri API'yi çağırır.
create or replace function public.claim_sync_poll(p_sport text, p_min_gap_sec int, p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.sync_state
     set last_poll_at = now(), last_reason = p_reason, updated_at = now()
   where sport = p_sport
     and (last_poll_at is null or last_poll_at <= now() - make_interval(secs => p_min_gap_sec));
  return found;
end $$;

create or replace function public.claim_sync_enrich(p_sport text, p_min_gap_sec int)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.sync_state
     set last_enrich_at = now(), updated_at = now()
   where sport = p_sport
     and (last_enrich_at is null or last_enrich_at <= now() - make_interval(secs => p_min_gap_sec));
  return found;
end $$;

-- Karar ve kota kaydı (yoklama olsun olmasın her tick'te çağrılır; remaining null ise eskisi korunur)
create or replace function public.record_sync_state(
  p_sport text, p_reason text, p_gap_min numeric, p_next_due_at timestamptz, p_remaining int
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.sync_state
     set last_reason = p_reason,
         last_gap_min = p_gap_min,
         next_due_at = p_next_due_at,
         remaining = coalesce(p_remaining, remaining),
         remaining_at = case when p_remaining is null then remaining_at else now() end,
         updated_at = now()
   where sport = p_sport;
end $$;

create or replace function public.log_sync_poll(
  p_sport text, p_reason text, p_gap_min numeric, p_before int, p_after int, p_live int
)
returns void language sql security definer set search_path = '' as $$
  insert into public.sync_poll_log (sport, reason, gap_min, remaining_before, remaining_after, live_count, requests)
  values (p_sport, p_reason, p_gap_min, p_before, p_after, p_live,
          case when p_before is not null and p_after is not null then greatest(p_before - p_after, 0) end);
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.sync_candidates(text, timestamptz)',
    'public.claim_sync_poll(text, int, text)',
    'public.claim_sync_enrich(text, int)',
    'public.record_sync_state(text, text, numeric, timestamptz, int)',
    'public.log_sync_poll(text, text, numeric, int, int, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ─────────────────────────────────────────────── 3) cron: NBA sabit 30 dk (0004) → 5 dk tick
-- Yalnız NBA canlı işi değişir. nba-sync-schedule (0004, 0 20), skor-sync-live / skor-sync-schedule (0018/0019),
-- skor-sync-cleanup (0015) aynen kalır.
select cron.unschedule(jobname) from cron.job
 where jobname in ('nba-sync-live', 'nba-sync-tick', 'skor-poll-log-cleanup');

-- :02, :07, … (futbolun :00/:30 ve dakikalık işinden kaydırmalı)
select cron.schedule('nba-sync-tick', '2-59/5 * * * *',
  $$ select public.call_edge_function('sync-nba', '{"mode":"tick"}'::jsonb) $$);
-- 04:52 UTC: 04:50 skor-ai-reports-cleanup ile aynı dakikaya düşmesin. Ad bilerek 'skor-sync-%' DEĞİL: ödeme runbook'u
-- (docs/ucretli-gecis.md B9) ve 0018 testi o önekle yalnız futbol senkron işlerini listeler.
select cron.schedule('skor-poll-log-cleanup', '52 4 * * *',
  $$ delete from public.sync_poll_log where polled_at < now() - interval '14 days' $$);

-- ─────────────────────────────────────────────── GERİ DÖNÜŞ (elle; 0004 NBA ritmine döner)
-- select cron.unschedule(jobname) from cron.job where jobname = 'nba-sync-tick';
-- select cron.schedule('nba-sync-live', '*/30 23,0-6 * * *',
--   $$ select public.call_edge_function('sync-nba', '{"mode":"live"}'::jsonb) $$);
-- Tablolar, fonksiyonlar ve skor-poll-log-cleanup zararsızdır; kalabilir. sync-nba mode=live'ı aynen destekler.
