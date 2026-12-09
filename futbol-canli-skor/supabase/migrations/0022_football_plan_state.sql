-- Skor+ : Ücretli plan sona erme emniyeti — /status plan durumu kaydı (GELISTIRMELER 3.39).
-- Supabase SQL Editor'de çalıştırın. Tekrar çalıştırılabilir (idempotent). 0011 (app_config) ve 0019 gerekir;
-- 0020/0021'e bağımlı değil. API-Sports kotası: 0 (bu dosya hiçbir çağrı kuyruğa almaz).
--
-- Neden: dashboard.api-football.com aboneliği otomatik YENİLENMEZ (docs/rakip-arastirmasi.md §13). Edge
-- (sync-matches) API_FOOTBALL_PAID açıkken /status okur; plan ücretli değilse ücretsiz moda kendisi düşer.
-- Bu dosya yalnız o durumu SQL'den görünür kılar:
--   app_config.football_plan_state → {state, reasons, plan, end, active, limit_day, current, days_left, checked_at}
--                                     state: 'paid' | 'degraded' (ücretsiz moda düşüldü)
--   app_config.football_plan_end   → subscription.end (metin, ör. "2027-01-09T09:15:00+00:00")
-- Satırlar ilk kontrolde (secret açıkken) oluşur; ücretsiz planda (secret kapalı) hiç yazılmaz.
--
-- api_paid OTOMATİK DEĞİŞTİRİLMEZ (bilinçli): Edge ücretsiz moda düştüğünde dakikalık cron çağrıları API'ye
-- gitmeden döner (kota harcanmaz). api_paid'i false yapmak istemci arayüzünü değiştirir ve tetikleyicide
-- (0019) takvimi değiştirir; tek bir hatalı /status yanıtı bunu yapmamalı. Geri dönüş: docs/ucretli-gecis.md bölüm C.
-- Yazma yalnız service_role: istemci app_config'i okuyamaz (0011, politika yok), RPC'yi çağıramaz.
-- app_config_api_paid_schedule tetikleyicisi (0019) yalnız key = 'api_paid' satırına tepki verir; bu satırlar onu tetiklemez.

create or replace function public.record_football_plan(p_state jsonb, p_end text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' or not (p_state ? 'state') then
    raise exception 'record_football_plan: p_state nesne olmalı ve state içermeli';
  end if;
  insert into public.app_config (key, value, updated_at) values ('football_plan_state', p_state, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  -- Bitiş tarihi yalnız değişince yazılır (updated_at = tarihin öğrenildiği/yenilendiği an)
  if p_end is not null and length(p_end) between 1 and 64 then
    insert into public.app_config (key, value, updated_at) values ('football_plan_end', to_jsonb(p_end), now())
      on conflict (key) do update set value = excluded.value, updated_at = now()
      where public.app_config.value is distinct from excluded.value;
  end if;
end $$;
revoke execute on function public.record_football_plan(jsonb, text) from public, anon, authenticated;
grant execute on function public.record_football_plan(jsonb, text) to service_role;

-- ─────────────────────────────────────────────── GERİ DÖNÜŞ
--   drop function if exists public.record_football_plan(jsonb, text);
--   delete from public.app_config where key in ('football_plan_state', 'football_plan_end');
-- Edge RPC'yi bulamazsa yalnız uyarı loglar; ücretsiz moda düşme emniyeti SQL'siz de çalışır.
