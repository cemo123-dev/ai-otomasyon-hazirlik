// F14 "Takiplerini yeni telefona taşı" (Döngü 33, 0031): saf yardımcılar. Deno testinden doğrudan içe aktarılır
// (supabase/functions/tests/transfer_d33.test.ts). Sunucu kuralları supabase/migrations/0031_follow_transfer.sql.

/**
 * Davet koduyla aynı alfabe (0, 1, I, L, O yok); taşıma kodu 10 karakter, "ABCDE-FGHJK" gösterilir (davet 6, tiresiz).
 * Döngü 34 (test turu 26 P2-1): 8 → 10 karakter (31^10) + sunucuda genel hata sınırı ('busy').
 */
export const TRANSFER_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TRANSFER_LEN = 10;
const HALF = TRANSFER_LEN / 2;
const RE = /^[A-HJKMNP-Z2-9]{10}$/;

/** Kullanıcı girdisi → sunucunun beklediği biçim (büyük harf; boşluk ve tire atılır) */
export const normalizeTransferInput = (raw: string): string => String(raw ?? '').toUpperCase().replace(/[\s-]/g, '');

export const isValidTransferCode = (raw: string): boolean => RE.test(normalizeTransferInput(raw));

/** "ABCDEFGHJK" → "ABCDE-FGHJK" */
export function groupTransferCode(code: string): string {
  const c = normalizeTransferInput(code);
  return c.length === TRANSFER_LEN ? `${c.slice(0, HALF)}-${c.slice(HALF)}` : c;
}

/** Yazarken tireyi kendisi ekler: "abcdef" → "ABCDE-F" (en çok 10 karakter) */
export function formatTransferTyping(raw: string): string {
  const c = normalizeTransferInput(raw).slice(0, TRANSFER_LEN);
  return c.length > HALF ? `${c.slice(0, HALF)}-${c.slice(HALF)}` : c;
}

/** Alfabe dışı karakter (0, 1, I, L, O vb.) girildi mi */
export const hasForeignTransferChar = (raw: string): boolean =>
  [...normalizeTransferInput(raw)].some((ch) => !TRANSFER_ALPHABET.includes(ch));

export type TransferCreate =
  | { status: 'ok'; code: string; expiresAt: string }
  | { status: 'rate_limited' | 'unavailable' | 'unauthenticated' };

export type TransferRedeemStatus =
  | 'ok'
  | 'invalid'
  | 'expired'
  | 'used'
  | 'self'
  | 'rate_limited'
  | 'busy'
  | 'unavailable'
  | 'unauthenticated';
export type TransferRedeem = { status: TransferRedeemStatus; teams?: number; matches?: number; prefs?: boolean };

/** Sunucu jsonb yanıtı → tip (bilinmeyen durum 'invalid') */
export function parseTransferRedeem(raw: unknown): TransferRedeem {
  const r = (raw ?? {}) as Record<string, unknown>;
  const known: TransferRedeemStatus[] = ['ok', 'invalid', 'expired', 'used', 'self', 'rate_limited', 'busy', 'unavailable', 'unauthenticated'];
  const status = known.includes(r.status as TransferRedeemStatus) ? (r.status as TransferRedeemStatus) : 'invalid';
  if (status !== 'ok') return { status };
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return { status, teams: n(r.teams), matches: n(r.matches), prefs: r.prefs === true };
}

export function parseTransferCreate(raw: unknown): TransferCreate {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.status === 'ok' && typeof r.code === 'string' && RE.test(r.code) && typeof r.expires_at === 'string') {
    return { status: 'ok', code: r.code, expiresAt: r.expires_at };
  }
  if (r.status === 'rate_limited' || r.status === 'unauthenticated') return { status: r.status };
  return { status: 'unavailable' };
}

/** Sonuç metni (pazarlama Değişiklik 3: "taşı"; "yedek / bulut / güvende / Pro taşınır" denmez) */
export function transferRedeemText(r: TransferRedeem): { tone: 'ok' | 'error'; text: string } {
  switch (r.status) {
    case 'ok': {
      const parts = [`${r.teams ?? 0} takım`, `${r.matches ?? 0} maç`];
      return {
        tone: 'ok',
        text: `Takiplerin bu telefona taşındı: ${parts.join(', ')}${r.prefs ? ' ve bildirim ayarların' : ''}. Eski telefon da takipleri tutmaya devam eder.`,
      };
    }
    case 'expired':
      return { tone: 'error', text: 'Bu kodun süresi dolmuş. Eski telefonda yeni kod oluştur.' };
    case 'used':
      return { tone: 'error', text: 'Bu kod kullanılmış ya da yerine yenisi oluşturulmuş. Eski telefonda yeni kod oluştur.' };
    case 'self':
      return { tone: 'error', text: 'Bu kod bu telefonda oluşturuldu. Kodu yeni telefonda gir.' };
    case 'rate_limited':
      return { tone: 'error', text: 'Çok fazla hatalı deneme. 24 saat sonra tekrar dene.' };
    case 'busy':
      return { tone: 'error', text: 'Taşıma şu an geçici olarak kapalı. Biraz sonra tekrar dene.' };
    case 'unavailable':
      return { tone: 'error', text: 'Taşıma şu an kullanılamıyor.' };
    case 'unauthenticated':
      return { tone: 'error', text: 'Oturum açılamadı. Bağlantını kontrol edip tekrar dene.' };
    default:
      return { tone: 'error', text: 'Kod bulunamadı. Harfleri kontrol et.' };
  }
}

const TSI_MS = 3 * 3_600_000;
const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/** "Son geçerlilik: 12 Aralık 05:30 (TSİ)" (saat eki "'a/'e" söyleyişe göre değiştiği için eksiz biçim) */
export function transferExpiryLabel(expiresAt: string): string {
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return '24 saat geçerli';
  const d = new Date(ms + TSI_MS);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `Son geçerlilik: ${d.getUTCDate()} ${TR_MONTHS[d.getUTCMonth()]} ${hh}:${mm} (TSİ)`;
}
