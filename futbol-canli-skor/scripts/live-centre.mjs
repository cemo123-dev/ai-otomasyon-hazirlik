// Run one instance behind HTTPS. Only server-rendered HTML is served.
import { createServer } from 'node:http';
import { readdirSync,readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { openBudget, interval, windowMs, backoff } from './live-budget.mjs';
import { createFallback, combine } from './live-fallback.mjs';

const leagues = new Map([['turkish-super-league','Süper Lig'],['english-premier-league','Premier League'],
  ['spanish-la-liga','LaLiga'],['italian-serie-a','Serie A'],['french-ligue-1','Ligue 1'],['bundesliga','Bundesliga']]);
const cache = new Map();
let budget, next = 0;
const leagueIds=new Map([['turkish-super-league',203],['spanish-la-liga',140],['italian-serie-a',135],['french-ligue-1',61],['bundesliga',78],['english-premier-league',39]]);
// Local evidence is only a dated fallback, never a live data source.
export function verified(slug,now){
  const folder=new URL('../docs/verified/',import.meta.url);
  const rows=new Map();
  for(const f of readdirSync(folder).filter(n=>/^\d{4}-\d\d-\d\d-(tr|es|fr|it)\.json$/.test(n)).sort()){
    if(Math.abs(now-Date.parse(f.slice(0,10)))>4*86400000) continue;
    for(const m of JSON.parse(readFileSync(new URL(f,folder),'utf8'))){
      const age=now-Date.parse(m.kickoff);
      if(m.league!==leagueIds.get(slug)||!(age>=95*60000 && age<=36*hour)) continue;
      rows.set(JSON.stringify([m.home,m.away,m.kickoff]),{home:m.home,away:m.away,
        score:m.score.join(' – '),time:m.kickoff,status:'finished'});
    }
  }
  return [...rows.values()].sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
}
const unavailable=()=>budget.blocked('sportscore') || budget.remaining()===0;
async function get(path, params) {
  const url = 'https://sportscore.com/api/widget/'+path+'/?'+new URLSearchParams({sport:'football',...params});
  const now = Date.now();
  if (unavailable()) throw Error('limit');
  const slot = Math.max(now,next);
  next = slot+1000;
  await sleep(slot-now);
  if (!budget.reserve()) throw Error('backoff');
  const r = await fetch(url,{redirect:'error', signal:AbortSignal.timeout(5500),
    headers:{'User-Agent':'SkorPlus/1.1 (+https://github.com/cemo123-dev/ai-otomasyon-hazirlik/issues)'}});
  if (!r.ok) {
    if (r.status===429 || r.status===403 || r.status>=500)
      budget.pause('sportscore',backoff(r.headers.get('retry-after'),Date.now(),r.status>=500?interval:900000));
    await r.body?.cancel();
    throw Error('provider');
  }
  return r.json();
}
function once(key,ttl,fn) {
  const now=Date.now();
  for (const [k,v] of cache) if(v.until<=now) cache.delete(k);
  if(cache.has(key)) return cache.get(key).promise;
  const entry={until:Infinity};
  entry.promise=Promise.resolve().then(fn).then(v=>{
    entry.until=Date.now()+ttl;
    return v;
  },err=>{entry.until=Date.now()+65000; throw err});
  cache.set(key,entry);
  return entry.promise;
}
const idOf=m=>m?.url?.match(/^\/football\/match\/[\w-]+\/([a-z0-9]+)\/?$/)?.[1];
const hour=3600000;
export function checked(m,slug,now) {
  const age=now-Date.parse(m?.time);
  if(m?.competition_slug!==slug || !Number.isFinite(age) || !idOf(m) ||
    ![m.home,m.away].every(n=>typeof n==='string' && n.trim() && n.length<=90) || m.home===m.away) return;
  if(m.status==='upcoming') return age<0 && age>=-36*hour ? {...m,score:'–'} : undefined;
  if(age<0 || ![m.home_score,m.away_score].every(n=>/^[0-9]{1,2}$/.test(String(n)))) return;
  if(m.status==='live' ? age>140*60000 : m.status!=='finished'||age>36*hour || age<90*60000) return;
  return {...m,score:m.home_score+' – '+m.away_score};
}
async function discover(slug) {
  const table=await get('standings',{slug});
  const teams=table.tables?.[0]?.rows?.map(t=>t.team_slug);
  if(table.competition_slug!==slug || !teams?.length || teams.length>24) throw Error('coverage');
  const games=new Map();
  let partial=false;
  for(let i=0;i<teams.length;i+=4) {
    await Promise.all(teams.slice(i,i+4).map(async team=>{
      try {
        if(!/^[a-z0-9-]+$/.test(team)) throw Error('slug');
        const data=await get('team',{slug:team,limit:'30'});
        if(!data.matches?.length) throw Error('empty');
        for(const m of data.matches){
          if(m?.competition_slug===slug && idOf(m) && [m.home_slug,m.away_slug].includes(team) &&
             Math.abs(Date.now()-Date.parse(m.time))<42*hour) games.set(idOf(m),m);
        }
      } catch {partial=true}
    }));
  }
  return {games:[...games.values()],partial};
}
async function load(slug) {
  const base=await once('list:'+slug,3*hour,()=>discover(slug));
  let partial=base.partial;
  const rows=await Promise.all(base.games.map(async m=>{
    const age=Date.now()-Date.parse(m.time);
    if(age>windowMs && m.status!=='finished') {partial=true;return}
    if(age>=0 && m.status!=='finished') {
      try {
        const detail=await once('score:'+idOf(m),interval,async()=> (await get('match',{id:idOf(m)})).match);
        if(detail?.id!==idOf(m) || detail.home_slug!==m.home_slug || detail.away_slug!==m.away_slug ||
           detail.competition_slug!==slug || Date.parse(detail.time)!==Date.parse(m.time)) throw Error('identity');
        if(detail.status==='finished' && checked(detail,slug,Date.now())) Object.assign(m,detail);
        m=detail;
        if(!checked(m,slug,Date.now())) partial=true;
      } catch { partial=true; return }
    }
    return checked(m,slug,Date.now());
  }));
  return {rows:rows.filter(Boolean).sort((a,b)=>Number(b.status==='live')-Number(a.status==='live')||Date.parse(b.time)-Date.parse(a.time)),partial,at:Date.now()};
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const date=new Intl.DateTimeFormat('tr-TR',{timeZone:'Europe/Istanbul',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
export function html(slug,{rows,partial,at,backup}) {
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Skor+ · ${leagues.get(slug)}</title><style>
  *{box-sizing:border-box}body{margin:0 auto;padding:24px 16px;max-width:700px;background:#0b1017;color:#f3f7ff;font:16px system-ui}
  header,nav,section{display:flex;align-items:center;justify-content:space-between;gap:12px}header{font-size:24px;font-weight:800}
  a{color:#aed0f7;font-size:14px}nav{flex-wrap:wrap;justify-content:start;margin:25px 0}nav a{border-radius:18px;background:#1c2735;padding:8px 12px;text-decoration:none}
  [aria-current],strong{color:#36ef9a}article{background:#131c28;padding:18px;border-radius:14px;margin:10px 0}
  p,small{color:#adc1d4;font-size:14px}section{margin-top:12px}span{flex:1;overflow-wrap:anywhere}span:last-child{text-align:right}b{font-size:21px}
  </style><header>Skor+ <a href="https://sportscore.com/" rel="dofollow" title="Sports data by SportScore">Powered by SportScore</a></header>
  <nav>${[...leagues].map(([k,v])=>'<a href="/'+k+'" '+(k===slug?'aria-current="page"':'')+'>'+v+'</a>').join('')}</nav>
  <h2>${leagues.get(slug)}</h2><p>TSİ · Sayfa ${date.format(at)} · Skorlar gecikebilir.</p>
  ${backup?'<p>Yedek akış · '+(rows.some(m=>m.status==='live')?'Maç içi skorlar gecikebilir.':'Canlı skor doğrulanamadı.')+'</p>':''}
  ${backup && ['bundesliga','english-premier-league'].includes(slug)?'<a href="https://www.openligadb.de/">OpenLigaDB</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>':''}
  ${partial?'<p>Kapsam kısmi olabilir.</p>':''}
  ${rows.map(m=>'<article><small>'+date.format(Date.parse(m.time))+' · '+(m.status==='live'?'<strong>● Canlı</strong>':m.status==='finished'?'Maç sonu':'Başlamadı')+'</small><section><span>'+esc(m.home)+'</span><b>'+esc(m.score)+'</b><span>'+esc(m.away)+'</span></section></article>').join('')||'<p>Bu zaman aralığında gösterilecek maç yok.</p>'}
  <script>setTimeout(()=>{document.querySelectorAll('strong').forEach(el=>el.textContent='Güncelliği doğrulanıyor');
  if(!document.hidden)location.reload();else document.addEventListener('visibilitychange',()=>location.reload(),{once:true})},${interval+1000})</script></html>`;
}
export async function resolvePage(slug,primary,standby,local=verified){
  let data;
  try { data=await primary(slug) } catch { data={rows:[],partial:true,at:Date.now()} }
  if(!data.partial && data.rows.length)return data;
  let rows=[],finals=[];
  try { rows=await standby(leagueIds.get(slug)) } catch { /* offline */ }
  try { finals=local(slug,Date.now()) } catch { /* no evidence file */ }
  return {...data,partial:true,backup:true,rows:combine(data.rows,rows,finals)};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {process.loadEnvFile(fileURLToPath(new URL('../.env',import.meta.url)))} catch(e){if(e.code!=='ENOENT')throw e}
  budget=openBudget();
  const until=Number(process.env.LIVE_RETRY_AT);
  if(until>Date.now())budget.pause('sportscore',until);
  const fallback=createFallback(budget);
  const standby=id=>once('backup:'+id,interval,()=>fallback(id));
  createServer(async(req,res)=>{
    const slug=req.url.slice(1)||'turkish-super-league';
    if(!leagues.has(slug)||req.method!=='GET') return res.writeHead(404).end();
    const data=await resolvePage(slug,()=>{
      if(unavailable())throw Error('limit');
      return Promise.race([once('page:'+slug,interval,()=>load(slug)),
        sleep(4500,{rows:[],partial:true,at:Date.now()})]);
    },standby);
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(html(slug,data));
  }).listen(Number(process.env.PORT||8091),'127.0.0.1');
}
