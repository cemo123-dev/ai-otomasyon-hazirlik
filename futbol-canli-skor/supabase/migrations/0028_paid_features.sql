-- Skor+ : Ücretli futbol modu — tek anahtar + [K-API] özellik bayrakları (Döngü 22, GELISTIRMELER 3.51).
-- Runbook: docs/ucretli-gecis.md. Prod'a ÖDEMEDEN ÖNCE uygulanabilir (A adımları); api_paid false iken davranış değişmez,
-- API isteği atmaz.
--
-- Tek anahtar: app_config.api_paid. Değiştiğinde
--   - cron takvimi değişir (0018/0019 tetikleyicisi; bu dosya dokunmaz),
--   - Edge modu değişir (sync-matches / generate-preview ≤ 60 sn içinde football_paid_config() okur; secret
--     API_FOOTBALL_PAID artık gerekmez; Edge ayrıca /status ile planı doğrulamadan ücretli moda girmez),
--   - uygulama ön plana dönüşte yeni planı okur (football_paid_config; plan 'degraded' ise ücretsiz arayüz).
-- [K-API] özellikleri (pazarlama §3.3) ücretli modda varsayılan AÇIK; her biri football_features içinde false yapılarak
-- tek tek kapatılır (deploy gerekmez):
--   standings     puan durumu (F10)            smart_alarm   akıllı alarm (baskı)
--   red_card      kırmızı kart alarmı + analiz  halftime_auto devre arası raporu otomatik kuyruğu
--   live_detail   canlı maç detayı (olay/istatistik her dakika)
-- Örnek: update public.app_config set value = value || '{"standings": false}'::jsonb, updated_at = now()
--          where key = 'football_features';
-- Dayanır: 0011 (app_config), 0018 (api_paid), 0022 (football_plan_state). Tekrar çalıştırılabilir. Tek işlem.

begin;

insert into public.app_config (key, value) values
  ('football_features', '{"standings": true, "smart_alarm": true, "red_card": true, "halftime_auto": true, "live_detail": true}'::jsonb)
on conflict (key) do nothing;

-- İstemci ve Edge'in okuduğu tek özet (sır içermez). active = api_paid VE son /status kararı 'degraded' değil.
-- plan_state null: 0022 kaydı yok (henüz doğrulanmadı) → active api_paid'i izler (Edge ayrıca /status ister).
create or replace function public.football_paid_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (
    select
      coalesce((select case when jsonb_typeof(x.value) = 'boolean' then (x.value)::boolean end
                  from public.app_config x where x.key = 'api_paid'), false) as paid,
      (select x.value ->> 'state' from public.app_config x where x.key = 'football_plan_state') as plan_state,
      coalesce((select case when jsonb_typeof(x.value) = 'object' then x.value end
                  from public.app_config x where x.key = 'football_features'), '{}'::jsonb) as features
  )
  select jsonb_build_object(
    'paid', c.paid,
    'plan_state', c.plan_state,
    'active', c.paid and coalesce(c.plan_state, '') <> 'degraded',
    'features', c.features
  ) from c;
$$;
revoke execute on function public.football_paid_config() from public, anon;
grant execute on function public.football_paid_config() to authenticated, service_role;

commit;

-- GERİ DÖNÜŞ (tek işlem; istemci ve Edge 0018 api_paid_for'a döner, özellikler açık sayılır):
--   begin;
--   drop function if exists public.football_paid_config();
--   delete from public.app_config where key = 'football_features';
--   commit;
