/**
 * Taşıma kodu küresel kilit izleme (Döngü 35; test turu 27 P2). 0031 redeem_follow_transfer son 60 dk'da ≥ 100
 * hatalı deneme görünce HERKES için 'busy' döner (doğru kod da). Kilit kendiliğinden açılır ama sık tetiklenirse
 * ya kaba kuvvet denemesi vardır ya da eşik meşru kullanıcıyı kesiyordur → operatör görmeli.
 *
 * Yeni cron yok: sync-matches schedule çalışmasına bağlı (ücretsiz 09:00 UTC, ücretli 03/15 UTC). Her çalışmada
 * follow_transfer_fails (10 dk kovalar, RPC 1 günden eskiyi siler) okunur, son 24 saatte kilidin açık olduğu
 * SAAT sayısı loglanır; > TRANSFER_BUSY_WARN_HOURS (3) ise console.warn. Okuma service_role ile; tablo yoksa
 * (0031 öncesi) sessizce atlanır. Hata senkronu asla bozmaz (throw yok).
 *
 * Admin karşılığı (SQL Editor): docs/ucretli-gecis.md D5.
 *
 * Döngü 36 (test turu 28 P3-d) — sayı bir ALT SINIRDIR: kilit açıkken RPC 'busy' döner ve denemeyi saymaz, yani kilit
 * süresince yeni kova yazılmaz. Kilit saat sınırını aşıp yeni saatte sürdüyse o saatte satır olmayabilir → o saat
 * sayılmaz. Hesap kova sonundaki toplamla yapılır (kova içindeki an değil); eşiği aşan kova kendi saatine yazılır.
 * Ayrıca RPC 1 günden eski kovaları yalnız çağrıldığında siler; okuma zaten son 25 saati alır.
 */
export const TRANSFER_BUCKET_MS = 600_000;
export const TRANSFER_BUSY_WINDOW_MS = 3_600_000;
export const TRANSFER_BUSY_LIMIT = 100;
export const TRANSFER_BUSY_WARN_HOURS = 3;

export type FailBucket = { bucket: string; fails: number };
export type TransferWatch = { busyHours: number; totalFails: number; peak: number; warn: boolean };

/**
 * Saf hesap. Her kova sonu için 0031'deki kuralın aynısı uygulanır: o ana kadar başlangıcı son 60 dk içinde olan
 * kovaların toplamı (kova başlangıcı > an − 60 dk ⇒ kendisi + önceki 5 kova) ≥ 100 ise o kovanın UTC saati "busy".
 * Yalnız son 24 saatte BAŞLAYAN kovalar sayılır; pencere hesabı için 24 sa öncesindeki kovalar da kullanılır.
 */
export function busyHours(rows: FailBucket[], nowMs: number): TransferWatch {
  const byStart = new Map<number, number>();
  for (const r of rows) {
    const t = Date.parse(r.bucket);
    const n = Number(r.fails);
    if (!Number.isFinite(t) || !Number.isFinite(n) || n <= 0) continue;
    const start = Math.floor(t / TRANSFER_BUCKET_MS) * TRANSFER_BUCKET_MS;
    byStart.set(start, (byStart.get(start) ?? 0) + n);
  }
  const from = nowMs - 86_400_000;
  const back = TRANSFER_BUSY_WINDOW_MS / TRANSFER_BUCKET_MS; // 6 kova
  const hours = new Set<number>();
  let totalFails = 0;
  let peak = 0;
  for (const [start, n] of byStart) {
    if (start < from || start > nowMs) continue;
    totalFails += n;
    let sum = 0;
    for (let i = 0; i < back; i++) sum += byStart.get(start - i * TRANSFER_BUCKET_MS) ?? 0;
    peak = Math.max(peak, sum);
    if (sum >= TRANSFER_BUSY_LIMIT) hours.add(Math.floor(start / 3_600_000));
  }
  return { busyHours: hours.size, totalFails, peak, warn: hours.size > TRANSFER_BUSY_WARN_HOURS };
}

type FailsReader = {
  from(table: 'follow_transfer_fails'): {
    select(cols: string): {
      gte(col: string, v: string): PromiseLike<{ data: FailBucket[] | null; error: { code?: string; message: string } | null }>;
    };
  };
};

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

export async function watchTransferFails(db: FailsReader, nowMs = Date.now()): Promise<TransferWatch | null> {
  try {
    const since = new Date(nowMs - 86_400_000 - TRANSFER_BUSY_WINDOW_MS).toISOString();
    const { data, error } = await db.from('follow_transfer_fails').select('bucket, fails').gte('bucket', since);
    if (error) {
      if (!MISSING_TABLE.has(error.code ?? '')) console.warn('[transfer-watch] okunamadı:', error.message);
      return null;
    }
    const w = busyHours(data ?? [], nowMs);
    const line = `[transfer-watch] busy_hours_24h=${w.busyHours} fails_24h=${w.totalFails} peak_60m=${w.peak}`;
    if (w.warn) console.warn(`${line} UYARI: taşıma kilidi son 24 sa ${w.busyHours} saat açıldı (> ${TRANSFER_BUSY_WARN_HOURS}); kaba kuvvet ya da eşik incelensin`);
    else console.log(line);
    return w;
  } catch (e) {
    console.warn('[transfer-watch] okunamadı:', e instanceof Error ? e.message : e);
    return null;
  }
}
