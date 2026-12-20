// Test turu 29 (Döngü 36 doğrulama): teamWeek kenar durumları. Çalıştırma: npm run test:functions
import { assertEquals } from 'jsr:@std/assert@1';
import { teamWeekView } from '../../../src/lib/teamWeek.ts';

const NOW = Date.parse('2026-12-14T09:00:00Z');
const row = (o: Record<string, unknown>) => ({
  fixture_id: 1, sport_type: 'football', kickoff_at: '2026-12-12T17:00:00Z', status_short: 'FT',
  home_team: 'Ev', away_team: 'Dep', home_score: 1, away_score: 2, home_team_id: 10, away_team_id: 20, ...o,
});

Deno.test('d29 deplasman yönü: deplasman takımı 2-1 kazandı → G, gf 2 ga 1', () => {
  const v = teamWeekView({ name: 'Dep', id: 20 }, [row({})], NOW);
  assertEquals(v.kind === 'ok' ? [v.week.items[0].result, v.week.goalsFor, v.week.goalsAgainst] : v.kind, ['G', 2, 1]);
});

Deno.test('d29 AET skoru uzatmayı içerir → G', () => {
  const v = teamWeekView({ name: 'Ev', id: 10 }, [row({ status_short: 'AET', home_score: 3, away_score: 2 })], NOW);
  assertEquals(v.kind === 'ok' ? v.week.items[0].result : v.kind, 'G');
});

// BULGU d29 1 (P3): PEN — goals penaltıları içermez; sonuç "B" kalır, Döngü 37'den beri pen: true → gösterim "B (pen.)"
Deno.test('d29 PEN: 1-1 (pen) → B (penaltı sonucu sayılmaz)', () => {
  const v = teamWeekView({ name: 'Ev', id: 10 }, [row({ status_short: 'PEN', home_score: 1, away_score: 1 })], NOW);
  assertEquals(v.kind === 'ok' ? v.week.items[0].result : v.kind, 'B');
});

// BULGU d29 2 (P3) — Döngü 38 (test turu 30): izlenen takımın kimliği varsa ad yedeği YOK (aynı adlı takım riski)
Deno.test('d29 tek taraf kimliksiz: kimlikli takım adla eşleşmez → hidden (Döngü 38 kuralı)', () => {
  const v = teamWeekView({ name: 'Dep', id: 20 }, [row({ away_team_id: null })], NOW);
  assertEquals(v.kind, 'hidden');
});

Deno.test('d29 kimliksiz takım referansı adla eşleşir', () => {
  const v = teamWeekView({ name: 'Dep', id: null }, [row({ away_team_id: null })], NOW);
  assertEquals(v.kind === 'ok' ? v.week.items[0].result : v.kind, 'G');
});
