// N4 Liste araması (Döngü 37; inovasyon Sürüm 7). Saf modül (Deno testi: supabase/functions/tests/search_d37.test.ts).
// Türkçe karakter duyarsız: ı/İ/i → i, ş → s, ğ → g, ç → c, ö → o, ü → u (+ diğer aksanlar NFD ile atılır).
// Sorgu boşlukla parçalanır; HER parça takım (ev/deplasman), lig ya da ülke adının bir yerinde geçmeli.

export const SEARCH_MAX_LEN = 40;

// Döngü 38: ß → ss (test turu 30), æ/ø/œ/đ/ł gibi NFD'de ayrışmayan harfler de
const MAP: Record<string, string> = {
  ı: 'i', İ: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ç: 'c', Ç: 'c', ö: 'o', Ö: 'o', ü: 'u', Ü: 'u',
  ß: 'ss', ẞ: 'ss', æ: 'ae', Æ: 'ae', ø: 'o', Ø: 'o', œ: 'oe', Œ: 'oe', đ: 'd', Đ: 'd', ł: 'l', Ł: 'l',
};

export function foldSearch(s: string): string {
  return s
    .replace(/[ıİşŞğĞçÇöÖüÜßẞæÆøØœŒđĐłŁ]/g, (c) => MAP[c])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function searchTokens(q: string): string[] {
  return foldSearch(q.slice(0, SEARCH_MAX_LEN)).split(' ').filter(Boolean);
}

export function filterTeams<T extends { team_name: string; league: string }>(teams: T[], query: string): T[] {
  const tokens = searchTokens(query);
  if (!tokens.length) return teams;
  return teams.filter(t => {
    const text = foldSearch(`${t.team_name} ${t.league}`);
    return tokens.every(token => text.includes(token));
  });
}

export type Searchable = { home_team: string; away_team: string; league_name: string; league_country?: string | null };

export function matchesSearch(m: Searchable, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const hay = foldSearch(`${m.home_team} ${m.away_team} ${m.league_name} ${m.league_country ?? ''}`);
  return tokens.every((t) => hay.includes(t));
}

// Only offer destinations with results. A live match spanning midnight belongs
// to both its kickoff day and today's list, as in useMatches.
export function searchCounts(
  rows: Iterable<Searchable & { kickoff_at: string; status_short: string }>,
  q: string, today: string, dayOf: (iso: string) => string, live: (status: string) => boolean,
) {
  const tokens = searchTokens(q);
  const counts = new Map<string, number>();
  if (!tokens.length) return counts;
  const add = (date: string) => counts.set(date, (counts.get(date) ?? 0) + 1);
  for (const m of rows) {
    if (!matchesSearch(m, tokens)) continue;
    const date = dayOf(m.kickoff_at);
    add(date);
    if (date !== today && live(m.status_short)) add(today);
  }
  return counts;
}

/** Liste bölümlerini süzer; boş kalan lig bölümü düşer. Sorgu boşsa aynı dizi döner (yeniden çizim yok). */
export function filterSections<T extends Searchable, S extends { data: readonly T[] }>(sections: S[], q: string): S[] {
  const tokens = searchTokens(q);
  if (!tokens.length) return sections;
  return sections.map((s) => ({ ...s, data: s.data.filter((m) => matchesSearch(m, tokens)) })).filter((s) => s.data.length > 0);
}
