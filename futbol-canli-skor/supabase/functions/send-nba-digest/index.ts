// F1 — Sabah NBA özeti ("Gece ne oldu?"). Tetikleyici: cron skor-nba-digest (06:05 / 06:35 UTC = 09:05 / 09:35 TSİ,
// 0027_nba_digest.sql). Spec: docs/inovasyon-onerileri.md §0.9.
// API-NBA / API-Sports isteği YOK: yalnız matches (box_score'u nba-sync-tick yazar) okunur. Bu dosya nbaApi'yi içe
// aktarmaz (tests/nbaDigest.test.ts 24 bunu denetler).
// Özellik app_config.nba_digest_enabled = true değilse hiçbir şey yapmaz (0027 KAPALI kurar).
// Kullanıcı başına günde en fazla 1 bildirim: tercih + token filtresinden SONRA atomik sahiplenme (claim_nba_digest),
// sonra gönderim (R-c, Döngü 14: tercihi kapalı ya da token'ı olmayan kullanıcı nba_digest_log'a yazılmaz).
import { generateJson } from '../_shared/gemini.ts';
import {
  allowedNumbers,
  buildDigest,
  digestPass,
  digestWindow,
  type DigestGame,
  fallbackRecap,
  parseCap,
  readyForPass,
  RECAP_SCHEMA,
  RECAP_SYSTEM,
  recapInput,
  toDigestGame,
  userGames,
  validateRecap,
} from '../_shared/nbaDigest.ts';
import { deliver, filterByPref, IN_CHUNK, isMissingTable, tokensByUser } from '../_shared/pushUsers.ts';
import type { PushMessage } from '../_shared/push.ts';
import { admin, authorized, json } from '../_shared/supabaseAdmin.ts';
import { chunk } from '../_shared/syncUtils.ts';

const TAG = 'send-nba-digest';
const MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
const MAX_OUTPUT_TOKENS = Number(Deno.env.get('NBA_RECAP_MAX_TOKENS') ?? 200);
const RECAP_CAP_DEFAULT = 20;
const PAGE = 1000;
const MAX_PAGES = 200;
const CLAIM_CHUNK = 500;
const CONFIG_KEYS = ['nba_digest_enabled', 'nba_recap_daily_cap', 'nba_featured_players'];

const ready = (g: DigestGame) =>
  g.status_short === 'FT' && g.home_score !== null && g.away_score !== null && Array.isArray(g.box_score) && g.box_score.length > 0;

/** FT + box'lı + özeti olmayan maçlara özet (Gemini, sınır/hata/bekçi → şablon). Maç başına try/catch. */
async function ensureRecaps(games: DigestGame[], capCfg: unknown) {
  const stat = { gemini: 0, template: 0, failed: 0, input: 0, output: 0 };
  const cands = games.filter(ready);
  if (!cands.length) return stat;
  const have = new Set<number>();
  for (const part of chunk(cands.map((g) => g.fixture_id), IN_CHUNK)) {
    const { data, error } = await admin.from('nba_game_recaps').select('fixture_id').in('fixture_id', part);
    if (error) {
      console.error(`[${TAG}] nba_game_recaps okunamadı:`, error.message);
      return stat; // özetsiz devam: bildirim özetten bağımsız
    }
    for (const r of data ?? []) have.add(Number(r.fixture_id));
  }
  const todo = cands.filter((g) => !have.has(g.fixture_id));
  if (!todo.length) return stat;

  const cap = parseCap(capCfg, RECAP_CAP_DEFAULT);
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { count, error: cntErr } = await admin
    .from('nba_game_recaps')
    .select('fixture_id', { count: 'exact', head: true })
    .eq('source', 'gemini')
    .gte('created_at', since);
  // Sayılamazsa Gemini kullanılmaz (sınır aşılmasın; şablon yeter)
  let used = cntErr ? cap : count ?? 0;
  const apiKey = Deno.env.get('GEMINI_API_KEY');

  for (const g of todo) {
    try {
      let recap: string | null = null;
      let usage = { input: 0, output: 0, thought: 0 };
      if (apiKey && used < cap) {
        used++; // çağrı yapıldı: bekçiden geçmese de sınırdan düşer
        try {
          const res = await generateJson<{ recap: string }>({
            apiKey,
            model: MODEL,
            system: RECAP_SYSTEM,
            input: recapInput(g),
            schema: RECAP_SCHEMA,
            maxOutputTokens: MAX_OUTPUT_TOKENS,
          });
          usage = res.usage;
          stat.input += usage.input;
          stat.output += usage.output + usage.thought;
          recap = validateRecap(res.data?.recap, g);
          if (!recap) console.warn(`[${TAG}] recap ${g.fixture_id}: bekçi reddetti (izinli sayılar ${allowedNumbers(g).size}), şablon`);
        } catch (e) {
          console.warn(`[${TAG}] recap ${g.fixture_id}: Gemini hatası, şablon:`, e instanceof Error ? e.message : String(e));
        }
      }
      type RecapRow = {
        fixture_id: number;
        recap: string;
        source: 'gemini' | 'template';
        model: string | null;
        input_tokens: number | null;
        output_tokens: number | null;
      };
      const row: RecapRow = recap
        ? { fixture_id: g.fixture_id, recap, source: 'gemini', model: MODEL, input_tokens: usage.input, output_tokens: usage.output + usage.thought }
        : { fixture_id: g.fixture_id, recap: fallbackRecap(g), source: 'template', model: null, input_tokens: null, output_tokens: null };
      const { error } = await admin.from('nba_game_recaps').upsert(row, { onConflict: 'fixture_id', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      if (recap) stat.gemini++;
      else stat.template++;
      console.log(`[${TAG}] recap ${g.fixture_id} ${row.source} · in=${usage.input} out=${usage.output + usage.thought}`);
    } catch (e) {
      stat.failed++;
      console.error(`[${TAG}] recap ${g.fixture_id} yazılamadı:`, e instanceof Error ? e.message : String(e));
    }
  }
  return stat;
}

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

  // 3) Maç başına özet (uygulama içi; push'a girmez)
  const recaps = await ensureRecaps(games, cfg.nba_recap_daily_cap);

  // 4) Alıcılar: takım takipçileri − bugün zaten sahiplenilmiş olanlar
  const teamIds = [...new Set(games.flatMap((g) => [g.home_team_id, g.away_team_id]).filter((x): x is number => x !== null))];
  const follows = teamIds.length ? await followersOf(teamIds) : new Map<string, Set<number>>();
  if (!follows) return json({ ok: false, error: 'team_follows' }, 500);
  const done = new Set<string>();
  for (const part of chunk([...follows.keys()], IN_CHUNK)) {
    const { data, error } = await admin.from('nba_digest_log').select('user_id').eq('digest_date', dayKey).in('user_id', part);
    if (error) {
      // Kim aldı bilinmiyor: sahiplenme yine tek bildirimi garanti eder, ama güvenli tarafta kal
      console.error(`[${TAG}] nba_digest_log okunamadı:`, error.message);
      return json({ ok: false, error: 'digest_log' }, 500);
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
  const sent = await deliver(admin, messages, TAG);

  const out = {
    ok: true,
    pass,
    day: dayKey,
    games: games.length,
    ft,
    recaps,
    users: digests.size,
    pref_off: digests.size - allowed.length,
    no_token: allowed.length - eligible.length,
    claimed: claimed.size,
    deferred,
    no_ft: noFt,
    skipped_no_box: noBox,
    sent,
  };
  console.log(
    `[${TAG}] pass=${pass} games=${games.length} ft=${ft} recaps=+${recaps.gemini + recaps.template}(gemini ${recaps.gemini}, template ${recaps.template}, failed ${recaps.failed}) users=${digests.size} claimed=${claimed.size} deferred=${deferred} no_box=${noBox} sent=${sent} in=${recaps.input} out=${recaps.output}`,
  );
  return json(out);
});
