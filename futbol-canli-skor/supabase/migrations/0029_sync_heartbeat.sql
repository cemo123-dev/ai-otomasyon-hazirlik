-- 0029: sunucu nabzı + takılı fikstür adayları (Döngü 30; test-raporu Döngü 22 bulgu 1 ve 2)
--
-- 1) Nabız: sync-matches ve sync-nba her BAŞARILI API çalışmasında (pencere boş olsa da) app_config'e
--    'sync_heartbeat_football' / 'sync_heartbeat_nba' = ISO zaman (jsonb dize) yazar (Edge, service_role; bu yazım
--    migration istemez, Edge 0029'suz da yazar). Ayrı anahtar: iki fonksiyon aynı satırı okuyup-yazıp birbirini ezmesin.
--    app_config'te RLS açık ve politika yok (0011) → istemci doğrudan okuyamaz; okuma bu RPC ile (football_paid_config
--    deseni: security definer, yalnız authenticated). Askıda nabız ilerlemez; istemci boş listede 26 sa+ eski nabızda
--    "Skorlar gecikmiş olabilir" der (src/lib/freshness.ts). Nabız anahtarı yoksa istemci eski kurala döner.
--    Tohum: anahtar yoksa sporun son matches.updated_at'i yazılır (askı sürerken uygulanırsa NBA'de de şerit çıkar:
--    prod NBA son yazım 2026-11-24 06:00Z, sonrasında satır yok — d22 BULGU 1).
-- 2) stuck_fixture_candidates: takılı NS adaylarının süzgeci SQL'de (updated_at < kickoff_at; PostgREST iki kolonu
--    kıyaslayamaz). Edge önce bunu dener; yoksa (0029 uygulanmadı) eski yükleme + istemci süzgeci.
-- Uygulama: SQL Editor'da bir kez. Prod'a henüz UYGULANMADI.
begin;

insert into public.app_config (key, value)
select 'sync_heartbeat_' || s.sport, to_jsonb(m.last_at)
from (values ('football'), ('nba')) as s(sport)
cross join lateral (
  select max(x.updated_at) as last_at from public.matches x where x.sport_type = s.sport
) m
where m.last_at is not null
on conflict (key) do nothing;

create or replace function public.sync_heartbeat()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'football', (select x.value #>> '{}' from public.app_config x where x.key = 'sync_heartbeat_football'),
    'nba', (select x.value #>> '{}' from public.app_config x where x.key = 'sync_heartbeat_nba')
  );
$$;
revoke execute on function public.sync_heartbeat() from public, anon;
grant execute on function public.sync_heartbeat() to authenticated, service_role;

-- Başlama saati p_before'dan önce, NS/TBD, başlamadan sonra hiç kontrol edilmemiş satırlar; yeniden eskiye.
create or replace function public.stuck_fixture_candidates(p_sport text, p_before timestamptz, p_limit int)
returns table (fixture_id bigint, kickoff_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.fixture_id, m.kickoff_at, m.updated_at
  from public.matches m
  where m.sport_type = p_sport
    and m.status_short in ('NS', 'TBD')
    and m.kickoff_at < p_before
    and m.updated_at < m.kickoff_at
  order by m.kickoff_at desc
  limit greatest(0, least(p_limit, 1000));
$$;
revoke execute on function public.stuck_fixture_candidates(text, timestamptz, int) from public, anon, authenticated;
grant execute on function public.stuck_fixture_candidates(text, timestamptz, int) to service_role;

commit;

-- GERİ DÖNÜŞ (tek işlem; istemci eski boş liste kuralına, Edge eski aday yüklemesine döner):
--   begin;
--   drop function if exists public.stuck_fixture_candidates(text, timestamptz, int);
--   drop function if exists public.sync_heartbeat();
--   delete from public.app_config where key in ('sync_heartbeat_football', 'sync_heartbeat_nba');
--   commit;
