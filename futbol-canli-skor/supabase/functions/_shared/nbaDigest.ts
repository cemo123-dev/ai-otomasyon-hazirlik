// F1 — Sabah NBA özeti ("Gece ne oldu?"). Saf mantık: I/O yok, API yok (docs/inovasyon-onerileri.md §0.9.5).
// Push metni yalnız DB sayılarından kurulur (AI metni push'a GİRMEZ: bildirimde AI etiketi / "Hata bildir" yok, F7).
// Gemini özeti yalnız uygulama içinde gösterilir; sayı bekçisi + futbol terimi bekçisinden geçmeyen özet atılır.
import { hasFootballTerm } from './sportTerms.ts';

export type BoxLine = {
  name: string;
  team: 'home' | 'away';
  minutes: number | null;
  points: number;
  rebounds: number;
  assists: number;
  fgm: number;
  fga: number;
};

export type DigestGame = {
  fixture_id: number;
  home_team: string;
  away_team: string;
  home_team_id: number | null;
  away_team_id: number | null;
  home_score: number | null;
  away_score: number | null;
  status_short: string;
  period: number | null;
  kickoff_at: string;
  box_score: BoxLine[] | null;
  period_scores: { home: number[]; away: number[] } | null;
};

const HOUR = 3_600_000;
/** TSİ = Europe/Istanbul; 2016'dan beri sabit UTC+3 (yaz saati yok). dayKey Intl ile ayrıca Europe/Istanbul'dan okunur. */
export const TSI_TZ = 'Europe/Istanbul';
const TSI_OFFSET_H = 3;
/** Gece penceresi TSİ öğlen → öğlen: [dün 12:00 TSİ, bugün 12:00 TSİ) */
const WINDOW_EDGE_TSI_H = 12;

export const DIGEST_TITLE = 'Gece ne oldu?';
export const BODY_MAX = 178;
export const RECAP_MAX = 280;
const NO_BOX = 'Box score hazır olunca maç ekranında.';

/** TSİ takvim günü (YYYY-MM-DD) */
export function tsiDay(nowMs: number): string {
  return new Date(nowMs).toLocaleDateString('en-CA', { timeZone: TSI_TZ });
}

/**
 * Gece penceresi (R-e, Döngü 14): gün AÇIKÇA TSİ (Europe/Istanbul) takvim günüdür, UTC günü değil.
 * dayKey = şimdinin TSİ günü; pencere [dayKey−1 12:00 TSİ, dayKey 12:00 TSİ) = [dayKey−1 09:00Z, dayKey 09:00Z).
 * Örn. 10 Ara 06:05Z (09:05 TSİ) ve 9 Ara 21:30Z (10 Ara 00:30 TSİ) → ikisi de 9 Ara 09:00Z – 10 Ara 09:00Z.
 * Elle 21:00–24:00 UTC çalıştırmada pencere kaymaz (TSİ günü zaten ertesi gündür; bitmemiş maç FT değildir).
 */
export function digestWindow(nowMs: number): { fromIso: string; toIso: string; dayKey: string } {
  const dayKey = tsiDay(nowMs);
  const [y, m, d] = dayKey.split('-').map(Number);
  const toMs = Date.UTC(y, m - 1, d, WINDOW_EDGE_TSI_H - TSI_OFFSET_H);
  return { fromIso: new Date(toMs - 24 * HOUR).toISOString(), toIso: new Date(toMs).toISOString(), dayKey };
}

/** Geçiş: gövdede 1/2 varsa o; yoksa UTC dakikası < 25 → 1 (06:05), değilse 2 (06:35) */
export function digestPass(nowMs: number, bodyPass?: unknown): 1 | 2 {
  if (bodyPass === 1 || bodyPass === 2) return bodyPass;
  return new Date(nowMs).getUTCMinutes() < 25 ? 1 : 2;
}

const hasScore = (g: DigestGame) => Number.isFinite(g.home_score) && Number.isFinite(g.away_score) && g.home_score !== null && g.away_score !== null;
const hasBox = (g: DigestGame) => Array.isArray(g.box_score) && g.box_score.length > 0;
const isOt = (g: DigestGame) => (g.period ?? 0) > 4;
const byKickoff = (a: DigestGame, b: DigestGame) => a.kickoff_at.localeCompare(b.kickoff_at) || a.fixture_id - b.fixture_id;

/** "Rockets 112-105 Lakers (UZ)"; skor yoksa null (maç atlanır) */
export function scoreLine(g: DigestGame): string | null {
  if (!hasScore(g)) return null;
  return `${g.home_team} ${g.home_score}-${g.away_score} ${g.away_team}${isOt(g) ? ' (UZ)' : ''}`;
}

/** "Jalen Green" → "J. Green"; tek kelime aynen */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const fgPctOf = (l: BoxLine) => (num(l.fga) > 0 ? Math.round((num(l.fgm) / num(l.fga)) * 100) : null);
/** Kararlı sıra: sayı ↓, dakika ↑ (daha verimli), ad ↑ */
const scorerOrder = (a: BoxLine, b: BoxLine) =>
  num(b.points) - num(a.points) || num(a.minutes) - num(b.minutes) || a.name.localeCompare(b.name);

export function topScorer(box: BoxLine[] | null): { name: string; points: number; fgPct: number | null } | null {
  if (!Array.isArray(box) || !box.length) return null;
  const best = [...box].filter((l) => l && typeof l.name === 'string').sort(scorerOrder)[0];
  if (!best) return null;
  return { name: shortName(best.name), points: num(best.points), fgPct: fgPctOf(best) };
}

/** Aksan ve büyük/küçük harf duyarsız ("Şengün" = "Sengun"; Türkçe ı/İ dahil) */
export function foldName(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Öne çıkan oyuncu satırları (app_config.nba_featured_players); 0 dk oynayan yok */
export function featuredLines(games: DigestGame[], featured: string[]): string[] {
  const want = new Set((featured ?? []).filter((x) => typeof x === 'string' && x.trim()).map(foldName));
  if (!want.size) return [];
  const out: string[] = [];
  for (const g of games) {
    for (const l of g.box_score ?? []) {
      if (!l || typeof l.name !== 'string' || !want.has(foldName(l.name))) continue;
      if (!(num(l.minutes) > 0)) continue;
      out.push(`${shortName(l.name)}: ${num(l.points)} sayı, ${num(l.rebounds)} ribaund, ${num(l.assists)} asist`);
    }
  }
  return [...new Set(out)];
}

/** Kullanıcının takımlarının maçları (ev ya da deplasman), başlama sırasıyla */
export function userGames(games: DigestGame[], followed: Set<number>): DigestGame[] {
  return games
    .filter((g) => (g.home_team_id !== null && followed.has(g.home_team_id)) || (g.away_team_id !== null && followed.has(g.away_team_id)))
    .sort(byKickoff);
}

/**
 * Geçiş 1: maçların HEPSİ FT + box'lı + skorlu ise liste, değilse null (beklet).
 * Geçiş 2 (son): FT + skorlu olanlar (box yoksa da); hiç yoksa [].
 */
export function readyForPass(games: DigestGame[], pass: 1 | 2): DigestGame[] | null {
  const ft = games.filter((g) => g.status_short === 'FT' && hasScore(g)).sort(byKickoff);
  if (pass === 1) {
    if (!games.length || ft.length !== games.length || !ft.every(hasBox)) return null;
    return ft;
  }
  return ft;
}

/** Push başlığı + gövdesi (deterministik). Hiç skorlu maç yoksa null. */
export function buildDigest(
  games: DigestGame[],
  featured: string[],
): { title: string; body: string; fixtureIds: number[]; primaryFixtureId: number } | null {
  const list = games.filter(hasScore).sort(byKickoff);
  if (!list.length) return null;
  const lines = list.map((g) => scoreLine(g)!);
  let tail: string;
  if (list.length === 1) {
    const top = hasBox(list[0]) ? topScorer(list[0].box_score) : null;
    tail = top ? `En skorer: ${top.name} ${top.points} sayı${top.fgPct !== null ? ` (FG% ${top.fgPct})` : ''}.` : NO_BOX;
  } else {
    tail = list.every(hasBox) ? "Ayrıntı Box Score'da." : NO_BOX;
  }
  const feat = featuredLines(list, featured);
  let body = `${lines.join(' · ')}. ${tail}${feat.length ? ` · ${feat.join(' · ')}.` : ''}`;
  if (body.length > BODY_MAX) body = `${lines.join(' · ')}. ${tail}`;
  if (body.length > BODY_MAX) {
    body = '';
    for (let k = lines.length - 1; k >= 1; k--) {
      const b = `${lines.slice(0, k).join(' · ')} +${lines.length - k} maç`;
      if (b.length <= BODY_MAX) {
        body = b;
        break;
      }
    }
    // Tek maçta " +0 maç" eklenmez (Döngü 15 bulgu 5)
    if (!body) {
      body = lines.length === 1
        ? `${lines[0].slice(0, BODY_MAX - 1)}…`
        : `${lines[0].slice(0, BODY_MAX - 10)}… +${lines.length - 1} maç`;
    }
  }
  return { title: DIGEST_TITLE, body, fixtureIds: list.map((g) => g.fixture_id), primaryFixtureId: list[0].fixture_id };
}

// ─────────────────────────────────────────────── Gemini özeti (uygulama içi; AI etiketli, "Hata bildir"li)

export const RECAP_SYSTEM = [
  'Sen bir NBA maç özeti yazarısın. Türkçe yaz.',
  'En fazla 2 cümle ve 220 karakter. Üçüncü cümle yazma (fazlası reddedilir, şablon gösterilir).',
  'YALNIZ verilen sayılar: girdide olmayan hiçbir sayı, istatistik, yüzde ya da tarih yazma; hesap yapma.',
  'Basketbol dili kullan (sayı, ribaund, asist, çeyrek, uzatma). Futbol terimi kullanma (gol, kale, forvet, devre arası vb.).',
  'Bahis, oran, tahmin yok. "canlı", "anlık", "hemen" kelimelerini kullanma.',
  'Oyuncular hakkında yargı, eleştirme ya da övgü sıfatı yok; yalnız ne olduğunu anlat.',
  'Yanıt: {"recap": "..."}',
].join('\n');

export const RECAP_SCHEMA = {
  type: 'object',
  properties: { recap: { type: 'string' } },
  required: ['recap'],
};

function topTwo(box: BoxLine[] | null, team: 'home' | 'away'): BoxLine[] {
  return (box ?? []).filter((l) => l && l.team === team && typeof l.name === 'string').sort(scorerOrder).slice(0, 2);
}

/** Kompakt JSON: yalnız herkese açık maç verisi (kullanıcı verisi yok) */
export function recapInput(g: DigestGame): string {
  const scorer = (l: BoxLine) => ({
    name: l.name,
    pts: num(l.points),
    reb: num(l.rebounds),
    ast: num(l.assists),
    fg: `${num(l.fgm)}/${num(l.fga)}`,
  });
  return JSON.stringify({
    home: g.home_team,
    away: g.away_team,
    score: [g.home_score, g.away_score],
    quarters: g.period_scores ? { home: g.period_scores.home, away: g.period_scores.away } : null,
    overtime: isOt(g),
    home_top: topTwo(g.box_score, 'home').map(scorer),
    away_top: topTwo(g.box_score, 'away').map(scorer),
  });
}

/**
 * Özette geçebilecek tüm tam sayılar (R-d, Döngü 14): skorlar, fark, toplam, çeyrek skorları, devre (ilk/ikinci yarı)
 * toplamları, çeyrek sıra numaraları, uzatma sayısı, ilk 2 skorerin sayı/ribaund/asist/isabet/deneme ve FG%.
 */
export function allowedNumbers(g: DigestGame): Set<number> {
  const s = new Set<number>();
  const add = (n: unknown) => {
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) s.add(Math.round(n));
  };
  add(g.home_score);
  add(g.away_score);
  if (hasScore(g)) {
    add(Math.abs(g.home_score! - g.away_score!));
    add(g.home_score! + g.away_score!);
  }
  const ps = g.period_scores;
  for (const side of [ps?.home, ps?.away]) {
    if (!Array.isArray(side)) continue;
    side.forEach(add);
    const sum = (a: number[]) => a.reduce((x, y) => x + num(y), 0);
    if (side.length >= 2) add(sum(side.slice(0, 2)));
    if (side.length >= 4) add(sum(side.slice(2, 4)));
  }
  if (Array.isArray(ps?.home) && Array.isArray(ps?.away)) {
    ps!.home.forEach((h, i) => add(Math.abs(num(h) - num(ps!.away[i]))));
  }
  // Takım adındaki sayılar ("Philadelphia 76ers" → 76; Döngü 15 bulgu 3)
  for (const name of [g.home_team, g.away_team]) for (const m of String(name ?? '').matchAll(/\d+/g)) add(Number(m[0]));
  const periods = Math.max(4, g.period ?? 0, ps?.home?.length ?? 0);
  for (let i = 1; i <= periods; i++) add(i);
  if (isOt(g)) add(g.period! - 4);
  for (const l of [...topTwo(g.box_score, 'home'), ...topTwo(g.box_score, 'away')]) {
    [l.points, l.rebounds, l.assists, l.fgm, l.fga].forEach(add);
    const pct = fgPctOf(l);
    if (pct !== null) add(pct);
  }
  return s;
}

/** Bahis / zaman vaadi kelimeleri (küçük harfe çevrilmiş metinde). "oranı" (isabet oranı) serbest; "oran(lar)" değil. */
const BANNED = /(?<!\p{L})(bahis\p{L}*|iddaa\p{L}*|kupon\p{L}*|oran|oranlar\p{L}*|canlı\p{L}*|anlık\p{L}*|hemen)(?!\p{L})/u;

/**
 * Kırpar ve denetler; geçmezse null (→ fallbackRecap). Sayı bekçisi: işaretsiz \d+ (skor tireleri "112-105" iki sayı,
 * "%52" 52); ondalık ("52,4") tabanı ya da yuvarlanmışı izinli olmalı. Türkçe sayı sözcükleri ve atıf hatası
 * yakalanmaz (bilinen sınır: AI etiketi + "Hata bildir").
 */
export const RECAP_MAX_SENTENCES = 2;
/** Cümle sonu sayılmayan kısaltmalar (nokta dahil değil; büyük/küçük harf duyarsız) */
const NON_TERMINAL_ABBR = /(?:^|[\s(])(?:dr|jr|sr|mr|st|vs|no)$/i;

/**
 * Cümle sayısı (Döngü 24; Döngü 25 / test-raporu Döngü 19 bulgu 1): boşluk ya da metin sonundan önceki . ! ? … sayılır.
 * Sayılmayanlar: tek büyük harf ve baş harf zincirleri ("J.", "A.J."), "Dr." / "Jr." / "Sr." gibi kısaltmalar ve
 * önünde rakam olup ardından küçük harf gelen nokta (Türkçe sıra sayısı: "4. çeyrekte", "2. uzatmada").
 * Ondalık sayı ("34.5") boşluk almadığı için zaten sayılmaz. Hiç işaret yoksa ve metin doluysa 1.
 */
export function recapSentences(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  let n = 0;
  for (const m of t.matchAll(/[.!?…]+(?=\s|$)/gu)) {
    const i = m.index!;
    const before = t.slice(0, i);
    const after = t.slice(i + m[0].length);
    if (m[0] === '.') {
      // baş harf ya da baş harf zinciri: "J." / "A.J." (önceki karakter tek büyük harf; onun önü başlangıç, boşluk, "(" ya da ".")
      if (/(?:^|[\s(.])\p{Lu}$/u.test(before)) continue;
      if (NON_TERMINAL_ABBR.test(before)) continue;
      // sıra sayısı: rakam + nokta + küçük harfle devam
      if (/\d$/.test(before) && /^\s+\p{Ll}/u.test(after)) continue;
    }
    n++;
  }
  return n || 1;
}

export function validateRecap(text: unknown, g: DigestGame): string | null {
  if (typeof text !== 'string') return null;
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t || t.length > RECAP_MAX) return null;
  // Döngü 24 (tasarım tur 10): en çok 2 cümle (kart 5 satır gösterir). "J. Smith" gibi tek harf kısaltması cümle sayılmaz
  if (recapSentences(t) > RECAP_MAX_SENTENCES) return null;
  if (hasFootballTerm(t)) return null;
  if (BANNED.test(t.toLocaleLowerCase('tr'))) return null;
  const allowed = allowedNumbers(g);
  for (const m of t.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const v = Number(m[0].replace(',', '.'));
    if (!allowed.has(Math.floor(v)) && !allowed.has(Math.round(v))) return null;
  }
  return t;
}

/** Deterministik yedek özet ("Rockets, Lakers karşısında 112-105 kazandı. En skorer J. Smith (31 sayı).") */
export function fallbackRecap(g: DigestGame): string {
  if (!hasScore(g)) return `${g.home_team} - ${g.away_team} maçı tamamlandı.`;
  const h = g.home_score!;
  const a = g.away_score!;
  let s: string;
  if (h === a) {
    s = `${g.home_team} ${h}-${a} ${g.away_team}.`;
  } else {
    const [w, l, ws, ls] = h > a ? [g.home_team, g.away_team, h, a] : [g.away_team, g.home_team, a, h];
    s = `${w}, ${l} karşısında ${ws}-${ls} kazandı${isOt(g) ? ' (uzatmada)' : ''}.`;
  }
  const top = hasBox(g) ? topScorer(g.box_score) : null;
  if (top) s += ` En skorer ${top.name} (${top.points} sayı).`;
  return s.slice(0, RECAP_MAX);
}

/** 0023 anlamı: sayı değilse varsayılan, ≤ 0 → 0 (Gemini kapalı, yalnız şablon) */
export function parseCap(v: unknown, def: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return def;
  return v <= 0 ? 0 : Math.floor(v);
}

/**
 * matches'te `period` kolonu YOK (0003: period_scores + status_detail). Çeyrek sayısı period_scores uzunluğundan
 * (çeyrek + uzatma dizisi), yoksa status_detail "Maç Sonu (UZ)" → 5 (uzatma), bilinmiyorsa null.
 */
// deno-lint-ignore no-explicit-any
export function periodOf(r: any): number | null {
  if (typeof r?.period === 'number' && Number.isFinite(r.period)) return r.period;
  const ps = r?.period_scores;
  const n = Math.max(Array.isArray(ps?.home) ? ps.home.length : 0, Array.isArray(ps?.away) ? ps.away.length : 0);
  // Döngü 15 bulgu 4: linescore uzatmayı ayrı eleman vermeyebilir → "(UZ)" en az 5 sayılır; büyük olan alınır
  const ot = typeof r?.status_detail === 'string' && r.status_detail.includes('(UZ)') ? 5 : 0;
  const p = Math.max(n, ot);
  return p > 0 ? p : null;
}

/** DB satırını güvenli DigestGame'e çevirir (sayısal kimlikler string gelebilir) */
// deno-lint-ignore no-explicit-any
export function toDigestGame(r: any): DigestGame {
  const idOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
  const scoreOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    fixture_id: Number(r.fixture_id),
    home_team: String(r.home_team ?? ''),
    away_team: String(r.away_team ?? ''),
    home_team_id: idOrNull(r.home_team_id),
    away_team_id: idOrNull(r.away_team_id),
    home_score: scoreOrNull(r.home_score),
    away_score: scoreOrNull(r.away_score),
    status_short: String(r.status_short ?? ''),
    period: periodOf(r),
    kickoff_at: String(r.kickoff_at ?? ''),
    box_score: Array.isArray(r.box_score) ? r.box_score : null,
    period_scores: r.period_scores && Array.isArray(r.period_scores.home) && Array.isArray(r.period_scores.away) ? r.period_scores : null,
  };
}
