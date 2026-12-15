/**
 * Döngü 28 (test-raporu Döngü 20 bulgu 1): takılı NS fikstürlerin bir kez tazelenmesi.
 *
 * Sorun: fikstür döngüsü yalnız −1…+1 günü (ücretli: −1…+7) yeniden yazar. Askı/kesinti sırasında başlaması gereken
 * maç canlı listeye hiç girmediyse NS'te takılı kalır (prod: 24–25 Kasım, 18 futbol satırı). NBA'de ertelenen maç
 * normalizeStatus gereği NS kalır.
 *
 * Çözüm: schedule çalıştırmasının sonunda (askıda zaten önce durur) başlama saati ≥ 3 saat geçmiş (alt sınır yok, Döngü 29),
 * hâlâ NS/TBD ve başlamadan sonra HİÇ kontrol edilmemiş (updated_at < kickoff_at) satırlar id ile sorgulanır.
 * Yanıttaki satır yazılır (upsert updated_at = şimdi); istenip yanıtta olmayan id'nin yalnız updated_at'i damgalanır.
 * İki durumda da updated_at > kickoff_at olur → aynı satır bir daha seçilmez ("bir kez"). Ertelenen NBA maçı API'de
 * yine NS dönse de tekrar istenmez.
 *
 * Kota: ücretli futbol `ids=` ile 20 id/istek (en çok 2 istek); ücretsiz futbol tekil `id=` (100/gün) → çalıştırma
 * başına en çok 6 istek (schedule günde 1: 18 satır 3 günde biter); NBA tekil `games?id=` (100/gün) → en çok 3.
 * Her istekten önce sporun isteğe bağlı kota bekçisi sorulur (rezerv korunur). Env: STUCK_REFRESH_MAX.
 */

export const STUCK_MIN_AGE_MS = 3 * 3600_000; // maç kesin bitmiş olsun (uzatma + gecikme payı)
/**
 * Döngü 29 (test-raporu Döngü 21 bulgu 2): 30 günlük alt sınır kaldırıldı — askı 30 günü aşınca takılı satırlar
 * pencereden çıkıp kalıcı NS kalıyordu. "Son başarılı schedule − 2 gün" seçilmedi: o an kalıcı bir yerde tutulmuyor
 * (migration ister) ve ilk tazeleme yazımları onu ileri alıp ücretsiz planda günlere yayılan tazelemenin kalanını
 * pencereden düşürürdü. Kota sınırına güvenilir: her satır en çok bir kez istenir (sonra updated_at > kickoff),
 * çalıştırma başına tavan + kota bekçisi, yeniden eskiye sıra (yeni kesintiler önce). Toplam maliyet takılı satır
 * sayısıyla sınırlı ve tek seferlik.
 */
export const STUCK_STATUSES = ['NS', 'TBD'] as const;
export const STUCK_LIMITS = { footballPaid: 40, footballFree: 6, nba: 3 } as const;
/**
 * DB'den okunan aday sayısı üst sınırı. Döngü 30 (test-raporu Döngü 22 bulgu 2): süzgeç SQL'de (0029
 * stuck_fixture_candidates: damgasız, NS/TBD, kickoff < şimdi − 3 sa) → yalnız gerçek adaylar gelir; damgalı eski NS
 * satırları sınırı doldurup eski adayları dışarıda bırakamaz. 0029 yoksa eski yol (yeniden eskiye 500 NS satırı +
 * istemci süzgeci).
 */
export const STUCK_LOAD_LIMIT = 500;

export type StuckRow = { fixture_id: number; kickoff_at: string; updated_at: string | null };

export function stuckLimit(sport: 'football' | 'nba', paid: boolean, envRaw?: string | null): number {
  const base = sport === 'nba' ? STUCK_LIMITS.nba : paid ? STUCK_LIMITS.footballPaid : STUCK_LIMITS.footballFree;
  const env = envRaw == null || envRaw === '' ? NaN : Number(envRaw);
  // Env yalnız düşürebilir (yanlış değer kotayı yakmasın); 0 = kapalı
  return Number.isInteger(env) && env >= 0 ? Math.min(env, base) : base;
}

/**
 * Saf seçim: başlama saati ≥ 3 sa geçmiş, başlamadan sonra hiç kontrol edilmemiş; yeniden eskiye.
 * Döngü 30 (test-raporu Döngü 22 bulgu 3): `rotate` (refreshStuck UTC gün numarası verir) aday sayısı limiti aşınca
 * başlangıcı her gün `limit` kaydırır (döngüsel). Kalıcı yazım hatası alan en yeni id'ler her gün aynı tavanı yakıp
 * eskileri aç bırakmaz; birikim ceil(aday / limit) günde bir tur döner. Satır başına deneme sayacı migration ister
 * (yeni kolon/tablo) → yapılmadı.
 */
export function pickStuck(rows: StuckRow[], nowMs: number, limit: number, rotate?: number, demoted?: ReadonlySet<number>): number[] {
  if (limit <= 0) return [];
  const sorted = rows
    .map((r) => ({ id: r.fixture_id, ko: Date.parse(r.kickoff_at), upd: r.updated_at ? Date.parse(r.updated_at) : NaN }))
    .filter((r) => !Number.isNaN(r.ko) && nowMs - r.ko >= STUCK_MIN_AGE_MS)
    .filter((r) => Number.isNaN(r.upd) || r.upd < r.ko)
    .sort((a, b) => b.ko - a.ko)
    .map((r) => r.id);
  // Döngü 35 (açık P3): yakın zamanda kalıcı yazım hatası alan id'ler listenin SONUNA (kendi aralarında yeniden eskiye)
  // itilir → sabit baş yuvalarını her çalıştırmada yakmaz; rotasyonlu kuyrukta sırası gelince yine denenir.
  const ids = demoted?.size ? [...sorted.filter((id) => !demoted.has(id)), ...sorted.filter((id) => demoted.has(id))] : sorted;
  if (rotate === undefined || ids.length <= limit) {
    const first = new Set(ids.slice(0, limit));
    return sorted.filter((id) => first.has(id)); // çıktı her durumda yeniden eskiye
  }
  // Döngü 31 (test-raporu Döngü 23 P3-1): en yeni floor(limit/2) id her çalıştırmada başta (yeni takılanlar
  // gecikmesin); kalan yuvalar geri kalan adaylarda döner. Seçilenler yine yeniden eskiye sıralı döner.
  const head = Math.floor(limit / 2);
  const rest = ids.length - head;
  const tail = limit - head;
  const start = (rotate * tail) % rest;
  const picked = new Set<number>();
  for (let i = 0; i < head; i++) picked.add(i);
  for (let k = 0; k < tail; k++) picked.add(head + ((start + k) % rest));
  const chosen = new Set(ids.filter((_, i) => picked.has(i)));
  return sorted.filter((id) => chosen.has(id));
}

/**
 * Döngü 35: hatalı id kaydı (migration yok — app_config `stuck_failed_{spor}` = { "id": hataZamanıMs }). Kayıt
 * STUCK_FAIL_TTL_MS (3 gün) sonra düşer → id yeniden normal sırasına döner (geçici atlama). En çok STUCK_FAIL_MAX
 * id tutulur (en yeni hatalar). Başarılı yazım/damga kaydı siler.
 */
export const STUCK_FAIL_TTL_MS = 3 * 86_400_000;
export const STUCK_FAIL_MAX = 200;
export type StuckFailMap = Record<string, number>;
export const stuckFailKey = (sport: 'football' | 'nba') => `stuck_failed_${sport}`;

export function pruneStuckFails(map: unknown, nowMs: number): StuckFailMap {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
  const live = Object.entries(map as Record<string, unknown>)
    .filter(([id, t]) => /^\d+$/.test(id) && typeof t === 'number' && Number.isFinite(t) && t <= nowMs && nowMs - t < STUCK_FAIL_TTL_MS)
    .sort((a, b) => (b[1] as number) - (a[1] as number))
    .slice(0, STUCK_FAIL_MAX);
  return Object.fromEntries(live) as StuckFailMap;
}

// deno-lint-ignore no-explicit-any
export async function loadStuckFails(db: any, sport: 'football' | 'nba'): Promise<StuckFailMap> {
  const { data, error } = await db.from('app_config').select('value').eq('key', stuckFailKey(sport)).maybeSingle();
  if (error) throw error;
  return (data?.value ?? {}) as StuckFailMap;
}

// deno-lint-ignore no-explicit-any
export async function saveStuckFails(db: any, sport: 'football' | 'nba', map: StuckFailMap): Promise<void> {
  const { error } = await db.from('app_config').upsert({ key: stuckFailKey(sport), value: map }, { onConflict: 'key' });
  if (error) throw error;
}

/**
 * Döngü 31 (test-raporu Döngü 23 P3-2): rotasyon dönemi = schedule aralığı. Ücretli futbol günde 2 kez (03/15Z)
 * çalışır; 12 sa dönemle iki çalıştırma ardışık rotasyon indeksi alır (aynı pencereyi seçmez). Ücretsiz futbol
 * (09Z) ve NBA günde 1 → 24 sa.
 */
export const STUCK_ROTATE_MS = { footballPaid: 12 * 3_600_000, footballFree: 24 * 3_600_000, nba: 24 * 3_600_000 } as const;
export function stuckRotateMs(sport: 'football' | 'nba', paid: boolean): number {
  return sport === 'nba' ? STUCK_ROTATE_MS.nba : paid ? STUCK_ROTATE_MS.footballPaid : STUCK_ROTATE_MS.footballFree;
}

/** Aday yükleme (0029 RPC; yoksa eski sorgu). db: service_role istemcisi */
// deno-lint-ignore no-explicit-any
export async function loadStuckCandidates(db: any, sport: 'football' | 'nba', nowMs: number): Promise<StuckRow[]> {
  const before = new Date(nowMs - STUCK_MIN_AGE_MS).toISOString();
  const rpc = await db.rpc('stuck_fixture_candidates', { p_sport: sport, p_before: before, p_limit: STUCK_LOAD_LIMIT });
  if (!rpc.error) return (rpc.data ?? []) as StuckRow[];
  const { data, error } = await db
    .from('matches')
    .select('fixture_id, kickoff_at, updated_at')
    .eq('sport_type', sport)
    .in('status_short', [...STUCK_STATUSES])
    .lt('kickoff_at', before)
    .order('kickoff_at', { ascending: false })
    .limit(STUCK_LOAD_LIMIT);
  if (error) throw error;
  return (data ?? []) as StuckRow[];
}

export type StuckFetch = { rows: { fixture_id: number }[]; attempted: number[] };
export type StuckDeps = {
  load: () => Promise<StuckRow[]>;
  /** id'leri sorgular; kota bekçisine takılırsa erken durur. `attempted` = gerçekten istenen id'ler */
  fetch: (ids: number[]) => Promise<StuckFetch>;
  write: (rows: { fixture_id: number }[]) => Promise<void>;
  /** yanıtta olmayan (silinmiş / kapsam dışı) id'lerin updated_at'i = şimdi */
  touch: (ids: number[]) => Promise<void>;
  limit: number;
  nowMs: number;
  /** rotasyon dönemi (stuckRotateMs); verilmezse 24 sa */
  rotateMs?: number;
  /** Döngü 35: hatalı id kaydı (loadStuckFails/saveStuckFails); verilmezse demotion yok */
  loadFails?: () => Promise<StuckFailMap>;
  saveFails?: (map: StuckFailMap) => Promise<void>;
  isFatal?: (e: unknown) => boolean;
  warn?: (msg: string) => void;
};
export type StuckResult = { candidates: number; requested: number; refreshed: number; touched: number; demoted?: number; reason?: string };

export async function refreshStuck(deps: StuckDeps): Promise<StuckResult> {
  const res: StuckResult = { candidates: 0, requested: 0, refreshed: 0, touched: 0 };
  if (deps.limit <= 0) return { ...res, reason: 'disabled' };
  let ids: number[];
  // Hatalı id kaydı okunamazsa demotion'sız devam (eski davranış); tazelemeyi durdurmaz
  let fails: StuckFailMap = {};
  let failsOk = false;
  if (deps.loadFails) {
    try {
      fails = pruneStuckFails(await deps.loadFails(), deps.nowMs);
      failsOk = true;
    } catch (e) {
      deps.warn?.(`takılı fikstür hata kaydı okunamadı: ${e instanceof Error ? e.message : e}`);
    }
  }
  const demoted = new Set(Object.keys(fails).map(Number));
  try {
    ids = pickStuck(await deps.load(), deps.nowMs, deps.limit, Math.floor(deps.nowMs / (deps.rotateMs ?? 86_400_000)), demoted);
  } catch (e) {
    deps.warn?.(`takılı fikstürler okunamadı: ${e instanceof Error ? e.message : e}`);
    return { ...res, reason: 'load_error' };
  }
  res.candidates = ids.length;
  if (demoted.size) res.demoted = demoted.size;
  if (!ids.length) return res;
  let got: StuckFetch;
  try {
    got = await deps.fetch(ids);
  } catch (e) {
    if (deps.isFatal?.(e)) throw e; // askı: çağıran zaten durur
    deps.warn?.(`takılı fikstür sorgusu atlandı: ${e instanceof Error ? e.message : e}`);
    return { ...res, reason: 'fetch_error' };
  }
  res.requested = got.attempted.length;
  const asked = new Set(got.attempted);
  const rows = got.rows.filter((r) => asked.has(r.fixture_id));
  // Döngü 29 (test-raporu Döngü 21 bulgu 3): yazım hatası fırlatmaz — loglanır, schedule'ın kalanı (puan durumu) sürer.
  // Döngü 30 (Döngü 22 bulgu 3): toplu yazım düşerse satır satır denenir; yalnız hatalı id'ler o çalıştırmada atlanır
  // (damgalanmaz, sonraki turda yeniden aday; pickStuck rotasyonu eskileri aç bırakmaz). Diğerleri yazılır.
  const failed = new Set<number>();
  if (rows.length) {
    try {
      await deps.write(rows);
    } catch (e) {
      deps.warn?.(`takılı fikstür toplu yazımı düştü, satır satır deneniyor: ${e instanceof Error ? e.message : e}`);
      for (const r of rows) {
        try {
          await deps.write([r]);
        } catch (e2) {
          failed.add(r.fixture_id);
          deps.warn?.(`takılı fikstür ${r.fixture_id} yazılamadı (atlandı): ${e2 instanceof Error ? e2.message : e2}`);
        }
      }
    }
  }
  res.refreshed = rows.length - failed.size;
  if (failed.size) res.reason = 'write_error';
  const returned = new Set(rows.map((r) => r.fixture_id));
  const missing = got.attempted.filter((id) => !returned.has(id));
  let touchedOk = true;
  if (missing.length) {
    try {
      await deps.touch(missing);
      res.touched = missing.length;
    } catch (e) {
      deps.warn?.(`takılı fikstür damgası yazılamadı: ${e instanceof Error ? e.message : e}`);
      res.reason = 'touch_error';
      touchedOk = false;
    }
  }
  if (got.attempted.length < ids.length && !res.reason) res.reason = 'quota';
  // Döngü 35: hata kaydı güncellemesi — yeni hatalılar eklenir, başarıyla yazılan/damgalanan id'ler silinir
  if (deps.saveFails && failsOk) {
    const next: StuckFailMap = { ...fails };
    let changed = false;
    for (const id of failed) {
      next[String(id)] = deps.nowMs;
      changed = true;
    }
    const done = [...rows.map((r) => r.fixture_id).filter((id) => !failed.has(id)), ...(touchedOk ? missing : [])];
    for (const id of done) {
      if (String(id) in next) {
        delete next[String(id)];
        changed = true;
      }
    }
    if (changed) {
      try {
        await deps.saveFails(pruneStuckFails(next, deps.nowMs));
      } catch (e) {
        deps.warn?.(`takılı fikstür hata kaydı yazılamadı: ${e instanceof Error ? e.message : e}`);
      }
    }
  }
  return res;
}
