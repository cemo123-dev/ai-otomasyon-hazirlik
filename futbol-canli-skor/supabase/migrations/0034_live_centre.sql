-- Döngü 53. Yalnız Edge Function erişir. Sayaç istek anından itibaren 24 saat geçerli.
begin;
create table if not exists public.live_centre_cache (
  slug text primary key,
  schedule jsonb, schedule_until timestamptz,
  page jsonb, valid_until timestamptz, leased_until timestamptz
);
create table if not exists public.live_centre_calls (
  id bigint generated always as identity primary key, requested_at timestamptz not null default now()
);
create index if not exists live_centre_calls_time on public.live_centre_calls(requested_at);
alter table public.live_centre_cache enable row level security;
alter table public.live_centre_calls enable row level security;
revoke all on public.live_centre_cache,public.live_centre_calls from public,anon,authenticated;
grant select,insert,update on public.live_centre_cache to service_role;

create or replace function public.claim_live_centre(p_slug text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_slug not in ('turkish-super-league','english-premier-league','italian-serie-a','spanish-la-liga','bundesliga','french-ligue-1') then return false; end if;
  insert into public.live_centre_cache as c(slug,leased_until) values(p_slug,now()+interval '110 seconds')
  on conflict(slug) do update set leased_until=excluded.leased_until
    where coalesce(c.leased_until,'-infinity')<=now() and coalesce(c.valid_until,'-infinity')<=now();
  return found;
end $$;

create or replace function public.reserve_live_centre()
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('skorplus:live-centre',0));
  if exists(select from public.live_centre_cache where slug='_pause' and valid_until>now()) then return false; end if;
  delete from public.live_centre_calls where requested_at <= now()-interval '24 hours';
  if (select count(*) from public.live_centre_calls)>=8000 then return false; end if;
  insert into public.live_centre_calls default values;
  return true;
end $$;
revoke all on function public.claim_live_centre(text),public.reserve_live_centre() from public,anon,authenticated;
grant execute on function public.claim_live_centre(text),public.reserve_live_centre() to service_role;
commit;
