// Test turu 25 (Döngü 32 doğrulama): takvim bağlantısı kenar durumları (src/lib/calendar.ts). Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { buildCalendarUrl, calendarDetails } from '../../../src/lib/calendar.ts';

const NOW = Date.parse('2026-12-11T00:00:00Z');
const base = { status_short: 'NS', home_team: 'A', away_team: 'B', league_name: 'L' };
const q = (url: string) => new URL(url).searchParams;

Deno.test('d25 yıl sonu gece yarısı: 31 Ara 21:30Z → TSİ "1 Ocak 00:30", dates UTC kalır', () => {
  const u = buildCalendarUrl({ ...base, kickoff_at: '2026-12-31T21:30:00Z' }, { nowMs: NOW })!;
  assert(q(u).get('details')!.includes('Başlama: 1 Ocak 00:30 (TSİ)'));
  assertEquals(q(u).get('dates'), '20261231T213000Z/20261231T233000Z');
});

Deno.test('d25 ay sonu: 28 Şub 22:00Z → "1 Mart 01:00"; NBA bitiş ertesi gün UTC', () => {
  const u = buildCalendarUrl({ ...base, sport_type: 'nba', kickoff_at: '2027-02-28T22:00:00Z' }, { nowMs: NOW })!;
  assert(q(u).get('details')!.includes('1 Mart 01:00'));
  assertEquals(q(u).get('dates'), '20270228T220000Z/20270301T003000Z');
});

Deno.test('d25 emoji + & # + Türkçe: parametreler tek parça, çözülünce aynı; URL < 2000', () => {
  const m = { ...base, home_team: 'Göztepe & Şişli #1 🔥', away_team: 'Çaykur Rizespor + İğdır?', league_name: 'Süper Lig / Türkiye %100', kickoff_at: '2026-12-12T17:00:00Z' };
  const u = buildCalendarUrl(m, { nowMs: NOW, playUrl: 'https://play.google.com/store/apps/details?id=com.x&referrer=a%26b' })!;
  const p = q(u);
  assertEquals([...p.keys()], ['action', 'text', 'dates', 'details']);
  assertEquals(p.get('text'), '⚽ Göztepe & Şişli #1 🔥 – Çaykur Rizespor + İğdır?');
  assertEquals(p.get('details'), calendarDetails(m, 'https://play.google.com/store/apps/details?id=com.x&referrer=a%26b'));
  assert(!u.includes('#'), 'ham # parça (fragment) açmamalı');
  assert(u.length < 2000, `uzunluk ${u.length}`);
});

Deno.test('d25 sınır: başlama anı = şimdi → düğme yok (ko > now)', () => {
  assertEquals(buildCalendarUrl({ ...base, kickoff_at: new Date(NOW).toISOString() }, { nowMs: NOW }), null);
});
