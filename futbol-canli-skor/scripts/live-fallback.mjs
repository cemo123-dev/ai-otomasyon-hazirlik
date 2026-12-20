import {backoff, interval, windowMs} from './live-budget.mjs';

const codes={78:'bl1',39:'pl'};
const recent=(n,now)=>n>=0 && n<=now && now-n<=180000;
const score=n=>Number.isInteger(n)&&n>=0&&n<=99;
const hour=3600000;
function row(home,away,time,status,a,b,now){
  const age=now-Date.parse(time);
  if(![home,away].every(n=>typeof n==='string' && n.trim() && n.length<=90) ||
    home===away || !(Math.abs(age)<=36*hour)) return;
  if(status==='upcoming')return age<0?{home,away,time,status,score:'–'}:undefined;
  if(age<0 || !score(a)||!score(b) || (status==='live' && age>windowMs))return;
  return {home,away,time,status,score:a+' – '+b};
}

export function fromLiga(matches,code,now) {
  if(!Array.isArray(matches))return [];
  return matches.flatMap(m=>{
    if(m?.leagueShortcut?.toLowerCase()!==code || !Array.isArray(m.matchResults))return [];
    const args=[m.team1?.teamName,m.team2?.teamName,m.matchDateTimeUTC];
    const age=now-Date.parse(args[2]);
    const ft=m.matchResults.filter(r=>r?.resultTypeID===2);
    if(m.matchIsFinished===true && ft.length===1 && age>=90*60000){
      return [row(...args,'finished',ft[0].pointsTeam1,ft[0].pointsTeam2,now)];
    }
    if(m.matchIsFinished!==false || ft.length)return [];
    if(age<0)return [row(...args,'upcoming',null,null,now)];
    if(age>windowMs || !Array.isArray(m.goals) || !m.goals.length)return [];
    let a=0,b=0;
    for(const g of m.goals){
      if(!score(g?.scoreTeam1)||!score(g?.scoreTeam2)||g.scoreTeam1<a||g.scoreTeam2<b||
        g.scoreTeam1+g.scoreTeam2!==a+b+1||g.isOvertime)return [];
      a=g.scoreTeam1;b=g.scoreTeam2;
    }
    return [row(...args,'live',a,b,now)];
  }).filter(Boolean);
}

export function fromStore(matches,league,now){
  return matches.flatMap(m=>{
    if(m?.league_id!==league || m.sport_type!=='football') return [];
    const status=['FT','AET','PEN'].includes(m.status_short)?'finished':
      m.status_short==='NS'?'upcoming':
      ['1H','2H','HT','LIVE'].includes(m.status_short)&&recent(Date.parse(m.updated_at),now)?'live':null;
    return status?[row(m.home_team,m.away_team,m.kickoff_at,status,m.home_score,m.away_score,now)]:[];
  }).filter(Boolean);
}

async function storeRows(league,now) {
  const url='https://hcihjovckgojhtoemkpc.supabase.co/rest/v1/';
  const apikey=process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if(!apikey || process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')!==url.split('/rest')[0])return [];
  const read=async path=>{
    const r=await fetch(url+path,{headers:{apikey},redirect:'error',signal:AbortSignal.timeout(2400)});
    if(!r.ok){await r.body?.cancel();return []}
    return r.json();
  };
  const [main,back]=await Promise.all([
    read('matches?select=league_id,sport_type,home_team,away_team,kickoff_at,status_short,home_score,away_score,updated_at&sport_type=eq.football&league_id=eq.'+league+'&kickoff_at=gte.'+new Date(now-36*hour).toISOString()+'&kickoff_at=lte.'+new Date(now+36*hour).toISOString()).catch(()=>[]),
    read('football_backup?select=fixtures,fetched_at&league_id=eq.'+league).catch(()=>[]),
  ]);
  const primary=fromStore(main,league,now);
  const backup=fromStore(back.flatMap(b=>b.fixtures.map(m=>({...m,updated_at:b.fetched_at}))),league,now);
  return combine(primary,backup);
}

// Keep one provider per local competition day. Never duplicate games by transliterated names.
const day=m=>new Date(Date.parse(m.time)+10800000).toISOString().slice(0,10);
export function combine(...lists) {
  const days=new Map();
  for(const list of lists){
    for(const key of new Set(list.map(day))){
      const next=list.filter(m=>day(m)===key);
      const prev=days.get(key);
      const rank=rows=>rows.filter(m=>m.status==='live').length*1000+rows.filter(m=>m.status==='finished').length*30+rows.length;
      if(!prev || rank(next)>rank(prev))days.set(key,next);
    }
  }
  return [...days.values()].flat().sort((a,b)=>Number(b.status==='live')-Number(a.status==='live')||Date.parse(b.time)-Date.parse(a.time));
}

export function createFallback(budget,fetchLiga=fetch,readStore=storeRows){
  const failures=new Map();
  return async (league,now=Date.now())=>{
    const code=codes[league];
    const liga=async()=>{
      if(!code || budget.blocked(code,now))return [];
      budget.pause(code,now+interval);
      try{
        const r=await fetchLiga('https://api.openligadb.de/getmatchdata/'+code,{
          headers:{'User-Agent':'SkorPlus/1.1 (+https://github.com/cemo123-dev/ai-otomasyon-hazirlik/issues)'},
          redirect:'error',signal:AbortSignal.timeout(2600)});
        if(!r.ok){
          await r.body?.cancel();
          budget.pause(code,backoff(r.headers.get('retry-after'),now,interval));
          throw Error('unavailable');
        }
        const data=await r.json();
        const out=fromLiga(data,code,now);
        const starts=Array.isArray(data)?data.map(m=>Date.parse(m?.matchDateTimeUTC)).filter(Number.isFinite):[];
        if(!starts.some(t=>t<=now && now-t<windowMs)){
          budget.pause(code,Math.min(now+6*hour,...starts.filter(t=>t>now)));
        }
        failures.delete(code);
        return out;
      } catch {
        const n=Math.min(6,(failures.get(code)||0)+1);
        failures.set(code,n);
        budget.pause(code,now+interval*2**n);
        return [];
      }
    };
    const [open,store]=await Promise.all([liga(),readStore(league,now).catch(()=>[])]);
    return combine(open,store);
  };
}
