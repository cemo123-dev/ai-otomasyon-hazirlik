-- Skor+ : Ücretli futbol modu — tek anahtar + [K-API] özellik bayrakları (Döngü 22, GELISTIRMELER 3.51).
-- Runbook: docs/ucretli-gecis.md. Prod'a ÖDEMEDEN ÖNCE uygulanabilir (A adımları); api_paid false iken davranış değişmez,
-- API isteği atmaz.
--
-- Tek anahtar: app_config.api_paid. Değiştiğinde
--   - cron takvimi değişir (0018/0019 tetikleyicisi; bu dosya dokunmaz),
--   - Edge modu değişir (sync-matches / generate-preview ≤ 60 sn içinde football_paid_config() okur; secret
--     API_FOOTBALL_PAID artık gerekmez; Edge ayrıca /status ile planı doğrulamadan ücretli moda girmez),
--   - uygulama ön plana dönüşte yeni planı okur (football_paid_config): yalnız Edge planı /status ile 'paid'
--     doğrulayıp kaydettikten sonra (api_paid değişikliğinden yeni kayıt) ücretli arayüz; aksi halde ücretsiz.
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

-- İstemci ve Edge'in okuduğu tek özet (sır içermez).
-- Döngü 24 (test-raporu Döngü 18 bulgu 4): active = api_paid VE son /status kaydı 'paid' VE bu kayıt api_paid'in son
-- değişikliğinden SONRA yazıldı. Edge /status'u doğrulamadan ücretli moda girmez; istemci de Edge'in doğrulama kaydını
-- (record_football_plan, 0022) görmeden ücretli metin göstermez. Kayıt yoksa, 'degraded'/'unknown' ise ya da api_paid
-- açıldıktan önceki eski bir kayıtsa active=false. Edge yalnız `paid` (api_paid) okur, kendi /status kapısını işletir.
create or replace function public.football_paid_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (
    select
      coalesce((select case when jsonb_typeof(x.value) = 'boolean' then (x.value)::boolean end
                  from public.app_config x where x.key = 'api_paid'), false) as paid,
      (select x.updated_at from public.app_config x where x.key = 'api_paid') as paid_at,
      (select x.value ->> 'state' from public.app_config x where x.key = 'football_plan_state') as plan_state,
      (select x.updated_at from public.app_config x where x.key = 'football_plan_state') as plan_at,
      coalesce((select case when jsonb_typeof(x.value) = 'object' then x.value end
                  from public.app_config x where x.key = 'football_features'), '{}'::jsonb) as features
  )
  select jsonb_build_object(
    'paid', c.paid,
    'plan_state', c.plan_state,
    'plan_verified', coalesce(c.plan_state = 'paid' and c.plan_at >= c.paid_at, false),
    'active', coalesce(c.paid and c.plan_state = 'paid' and c.plan_at >= c.paid_at, false),
    'features', c.features
  ) from c;
$$;
revoke execute on function public.football_paid_config() from public, anon;
grant execute on function public.football_paid_config() to authenticated, service_role;

-- Döngü 25 (test-raporu Döngü 19 bulgu 2): plan_verified/active app_config.updated_at'e dayanır. `updated_at` verilmeden
-- yapılan bir güncelleme (elle ya da eski runbook satırı) eski 'paid' kaydını yeniden geçerli saymasın: value DEĞİŞİNCE
-- updated_at = now(). Yalnız value değişen satırlarda çalışır; value aynıysa updated_at'e dokunulmaz (verilen değer
-- korunur). Diğer anahtarlar (nba_digest_enabled, fixture_days_ahead …) aynı kuralla doğru zaman damgası alır.
-- 0018/0019 api_paid tetikleyicisi AFTER'dır; bu BEFORE tetikleyicisi onu etkilemez.
create or replace function public.app_config_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.value is distinct from old.value then
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists app_config_touch_updated_at on public.app_config;
create trigger app_config_touch_updated_at
  before update on public.app_config
  for each row execute function public.app_config_touch_updated_at();

commit;

-- GERİ DÖNÜŞ (tek işlem; istemci ve Edge 0018 api_paid_for'a döner, özellikler açık sayılır):
--   begin;
--   drop trigger if exists app_config_touch_updated_at on public.app_config;
--   drop function if exists public.app_config_touch_updated_at();
--   drop function if exists public.football_paid_config();
--   delete from public.app_config where key = 'football_features';
--   commit;
