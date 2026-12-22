// Black-box check. Report request latency separately from source age.
import {leagueIds} from '../supabase/functions/_shared/liveCore.mjs';
import {setTimeout as wait} from 'node:timers/promises';
const endpoint='https://hcihjovckgojhtoemkpc.supabase.co/functions/v1/live-centre';
const check=async league=>{
  const statuses=[], latencies=[];
  const start=performance.now();
  let page;
  try{
    for(let i=0;i<7;i++){
      if(i)await wait(process.argv.includes("--legacy") ? 8000 : 1000*2**Math.min(3,i-1));
      const t=performance.now();
      const response=await fetch(endpoint+'?league='+league,{signal:AbortSignal.timeout(12000)});
      statuses.push(response.status);
      const data=await response.json();
      latencies.push(Math.round(performance.now()-t));
      if(response.status===202)continue;
      if(!response.ok||!Array.isArray(data.rows))throw Error('invalid page');
      page=data;break;
    }
  }catch{statuses.push('failed')}
  const ms=Math.round(performance.now()-start);
  if(!page)return {league,statuses,latencies,ms,error:true};
  const now=Date.now(), seen=new Set();
  let invalid=0,duplicates=0;
  for(const row of page.rows){
    const {home,away,time,status,score,observedAt}=row;
    const age=now-Date.parse(time);
    const key=JSON.stringify([time,home,away]);
    if(seen.has(key))duplicates++;
    seen.add(key);
    if(!home||!away||home===away||!Number.isFinite(age)||
      !['live','upcoming','finished'].includes(status)||
      (status==='upcoming' ? age>=0 || score!=='–' : age<0 || !/^\d{1,2} – \d{1,2}$/.test(score))||
      (status==='live' && (age>140*60000 || now-(observedAt??page.at)>75000)))invalid++;
  }
  return {league,statuses,latencies,ms,cacheAgeSec:Math.round((now-page.at)/1000),
    partial:page.partial,backup:page.backup,invalid,duplicates,rows:page.rows};
};
const results=[];
for(const league of leagueIds.keys()){
  results.push(check(league));
  await wait(1100);
}
console.log(JSON.stringify({at:new Date().toISOString(),results:await Promise.all(results)}));
