// Observe the actual production DOM. Optional reference file is a JSON array of
// {home,away,time,score,goalAt} with exact ISO timestamps, never inferred minutes.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { leagueIds } from '../supabase/functions/_shared/liveCore.mjs';
const [slug, duration='120', file]=process.argv.slice(2);
if (!leagueIds.has(slug) || !(Number(duration)>0 && Number(duration)<=150)) throw Error('Expected league slug, minutes (0–150), optional reference file');
const browser=await chromium.launch();
try {
  const page=await browser.newPage();
  await page.exposeFunction('recordScore', row=>{
    const refs=file?JSON.parse(readFileSync(file,'utf8')):[];
    const matches=refs.filter(r=>r.home===row.home && r.away===row.away && r.score===row.score &&
      Date.parse(r.time)===Date.parse(row.time) && Date.parse(r.goalAt)>=Date.parse(row.time) && Date.parse(r.goalAt)<=row.seen);
    const delayMs=row.change && matches.length===1?row.seen-Date.parse(matches[0].goalAt):null;
    console.log(JSON.stringify({...row,delayMs}));
  });
  await page.addInitScript(()=>{
    const previous=new Map();
    const original=window.fetch;
    window.fetch=async (...args)=>{
      const response=await original(...args);
      if (response.status===200 && String(args[0]).includes('live-centre?')) {
        const {rows}=await response.clone().json();
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          for(const {home,away,time,status,score} of rows) {
            const key=JSON.stringify([home,away,time]);
            if(status!=='live' && !(status==='finished' && previous.has(key))) continue;
            const displayed=[...document.querySelectorAll('article section')].some(s=>
              s.firstElementChild.textContent===home && s.lastElementChild.textContent===away && s.querySelector('b').textContent===score);
            if(!displayed || previous.get(key)===score) continue;
            window.recordScore({home,away,time,status,score,seen:Date.now(),change:previous.has(key)});
            previous.set(key,score);
          }
        }));
      }
      return response;
    };
  });
  await page.goto('https://skorplus-canli.expo.app/#'+slug);
  await page.waitForTimeout(Number(duration)*60000);
  console.log(JSON.stringify({slug,finished:true,liveCards:await page.locator('article.live').count(),message:await page.locator('p').first().innerText()}));
} finally { await browser.close(); }
