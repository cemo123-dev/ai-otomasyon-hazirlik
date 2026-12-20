import {fromLiga,fromStore,combine} from '../supabase/functions/_shared/liveCore.mjs';
export {fromLiga,fromStore,combine};
import {backoff, interval, windowMs} from './live-budget.mjs';

const codes={78:'bl1',39:'pl'};
const hour=3600000;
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
