/**
 * Ücretli futbol modu — istemci tarafı (Döngü 22). Sunucu özeti: 0028 football_paid_config()
 * ({ paid, plan_state, active, features }). Tek anahtar app_config.api_paid; plan 'degraded' ise active=false.
 * [K-API] özellikleri ücretli modda varsayılan açık; app_config.football_features'ta `false` olan kapalıdır.
 * Edge tarafındaki eşi: supabase/functions/_shared/paidMode.ts (aynı anahtar adları). İçe aktarma yok (Deno testli).
 */
export const FOOTBALL_FEATURES = ['standings', 'smart_alarm', 'red_card', 'halftime_auto', 'live_detail'] as const;
export type FootballFeature = (typeof FOOTBALL_FEATURES)[number];
export type FootballPaidConfig = { active: boolean; features: Record<FootballFeature, boolean> };

export const allFeatures = (on: boolean): Record<FootballFeature, boolean> =>
  Object.fromEntries(FOOTBALL_FEATURES.map((f) => [f, on])) as Record<FootballFeature, boolean>;

/** RPC yanıtı → yapılandırma; biçim tanınmazsa null (bilinmiyor: ücretli metin gösterilmez) */
export function parseFootballConfig(raw: unknown): FootballPaidConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as { active?: unknown; features?: unknown };
  if (typeof r.active !== 'boolean') return null;
  const f = r.features && typeof r.features === 'object' && !Array.isArray(r.features) ? (r.features as Record<string, unknown>) : {};
  return {
    active: r.active,
    features: Object.fromEntries(FOOTBALL_FEATURES.map((k) => [k, f[k] !== false])) as Record<FootballFeature, boolean>,
  };
}

/** Özellik açık mı: null = bilinmiyor */
export const featureEnabled = (cfg: FootballPaidConfig | null, f: FootballFeature): boolean | null =>
  cfg === null ? null : cfg.active && cfg.features[f];
