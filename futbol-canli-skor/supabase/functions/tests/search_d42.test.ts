import { searchCounts } from '../../../src/lib/search.ts';
import { istanbulDayKey } from '../../../src/lib/days.ts';

const row = {home_team:'İzmir',away_team:'Çorum',league_name:'Süper Lig',kickoff_at:'2026-12-19T20:30Z',status_short:'FT'};
const count = (rows:typeof row[], q='izmir corum') =>
  searchCounts(rows, q, '2026-12-20', istanbulDayKey, status => status === '1H');

Deno.test('D42: TSİ gece yarısı, çok sözcüklü arama ve eşleşme sayısı', () => {
  const rows=[row,{...row,kickoff_at:'2026-12-19T21:00Z'}, {...row,away_team:'Ankara'}];
  const dates=count(rows);
  if(dates.get('2026-12-19')!==1 || dates.get('2026-12-20')!==1) throw Error('gün');
  if(count(rows,'süper').get('2026-12-19')!==2 || count(rows,'!!!').size) throw Error('sorgu');
});
Deno.test('D42: dünden süren maç bugün de bulunur, bugünkü maç iki kez sayılmaz', () => {
  const dates=count([{...row,status_short:'1H'},{...row,status_short:'1H',kickoff_at:'2026-12-20T10:00Z'}]);
  if(dates.get('2026-12-20')!==2||dates.get('2026-12-19')!==1) throw Error('canlı');
});
