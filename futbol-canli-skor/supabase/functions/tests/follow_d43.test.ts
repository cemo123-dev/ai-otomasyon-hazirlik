import { followsMatch, nearestFollow } from '../../../src/lib/followSchedule.ts';
import { istanbulDayKey } from '../../../src/lib/days.ts';

const selection = { fixtures: new Set([100]), teams: new Set(['nba:2']) };
const base = { fixture_id:1, sport_type:'nba', home_team_id:1, away_team_id:2, kickoff_at:'2026-12-20T21:30Z', status_short:'NS' };
const days = new Map([['2026-12-20',0],['2026-12-21',1]]);
const now = Date.parse('2026-12-20T19:00Z');
Deno.test('D43 takipli takım, branş ayrımı ve doğrudan maç takibi',()=>{
  if(!followsMatch(base,selection) || followsMatch({...base,sport_type:'football'},selection) ||
    !followsMatch({...base,fixture_id:100,away_team_id:9},selection)) throw Error('takip');
});
Deno.test('D43 geçersiz, ertelenmiş, geçmiş, liste dışı ve yedek maçlar atlanır',()=>{
  const invalid=[{...base,status_short:'PST'}, {...base,kickoff_at:'?'}, {...base,kickoff_at:'2026-12-20T18:30Z'},
    {...base,backup_source:'openliga'}, {...base,kickoff_at:'2026-12-25T12:00Z'}];
  if(nearestFollow(invalid,selection,days,istanbulDayKey,now)) throw Error('geçersiz');
  const next=nearestFollow([...invalid,{...base,kickoff_at:'2026-12-21T19:00Z'},base],selection,days,istanbulDayKey,now);
  if(next?.match!==base||next.day!==1) throw Error('TSİ');
});
