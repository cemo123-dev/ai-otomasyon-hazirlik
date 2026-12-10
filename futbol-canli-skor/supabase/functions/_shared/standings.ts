/**
 * F10 Puan durumu (GELISTIRMELER 3.41, migration 0024). Saf eşleme + bağımlılığı dışarıdan verilen senkron
 * döngüsü: Deno.env okumaz, ağ/DB'ye doğrudan gitmez (tests/standings.test.ts izinsiz çalışır).
 *
 * Kota kuralları (sync-matches schedule modu):
 *   - Yalnız ücretli futbol planı (paidActive). Ücretsiz planda 0 istek: döngüye hiç girilmez.
 *   - Yalnız fikstür penceresinde (−1…+7 gün) takip edilen maçı olan ligler; lig+sezon tekilleştirilir.
 *   - Lig+sezon başına ≤ 6 saatte 1 istek (0024 claim_standings_fetch; ücretli takvimde schedule günde 2 kez).
 *     Tablosu boş lig+sezon (UEFA eleme turları / başlamamış sezon) ≤ 24 saatte 1 (Döngü 11 bulgu 5).
 *   - Her istekten önce kota rezervi (hasQuotaForOptional) sorulur; rezerv dolarsa kalan ligler sonraki çalıştırmaya.
 */

// deno-lint-ignore no-explicit-any
type Json = any;

/** Puan tablosu olmayan beyaz liste ligleri: hazırlık maçları (10), UEFA Süper Kupa (531) — tek maç, istek boşa gider */
export const NO_STANDINGS_LEAGUES = new Set<number>([10, 531]);

/** Lig+sezon başına iki çekim arası en az süre (dakika). Ücretli schedule 03:00/15:00 UTC → günde en çok 2 */
export const STANDINGS_MIN_MINUTES = 360;

/**
 * Bu lig+sezon için DB'de hiç satır yoksa (son çekim boş döndü ya da hiç çekilmedi) iki çekim arası en az süre.
 * Hiç çekilmemişse standings_fetches satırı da yoktur → claim yine hemen verir; yalnız boş yanıtlar seyrekleşir.
 */
export const STANDINGS_EMPTY_MIN_MINUTES = 1440;

/** Yeni çekimdeki satır sayısı mevcut tablonun bu oranının altındaysa eski satırlar silinmez (kısmi yanıt emniyeti) */
export const STANDINGS_PRUNE_MIN_RATIO = 0.5;

/** Tek çalıştırmada en fazla kaç lig çekilir (beyaz liste 16 lig; beklenmedik veri döngüye dönmesin) */
export const MAX_STANDINGS_PER_RUN = 20;

export type StandingsTarget = { league_id: number; season: number };

export type StandingRow = {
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

const int = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : null;
};
const num0 = (v: unknown) => int(v) ?? 0;
const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const validSeason = (s: number | null): s is number => s !== null && s >= 1900 && s <= 2200;

/**
 * Fikstür yanıtlarından (isTracked süzgecinden geçmiş) çekilecek lig+sezon listesi: tekil, tablosuz ligler hariç,
 * lig kimliğine göre sıralı, en fazla MAX_STANDINGS_PER_RUN.
 */
export function standingsTargets(fixtures: Json[]): StandingsTarget[] {
  const seen = new Map<string, StandingsTarget>();
  for (const f of fixtures ?? []) {
    const league_id = int(f?.league?.id);
    const season = int(f?.league?.season);
    if (league_id === null || !validSeason(season) || NO_STANDINGS_LEAGUES.has(league_id)) continue;
    const key = `${league_id}:${season}`;
    if (!seen.has(key)) seen.set(key, { league_id, season });
  }
  return [...seen.values()]
    .sort((a, b) => a.league_id - b.league_id || b.season - a.season)
    .slice(0, MAX_STANDINGS_PER_RUN);
}

/**
 * /standings?league=&season= yanıtı → standings satırları. `response[0].league.standings` grup dizilerinden
 * oluşur (tek tablolu ligde 1 grup). Takım kimliği / sıra yoksa satır atlanır; PK (takım+grup) tekrarında ilki kalır.
 * Yanıttaki lig/sezon istenenden farklıysa (API başka sezona düştüyse) hiçbir satır yazılmaz.
 */
export function mapStandings(response: Json[], target: StandingsTarget, now = new Date()): StandingRow[] {
  return mapStandingsDetailed(response, target, now).rows;
}

/** mapStandings + `dropped`: hedef lig+sezonda takım kimliği / sıra / ad eksik olduğu için atlanan satır sayısı */
export function mapStandingsDetailed(
  response: Json[],
  target: StandingsTarget,
  now = new Date(),
): { rows: StandingRow[]; dropped: number } {
  const out: StandingRow[] = [];
  let dropped = 0;
  const seen = new Set<string>();
  const updated_at = now.toISOString();
  for (const item of response ?? []) {
    const lg = item?.league;
    if (int(lg?.id) !== target.league_id || int(lg?.season) !== target.season) continue;
    const groups: Json[] = Array.isArray(lg?.standings) ? lg.standings : [];
    for (const group of groups) {
      if (!Array.isArray(group)) continue;
      for (const e of group) {
        const team_id = int(e?.team?.id);
        const rank = int(e?.rank);
        const team_name = text(e?.team?.name, 80);
        if (team_id === null || rank === null || !team_name) {
          dropped++;
          continue;
        }
        const group_name = text(e?.group, 80) ?? '';
        const key = `${team_id}|${group_name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const all = e?.all ?? {};
        const gf = num0(all?.goals?.for);
        const ga = num0(all?.goals?.against);
        const form = text(e?.form, 10);
        out.push({
          league_id: target.league_id,
          season: target.season,
          group_name,
          rank,
          team_id,
          team_name,
          logo: text(e?.team?.logo, 300),
          points: num0(e?.points),
          played: num0(all?.played),
          win: num0(all?.win),
          draw: num0(all?.draw),
          lose: num0(all?.lose),
          goals_for: gf,
          goals_against: ga,
          // API goalsDiff boş gelirse attığı − yediği
          goal_diff: int(e?.goalsDiff) ?? gf - ga,
          form: form && /^[WDL]+$/i.test(form) ? form.toUpperCase() : null,
          description: text(e?.description, 120),
          updated_at,
        });
      }
    }
  }
  return { rows: out, dropped };
}

/** Senkron döngüsünün dış dünyası (sync-matches verir; testler sahte verir) */
export type StandingsDeps = {
  /** paidActive(): ücretsiz planda false → hiçbir şey yapılmaz */
  paid: boolean;
  /** hasQuotaForOptional(): kota rezervinin altına inilecekse false */
  hasQuota: () => boolean;
  /**
   * 0024 claim_standings_fetch(p_min_minutes = minMinutes); true = bu çalıştırma çekebilir. RPC yoksa fırlatır
   * (döngü durur)
   */
  claim: (t: StandingsTarget, minMinutes: number) => Promise<boolean>;
  /**
   * Bu lig+sezonun DB'deki mevcut satır sayısı; okunamazsa null (fırlatmamalı). Verilmezse null sayılır:
   * eski satırlar silinmez, hak süresi 6 saat.
   */
  existingRows?: (t: StandingsTarget) => Promise<number | null>;
  /** Çekim başarısızsa hak geri verilir (sonraki çalıştırmada yeniden denenir); fırlatmamalı */
  release: (t: StandingsTarget) => Promise<void>;
  /** API isteği (1 istek) */
  fetch: (t: StandingsTarget) => Promise<Json[]>;
  /**
   * Döngü 26: bu hata döngüyü durdurur mu (ör. hesap askısı: kalan ligler aynı yanıtı alır). true → hak geri verilir,
   * kalan ligler atlanır, reason 'suspended'. Verilmezse her lig ayrı denenir (eski davranış).
   */
  isFatal?: (e: unknown) => boolean;
  /**
   * Satırları yazar; `prune` true ise bu lig+sezonun eski (bu çekimde gelmeyen) satırlarını da siler.
   * prune false: kısmi yanıt şüphesi (atlanan satır / keskin düşüş) ya da mevcut satır sayısı bilinmiyor.
   */
  store: (t: StandingsTarget, rows: StandingRow[], fetchedAt: Date, prune: boolean) => Promise<void>;
  now?: () => Date;
  warn?: (msg: string) => void;
};

export type StandingsResult = { requests: number; stored: number; skipped: number; reason?: string };

export async function syncStandings(targets: StandingsTarget[], deps: StandingsDeps): Promise<StandingsResult> {
  const res: StandingsResult = { requests: 0, stored: 0, skipped: 0 };
  if (!deps.paid) return { ...res, reason: 'free_plan' };
  if (!targets.length) return res;
  const warn = deps.warn ?? ((m: string) => console.warn(m));
  for (const t of targets) {
    // Hak almadan önce kota: rezerv doluysa hak yakılmaz (lig 6 saat beklemez)
    if (!deps.hasQuota()) {
      res.skipped += targets.length - targets.indexOf(t);
      res.reason = 'quota_reserve';
      warn('[standings] kota rezervi korunuyor; kalan ligler sonraki çalıştırmaya kaldı');
      break;
    }
    // Mevcut satır sayısı: 0 → son çekim boştu (eleme turu / başlamamış sezon) → hak 24 saat; null → bilinmiyor
    let existing: number | null = null;
    try {
      existing = (await deps.existingRows?.(t)) ?? null;
    } catch {
      existing = null;
    }
    let claimed: boolean;
    try {
      claimed = await deps.claim(t, existing === 0 ? STANDINGS_EMPTY_MIN_MINUTES : STANDINGS_MIN_MINUTES);
    } catch (e) {
      // 0024 kurulmadı / DB hatası: hiç istek atılmadan çıkılır (her lig için ayrı denenmez)
      warn(`[standings] claim_standings_fetch: ${e instanceof Error ? e.message : e}`);
      res.reason = 'claim_failed';
      res.skipped += targets.length - targets.indexOf(t);
      break;
    }
    if (!claimed) {
      res.skipped++;
      continue;
    }
    const fetchedAt = deps.now?.() ?? new Date();
    try {
      res.requests++;
      const { rows, dropped } = mapStandingsDetailed(await deps.fetch(t), t, fetchedAt);
      // Boş yanıt (tablosu olmayan turnuva / henüz başlamamış sezon): eski tablo silinmez, hak kalır
      // (tabloda satır yoksa bir sonraki hak 24 saat sonra; bkz. existingRows)
      if (rows.length) {
        // Kısmi yanıt emniyeti (Döngü 11 bulgu 1): atlanan satır varsa ya da satır sayısı mevcut tablonun
        // yarısının altına düştüyse eski satırlar silinmez (yalnız upsert); sayı bilinmiyorsa da silinmez
        const prune = dropped === 0 && existing !== null && rows.length >= existing * STANDINGS_PRUNE_MIN_RATIO;
        if (!prune) {
          warn(
            `[standings] ${t.league_id}/${t.season} eski satır silme atlandı: ${rows.length} satır, ` +
              `${dropped} atlanan, mevcut ${existing ?? 'bilinmiyor'}`,
          );
        }
        await deps.store(t, rows, fetchedAt, prune);
        res.stored += rows.length;
      }
    } catch (e) {
      warn(`[standings] ${t.league_id}/${t.season} atlandı: ${e instanceof Error ? e.message : e}`);
      await deps.release(t);
      if (deps.isFatal?.(e)) {
        res.reason = 'suspended';
        res.skipped += targets.length - targets.indexOf(t) - 1;
        break;
      }
    }
  }
  return res;
}
