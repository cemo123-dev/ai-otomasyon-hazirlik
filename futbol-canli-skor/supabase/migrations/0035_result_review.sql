-- D58. Ayrıntılı maç raporundan ayrı, yalnız arşivlenmiş futbol skoruna dayalı kısa yorum.
-- Önce generate-analysis dağıtılır, sonra bu dosya uygulanır.
begin;
create table if not exists public.result_reviews (
  fixture_id bigint primary key check (fixture_id < 0),
  facts jsonb not null,
  attempt uuid not null unique,
  requested_at timestamptz not null default now(),
  attempts int not null default 1,
  status text not null check(status in ('queued','working','done','failed')),
  review text
);
alter table public.result_reviews enable row level security;
revoke all on public.result_reviews from public,anon,authenticated;
grant select, update on public.result_reviews to service_role;

create or replace function public.request_result_review(p_fixture_id bigint,p_home int,p_away int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f jsonb;
  r public.result_reviews%rowtype;
  ticket uuid;
begin
  if auth.uid() is null or not public.is_premium_user() then
    return '{"status":"paywall"}';
  end if;
  -- İstemci skorları yalnızca eski ekranı saptamak için karşılaştırılır.
  select jsonb_build_object('version',1,'home',(result->>'home_score')::int,
    'away',(result->>'away_score')::int,'kickoff',extract(epoch from kickoff_at),
    'teams',jsonb_build_array(result->>'home_team',result->>'away_team'))
  into f from public.archive_results
  where sport_type='football' and fixture_id=p_fixture_id and fixture_id<0
    and kickoff_at<=now() and result->>'status_short'='FT'
    and result->>'backup_source' in ('verified','openliga')
    and (result->>'home_score') ~ '^[0-9]{1,2}$' and (result->>'away_score') ~ '^[0-9]{1,2}$';
  if f is null or (f->>'home')::int is distinct from p_home or (f->>'away')::int is distinct from p_away then
    return '{"status":"unavailable"}';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('result-review:'||p_fixture_id,0));
  select * into r from public.result_reviews where fixture_id=p_fixture_id;
  if found and r.facts=f then
    if r.status='done' then return jsonb_build_object('status','done','review',r.review); end if;
    if r.status in ('queued','working') and r.requested_at>now()-interval '3 minutes' then
      return '{"status":"pending"}';
    end if;
    if r.attempts>=3 or r.requested_at>now()-interval '1 minute' then return '{"status":"failed"}'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('result-review:budget',0));
  if (select coalesce(sum(attempts),0) from public.result_reviews where requested_at>now()-interval '24 hours')>=60 then
    return '{"status":"limit"}';
  end if;
  ticket:=gen_random_uuid();
  insert into public.result_reviews as old(fixture_id,facts,attempt,status)
    values(p_fixture_id,f,ticket,'queued')
  on conflict(fixture_id) do update set facts=excluded.facts,attempt=excluded.attempt,
    status='queued',review=null,requested_at=now(),attempts=case when old.facts=f then old.attempts+1 else 1 end;
  perform public.call_edge_function('generate-analysis',jsonb_build_object('result_attempt',ticket));
  return '{"status":"pending"}';
end $$;
revoke all on function public.request_result_review(bigint,int,int) from public, anon;
grant execute on function public.request_result_review(bigint,int,int) to authenticated;
commit;
