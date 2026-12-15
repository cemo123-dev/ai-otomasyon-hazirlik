// Döngü 33 F14 taşıma kodu: src/lib/transfer.ts (saf) — biçim, normalleştirme, yanıt ayrıştırma, metinler.
// Sunucu kuralları PGlite'ta (supabase/sql-tests/chain_0001_0017.pglite.mjs 6s). Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  formatTransferTyping,
  groupTransferCode,
  hasForeignTransferChar,
  isValidTransferCode,
  normalizeTransferInput,
  parseTransferCreate,
  parseTransferRedeem,
  TRANSFER_ALPHABET,
  transferExpiryLabel,
  transferRedeemText,
} from '../../../src/lib/transfer.ts';

Deno.test('d33 alfabe: 31 karakter, karışanlar (0 1 I L O) yok; sunucu alfabesiyle aynı', async () => {
  assertEquals(TRANSFER_ALPHABET.length, 31);
  for (const ch of '01ILO') assert(!TRANSFER_ALPHABET.includes(ch), ch);
  const sql = await Deno.readTextFile(new URL('../../migrations/0031_follow_transfer.sql', import.meta.url));
  assert(sql.includes(`'${TRANSFER_ALPHABET}'`));
  assert(sql.includes("'^[A-HJKMNP-Z2-9]{10}$'")); // Döngü 34: 10 karakter
  assert(sql.includes('generate_series(0, 9)'));
});

Deno.test('d33/d34 normalleştirme ve doğrulama: harf, boşluk, tire duyarsız; 10 karakter', () => {
  assertEquals(normalizeTransferInput(' abcde-fghjk '), 'ABCDEFGHJK');
  assert(isValidTransferCode('abcde-fghjk'));
  assert(isValidTransferCode('KARTA 23456'));
  assert(!isValidTransferCode('ABCD-EFGH')); // eski 8 karakter artık geçersiz
  assert(!isValidTransferCode('ABCDEFGHJKM'));
  assert(!isValidTransferCode('ABCDE-FGHJ1'));
  assert(!isValidTransferCode('ABCDE-FGHJI'));
  assert(hasForeignTransferChar('ab0'));
  assert(!hasForeignTransferChar('abc-d'));
});

Deno.test('d34 gösterim: "ABCDE-FGHJK"; yazarken tire kendiliğinden, en çok 10 karakter', () => {
  assertEquals(groupTransferCode('ABCDEFGHJK'), 'ABCDE-FGHJK');
  assertEquals(groupTransferCode('ABC'), 'ABC');
  assertEquals(formatTransferTyping('abcde'), 'ABCDE');
  assertEquals(formatTransferTyping('abcdef'), 'ABCDE-F');
  assertEquals(formatTransferTyping('ABCDE-FGHJKMN'), 'ABCDE-FGHJK');
  assertEquals(formatTransferTyping('ABCDE-'), 'ABCDE');
});

Deno.test('d33 yanıt ayrıştırma: bilinmeyen durum invalid; sayılar güvenli', () => {
  assertEquals(parseTransferRedeem({ status: 'ok', teams: 2, matches: 3, prefs: true }), { status: 'ok', teams: 2, matches: 3, prefs: true });
  assertEquals(parseTransferRedeem({ status: 'ok', teams: -1, matches: 'x' }), { status: 'ok', teams: 0, matches: 0, prefs: false });
  assertEquals(parseTransferRedeem({ status: 'garip' }), { status: 'invalid' });
  assertEquals(parseTransferRedeem(null), { status: 'invalid' });
  assertEquals(parseTransferRedeem({ status: 'expired' }), { status: 'expired' });
  assertEquals(parseTransferCreate({ status: 'ok', code: 'ABCDEFGHJK', expires_at: '2026-12-12T02:00:00Z' }),
    { status: 'ok', code: 'ABCDEFGHJK', expiresAt: '2026-12-12T02:00:00Z' });
  assertEquals(parseTransferCreate({ status: 'ok', code: 'ABCDEFGH', expires_at: '2026-12-12T02:00:00Z' }), { status: 'unavailable' });
  assertEquals(parseTransferRedeem({ status: 'busy' }), { status: 'busy' });
  assertEquals(parseTransferCreate({ status: 'ok', code: 'ABC', expires_at: 'x' }), { status: 'unavailable' });
  assertEquals(parseTransferCreate({ status: 'rate_limited' }), { status: 'rate_limited' });
});

Deno.test('d33 metinler: "taşı" dili; yedek / bulut / güvende / Pro taşınır yok', () => {
  const ok = transferRedeemText({ status: 'ok', teams: 2, matches: 5, prefs: true });
  assertEquals(ok, {
    tone: 'ok',
    text: 'Takiplerin bu telefona taşındı: 2 takım, 5 maç ve bildirim ayarların. Eski telefon da takipleri tutmaya devam eder.',
  });
  assertEquals(
    transferRedeemText({ status: 'ok', teams: 0, matches: 1, prefs: false }).text,
    'Takiplerin bu telefona taşındı: 0 takım, 1 maç. Eski telefon da takipleri tutmaya devam eder.',
  );
  assert(transferRedeemText({ status: 'busy' }).text.includes('geçici olarak kapalı'));
  const all = (['ok', 'invalid', 'expired', 'used', 'self', 'rate_limited', 'busy', 'unavailable', 'unauthenticated'] as const)
    .map((s) => transferRedeemText({ status: s }).text).join(' ');
  assert(!/yedek|bulut|güvende|Pro.*taşın/i.test(all), all);
  assertEquals(transferRedeemText({ status: 'rate_limited' }).tone, 'error');
  assert(transferRedeemText({ status: 'expired' }).text.includes('süresi dolmuş'));
});

Deno.test('d33 son geçerlilik etiketi TSİ, eksiz saat', () => {
  assertEquals(transferExpiryLabel('2026-12-12T02:30:00Z'), 'Son geçerlilik: 12 Aralık 05:30 (TSİ)');
  assertEquals(transferExpiryLabel('2026-12-31T22:00:00Z'), 'Son geçerlilik: 1 Ocak 01:00 (TSİ)');
  assertEquals(transferExpiryLabel('bozuk'), '24 saat geçerli');
});
