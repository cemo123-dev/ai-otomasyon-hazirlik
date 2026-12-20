// N6 "Lig sabitle / gizle" (Döngü 40; inovasyon Sürüm 7). Saf kısım (Deno testi: tests/leaguePrefs_d40.test.ts).
// Cihazda (AsyncStorage LEAGUE_PREFS_KEY). Kararlar:
//  - Sabit / gizli yoksa liste BİREBİR aynı (aynı dizi döner; varsayılan sıralama değişmez).
//  - Sabitlenen ligler en üstte, sabitleme sırasıyla; diğerleri varsayılan sırada.
//  - Gizli lig listeden düşer; ama içinde TAKİP EDİLEN maç varsa (maç takibi ya da takım takibi) o maçlar yine görünür
//    (takip önceliği) — grup "gizli lig" etiketiyle ve yalnız takip edilen maçlarla.
//  - Arama gizli ligleri de bulur (tüm maçlarıyla, "gizli lig" etiketiyle): kullanıcı aradığını bulamazsa şaşırır.

export const LEAGUE_PREFS_KEY = 'skor.leaguePrefs.v1';
export const LEAGUE_PREFS_MAX = 100;

export type LeagueRef = { id: string; name: string; country: string | null };
export type LeaguePrefs = { pinned: LeagueRef[]; hidden: LeagueRef[] };
export const EMPTY_LEAGUE_PREFS: LeaguePrefs = { pinned: [], hidden: [] };

/** Lig kimliği: spor + ülke + ad (listedeki grup anahtarıyla aynı temel) */
export const leagueId = (sport: string, country: string | null, name: string) => `${sport}:${country ?? ''}|${name}`;

const isRef = (x: unknown): x is LeagueRef =>
  !!x && typeof x === 'object' && typeof (x as LeagueRef).id === 'string' && typeof (x as LeagueRef).name === 'string';

export function parseLeaguePrefs(raw: string | null | undefined): LeaguePrefs {
  if (!raw) return EMPTY_LEAGUE_PREFS;
  try {
    const j = JSON.parse(raw) as Partial<LeaguePrefs>;
    const clean = (a: unknown) =>
      (Array.isArray(a) ? a.filter(isRef) : [])
        .map((r) => ({ id: r.id, name: r.name, country: typeof r.country === 'string' ? r.country : null }))
        .slice(0, LEAGUE_PREFS_MAX);
    return { pinned: clean(j.pinned), hidden: clean(j.hidden) };
  } catch {
    return EMPTY_LEAGUE_PREFS;
  }
}

const without = (a: LeagueRef[], id: string) => a.filter((r) => r.id !== id);

/** Sabitle / sabitlemeyi kaldır. Sabitlenen lig gizliyse gizlilik kalkar (ikisi birden olmaz). */
export function togglePin(p: LeaguePrefs, ref: LeagueRef): LeaguePrefs {
  if (p.pinned.some((r) => r.id === ref.id)) return { ...p, pinned: without(p.pinned, ref.id) };
  return { pinned: [...p.pinned, ref].slice(-LEAGUE_PREFS_MAX), hidden: without(p.hidden, ref.id) };
}

/** Gizle: sabitse sabitlik kalkar */
export function hideLeague(p: LeaguePrefs, ref: LeagueRef): LeaguePrefs {
  if (p.hidden.some((r) => r.id === ref.id)) return p;
  return { pinned: without(p.pinned, ref.id), hidden: [...p.hidden, ref].slice(-LEAGUE_PREFS_MAX) };
}

export function unhideLeague(p: LeaguePrefs, id: string): LeaguePrefs {
  return { ...p, hidden: without(p.hidden, id) };
}

type Group<M> = { league_name: string; league_country: string | null; data: M[] };
export type ArrangedGroup<G> = G & { pinned?: boolean; hiddenLeague?: boolean };

/**
 * Listeye tercihleri uygular. isFollowed: maç takipte mi (maç ya da takım takibi). searching: sorgu var →
 * gizli ligler de (tüm maçlarıyla) döner. hiddenCount: bu listede gizlenen lig sayısı (takipten kalanlar hariç).
 */
export function applyLeaguePrefs<M, G extends Group<M>>(
  groups: G[],
  prefs: LeaguePrefs,
  sport: string,
  isFollowed: (m: M) => boolean,
  searching = false,
): { groups: ArrangedGroup<G>[]; hiddenCount: number } {
  if (!prefs.pinned.length && !prefs.hidden.length) return { groups, hiddenCount: 0 };
  const pinOrder = new Map(prefs.pinned.map((r, i) => [r.id, i]));
  const hidden = new Set(prefs.hidden.map((r) => r.id));
  const pinned: ArrangedGroup<G>[] = [];
  const rest: ArrangedGroup<G>[] = [];
  let hiddenCount = 0;
  for (const g of groups) {
    const id = leagueId(sport, g.league_country, g.league_name);
    if (hidden.has(id)) {
      if (searching) {
        rest.push({ ...g, hiddenLeague: true });
        continue;
      }
      const kept = g.data.filter(isFollowed);
      if (kept.length) rest.push({ ...g, data: kept, hiddenLeague: true });
      else hiddenCount++;
      continue;
    }
    if (pinOrder.has(id)) pinned.push({ ...g, pinned: true });
    else rest.push(g);
  }
  pinned.sort(
    (a, b) =>
      (pinOrder.get(leagueId(sport, a.league_country, a.league_name)) ?? 0) -
      (pinOrder.get(leagueId(sport, b.league_country, b.league_name)) ?? 0),
  );
  return { groups: [...pinned, ...rest], hiddenCount };
}
