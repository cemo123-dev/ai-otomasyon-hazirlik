-- D59. 0035 gerekir. Yeni istemciden önce uygulanır.
begin;
create table if not exists public.result_review_attempts (
  ticket text primary key, requested_at timestamptz not null default now()
);
alter table public.result_review_attempts enable row level security;
revoke all on public.result_review_attempts from public,anon,authenticated,service_role;
-- Eski denemelerin tek tek zamanları yok. Geçişte son bilinen saatle ihtiyatlı say.
lock table public.result_reviews in share row exclusive mode;
insert into public.result_review_attempts(ticket,requested_at)
select r.attempt::text || ':' || n, r.requested_at
 from public.result_reviews r cross join lateral generate_series(1,r.attempts) n
 where r.requested_at>now()-interval '24 hours'
 and not exists(select from public.result_review_attempts t where t.ticket=r.attempt::text)
on conflict do nothing;

create or replace function public.result_review_action(p_fixture_id bigint,p_home int,p_away int,p_poll boolean)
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
    if r.status in ('queued','working') and r.requested_at>now()-interval '100 seconds' then
      return '{"status":"pending"}';
    end if;
    if r.attempts>=3 then return '{"status":"exhausted"}'; end if;
    if r.requested_at>now()-interval '100 seconds' then
      return jsonb_build_object('status','cooldown','retry_after',ceil(extract(epoch from r.requested_at+interval '100 seconds'-now()))::int);
    end if;
  end if;
  if p_poll then return '{"status":"failed"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended('result-review:budget',0));
  if (select count(*) from public.result_review_attempts where requested_at>now()-interval '24 hours')>=60 then
    return '{"status":"limit"}';
  end if;
  delete from public.result_review_attempts where requested_at<=now()-interval '48 hours';
  ticket:=gen_random_uuid();
  insert into public.result_review_attempts(ticket) values(ticket::text);
  insert into public.result_reviews as old(fixture_id,facts,attempt,status)
    values(p_fixture_id,f,ticket,'queued')
  on conflict(fixture_id) do update set facts=excluded.facts,attempt=excluded.attempt,
    status='queued',review=null,requested_at=now(),attempts=case when old.facts=f then old.attempts+1 else 1 end;
  perform public.call_edge_function('generate-analysis',jsonb_build_object('result_attempt',ticket));
  return '{"status":"pending"}';
end $$;

revoke all on function public.result_review_action(bigint,int,int,boolean) from public, anon, authenticated;
create or replace function public.request_result_review(p_fixture_id bigint,p_home int,p_away int)
returns jsonb language sql security definer set search_path='' as $$
  select public.result_review_action(p_fixture_id,p_home,p_away,false)
$$;
create or replace function public.read_result_review(p_fixture_id bigint,p_home int,p_away int)
returns jsonb language sql security definer set search_path='' as $$
  select public.result_review_action(p_fixture_id,p_home,p_away,true)
$$;
revoke all on function public.request_result_review(bigint,int,int),public.read_result_review(bigint,int,int) from public,anon;
grant execute on function public.request_result_review(bigint,int,int),public.read_result_review(bigint,int,int) to authenticated;
commit;
