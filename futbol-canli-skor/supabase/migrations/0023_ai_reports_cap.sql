-- Skor+ : F7 "Hata bildir" kötüye kullanım sınırı (docs/test-raporu.md Döngü 10 bulgu 8, GELISTIRMELER 3.40).
-- 0020'deki sınır kullanıcı başınadır (24 saatte 20). Anonim hesap açmak ücretsiz olduğundan betikle çok hesap açılıp
-- tablo doldurulabilir. Bu dosya `report_ai_output`'u yeniden tanımlar ve TÜM kullanıcılar için kayan 24 saatte genel
-- üst sınır ekler (varsayılan 2000 satır). Sınır aşılınca yeni bildirim 'rate_limited' döner (istemci 0020'den beri bu
-- dönüşü "Bugün için bildirim sınırına ulaştın…" olarak gösterir — ReportAi.tsx; istemci değişikliği yok).
-- Supabase SQL Editor'de çalıştırın. Tekrar çalıştırılabilir (idempotent). 0011 (app_config) ve 0020 gerekir;
-- 0021–0022'ye bağımlı değil. Edge Function değişikliği yok. API-Sports kotası: 0.
-- Sınırı değiştirmek (SQL Editor):
--   update public.app_config set value = '5000'::jsonb where key = 'ai_reports_daily_cap';
-- Sınıra yaklaşıldığını görmek:
--   select * from public.admin_ai_report_cap;

-- ─────────────────────────────────────────────── 1) ayar (genel 24 saatlik üst sınır)
insert into public.app_config (key, value) values ('ai_reports_daily_cap', '2000'::jsonb) on conflict (key) do nothing;

-- ─────────────────────────────────────────────── 2) bildirim RPC'si (0020 + genel sınır)
-- Dönüş: 'ok' | 'rate_limited' | 'invalid' | 'unauthenticated'. Fırlatmaz.
--   * Kullanıcı başına kayan 24 saatte en fazla 20 bildirim (0020).
--   * YENİ: tüm kullanıcılar için kayan 24 saatte en fazla `ai_reports_daily_cap` (varsayılan 2000) bildirim.
--     Ayar bozuksa / yoksa 2000 kullanılır; 0 ya da negatif değer yeni bildirimi tamamen durdurur (acil durum).
--   * Aynı öğe 24 saat içinde ikinci kez gelirse yeni satır açılmaz, 'ok' döner (0020); sınırlardan da düşmez.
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
     or p_surface is null or p_surface not in ('analysis', 'nba_analysis', 'preview', 'halftime', 'assistant', 'red_card')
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

-- ─────────────────────────────────────────────── 3) SQL Editor: genel sınır doluluğu
create or replace view public.admin_ai_report_cap with (security_invoker = true) as
  select (select count(*) from public.ai_reports r where r.created_at > now() - interval '24 hours')::int as last_24h,
         coalesce((select case when jsonb_typeof(c.value) = 'number' then (c.value)::text::numeric::int end
                     from public.app_config c where c.key = 'ai_reports_daily_cap'), 2000) as cap,
         (select count(distinct r.user_id) from public.ai_reports r where r.created_at > now() - interval '24 hours')::int as users_24h;
revoke all on table public.admin_ai_report_cap from public, anon, authenticated;

-- Geri dönüş (gerekirse, SQL Editor): 0020'deki report_ai_output tanımını yeniden çalıştırın, sonra
--   drop view if exists public.admin_ai_report_cap; delete from public.app_config where key = 'ai_reports_daily_cap';
