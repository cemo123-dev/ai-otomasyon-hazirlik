begin;
create table if not exists public.nba_backup (
  match_day date not null,
  fetched_at timestamptz not null,
  fixtures jsonb not null check (jsonb_typeof(fixtures) = 'array'),
  primary key (match_day)
);
alter table public.nba_backup enable row level security;
revoke all on public.nba_backup from public, anon, authenticated;
grant select on public.nba_backup to anon, authenticated;
grant all on public.nba_backup to service_role;
drop policy if exists backup_read on public.nba_backup;
create policy backup_read on public.nba_backup for select to anon, authenticated
  using (fetched_at > now() - interval '36 hours');

create or replace function public.claim_nba_backup()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.app_config as c (key, value)
    values ('nba_backup_poll', to_jsonb(now()))
    on conflict (key) do update set value = excluded.value
    where (c.value #>> '{}')::timestamptz <= now() - interval '4 minutes';
  if not found then return false; end if;
  delete from public.nba_backup where match_day < (now() at time zone 'Europe/Istanbul')::date - 2;
  return true;
end $$;
revoke all on function public.claim_nba_backup() from public,anon,authenticated;
grant execute on function public.claim_nba_backup() to service_role;
create table if not exists public.backup_results(
 sport_type text, fixture_id bigint, kickoff_at timestamptz not null,
 league_id int, match_day date not null, fetched_at timestamptz not null,
 source text not null, result jsonb not null, primary key(sport_type,fixture_id)
);
alter table public.backup_results enable row level security;
revoke all on public.backup_results from public,anon,authenticated,service_role;
grant select on public.backup_results to anon,authenticated,service_role;
drop policy if exists results_read on public.backup_results;
create policy results_read on public.backup_results for select using(true);

create or replace function public.retain_results(s text,l int,d date,t timestamptz,items jsonb)
returns void language plpgsql set search_path='' as $$
declare
 f jsonb;
 k timestamptz;
 id bigint;
 h int;
 a int;
begin
 for f in select value from jsonb_array_elements(items) loop
  continue when (
   f->>'sport_type'=s and f->>'status_short'='FT'
   and (s='nba' or f->'league_id'=to_jsonb(l))
   and jsonb_typeof(f->'fixture_id')='number' and f->>'fixture_id' ~ '^-[1-9][0-9]*$'
   and jsonb_typeof(f->'home_score')='number' and f->>'home_score' ~ '^[0-9]+$'
   and jsonb_typeof(f->'away_score')='number' and f->>'away_score' ~ '^[0-9]+$'
   and f->>'kickoff_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ].*(Z|[+-][0-9]{2}(:?[0-9]{2})?)$'
   and jsonb_typeof(f->'home_team')='string' and btrim(f->>'home_team') <> ''
   and jsonb_typeof(f->'away_team')='string' and btrim(f->>'away_team') <> ''
   and jsonb_typeof(f->'backup_source')='string' and btrim(f->>'backup_source') <> ''
  ) is not true;
  begin
   id := (f->>'fixture_id')::bigint;
   k := (f->>'kickoff_at')::timestamptz;
   h := (f->>'home_score')::int;
   a := (f->>'away_score')::int;
  exception when data_exception then continue;
  end;
  continue when (k at time zone 'Europe/Istanbul')::date is distinct from d;
  insert into public.backup_results as b values(s,id,k,l,d,t,f->>'backup_source',
   jsonb_build_object('fixture_id',id,'sport_type',s,'league_id',l,
    'league_name',case when jsonb_typeof(f->'league_name')='string' then f->'league_name' end,
    'league_country',case when jsonb_typeof(f->'league_country')='string' then f->'league_country' end,
    'league_priority',case when jsonb_typeof(f->'league_priority')='number' then f->'league_priority' end,
    'kickoff_at',k,'home_team',f->>'home_team','away_team',f->>'away_team',
    'home_score',h,'away_score',a,'status_short','FT','elapsed_minute',null,
    'status_detail',null,'period_scores',null,'summary_teaser',null,
    'analysis_status','none','preview_status','none','halftime_status','none',
    'halftime_teaser',null,'home_team_id',null,'away_team_id',null,
    'home_logo',null,'away_logo',null,'updated_at',t,'backup_source',f->>'backup_source'))
  on conflict(sport_type,fixture_id) do update set
   (kickoff_at,league_id,match_day,fetched_at,source,result)=
   (excluded.kickoff_at,excluded.league_id,excluded.match_day,excluded.fetched_at,excluded.source,excluded.result)
  where excluded.fetched_at>b.fetched_at;
 end loop;
end $$;
revoke all on function public.retain_results(text,int,date,timestamptz,jsonb) from public,anon,authenticated,service_role;

create or replace function public.archive_snapshot()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.fetched_at<old.fetched_at then
  raise exception 'Stale backup snapshot';
 end if;
 if tg_table_name='football_backup' then
  perform public.retain_results('football',new.league_id,new.match_day,new.fetched_at,new.fixtures);
 else
  perform public.retain_results('nba',null,new.match_day,new.fetched_at,new.fixtures);
 end if;
 return new;
end $$;
revoke all on function public.archive_snapshot() from public,anon,authenticated,service_role;
create or replace trigger archive_snapshot after insert or update on public.football_backup
 for each row execute function public.archive_snapshot();
create or replace trigger archive_snapshot after insert or update on public.nba_backup
 for each row execute function public.archive_snapshot();
select public.retain_results('football',league_id,match_day,fetched_at,fixtures) from public.football_backup;
select public.retain_results('nba',null,match_day,fetched_at,fixtures) from public.nba_backup;

create or replace view public.archive_results with (security_invoker=true) as
with main as (
 select fixture_id,sport_type,league_id,league_name,league_country,league_priority,
  kickoff_at,home_team,away_team,home_score,away_score,status_short,elapsed_minute,
  status_detail,period_scores,summary_teaser,analysis_status,preview_status,
  halftime_status,halftime_teaser,home_team_id,away_team_id,home_logo,away_logo,updated_at
 from public.matches where fixture_id>0 and status_short in ('FT','AET','PEN')
 and home_score>=0 and away_score>=0 and isfinite(kickoff_at)
 and btrim(home_team)<>'' and btrim(away_team)<>''
), ranked as (
 select b.*,first_value(source) over (
  partition by sport_type,league_id,match_day order by fetched_at desc,source
 ) as chosen from public.backup_results b
)
select m.sport_type,m.kickoff_at,m.fixture_id::bigint,to_jsonb(m) as result from main m
union all
select b.sport_type,b.kickoff_at,b.fixture_id,b.result from ranked b
where source=chosen and not exists (
 select from main m where m.sport_type=b.sport_type
 and (m.sport_type='nba' or m.league_id=b.league_id)
 and (m.kickoff_at at time zone 'Europe/Istanbul')::date=b.match_day
);
revoke all on public.archive_results from public,anon,authenticated;
grant select on public.archive_results to anon,authenticated,service_role;
commit;
