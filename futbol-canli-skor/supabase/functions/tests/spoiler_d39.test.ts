// Döngü 39: skor gizle — ayar okunmadan 'pending' (titreme yok), dolaylı sızıntı (dakika / ET / PEN / NBA uzatması)
// yerine nötr metinler. Çalıştırma: npm run test:functions
import { assertEquals } from 'jsr:@std/assert@1';
import { spoilerLiveLabel, spoilerState, spoilerStatusSpeech } from '../../../src/lib/spoiler.ts';

const m = (status_short: string, fixture_id = 1) => ({ fixture_id, status_short, home_score: 1, away_score: 1 });
const ns = { fixture_id: 2, status_short: 'NS', home_score: null, away_score: null };

Deno.test('spoilerState: okunmadan pending; kapalı show; açık hidden; açılan / skorsuz maç show', () => {
  assertEquals(spoilerState(false, false, new Set(), m('FT')), 'pending');
  assertEquals(spoilerState(true, false, new Set(), m('FT')), 'show');
  assertEquals(spoilerState(true, true, new Set(), m('FT')), 'hidden');
  assertEquals(spoilerState(true, true, new Set([1]), m('FT')), 'show');
  assertEquals(spoilerState(false, true, new Set(), ns), 'show');
});

Deno.test('spoilerLiveLabel: futbolda dakika / ET / PEN yerine "Canlı"; devre arası, askı, ara kalır', () => {
  for (const s of ['1H', '2H', 'ET', 'BT', 'P', 'LIVE']) assertEquals(spoilerLiveLabel(s, 'football'), 'Canlı', s);
  assertEquals(spoilerLiveLabel('HT', 'football'), 'İY');
  assertEquals(spoilerLiveLabel('SUSP', 'football'), 'Askı');
  assertEquals(spoilerLiveLabel('INT', 'football'), 'Ara');
});

Deno.test(`spoilerLiveLabel: NBA'de de her canlı maç "Canlı" (Döngü 40: çeyrek / saat uzatmayı ele veriyordu)`, () => {
  assertEquals(spoilerLiveLabel('LIVE', 'nba', 'Q3 04:12'), 'Canlı');
  assertEquals(spoilerLiveLabel('LIVE', 'nba', 'Q4 00:30'), 'Canlı');
  assertEquals(spoilerLiveLabel('LIVE', 'nba', 'UZ1 02:10'), 'Canlı');
  assertEquals(spoilerLiveLabel('HT', 'nba', 'Devre Arası'), 'Devre Arası');
});

Deno.test('spoilerStatusSpeech: dakika / çeyrek / uzatma söylenmez', () => {
  assertEquals(spoilerStatusSpeech('2H'), 'canlı');
  assertEquals(spoilerStatusSpeech('ET'), 'canlı');
  assertEquals(spoilerStatusSpeech('LIVE'), 'canlı');
  assertEquals(spoilerStatusSpeech('PEN'), 'maç sonu');
  assertEquals(spoilerStatusSpeech('HT'), 'devre arası');
});
