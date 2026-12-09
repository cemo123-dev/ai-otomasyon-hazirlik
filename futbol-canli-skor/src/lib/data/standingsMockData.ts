import type { Standing } from '../standings';

/**
 * Önizleme: F10 puan durumu (e2e/standings_ui.mjs bu değerlere dayanır). Gerçek kulüp adı yok (mağaza görseli
 * kuralı); örnek Süper Lig maçlarının takımları (Boğaziçi SK, Ege Yıldızı, Anadolu Gücü, Karadeniz FK) tabloda.
 * Takım kimliği mockSource'taki isimden türetilen kimlikle aynı olmalı (vurgu bununla eşleşir).
 */

/** Önizleme maçlarının lig kimliği (gerçek sistemde matches.league_id) */
export const MOCK_LEAGUE_IDS: Record<string, number> = {
  'Süper Lig': 203,
  'Premier League': 39,
  LaLiga: 140,
  'Serie A': 135,
  Bundesliga: 78,
  'Ligue 1': 61,
};

// [takım, O, G, B, M, AG, YG, form] — puana göre sıralı (puan = 3G + B)
const SUPER_LIG: [string, number, number, number, number, number, number, string][] = [
  ['Ege Yıldızı', 15, 11, 3, 1, 31, 11, 'WWDWW'],
  ['Toroslar SK', 15, 10, 3, 2, 29, 14, 'WDWWL'],
  ['Başkent Gücü', 15, 9, 4, 2, 26, 13, 'DWWWD'],
  ['Anadolu Gücü', 15, 8, 4, 3, 24, 16, 'WLWDW'],
  ['Trakya Spor', 15, 7, 5, 3, 21, 15, 'DDWLW'],
  ['Boğaziçi SK', 15, 7, 3, 5, 22, 18, 'LWWLL'],
  ['Akdeniz Yıldızları', 15, 6, 5, 4, 20, 17, 'WDDLW'],
  ['Karadeniz FK', 15, 6, 4, 5, 18, 18, 'DWLWD'],
  ['Kapadokya Gençlik', 15, 5, 6, 4, 17, 16, 'DDWDL'],
  ['Fırat SK', 15, 5, 4, 6, 16, 19, 'LWDLW'],
  ['Göller Bölgesi FK', 15, 5, 3, 7, 15, 20, 'WLLDW'],
  ['Kuzey Rüzgarı', 15, 4, 5, 6, 14, 19, 'DLDWL'],
  ['Ova Spor', 15, 4, 4, 7, 13, 21, 'LLWDD'],
  ['Dicle Gücü', 15, 3, 6, 6, 12, 20, 'DDLLW'],
  ['Marmara Kıyısı', 15, 3, 4, 8, 13, 24, 'LDLWL'],
  ['Yayla SK', 15, 2, 6, 7, 10, 22, 'DLDDL'],
  ['Bozkır FK', 15, 2, 4, 9, 9, 25, 'LLDLL'],
  ['Kıyı Spor', 15, 1, 5, 9, 8, 26, 'LDLLD'],
];

const zone = (rank: number, size: number): string | null =>
  rank === 1 ? 'Promotion - Champions League' : rank <= 3 ? 'Promotion - Europa League' : rank > size - 3 ? 'Relegation - 1. Lig' : null;

export function mockStandings(leagueId: number, teamId: (name: string) => number, updatedAt: string): Standing[] {
  if (leagueId !== 203) return []; // diğer örnek ligler: "puan durumu yok" boş durumu
  return SUPER_LIG.map(([team, played, win, draw, lose, gf, ga, form], i) => ({
    league_id: 203,
    season: 2026,
    group_name: 'Süper Lig',
    rank: i + 1,
    team_id: teamId(team),
    team_name: team,
    logo: null,
    points: win * 3 + draw,
    played,
    win,
    draw,
    lose,
    goals_for: gf,
    goals_against: ga,
    goal_diff: gf - ga,
    form,
    description: zone(i + 1, SUPER_LIG.length),
    updated_at: updatedAt,
  }));
}
