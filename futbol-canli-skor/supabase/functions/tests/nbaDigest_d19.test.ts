// Döngü 19 test turu (Döngü 24): cümle sayacı ve askı tanıma kenarları. Saf mantık.
// BULGU vakaları `ignore: true` (düzeltilince açılır; docs/test-raporu.md Döngü 19).
import { assertEquals } from 'jsr:@std/assert@1';
import { recapSentences } from '../_shared/nbaDigest.ts';
import { suspendedReason } from '../_shared/quota.ts';

Deno.test('d19 1: cümle sayacı — tek harf kısaltması ve ondalık cümle sayılmaz', () => {
  assertEquals(recapSentences('Rockets kazandı. J. Smith 31 sayı attı.'), 2);
  assertEquals(recapSentences('Smith %34.5 isabetle oynadı. Rockets kazandı.'), 2);
  assertEquals(recapSentences('Rockets kazandı! Lakers geride kaldı. Smith 31 sayı attı.'), 3);
});

Deno.test({
  name: 'd19 2 (BULGU → düzeltildi D25): Türkçe sıra sayısı ("4. çeyrekte", "2. uzatmada") cümle sonu sayılmamalı',
  fn: () => {
    assertEquals(recapSentences('Rockets 4. çeyrekte farkı açtı. J. Smith 31 sayı attı.'), 2);
    assertEquals(recapSentences("Rockets, Lakers'ı 2. uzatmada 130-128 yendi. Smith 40 sayı attı."), 2);
    assertEquals(recapSentences('Rockets kazandı. A.J. Green 20 sayı attı.'), 2);
  },
});

Deno.test('d19 3: askı tanıma — yalnız "suspend" içeren access; diğer access/plan hataları askı değil', () => {
  const susp = 'Your account is suspended, check on https://dashboard.api-football.com.';
  assertEquals(suspendedReason({ errors: { access: susp } }), susp);
  assertEquals(suspendedReason({ access: susp }), susp);
  assertEquals(suspendedReason({ errors: { access: 'You are not subscribed to this API.' } }), null);
  assertEquals(suspendedReason({ errors: { token: 'Error/Missing application key.' } }), null);
  assertEquals(suspendedReason({ errors: { plan: 'Free plans do not have access to this season.' } }), null);
  assertEquals(suspendedReason({ errors: [], response: [{ fixture: { status: { long: 'Match Suspended' } } }] }), null);
  assertEquals(suspendedReason(null), null);
});

Deno.test('d25 1: cümle sayacı — Dr./Jr./Sr., baş harf zinciri, sıra sayısı; rakamla biten gerçek cümle yine sayılır', () => {
  assertEquals(recapSentences('Gary Payton Jr. 18 sayı attı. Rockets kazandı.'), 2);
  assertEquals(recapSentences('Dr. J tarzı smaçlar geldi. Rockets kazandı.'), 2);
  assertEquals(recapSentences('Rockets 3. ve 4. çeyrekte 30 sayı attı. A.J. Green 20 sayı ekledi.'), 2);
  assertEquals(recapSentences('Final skoru 112-105. Smith 31 sayı attı.'), 2); // rakam + nokta + BÜYÜK harf = cümle sonu
  assertEquals(recapSentences('Rockets 4. çeyrekte açıldı. Lakers geriledi. Smith 31 sayı attı.'), 3);
  assertEquals(recapSentences(''), 0);
});
