-- Skor+ : Puan durumu (F10, GELISTIRMELER 3.41).
-- Supabase SQL Editor'de çalıştırın. Tekrar çalıştırılabilir (idempotent). Yalnız 0001'e (matches ile aynı okuma
-- modeli) dayanır; 0018–0023'e bağımlı değil. API-Sports kotası: 0 (bu dosya hiçbir çağrı kuyruğa almaz).
--
-- Akış: sync-matches `schedule` modu YALNIZ ücretli futbol planında (paidActive) fikstür penceresinde maçı olan
-- liglerin /standings?league=&season= yanıtını çeker (lig+sezon başına ≤ 6 saatte 1; claim_standings_fetch).
-- Ücretsiz planda tablo boş kalır, istemci "Puan durumu ücretli veri planıyla gelir" gösterir.
--   standings          → herkes okur (matches gibi; giriş yapmamış kullanıcı dahil), yazma yalnız service_role
--   standings_fetches  → lig+sezon başına son çekim anı; yalnız service_role (politika yok)
-- Takım adları API adıyla saklanır (eşleşme mantığı gibi); Türkçe karşılık istemcide (src/lib/teamNames.ts).

-- ─────────────────────────────────────────────── puan tablosu
create table if not exists public.standings (
  league_id int not null,
  season int not null,
  -- Tek tablolu liglerde API'nin lig adı ("Premier League"); grup aşamasında "Group A" vb. Boş olamaz (PK)
  group_name text not null default '',
  rank int not null,
  team_id bigint not null,
  team_name text not null,
  logo text,
  points int not null default 0,
  played int not null default 0,
  win int not null default 0,
  draw int not null default 0,
  lose int not null default 0,
  goals_for int not null default 0,
  goals_against int not null default 0,
  goal_diff int not null default 0,
  -- Son maçlar, API "form" alanı olduğu gibi ("WWDLW"; yalnız W/D/L harfleri); yoksa null
  form text,
  -- Bölge açıklaması ("Promotion - Champions League (League phase: )", "Relegation - 1. Lig"); yoksa null
  description text,
  updated_at timestamptz not null default now(),
  primary key (league_id, season, team_id, group_name)
);
create index if not exists standings_league_idx on public.standings (league_id, season desc, group_name, rank);

alter table public.standings enable row level security;
drop policy if exists "standings: herkes okur" on public.standings;
create policy "standings: herkes okur"
  on public.standings for select to anon, authenticated
  using (true);
-- Yazma yalnız service_role (Edge). RLS zaten yazma politikası vermiyor; yetki de geri alınır (savunma derinliği).
revoke insert, update, delete, truncate on public.standings from anon, authenticated;
grant select on public.standings to anon, authenticated;
grant all on public.standings to service_role;

-- ─────────────────────────────────────────────── son çekim kaydı (kota bekçisi)
create table if not exists public.standings_fetches (
  league_id int not null,
  season int not null,
  fetched_at timestamptz not null default now(),
  primary key (league_id, season)
);
alter table public.standings_fetches enable row level security; -- politika yok: yalnız service_role
revoke all on public.standings_fetches from anon, authenticated;
grant all on public.standings_fetches to service_role;

/**
 * Lig+sezon için çekim hakkı alır (atomik; aynı anda çalışan iki senkron aynı ligi iki kez istemez).
 * Son çekim p_min_minutes'tan (varsayılan 360 = 6 saat) eskiyse ya da hiç yoksa fetched_at = now() yazar, true döner.
 * Çekim başarısız olursa Edge satırı siler (sonraki çalıştırmada yeniden denenir).
 */
create or replace function public.claim_standings_fetch(p_league_id int, p_season int, p_min_minutes int default 360)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_claimed boolean := false;
begin
  if p_league_id is null or p_season is null or p_season < 1900 or p_season > 2200 then
    raise exception 'claim_standings_fetch: geçersiz lig/sezon';
  end if;
  insert into public.standings_fetches as f (league_id, season, fetched_at)
    values (p_league_id, p_season, now())
    on conflict (league_id, season) do update set fetched_at = now()
      where f.fetched_at < now() - make_interval(mins => greatest(coalesce(p_min_minutes, 360), 1))
    returning true into v_claimed;
  return coalesce(v_claimed, false);
end $$;
revoke execute on function public.claim_standings_fetch(int, int, int) from public, anon, authenticated;
grant execute on function public.claim_standings_fetch(int, int, int) to service_role;

-- ─────────────────────────────────────────────── GERİ DÖNÜŞ
--   drop function if exists public.claim_standings_fetch(int, int, int);
--   drop table if exists public.standings_fetches;
--   drop table if exists public.standings;
-- Edge tablo/RPC'yi bulamazsa yalnız uyarı loglar (senkron sürer); istemci boş durum gösterir.
