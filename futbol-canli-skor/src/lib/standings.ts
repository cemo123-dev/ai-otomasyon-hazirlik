/**
 * F10 Puan durumu (GELISTIRMELER 3.41): istemci tarafı saf yardımcılar. İçe aktarma yok (Deno testleri
 * supabase/functions/tests/standings_client.test.ts doğrudan okur). Kaynak: 0024 `standings` tablosu.
 */

/** `standings` satırı (istemcinin okuduğu kolonlar; takım adı veri kaynağında Türkçeleştirilir) */
export type Standing = {
  league_id: number;
  season: number;
  group_name: string;
  rank: number;
  team_id: number;
  team_name: string;
  logo: string | null;
  points: number;
  played: number;
  win: number;
  draw: number;
  lose: number;
  goals_for: number;
  goals_against: number;
  goal_diff: number;
  form: string | null;
  description: string | null;
  updated_at: string;
};

/** Maçın tablosu: iki takımdan birinin bulunduğu grup (sıralı). Takım yoksa ve tek grup varsa o grup. */
export type StandingsTable = { group: string; season: number; rows: Standing[]; updatedAt: string | null };

/**
 * En güncel sezonun satırlarından maçın grubunu seçer: iki takımın ortak grubu → ev sahibinin grubu →
 * deplasmanın grubu → tek grup varsa o. Hiçbiri yoksa (çok gruplu turnuva, takımlar tabloda değil) null.
 */
export function pickStandingsTable(
  rows: Standing[],
  homeId: number | null | undefined,
  awayId: number | null | undefined,
): StandingsTable | null {
  if (!rows.length) return null;
  const season = Math.max(...rows.map((r) => r.season));
  const current = rows.filter((r) => r.season === season);
  const groups = [...new Set(current.map((r) => r.group_name))];
  const groupOf = (id: number | null | undefined) =>
    id == null ? null : (current.find((r) => r.team_id === id)?.group_name ?? null);
  const home = groupOf(homeId);
  const away = groupOf(awayId);
  const group = home !== null && home === away ? home : (home ?? away ?? (groups.length === 1 ? groups[0] : null));
  if (group === null) return null;
  const inGroup = current.filter((r) => r.group_name === group).sort((a, b) => a.rank - b.rank || a.team_name.localeCompare(b.team_name, 'tr'));
  const updatedAt = inGroup.reduce<string | null>((max, r) => (max === null || r.updated_at > max ? r.updated_at : max), null);
  return { group, season, rows: inGroup, updatedAt };
}

/** Görünen satır ya da atlanan aralık ("…") */
export type StandingsLine = { kind: 'row'; row: Standing } | { kind: 'gap'; count: number };

/**
 * Kısa görünüm: ilk sıra + vurgulanan takımların ±RADIUS komşuluğu; aradaki satırlar tek "…" satırı.
 * Tek satırlık aralık "…" yerine satırın kendisiyle gösterilir (aynı yükseklik; Döngü 11 bulgu 2): her "…" en az
 * 2 takım saklar, böylece "…" varken satır sayısı tablodan azdır ve "Tüm tablo" düğmesi hep görünür.
 */
export const COMPACT_RADIUS = 2;
/** Bu kadar satıra kadar tablo hep tam gösterilir */
export const COMPACT_MIN_ROWS = 10;

export function standingsLines(rows: Standing[], highlight: (number | null | undefined)[], expanded: boolean): StandingsLine[] {
  const ids = new Set(highlight.filter((x): x is number => x != null));
  const marked = rows.map((r) => ids.has(r.team_id));
  if (expanded || rows.length <= COMPACT_MIN_ROWS || !marked.some(Boolean)) {
    return rows.map((row) => ({ kind: 'row', row }));
  }
  const keep = rows.map((_, i) => i === 0 || marked.some((m, j) => m && Math.abs(i - j) <= COMPACT_RADIUS));
  keep.forEach((k, i) => {
    if (!k && keep[i - 1] !== false && keep[i + 1] !== false) keep[i] = true;
  });
  const out: StandingsLine[] = [];
  let gap = 0;
  rows.forEach((row, i) => {
    if (!keep[i]) {
      gap++;
      return;
    }
    if (gap) out.push({ kind: 'gap', count: gap });
    gap = 0;
    out.push({ kind: 'row', row });
  });
  if (gap) out.push({ kind: 'gap', count: gap });
  return out;
}

/**
 * Takvim yılı içinde oynanan turnuvalar (Dünya Kupası, Avrupa Şampiyonası): sezon tek yıl ("2026").
 * Diğer beyaz liste ligleri ve UEFA kupaları yaz başlar, ertesi yıl biter ("2026/27").
 */
const SINGLE_YEAR_LEAGUES = new Set<number>([1, 4]);

/** API sezon yılı → başlık etiketi: "Sezon 2026/27" ya da tek yıllık turnuvada "Sezon 2026" */
export function seasonLabel(season: number, leagueId: number | null | undefined): string {
  if (leagueId != null && SINGLE_YEAR_LEAGUES.has(leagueId)) return `Sezon ${season}`;
  return `Sezon ${season}/${String((season + 1) % 100).padStart(2, '0')}`;
}

/**
 * Maç tablonun sezonundan önceki bir sezona mı ait? (sade sezgi, Döngü 11 bulgu 4) Avrupa takviminde sezon
 * Temmuz'da başlar: Ocak–Haziran maçı bir önceki yılın sezonudur. Tablo daha yeni sezondaysa ekranda
 * "Güncel sezon tablosu" notu çıkar (tablo maç günündeki sıralama değildir). Tarih okunamazsa false.
 */
export function isNewerSeasonThanMatch(tableSeason: number, kickoffIso: string, leagueId: number | null | undefined): boolean {
  const d = new Date(kickoffIso);
  if (Number.isNaN(d.getTime())) return false;
  const y = d.getUTCFullYear();
  const matchSeason = leagueId != null && SINGLE_YEAR_LEAGUES.has(leagueId) ? y : d.getUTCMonth() >= 6 ? y : y - 1;
  return tableSeason > matchSeason;
}

/** "+12" / "0" / "−3" (eksi işareti tipografik) */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/**
 * API grup adı → ekranda kısa başlık. Tek tablolu liglerin API adı ("Süper Lig", "Premier League") başlıkta zaten
 * var: null. "Group A" → "Grup A"; Uluslar Ligi "League B Group 2" → "Lig B · Grup 2" (lig adında "Lig B" varsa
 * yalnız "Grup 2"; bkz. apiFootball.ts withStage).
 */
export function groupLabel(group: string, leagueName: string): string | null {
  const lg = /\bLeague ([A-D])\b/i.exec(group)?.[1]?.toUpperCase();
  const gr = /\bGroup\s+([A-Z0-9]+)\b/i.exec(group)?.[1]?.toUpperCase();
  const parts = [lg && !new RegExp(`\\bLig ${lg}\\b`).test(leagueName) ? `Lig ${lg}` : null, gr ? `Grup ${gr}` : null];
  const label = parts.filter(Boolean).join(' · ');
  return label || null;
}
