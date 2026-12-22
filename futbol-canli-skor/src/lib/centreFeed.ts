import type { Match } from './types';

export const competitions = [
  ['turkish-super-league',203,'Süper Lig','Türkiye',1],
  ['english-premier-league',39,'Premier League','İngiltere',11],
  ['bundesliga',78,'Bundesliga','Almanya',12],
  ['spanish-la-liga',140,'LaLiga','İspanya',13],
  ['italian-serie-a',135,'Serie A','İtalya',14],
  ['french-ligue-1',61,'Ligue 1','Fransa',16],
] as const;

export function centreRow(league: typeof competitions[number], raw: unknown, at: number, now: number): Match | null {
  if (!raw || typeof raw !== 'object' || !Number.isSafeInteger(at) || at > now+5000) return null;
  const {home,away,time,status,score,observedAt} = raw as Record<string,unknown>;
  if (typeof home !== 'string' || typeof away !== 'string' || !home.trim() || !away.trim() ||
      home === away || typeof time !== 'string' || !(Math.abs(Date.parse(time)-now)<=36*3600000)) return null;
  const start = Date.parse(time);
  const observed = status === 'live' ? observedAt ?? at : at;
  if (typeof observed !== 'number' || !Number.isSafeInteger(observed) || observed < 0 || observed>now+5000) return null;
  if (status==='live' && (now-observed>=75000 || now-start>140*60000)) return null;
  if (status!=='live' && status!=='upcoming' && status!=='finished') return null;
  if ((status==='upcoming') !== (start>now)) return null;
  const points = typeof score==='string' && /^(\d{1,2}) – (\d{1,2})$/.exec(score);
  if (status!=='upcoming' && !points) return null;
  const [,league_id,league_name,league_country,league_priority]=league;
  let hash=0;
  for (const c of [home,away,time].join('|')) hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
  return {fixture_id:-(500000000000000+league_id*1e10+hash),backup_source:'centre',sport_type:'football',
    league_id,league_name,league_country,league_priority,home_team:home,away_team:away,kickoff_at:time,
    home_score:points && status!=='upcoming'?Number(points[1]):null,away_score:points && status!=='upcoming'?Number(points[2]):null,
    status_short:status==='live'?'LIVE':status==='finished'?'FT':'NS',updated_at:new Date(observed).toISOString(),
    period_scores:null,status_detail:null,elapsed_minute:null,summary_teaser:null,analysis_status:'none',events:null,stats:null};
}

export function mergeCentre(base: Map<number, Match>, feed: Match[], now: number) {
  if (!feed.length) return base;
  const rows = new Map(base);
  const key=(s:string)=>s.normalize('NFKD').toLowerCase().replace(/ı/g,'i').replace(/[^a-z0-9]/g,'');
  for(const m of feed) {
    if(m.status_short==='LIVE' && now-Date.parse(m.updated_at!)>=75000) continue;
    if(m.status_short==='NS' && Date.parse(m.kickoff_at)<=now) continue;
    const old=[...rows.values()].find(x=>x.league_id===m.league_id &&
      Math.abs(Date.parse(x.kickoff_at)-Date.parse(m.kickoff_at))<4*3600000 &&
      (key(x.home_team)===key(m.home_team) || key(x.away_team)===key(m.away_team)));
    if(!old) rows.set(m.fixture_id,m);
    else if(old.status_short!=='FT' && old.status_short!=='PEN' && old.status_short!=='AET' &&
      (m.status_short==='FT'||(m.status_short==='LIVE' && (old.status_short==='NS'|| !(Date.parse(old.updated_at??'')>=Date.parse(m.updated_at!)))))) {
      rows.set(old.fixture_id,{...old,status_short:m.status_short,home_score:m.home_score,away_score:m.away_score,
        elapsed_minute:null,updated_at:m.updated_at,backup_source:old.backup_source?'centre':undefined});
    }
  }
  return rows;
}
