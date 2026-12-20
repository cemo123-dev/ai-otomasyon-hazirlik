// F15 "Takımının haftası" — İSKELET (Döngü 35; docs/inovasyon-onerileri.md F15 + pazarlama değerlendirmesi).
// Saf modül, UI ve migration YOK. İlk sürüm uygulama içi kart (pazartesi), push sonra ve varsayılan kapalı.
// Kurallar (pazarlama): yalnız son 7 gün ("sezon özeti" denmez); "Haftanın oyuncusu" denmez → "Haftanın en yüksek
// puanı" (futbol) / "Haftanın en skoreri" (NBA); maçı olmayan ya da verisi eksik haftada kart HİÇ yok.
// Deno testi: supabase/functions/tests/teamWeek_d35.test.ts (mock veriyle).
import { isFinished } from './status.ts';

export type TeamWeekMatch = {
  fixture_id: number;
  sport_type?: string | null;
  kickoff_at: string;
  status_short: string;
  home_team: string;
  away_team: string;
  home_score: number | null;
  away_score: number | null;
  /** Döngü 36: varsa eşleşme kimlikle (yerelleştirilmiş ad farkı sorun olmaz) */
  home_team_id?: number | null;
  away_team_id?: number | null;
};

/** Oyuncu satırı (kaynak sonra bağlanacak: futbol player_ratings, NBA box_score). Takım adı maç satırındakiyle aynı. */
export type TeamWeekPlayer = { fixture_id: number; team: string; name: string; rating?: number | null; points?: number | null };

export type TeamWeekResult = 'G' | 'B' | 'M';
/**
 * `pen`: maç penaltılarla bitti (PEN). Veride penaltı skoru yok (API-Football'un `score.penalty` alanı tutulmuyor) →
 * kazanan bilinmez: sonuç 'B' kalır, gösterimde "B (pen.)" (Döngü 37, test turu 29 P3).
 */
export type TeamWeekItem = { fixture_id: number; kickoff_at: string; opponent: string; home: boolean; gf: number; ga: number; result: TeamWeekResult; pen: boolean };
export type TeamWeekBest = { name: string; value: number; label: 'Haftanın en yüksek puanı' | 'Haftanın en skoreri' };
export type TeamWeek = {
  team: string;
  sport: 'football' | 'nba';
  fromMs: number;
  toMs: number;
  items: TeamWeekItem[];
  record: { g: number; b: number; m: number };
  goalsFor: number;
  goalsAgainst: number;
  best: TeamWeekBest | null;
};

const TSI_MS = 3 * 3_600_000; // Türkiye sabit UTC+3 (calendar.ts, days.ts ile aynı kabul)
const DAY = 86_400_000;
const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/**
 * Özetlenen hafta: en son geçmiş pazartesi 00:00 TSİ'den (dahil değil = `toMs`) 7 gün geriye. Pazartesi günü
 * çağrılınca biten hafta (pzt–paz), diğer günlerde de aynı (son tamamlanan) hafta döner.
 */
export function teamWeekRange(nowMs: number): { fromMs: number; toMs: number } {
  const local = nowMs + TSI_MS;
  const dayStart = Math.floor(local / DAY) * DAY;
  const dow = new Date(dayStart).getUTCDay(); // 0 pazar … 1 pazartesi
  const sinceMonday = (dow + 6) % 7;
  const toMs = dayStart - sinceMonday * DAY - TSI_MS;
  return { fromMs: toMs - 7 * DAY, toMs };
}

/** Kart yalnız pazartesi (TSİ) gösterilir */
export function isTeamWeekDay(nowMs: number): boolean {
  return new Date(nowMs + TSI_MS).getUTCDay() === 1;
}

const norm = (s: string) => s.trim().toLocaleLowerCase('tr');

/** Takım: ad ya da { ad, kimlik }. Kimlik verilirse satırda kimlik olan maçlar kimlikle, olmayanlar adla eşleşir. */
export type TeamRef = string | { name: string; id?: number | null };
const refName = (t: TeamRef) => (typeof t === 'string' ? t : t.name);
const refId = (t: TeamRef) => (typeof t === 'string' ? null : (t.id ?? null));
/**
 * Döngü 38 (test turu 30 P3): izlenen takımın kimliği varsa YALNIZ kimlikle eşleşir (aynı adlı başka takım riski);
 * ad yedeği yalnız kimliği olmayan takım referansında (ör. ad ile çağrılan paylaşım/test). Döngü 37'deki taraf başına
 * ad yedeği geri alındı.
 */
function sideOf(t: TeamRef, m: TeamWeekMatch): 'home' | 'away' | null {
  const id = refId(t);
  if (id != null) return m.home_team_id === id ? 'home' : m.away_team_id === id ? 'away' : null;
  const n = norm(refName(t));
  return norm(m.home_team) === n ? 'home' : norm(m.away_team) === n ? 'away' : null;
}

/**
 * Döngü 37: sorgu satır sınırı takip sayısıyla ölçeklenir (takım başına 12 satır ≈ 14 günde en kötü NBA 8 maç + pay;
 * en az 40, en çok 240). Dönen satır sayısı sınıra ulaştıysa liste kesilmiş olabilir → kart "eksik olabilir" der.
 */
export const TEAM_WEEK_ROWS_PER_TEAM = 12;
export function teamWeekRowLimit(teamCount: number): number {
  return Math.min(240, Math.max(40, TEAM_WEEK_ROWS_PER_TEAM * Math.max(0, Math.floor(teamCount))));
}

/** Döngü 36 (uygulama içi kart): kayan son 7 gün [şimdi − 7 gün, şimdi) */
export function rollingWeekRange(nowMs: number): { fromMs: number; toMs: number } {
  return { fromMs: nowMs - 7 * DAY, toMs: nowMs };
}

/**
 * Takımın haftası. null: o hafta biten maçı yok, ya da biten maçlardan birinin skoru eksik (yarım veriyle kart yok).
 * Ertelenen / iptal maçlar (biten değil) sayılmaz. Oyuncu verisi yoksa `best` null (kart yine çizilebilir).
 */
export function buildTeamWeek(
  team: TeamRef,
  matches: TeamWeekMatch[],
  nowMs: number,
  players: TeamWeekPlayer[] = [],
  range: { fromMs: number; toMs: number } = teamWeekRange(nowMs),
): TeamWeek | null {
  const { fromMs, toMs } = range;
  const t = norm(refName(team));
  const mine = matches
    .filter((m) => sideOf(team, m) !== null)
    .filter((m) => {
      const ko = Date.parse(m.kickoff_at);
      return Number.isFinite(ko) && ko >= fromMs && ko < toMs && isFinished(m.status_short);
    })
    .sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at));
  if (!mine.length) return null;
  if (mine.some((m) => m.home_score == null || m.away_score == null)) return null;
  const sport: 'football' | 'nba' = mine[0].sport_type === 'nba' ? 'nba' : 'football';
  const items: TeamWeekItem[] = mine.map((m) => {
    const home = sideOf(team, m) === 'home';
    const gf = (home ? m.home_score : m.away_score) as number;
    const ga = (home ? m.away_score : m.home_score) as number;
    return {
      fixture_id: m.fixture_id,
      kickoff_at: m.kickoff_at,
      opponent: home ? m.away_team : m.home_team,
      home,
      gf,
      ga,
      result: gf > ga ? 'G' : gf < ga ? 'M' : 'B',
      pen: m.status_short === 'PEN',
    };
  });
  const record = { g: 0, b: 0, m: 0 };
  for (const i of items) record[i.result === 'G' ? 'g' : i.result === 'B' ? 'b' : 'm']++;
  return {
    team: refName(team).trim(),
    sport,
    fromMs,
    toMs,
    items,
    record,
    goalsFor: items.reduce((n, i) => n + i.gf, 0),
    goalsAgainst: items.reduce((n, i) => n + i.ga, 0),
    best: pickBest(sport, t, new Set(items.map((i) => i.fixture_id)), players),
  };
}

/** Futbol: tek maçtaki en yüksek puan (eşitlikte ilk görülen). NBA: haftalık toplam sayı. */
function pickBest(sport: 'football' | 'nba', t: string, ids: Set<number>, players: TeamWeekPlayer[]): TeamWeekBest | null {
  const mine = players.filter((p) => ids.has(p.fixture_id) && norm(p.team) === t && p.name.trim());
  if (sport === 'football') {
    let best: TeamWeekBest | null = null;
    for (const p of mine) {
      if (typeof p.rating !== 'number' || !Number.isFinite(p.rating)) continue;
      if (!best || p.rating > best.value) best = { name: p.name.trim(), value: p.rating, label: 'Haftanın en yüksek puanı' };
    }
    return best;
  }
  const sums = new Map<string, number>();
  for (const p of mine) {
    if (typeof p.points !== 'number' || !Number.isFinite(p.points)) continue;
    sums.set(p.name.trim(), (sums.get(p.name.trim()) ?? 0) + p.points);
  }
  let best: TeamWeekBest | null = null;
  for (const [name, value] of sums) if (!best || value > best.value) best = { name, value, label: 'Haftanın en skoreri' };
  return best;
}

/** "1–7 Aralık" / "29 Aralık – 4 Ocak" (TSİ) */
export function teamWeekLabel(w: Pick<TeamWeek, 'fromMs' | 'toMs'>): string {
  const a = new Date(w.fromMs + TSI_MS);
  const b = new Date(w.toMs - DAY + TSI_MS);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}–${b.getUTCDate()} ${TR_MONTHS[b.getUTCMonth()]}`
    : `${a.getUTCDate()} ${TR_MONTHS[a.getUTCMonth()]} – ${b.getUTCDate()} ${TR_MONTHS[b.getUTCMonth()]}`;
}

/** F3 paylaşım metni taslağı (UI bağlanınca share.ts desenine taşınabilir) */
export function teamWeekShareText(w: TeamWeek): string {
  const rec = w.sport === 'nba' ? `${w.record.g} galibiyet, ${w.record.m} mağlubiyet` : `${w.record.g}G ${w.record.b}B ${w.record.m}M`;
  const lines = [`${w.team} — haftası (${teamWeekLabel(w)}): ${rec}`];
  for (const i of w.items) lines.push(`${teamWeekResultLabel(i)} ${i.home ? `${w.team} ${i.gf}-${i.ga} ${i.opponent}` : `${i.opponent} ${i.ga}-${i.gf} ${w.team}`}`);
  if (w.best) lines.push(`${w.best.label}: ${w.best.name} (${w.best.value})`);
  lines.push('Skor+');
  return lines.join('\n');
}

/**
 * Döngü 36: uygulama içi kart görünümü (kayan 7 gün + sıradaki maç).
 * - 'stale': penceredeki bir maç ≥ 3 sa önce başlamalıydı ama hâlâ NS/TBD (senkron gecikmesi / askı) ya da biten
 *   maçın skoru eksik → yarım özet yerine nötr not.
 * - 'hidden': son 7 günde biten maç yok (sıradaki maç tek başına kart açmaz; boş hafta kartı yok — pazarlama kararı).
 * - 'ok': hafta + sıradaki maç (en erken başlamamış NS maç, en çok 7 gün sonra; yoksa null).
 */
export const TEAM_WEEK_STUCK_MS = 3 * 3_600_000;
export type TeamWeekNext = { fixture_id: number; kickoff_at: string; opponent: string; home: boolean };
export type TeamWeekView = { kind: 'hidden' } | { kind: 'stale' } | { kind: 'ok'; week: TeamWeek; next: TeamWeekNext | null };

export function teamWeekView(team: TeamRef, matches: TeamWeekMatch[], nowMs: number, players: TeamWeekPlayer[] = []): TeamWeekView {
  const range = rollingWeekRange(nowMs);
  const mine = matches.filter((m) => sideOf(team, m) !== null);
  const inWeek = mine.filter((m) => {
    const ko = Date.parse(m.kickoff_at);
    return Number.isFinite(ko) && ko >= range.fromMs && ko < range.toMs;
  });
  const stuck = inWeek.some(
    (m) => (m.status_short === 'NS' || m.status_short === 'TBD') && nowMs - Date.parse(m.kickoff_at) >= TEAM_WEEK_STUCK_MS,
  );
  const missingScore = inWeek.some((m) => isFinished(m.status_short) && (m.home_score == null || m.away_score == null));
  if (stuck || missingScore) return { kind: 'stale' };
  const week = buildTeamWeek(team, mine, nowMs, players, range);
  if (!week) return { kind: 'hidden' };
  const upcoming = mine
    .filter((m) => m.status_short === 'NS')
    .filter((m) => {
      const ko = Date.parse(m.kickoff_at);
      return Number.isFinite(ko) && ko > nowMs && ko <= nowMs + 7 * DAY;
    })
    .sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at))[0];
  const next = upcoming
    ? (() => {
        const home = sideOf(team, upcoming) === 'home';
        return { fixture_id: upcoming.fixture_id, kickoff_at: upcoming.kickoff_at, opponent: home ? upcoming.away_team : upcoming.home_team, home };
      })()
    : null;
  return { kind: 'ok', week, next };
}

/** "Cmt 21:30" (TSİ) — sıradaki maç satırı */
const TR_DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
export function teamWeekNextLabel(iso: string, nowMs: number): string {
  const ms = Date.parse(iso);
  const d = new Date(ms + TSI_MS);
  const hhmm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  const dayDiff = Math.floor((ms + TSI_MS) / DAY) - Math.floor((nowMs + TSI_MS) / DAY);
  const day = dayDiff === 0 ? 'Bugün' : dayDiff === 1 ? 'Yarın' : `${TR_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${TR_MONTHS[d.getUTCMonth()]}`;
  return `${day} ${hhmm}`;
}

/** Ekran okuyucu: "Son 7 gün: 2 galibiyet, 1 beraberlik, 0 mağlubiyet. Atılan 5, yenilen 3." */
export function teamWeekSummaryLabel(w: TeamWeek): string {
  if (w.sport === 'nba') return `Son 7 gün: ${w.record.g} galibiyet, ${w.record.m} mağlubiyet. Atılan sayı ${w.goalsFor}, yenilen ${w.goalsAgainst}.`;
  return `Son 7 gün: ${w.record.g} galibiyet, ${w.record.b} beraberlik, ${w.record.m} mağlubiyet. Atılan gol ${w.goalsFor}, yenilen ${w.goalsAgainst}.`;
}

/** "G" / "B" / "M"; penaltılı maçta "B (pen.)" (kazanan veride yok) */
export function teamWeekResultLabel(i: Pick<TeamWeekItem, 'result' | 'pen'>): string {
  return i.pen && i.result === 'B' ? 'B (pen.)' : i.pen ? `${i.result} (pen.)` : i.result;
}

/** Ekran okuyucu sonuç sözcüğü */
export function teamWeekResultWord(i: Pick<TeamWeekItem, 'result' | 'pen'>): string {
  if (i.pen && i.result === 'B') return 'penaltılarla bitti, kazanan bilgisi yok';
  return i.result === 'G' ? 'galibiyet' : i.result === 'M' ? 'mağlubiyet' : 'beraberlik';
}

/** T16-1 (Döngü 37): "Attı 3 · Yedi 4" (NBA: "Attı 210 · Yedi 197") */
export function teamWeekGoalsText(w: Pick<TeamWeek, 'goalsFor' | 'goalsAgainst'>): string {
  return `Attı ${w.goalsFor} · Yedi ${w.goalsAgainst}`;
}

/** "1G 1B 1M" (NBA: "1G 1M") */
export function teamWeekRecordText(w: Pick<TeamWeek, 'sport' | 'record'>): string {
  return w.sport === 'nba' ? `${w.record.g}G ${w.record.m}M` : `${w.record.g}G ${w.record.b}B ${w.record.m}M`;
}
