import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { centreRow, competitions } from '@/lib/centreFeed';
import type { Match } from '@/lib/types';
import { CONFIG_ERROR, PREVIEW_MODE } from '@/lib/supabase';

const empty: Match[] = [];
export function useCentreFeed(enabled:boolean) {
  const [rows,setRows]=useState<Match[]>(empty);
  useFocusEffect(useCallback(()=>{
    if(!enabled || PREVIEW_MODE || CONFIG_ERROR) return;
    const pages = new Map<string,Match[]>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const requests = new Set<AbortController>();
    let generation=0;
    function later(fn:()=>void,ms:number) {
      const timer=setTimeout(()=>{timers.delete(timer);fn();},ms);
      timers.add(timer);
    }
    function publish() {
      const now=Date.now();
      setRows([...pages.values()].flat().filter(m=>m.status_short==='LIVE'
        ? now-Date.parse(m.updated_at!)<75000 : m.status_short!=='NS'||Date.parse(m.kickoff_at)>now));
    }
    async function poll(league:typeof competitions[number],pending=0) {
      const id=generation;
      const controller=new AbortController();
      requests.add(controller);
      const timeout=setTimeout(()=>controller.abort(),12000);
      const slug=league[0];
      let delay=75000;
      try {
        const res=await fetch(process.env.EXPO_PUBLIC_SUPABASE_URL!.trim()+'/functions/v1/live-centre?league='+slug,
          {signal:controller.signal});
        if(res.status===202) {
          delay=1000*2**Math.min(pending++,3);
          return;
        }
        if(!res.ok) return;
        const page=await res.json();
        if(id!==generation || !Array.isArray(page.rows)) return;
        pending=0;
        const now=Date.now();
        const matches:Match[]=page.rows.map((r:unknown)=>centreRow(league,r,page.at,now)).filter(Boolean);
        pages.set(slug,matches);
        publish();
        for(const m of matches) {
          const expiry=m.status_short==='LIVE'?Date.parse(m.updated_at!)+75000:Date.parse(m.kickoff_at);
          if(expiry>now && expiry-now<=80000) later(publish,expiry-now+2);
        }
        if(Number.isFinite(page.refreshMs)) delay=Math.max(1000,Math.min(76000,page.refreshMs));
        if(!matches.some(m=>m.status_short==='LIVE'||(m.status_short==='NS'&&Date.parse(m.kickoff_at)<now+300000))) delay=300000;
      } catch { /* The main list stays available during a centre outage. */ }
      finally {
        clearTimeout(timeout);
        requests.delete(controller);
        if(id===generation) later(()=>void poll(league,pending),delay);
      }
    }
    function stop() {
      generation++;
      timers.forEach(t=>clearTimeout(t));
      timers.clear();
      requests.forEach(c=>c.abort());
    }
    function start() {
      stop();
      publish();
      competitions.forEach((league,i)=>later(()=>void poll(league),i*250));
    }
    if(AppState.currentState!=='background') start();
    const listener=AppState.addEventListener('change',s=>s==='active'?start():stop());
    return ()=>{stop();listener.remove();};
  },[enabled]));
  return enabled?rows:empty;
}
