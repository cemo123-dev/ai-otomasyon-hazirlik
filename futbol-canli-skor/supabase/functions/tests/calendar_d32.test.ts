// Döngü 32 F8 "Takvime ekle": src/lib/calendar.ts (saf) — görünürlük, UTC biçimi, süre, özel karakter kodlama.
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  buildCalendarUrl,
  CALENDAR_BASE,
  calendarDetails,
  calendarUtc,
  canAddToCalendar,
  type CalendarMatch,
} from '../../../src/lib/calendar.ts';

const NOW = Date.parse('2026-12-11T09:00:00Z');
const PLAY = 'https://play.google.com/store/apps/details?id=com.skorplus.app';
const m = (o: Partial<CalendarMatch> = {}): CalendarMatch => ({
  sport_type: 'football',
  status_short: 'NS',
  kickoff_at: '2026-12-11T18:30:00+00:00',
  home_team: 'Galatasaray',
  away_team: 'Fenerbahçe',
  league_name: 'Süper Lig',
  ...o,
});
const params = (url: string) => new URL(url).searchParams;

Deno.test('d32 calendarUtc: Google biçimi YYYYMMDDTHHMMSSZ, ms atılır', () => {
  assertEquals(calendarUtc(Date.parse('2026-12-11T18:30:00Z')), '20261211T183000Z');
  assertEquals(calendarUtc(Date.parse('2026-01-02T03:04:05.678Z')), '20260102T030405Z');
  // ofsetli giriş UTC'ye çevrilir
  assertEquals(calendarUtc(Date.parse('2026-12-11T21:30:00+03:00')), '20261211T183000Z');
});

Deno.test('d32 canAddToCalendar: yalnız NS + gelecek; TBD, PST, canlı, biten, geçmiş, bozuk tarih yok', () => {
  assert(canAddToCalendar(m(), NOW));
  for (const s of ['TBD', 'PST', '1H', 'HT', 'FT', 'CANC', 'Q2'] as const) assert(!canAddToCalendar(m({ status_short: s }), NOW), s);
  assert(!canAddToCalendar(m({ kickoff_at: '2026-12-11T08:59:00Z' }), NOW)); // saati geçmiş NS (takılı)
  assert(!canAddToCalendar(m({ kickoff_at: '2026-12-11T09:00:00Z' }), NOW)); // tam şimdi
  assert(!canAddToCalendar(m({ kickoff_at: 'bozuk' }), NOW));
  assertEquals(buildCalendarUrl(m({ status_short: 'TBD' }), { nowMs: NOW }), null);
});

Deno.test('d32 buildCalendarUrl: futbol 2 sa, NBA 2,5 sa; dates ham "başZ/bitişZ"', () => {
  const fb = buildCalendarUrl(m(), { nowMs: NOW })!;
  assert(fb.startsWith(`${CALENDAR_BASE}?action=TEMPLATE&`));
  assert(fb.includes('&dates=20261211T183000Z/20261211T203000Z&'), fb);
  assertEquals(params(fb).get('dates'), '20261211T183000Z/20261211T203000Z');
  const nba = buildCalendarUrl(m({ sport_type: 'nba', kickoff_at: '2026-12-12T00:30:00Z', home_team: 'Capital Monarchs', away_team: 'Pacific Surfers' }), { nowMs: NOW })!;
  assertEquals(params(nba).get('dates'), '20261212T003000Z/20261212T030000Z'); // gece yarısını geçer
  assertEquals(params(nba).get('text'), '🏀 Capital Monarchs – Pacific Surfers');
  assertEquals(params(fb).get('text'), '⚽ Galatasaray – Fenerbahçe');
});

Deno.test('d32 özel karakter kodlama: & # + ? / % boşluk ve Türkçe harfler parametreyi bölmez', () => {
  const tricky = m({ home_team: 'Brighton & Hove #1', away_team: 'A+B? 50% / Şğİıöç', league_name: 'Lig & Kupa' });
  const url = buildCalendarUrl(tricky, { nowMs: NOW, playUrl: PLAY })!;
  const query = url.slice(url.indexOf('?') + 1);
  // ham sorguda kodlanmamış & yalnız 4 parametre ayırıcısı (action, text, dates, details)
  assertEquals(query.split('&').length, 4, query);
  assert(!/[ #+?]/.test(query.replace('?', '')), query);
  assert(query.includes('%20') && !query.includes('+'));
  const p = params(url);
  assertEquals(p.get('text'), '⚽ Brighton & Hove #1 – A+B? 50% / Şğİıöç');
  assertEquals([...p.keys()], ['action', 'text', 'dates', 'details']);
  const details = p.get('details')!;
  assert(details.includes('Lig & Kupa'));
  assert(details.endsWith(PLAY), details); // Play adresi ?id= ile bozulmadan
});

Deno.test('d32 details: uygulama adı, maç, TSİ saati; Play adresi yalnız play.google.com ise', () => {
  const d = calendarDetails(m(), PLAY);
  assertEquals(d.split('\n'), [
    'Galatasaray – Fenerbahçe',
    'Süper Lig',
    'Başlama: 11 Aralık 21:30 (TSİ)',
    '',
    'Canlı skor ve maç bildirimleri: Skor+',
    PLAY,
  ]);
  assert(!calendarDetails(m(), 'https://ornek.invalid/skorplus').includes('invalid'));
  assert(!calendarDetails(m(), null).includes('http'));
  assert(!calendarDetails(m({ league_name: null }), null).includes('null'));
  // TSİ gün devri: 22:00Z → ertesi gün 01:00
  assert(calendarDetails(m({ kickoff_at: '2026-12-31T22:00:00Z' }), null).includes('Başlama: 1 Ocak 01:00 (TSİ)'));
});
