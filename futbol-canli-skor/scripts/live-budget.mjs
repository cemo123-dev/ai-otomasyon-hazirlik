import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const interval = 75000;
export const windowMs = 140 * 60000;
export const limit = 8000;
export function estimate(matches,seconds=interval/1000) {
  const discovery=(114+6)*8;
  const perGame=Math.floor(windowMs/(seconds*1000))+1;
  const total=discovery+matches*perGame;
  return {matches,seconds,discovery,perGame,total,headroom:limit-total};
}

export function openBudget(path) {
  if(!path){
    const dir=join(process.env.LOCALAPPDATA || homedir(),'SkorPlus');
    mkdirSync(dir,{recursive:true});
    path=join(dir,'live-quota.sqlite');
  }
  const db=new DatabaseSync(path);
  db.exec(`pragma busy_timeout=2000;
    create table if not exists calls (at integer not null);
    create index if not exists calls_time on calls(at);
    create table if not exists pauses(provider text primary key, until_ms integer not null);`);
  const count=db.prepare('select count(*) as n from calls where at>?');
  const paused=db.prepare('select until_ms from pauses where provider=?');
  const remaining=(now=Date.now())=>Math.max(0,limit-count.get(now-86400000).n);
  const blocked=(name,now=Date.now())=>(paused.get(name)?.until_ms??0)>now;
  return {
    remaining,blocked,
    pause(name,until){
      db.prepare('insert into pauses values(?,?) on conflict(provider) do update set until_ms=max(until_ms,excluded.until_ms)').run(name,until);
    },
    reserve(now=Date.now()){
      db.exec('begin immediate');
      try {
        db.prepare('delete from calls where at<=?').run(now-86400000);
        const ok=!blocked('sportscore',now) && remaining(now)>0;
        if(ok) db.prepare('insert into calls values(?)').run(now);
        db.exec('commit');
        return ok;
      } catch(e) { db.exec('rollback'); throw e }
    },
    close(){db.close()}
  };
}
export function backoff(value,now=Date.now(),minimum=900000){
  const ms=/^\d+$/.test(value??'') ? Number(value)*1000 : Date.parse(value)-now;
  return now+Math.max(minimum,Number.isFinite(ms)?ms:0);
}
