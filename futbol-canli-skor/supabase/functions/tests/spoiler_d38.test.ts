// Döngü 38: N5 "Skor gizle" saf kısmı (src/lib/spoiler.ts) + test turu 30 P3 (aramada ß → ss).
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { hasScoreInfo, isSpoilerHidden, parseSpoilerSetting, SPOILER_KEY } from '../../../src/lib/spoiler.ts';
import { foldSearch, matchesSearch, searchTokens } from '../../../src/lib/search.ts';

const m = (status_short: string, home_score: number | null = null, away_score: number | null = null, fixture_id = 1) => ({
  fixture_id,
  status_short,
  home_score,
  away_score,
});

Deno.test('spoiler: anahtar ve ayar okuma (yalnız "1" açık)', () => {
  assertEquals(SPOILER_KEY, 'skor.spoiler.v1');
  assert(parseSpoilerSetting('1'));
  for (const raw of ['0', '', 'true', null, undefined]) assert(!parseSpoilerSetting(raw));
});

Deno.test('spoiler: skor bilgisi — başlamamış maçta yok, canlı / biten / ABD-AWD-WO / dolu skorda var', () => {
  assert(!hasScoreInfo(m('NS')));
  assert(!hasScoreInfo(m('TBD')));
  assert(!hasScoreInfo(m('PST')));
  for (const s of ['1H', 'HT', '2H', 'ET', 'P', 'FT', 'AET', 'PEN', 'LIVE', 'ABD', 'AWD', 'WO']) assert(hasScoreInfo(m(s)), s);
  // NBA durumları LIVE / FT (çeyrek status_detail'da). Durum bilinmese de skor alanı doluysa gizlenir (sızıntı yok)
  assert(hasScoreInfo(m('XYZ', 0, null)));
  assert(hasScoreInfo(m('SUSP', 1, 1)));
});

Deno.test('spoiler: gizli = ayar açık ∧ maç açılmamış ∧ skor bilgisi var', () => {
  const ft = m('FT', 2, 1, 7);
  assert(!isSpoilerHidden(false, new Set(), ft));
  assert(isSpoilerHidden(true, new Set(), ft));
  assert(!isSpoilerHidden(true, new Set([7]), ft));
  assert(isSpoilerHidden(true, new Set([8]), ft));
  assert(!isSpoilerHidden(true, new Set(), m('NS', null, null, 7)));
});

Deno.test('arama: ß → ss ve diğer Latin harfleri (test turu 30 P3)', () => {
  assertEquals(foldSearch('Straße'), 'strasse');
  assertEquals(foldSearch('STRASSE'), 'strasse');
  const row = (home_team: string) => ({ home_team, away_team: 'Rakip', league_name: 'Lig' });
  assert(matchesSearch(row('FC Straße 04'), searchTokens('strasse')));
  assert(matchesSearch(row('FC Strasse 04'), searchTokens('Straße')));
  assert(matchesSearch(row('FC København'), searchTokens('kobenhavn')));
});
