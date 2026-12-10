// F1 maç özetleri (nba_game_recaps): send-nba-digest'ten ayrıldı (Döngü 16 bulgu 7). DB ve Gemini parametreyle gelir
// (testte sahte nesne; supabaseAdmin içe aktarılmaz).
//
// Eşzamanlılık: Gemini'den ÖNCE satır sahiplenilir. Şablon özet (`source='template'`) `on conflict do nothing` ile
// eklenir ve yalnız ekleyen çalıştırma satırı geri alır (returning). Satırı alamayan çalıştırma (başka çalıştırma
// sahiplendi ya da özet zaten var) o maç için Gemini çağırmaz. Sahip, Gemini özeti bekçiden geçerse satırı
// `source='gemini'` olarak günceller (yalnız hâlâ 'template' ise). Migration gerekmez (0027 kısıtları yeterli:
// recap boş olamaz, source gemini|template). Kart bu arada şablon metni gösterebilir; sonra AI metni gelir.
//
// Yeniden deneme (Döngü 23, test-raporu Döngü 17 P2-1): Gemini hatası, bekçi reddi, sınır/anahtar yokluğu ya da
// waitUntil ölümü satırı `source='template', model=null` bırakır. Sonraki geçiş bu satırı BİR KEZ daha dener:
// `model` null → RECAP_RETRY_MARK koşullu güncellemesiyle (compare-and-set) sahiplenir; yalnız güncelleyen çalıştırma
// Gemini çağırır. İkinci deneme de olmazsa işaret kalır → bir daha denenmez (sınırsız döngü yok). Migration gerekmez
// (0027 `model text` boş olabilir; şablon satırında başka anlamı yok).
// Döngü 24 (test-raporu Döngü 18 bulgu 3): yeniden deneme yalnız satır RETRY_MIN_AGE_MS (10 dk) eskiyse. İlk sahip
// Gemini'yi beklerken (satır template, model null) eşzamanlı ikinci çalıştırma onu "başarısız" sanıp çağrıyı tekrarlamaz.
import type { GeminiUsage } from './gemini.ts';
import {
  allowedNumbers,
  type DigestGame,
  fallbackRecap,
  parseCap,
  RECAP_SCHEMA,
  RECAP_SYSTEM,
  recapInput,
  validateRecap,
} from './nbaDigest.ts';
import { chunk } from './syncUtils.ts';

export const RECAP_CAP_DEFAULT = 20;
/** Şablon satırında "ikinci deneme sahiplenildi" işareti (nba_game_recaps.model). Gemini satırında model adı durur */
export const RECAP_RETRY_MARK = 'retry';
/** Şablon satırı bu kadar eski değilse yeniden denenmez (ilk sahip hâlâ çalışıyor olabilir) */
export const RETRY_MIN_AGE_MS = 10 * 60_000;
const IN_CHUNK = 100;

// deno-lint-ignore no-explicit-any
export type RecapDb = { from(table: string): any };
export type GenerateFn = (opts: {
  apiKey: string;
  model: string;
  system: string;
  input: string;
  schema: object;
  maxOutputTokens: number;
}) => Promise<{ data: { recap: string }; usage: GeminiUsage }>;

export type RecapOpts = {
  capCfg: unknown;
  apiKey: string | null;
  model: string;
  maxOutputTokens: number;
  generate: GenerateFn;
  tag?: string;
  nowMs?: number;
};

export type RecapStat = {
  gemini: number;
  template: number;
  skipped: number;
  failed: number;
  /** ikinci deneme sahiplenilen şablon satırı sayısı */
  retried: number;
  input: number;
  output: number;
};

/** Özet üretilecek maç: FT + skorlu + box'lı */
export const recapReady = (g: DigestGame) =>
  g.status_short === 'FT' && g.home_score !== null && g.away_score !== null && Array.isArray(g.box_score) && g.box_score.length > 0;

/** FT + box'lı + özeti olmayan maçlara özet. Maç başına try/catch; bir maçın hatası diğerlerini durdurmaz. */
export async function ensureRecaps(db: RecapDb, games: DigestGame[], o: RecapOpts): Promise<RecapStat> {
  const tag = o.tag ?? 'nba-recaps';
  const stat: RecapStat = { gemini: 0, template: 0, skipped: 0, failed: 0, retried: 0, input: 0, output: 0 };
  const cands = games.filter(recapReady);
  if (!cands.length) return stat;
  const nowMs = o.nowMs ?? Date.now();
  const have = new Set<number>();
  /** şablon + henüz yeniden denenmemiş (model null): bir kez daha denenir */
  const retry = new Set<number>();
  for (const part of chunk(cands.map((g) => g.fixture_id), IN_CHUNK)) {
    const { data, error } = await db.from('nba_game_recaps').select('fixture_id, source, model, created_at').in('fixture_id', part);
    if (error) {
      console.error(`[${tag}] nba_game_recaps okunamadı:`, error.message);
      return stat;
    }
    for (const r of data ?? []) {
      const id = Number(r.fixture_id);
      if (r.source === 'template' && r.model === null) {
        // Genç satır: ilk sahip hâlâ Gemini bekliyor olabilir → bu geçişte dokunulmaz (sonraki geçiş dener)
        const age = nowMs - Date.parse(String(r.created_at ?? ''));
        if (age >= RETRY_MIN_AGE_MS) retry.add(id);
        else have.add(id);
      } else have.add(id);
    }
  }
  const todo = cands.filter((g) => !have.has(g.fixture_id));
  if (!todo.length) return stat;

  const cap = parseCap(o.capCfg, RECAP_CAP_DEFAULT);
  const since = new Date((o.nowMs ?? Date.now()) - 24 * 3_600_000).toISOString();
  const { count, error: cntErr } = await db
    .from('nba_game_recaps')
    .select('fixture_id', { count: 'exact', head: true })
    .eq('source', 'gemini')
    .gte('created_at', since);
  // Sayılamazsa Gemini kullanılmaz (sınır aşılmasın; şablon yeter)
  let used = cntErr ? cap : (count ?? 0);

  for (const g of todo) {
    try {
      if (retry.has(g.fixture_id)) {
        // 1b) İkinci deneme: çağrı yapılamayacaksa hak harcanmaz (işaret konmaz, sonraki geçiş dener)
        if (!o.apiKey || used >= cap) {
          stat.skipped++;
          continue;
        }
        const { data: re, error: reErr } = await db
          .from('nba_game_recaps')
          .update({ model: RECAP_RETRY_MARK })
          .eq('fixture_id', g.fixture_id)
          .eq('source', 'template')
          .is('model', null)
          .lt('created_at', new Date(nowMs - RETRY_MIN_AGE_MS).toISOString())
          .select('fixture_id');
        if (reErr) throw new Error(reErr.message);
        if (!re?.length) {
          stat.skipped++; // başka çalıştırma yeniden denemeyi sahiplendi
          continue;
        }
        stat.retried++;
      } else {
        // 1) Sahiplen: şablon satırı ekle; yalnız ekleyen çalıştırma satırı geri alır
        const { data: claimed, error: insErr } = await db
          .from('nba_game_recaps')
          .upsert({ fixture_id: g.fixture_id, recap: fallbackRecap(g), source: 'template' }, { onConflict: 'fixture_id', ignoreDuplicates: true })
          .select('fixture_id');
        if (insErr) throw new Error(insErr.message);
        if (!claimed?.length) {
          stat.skipped++; // başka çalıştırma sahiplendi / özet var: Gemini çağrılmaz
          continue;
        }
      }
      // 2) Sahip: sınır altındaysa Gemini; bekçiden geçerse satırı yükselt
      let recap: string | null = null;
      let usage: GeminiUsage = { input: 0, output: 0, thought: 0 };
      if (o.apiKey && used < cap) {
        used++; // çağrı yapıldı: bekçiden geçmese de sınırdan düşer
        try {
          const res = await o.generate({
            apiKey: o.apiKey,
            model: o.model,
            system: RECAP_SYSTEM,
            input: recapInput(g),
            schema: RECAP_SCHEMA,
            maxOutputTokens: o.maxOutputTokens,
          });
          usage = res.usage;
          stat.input += usage.input;
          stat.output += usage.output + usage.thought;
          recap = validateRecap(res.data?.recap, g);
          if (!recap) console.warn(`[${tag}] recap ${g.fixture_id}: bekçi reddetti (izinli sayılar ${allowedNumbers(g).size}), şablon kalır`);
        } catch (e) {
          console.warn(`[${tag}] recap ${g.fixture_id}: Gemini hatası, şablon kalır:`, e instanceof Error ? e.message : String(e));
        }
      }
      if (recap) {
        const { error: upErr } = await db
          .from('nba_game_recaps')
          .update({ recap, source: 'gemini', model: o.model, input_tokens: usage.input, output_tokens: usage.output + usage.thought })
          .eq('fixture_id', g.fixture_id)
          .eq('source', 'template');
        if (upErr) throw new Error(upErr.message);
        stat.gemini++;
      } else {
        stat.template++;
      }
      console.log(`[${tag}] recap ${g.fixture_id} ${recap ? 'gemini' : 'template'} · in=${usage.input} out=${usage.output + usage.thought}`);
    } catch (e) {
      stat.failed++;
      console.error(`[${tag}] recap ${g.fixture_id} yazılamadı:`, e instanceof Error ? e.message : String(e));
    }
  }
  return stat;
}
