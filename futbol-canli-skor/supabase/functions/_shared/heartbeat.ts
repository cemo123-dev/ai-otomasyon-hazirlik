/**
 * Sunucu nabzı (Döngü 30; test-raporu Döngü 22 bulgu 1). sync-matches / sync-nba her BAŞARILI API çalışmasında
 * (fikstür penceresi boş olsa da) app_config'e `sync_heartbeat_{spor}` = ISO zaman yazar. Askıda çalışma hata ile
 * biter → damga yok → nabız ilerlemez. İstemci 0029 sync_heartbeat() ile okur (src/lib/freshness.ts, 26 sa eşiği).
 * Yazım migration istemez (service_role, app_config key/value); hata senkronu bozmaz.
 * Ayrı anahtar: iki fonksiyon aynı satırı okuyup-yazıp birbirinin alanını ezmesin.
 */
export const heartbeatKey = (sport: 'football' | 'nba') => `sync_heartbeat_${sport}`;

type ConfigWriter = {
  from(table: 'app_config'): {
    upsert(row: { key: string; value: unknown }, opts: { onConflict: string }): PromiseLike<{ error: { message: string } | null }>;
  };
};

export async function stampHeartbeat(db: ConfigWriter, sport: 'football' | 'nba', now = new Date()): Promise<boolean> {
  try {
    const { error } = await db.from('app_config').upsert({ key: heartbeatKey(sport), value: now.toISOString() }, { onConflict: 'key' });
    if (error) {
      console.warn(`[heartbeat] ${sport} nabzı yazılamadı:`, error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.warn(`[heartbeat] ${sport} nabzı yazılamadı:`, e instanceof Error ? e.message : e);
    return false;
  }
}
