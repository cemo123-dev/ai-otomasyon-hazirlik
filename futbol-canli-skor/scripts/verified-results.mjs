// Offline preparation only. No API keys, database or network access.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const leagues = new Map([
  [203, ['Süper Lig','Türkiye',1]], [140, ['LaLiga','İspanya',13]],
  [135, ['Serie A','İtalya',14]], [61, ['Ligue 1','Fransa',16]],
]);
const dayOf = ms => new Date(ms + 10800000).toISOString().slice(0,10);
const teamKey = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

export function snapshots(entries, now = Date.now()) {
  const groups = new Map(), occupied = new Set(), ids = new Set();
  for (const {league,home,away,kickoff,score,sources} of entries) {
    if (!leagues.has(league) || ![home,away].every(s => typeof s === 'string' && s === s.trim() &&
      s.length <= 90 && teamKey(s) && !/[<>\p{C}]/u.test(s))) throw Error('Invalid league or team');
    const ms = Date.parse(kickoff);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:00)?(Z|[+-]\d\d:\d\d)$/.test(kickoff) ||
      !Number.isFinite(ms) || new Date(kickoff.slice(0,10)).toISOString().slice(0,10)!==kickoff.slice(0,10) ||
      ms > now - 95 * 60000 || ms < now - 14 * 86400000) throw Error('Outside final result window');
    if (!Array.isArray(score) || score.length !== 2 ||
      !score.every(n => Number.isInteger(n) && n >= 0 && n <= 30)) throw Error('Invalid full-time score');
    if (!Array.isArray(sources) || new Set(sources.map(s => {
      const u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password || u.pathname === '/') throw Error('Invalid citation');
      return u.hostname.replace(/^www\./,'');
    })).size < 2) throw Error('Two separate evidence hosts required');
    const day = dayOf(ms), key = league + ':' + day;
    for (const name of [home,away]) {
      const slot = key + ':' + teamKey(name);
      if (occupied.has(slot)) throw Error('Duplicate team on match day');
      occupied.add(slot);
    }
    const [league_name,league_country,league_priority] = leagues.get(league);
    const id = -1 - createHash('sha256').update(JSON.stringify(['verified',key,teamKey(home),teamKey(away)])).digest().readUIntBE(0,6);
    if (ids.has(id)) throw Error('Duplicate fixture id');
    ids.add(id);
    if (!groups.has(key)) groups.set(key,{league_id:league,match_day:day,fixtures:[]});
    groups.get(key).fixtures.push({fixture_id:id,backup_source:'verified',sport_type:'football',
      league_id:league,league_name,league_country,league_priority,kickoff_at:new Date(ms).toISOString(),
      home_team:home,away_team:away,home_score:score[0],away_score:score[1],status_short:'FT',
      elapsed_minute:null,status_detail:null,period_scores:null,summary_teaser:null,analysis_status:'none',events:null,stats:null});
  }
  return [...groups.values()];
}

export function sqlFor(groups) {
  if (!groups.length) throw Error('No verified results');
  const payload = Buffer.from(JSON.stringify(groups)).toString('base64');
  return `with incoming as (
    select * from jsonb_to_recordset(convert_from(decode('${payload}','base64'),'UTF8')::jsonb)
      as x(league_id int, match_day date, fixtures jsonb)
  )
  insert into public.football_backup as b(league_id,match_day,fixtures,fetched_at)
  select i.league_id,i.match_day,i.fixtures,now() from incoming i
  where not exists(select from public.matches m where m.sport_type='football' and m.league_id=i.league_id
      and (m.kickoff_at at time zone 'Europe/Istanbul')::date=i.match_day and m.status_short in ('FT','AET','PEN'))
    and not exists(select from public.backup_results r where r.sport_type='football' and r.league_id=i.league_id
      and r.match_day=i.match_day and (r.source<>'verified' or not exists(
        select from jsonb_array_elements(i.fixtures) x where (x->>'fixture_id')::bigint=r.fixture_id
        and x->'home_score'=r.result->'home_score' and x->'away_score'=r.result->'away_score')))
  on conflict(league_id,match_day) do update set fetched_at=excluded.fetched_at,fixtures=excluded.fixtures
  where b.fixtures is distinct from excluded.fixtures
    and not exists(select from jsonb_array_elements(b.fixtures) old
      where old->>'status_short'<>'TBD' and not excluded.fixtures @> jsonb_build_array(old))
  returning league_id,match_day,jsonb_array_length(fixtures) as finals;`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = process.argv.slice(2).flatMap(path => JSON.parse(readFileSync(path,'utf8')));
  const groups = snapshots(rows);
  console.log(sqlFor(groups));
}
