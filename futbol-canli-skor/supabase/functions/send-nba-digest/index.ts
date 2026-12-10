// F1 — Sabah NBA özeti ("Gece ne oldu?"). Tetikleyici: cron skor-nba-digest (06:05 / 06:35 UTC = 09:05 / 09:35 TSİ,
// 0027_nba_digest.sql). Spec: docs/inovasyon-onerileri.md §0.9.
// API-NBA / API-Sports isteği YOK: yalnız matches (box_score'u nba-sync-tick yazar) okunur. Bu dosya nbaApi'yi içe
// aktarmaz (tests/nbaDigest.test.ts 24 bunu denetler).
// Özellik app_config.nba_digest_enabled = true değilse hiçbir şey yapmaz (0027 KAPALI kurar).
// Kullanıcı başına günde en fazla 1 bildirim: tercih + token filtresinden SONRA atomik sahiplenme (claim_nba_digest),
// sonra gönderim (R-c, Döngü 14: tercihi kapalı ya da token'ı olmayan kullanıcı nba_digest_log'a yazılmaz).
import { generateJson } from '../_shared/gemini.ts';
import { ensureRecaps } from '../_shared/nbaRecaps.ts';
import {
  buildDigest,
  digestPass,
  digestWindow,
  type DigestGame,
  readyForPass,
  toDigestGame,
  userGames,
} from '../_shared/nbaDigest.ts';
import { deliver, filterByPref, IN_CHUNK, isMissingTable, tokensByUser } from '../_shared/pushUsers.ts';
import type { PushMessage } from '../_shared/push.ts';
import { admin, authorized, json } from '../_shared/supabaseAdmin.ts';
import { chunk } from '../_shared/syncUtils.ts';

const TAG = 'send-nba-digest';
const MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
const MAX_OUTPUT_TOKENS = Number(Deno.env.get('NBA_RECAP_MAX_TOKENS') ?? 200);
const edgeRuntime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
const PAGE = 1000;
const MAX_PAGES = 200;
const CLAIM_CHUNK = 500;
const CONFIG_KEYS = ['nba_digest_enabled', 'nba_recap_daily_cap', 'nba_featured_players'];

/** Penceredeki takımları takip eden kullanıcılar → takımları (team_follows, sayfalı) */
async function followersOf(teamIds: number[]): Promise<Map<string, Set<number>> | null> {
  const out = new Map<string, Set<number>>();
  for (const part of chunk(teamIds, IN_CHUNK)) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * PAGE;
      const { data, error } = await admin
        .from('team_follows')
        .select('user_id, team_id')
        .eq('sport_type', 'nba')
        .in('team_id', part)
        .order('user_id')
        .order('team_id')
        .range(from, from + PAGE - 1);
      if (error) {
        console.error(`[${TAG}] team_follows okunamadı:`, error.message);
        return null;
      }
      for (const r of data ?? []) {
        const u = r.user_id as string;
        if (!out.has(u)) out.set(u, new Set());
        out.get(u)!.add(Number(r.team_id));
      }
      if ((data?.length ?? 0) < PAGE) break;
    }
  }
  return out;
}

/**
 * 4-8) Alıcılar → içerik → tercih/token filtresi → sahiplenme → gönderim. Okuma hatasında push ATLANIR ama çağıran
 * özet üretimine yine geçer (Döngü 16 bulgu 7).
 */
async function pushDigests(games: DigestGame[], pass: 1 | 2, dayKey: string, featured: string[]) {
  // 4) Alıcılar: takım takipçileri − bugün zaten sahiplenilmiş olanlar
  const teamIds = [...new Set(games.flatMap((g) => [g.home_team_id, g.away_team_id]).filter((x): x is number => x !== null))];
  const follows = teamIds.length ? await followersOf(teamIds) : new Map<string, Set<number>>();
  if (!follows) return { error: 'team_follows' as const };
  const done = new Set<string>();
  for (const part of chunk([...follows.keys()], IN_CHUNK)) {
    const { data, error } = await admin.from('nba_digest_log').select('user_id').eq('digest_date', dayKey).in('user_id', part);
    if (error) {
      // Kim aldı bilinmiyor: sahiplenme yine tek bildirimi garanti eder, ama güvenli tarafta kal
      console.error(`[${TAG}] nba_digest_log okunamadı:`, error.message);
      return { error: 'digest_log' as const };
    }
    for (const r of data ?? []) done.add(r.user_id as string);
  }

  // 5) Kullanıcı başına içerik (geçiş 1'de hazır olmayan bekletilir)
  let deferred = 0;
  let noFt = 0;
  let noBox = 0;
  const digests = new Map<string, NonNullable<ReturnType<typeof buildDigest>>>();
  for (const [u, teams] of follows) {
    if (done.has(u)) continue;
    const mine = userGames(games, teams);
    if (!mine.length) continue;
    const r = readyForPass(mine, pass);
    if (r === null) {
      deferred++;
      continue;
    }
    const d = buildDigest(r, featured);
    if (!d) {
      noFt++;
      continue;
    }
    if (r.some((g) => !Array.isArray(g.box_score) || !g.box_score.length)) noBox++;
    digests.set(u, d);
  }

  // 6) R-c: tercih + token filtresi SAHİPLENMEDEN ÖNCE (kapalı / token'sız kullanıcı loga yazılmaz)
  const allowed = await filterByPref(admin, 'nba_digest', [...digests.keys()], TAG);
  const tokens = await tokensByUser(admin, allowed, TAG);
  const eligible = allowed.filter((u) => (tokens.get(u) ?? []).length > 0);

  // 7) Atomik sahiplenme: yalnız yeni eklenen kullanıcılar döner (çakışan ikinci çalıştırma boş alır)
  const claimed = new Set<string>();
  for (const part of chunk(eligible, CLAIM_CHUNK)) {
    const { data, error } = await admin.rpc('claim_nba_digest', {
      p_date: dayKey,
      p_pass: pass,
      p_items: part.map((u) => ({ u, f: digests.get(u)!.fixtureIds })),
    });
    if (error) {
      console.error(`[${TAG}] claim_nba_digest hatası, ${part.length} kullanıcı atlandı:`, error.message);
      continue; // sahiplenilmeyen kullanıcıya gönderilmez (ikinci bildirim riski yok)
    }
    for (const r of (data ?? []) as unknown[]) {
      const id = typeof r === 'string' ? r : (r as Record<string, unknown>)?.claim_nba_digest;
      if (typeof id === 'string') claimed.add(id);
    }
  }

  // 8) Gönderim
  const messages: PushMessage[] = [];
  for (const u of claimed) {
    const d = digests.get(u);
    if (!d) continue;
    for (const to of tokens.get(u) ?? []) {
      messages.push({
        to,
        title: d.title,
        body: d.body,
        data: { fixture_id: d.primaryFixtureId, kind: 'nba_digest', tab: 'box', digest_date: dayKey },
      });
    }
  }
  // Döngü 23 (test-raporu Döngü 17 P2-3): gönderim hatası fırlatmaz; sahiplenilen kullanıcılar bugün tekrar almaz
  // (claim yazıldı), hata 500 ile cron loguna düşer ve özet görevi yine başlar.
  let sent: number;
  try {
    sent = await deliver(admin, messages, TAG);
  } catch (e) {
    console.error(`[${TAG}] push gönderilemedi (${messages.length} mesaj):`, e instanceof Error ? e.message : String(e));
    return { error: 'deliver' as const, claimed: claimed.size };
  }
  return {
    error: null,
    users: digests.size,
    pref_off: digests.size - allowed.length,
    no_token: allowed.length - eligible.length,
    claimed: claimed.size,
    deferred,
    no_ft: noFt,
    skipped_no_box: noBox,
    sent,
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await authorized(req))) return json({ error: 'unauthorized' }, 401);
  const body = await req.json().catch(() => ({}));

  // 1) Ayar: 0027 yoksa (anahtar ya da tablo yok) no_schema; kapalıysa disabled. Deploy 0027'den önce zararsız.
  const { data: cfgRows, error: cfgErr } = await admin.from('app_config').select('key, value').in('key', CONFIG_KEYS);
  if (cfgErr) {
    if (isMissingTable(cfgErr)) return json({ ok: true, skipped: 'no_schema' });
    console.error(`[${TAG}] app_config okunamadı:`, cfgErr.message);
    return json({ ok: false, error: 'config' }, 500);
  }
  const cfg = Object.fromEntries((cfgRows ?? []).map((r) => [r.key as string, r.value as unknown]));
  if (!('nba_digest_enabled' in cfg)) return json({ ok: true, skipped: 'no_schema' });
  if (cfg.nba_digest_enabled !== true) return json({ ok: true, skipped: 'disabled' });
  const featured = Array.isArray(cfg.nba_featured_players) ? (cfg.nba_featured_players as unknown[]).filter((x): x is string => typeof x === 'string') : [];

  const now = Date.now();
  const pass = digestPass(now, (body as { pass?: unknown })?.pass);
  const { fromIso, toIso, dayKey } = digestWindow(now);

  // 2) Penceredeki NBA maçları (yalnız DB; API yok). `period` kolonu yok: period_scores / status_detail'den türetilir.
  const { data: rows, error: mErr } = await admin
    .from('matches')
    .select('fixture_id, home_team, away_team, home_team_id, away_team_id, home_score, away_score, status_short, status_detail, kickoff_at, box_score, period_scores')
    .eq('sport_type', 'nba')
    .gte('kickoff_at', fromIso)
    .lt('kickoff_at', toIso);
  if (mErr) {
    console.error(`[${TAG}] matches okunamadı:`, mErr.message);
    return json({ ok: false, error: 'matches' }, 500);
  }
  const games = (rows ?? []).map(toDigestGame);
  const ft = games.filter((g) => g.status_short === 'FT').length;

  // 3) Maç başına özet push'tan SONRA üretilir (Döngü 15 bulgu 2): yavaş Gemini push'u geciktirmesin ve pg_net'in
  // 60 sn zaman aşımında geçiş kaybolmasın. Bkz. 9).

  // 9) Özetler: EdgeRuntime.waitUntil varsa arka planda (yanıt hemen döner), yoksa push'tan sonra sıralı.
  // Push yalnız DB sayılarından kurulduğu için özete bağlı değildir.
  const startRecaps = () => {
    const recapTask = ensureRecaps(admin, games, {
      capCfg: cfg.nba_recap_daily_cap,
      apiKey: Deno.env.get('GEMINI_API_KEY') ?? null,
      model: MODEL,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      generate: generateJson,
      tag: TAG,
    })
      .then((r) => {
        console.log(
          `[${TAG}] recaps pass=${pass} +${r.gemini + r.template}(gemini ${r.gemini}, template ${r.template}, retried ${r.retried}, skipped ${r.skipped}, failed ${r.failed}) in=${r.input} out=${r.output}`,
        );
        return r;
      })
      .catch((e) => {
        console.error(`[${TAG}] recaps HATA`, e instanceof Error ? e.message : String(e));
        return null;
      });
    return edgeRuntime ? (edgeRuntime.waitUntil(recapTask), Promise.resolve('background' as const)) : recapTask;
  };

  // 4-8) Push (özetten ÖNCE; Döngü 15 bulgu 2). Alıcı/log okunamazsa push atlanır, özet yine üretilir (Döngü 16 bulgu 7).
  // Döngü 23 (P2-3): push beklenmedik biçimde fırlatsa da özet görevi finally'de başlar.
  let push: Awaited<ReturnType<typeof pushDigests>> | { error: 'push' } = { error: 'push' };
  let recapsP: ReturnType<typeof startRecaps> | null = null;
  try {
    push = await pushDigests(games, pass, dayKey, featured);
  } catch (e) {
    console.error(`[${TAG}] push HATA`, e instanceof Error ? e.message : String(e));
  } finally {
    recapsP = startRecaps();
  }
  const recaps = await recapsP;

  const out = { ok: push.error === null, pass, day: dayKey, games: games.length, ft, recaps, ...push };
  console.log(
    `[${TAG}] pass=${pass} games=${games.length} ft=${ft} push=${push.error ?? 'ok'} ` +
      ('users' in push ? `users=${push.users} claimed=${push.claimed} deferred=${push.deferred} no_box=${push.skipped_no_box} sent=${push.sent} ` : '') +
      `recaps=${typeof recaps === 'string' ? recaps : 'done'}`,
  );
  // Push okuma hatası: 500 (cron logunda görünür); özet yine üretildi
  return json(out, push.error === null ? 200 : 500);
});
