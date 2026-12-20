// Tetikleyici: match_chat INSERT → pg_net → bu fonksiyon (bkz. 0008_assistant.sql)
// "Taktik Asistana Sor": tek Gemini çağrısı, girdi = maçın hazır dosyası + soru.
// Yanıttaki sayılar dosyayla doğrulanır: doğrulanamayan sayı içeren cümleler atılır,
// geriye anlamlı yanıt kalmazsa soru hakkı iade edilir (status=failed).
import {
  ASSISTANT_SCHEMA,
  assistantInstruction,
  buildAssistantInput,
  buildDossier,
  isCurrentDossier,
  sanitizeAnswer,
} from '../_shared/dossier.ts';
import { generateJson } from '../_shared/gemini.ts';
import { saveChatReply } from '../_shared/chatWrite.ts';
import { isNbaBoxPending } from '../_shared/nbaBox.ts';
import { admin, authorized, json } from '../_shared/supabaseAdmin.ts';

const MODEL = Deno.env.get('ASSISTANT_MODEL') ?? Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
const MAX_OUTPUT_TOKENS = Number(Deno.env.get('ASSISTANT_MAX_OUTPUT_TOKENS') ?? 300);
const FINISHED = ['FT', 'AET', 'PEN'];

const REFUND_MSG = 'Bu soruya maç verisiyle doğrulanmış bir yanıt veremedim; soru hakkın iade edildi. Soruyu farklı sorabilirsin.';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await authorized(req))) return json({ error: 'unauthorized' }, 401);
  const { message_id } = await req.json().catch(() => ({}));
  if (!Number.isInteger(message_id)) return json({ error: 'message_id' }, 400);

  const { data: msg, error: readError } = await admin.from('match_chat').select('id, fixture_id, question, status').eq('id', message_id).maybeSingle();
  if (readError) return json({ ok: false, reason: 'chat_read_failed' }, 503);
  if (!msg || msg.status !== 'pending') return json({ ok: false, reason: 'yok veya yanıtlanmış' }, 200);

  const finish = (patch: Record<string, unknown>) => saveChatReply(() =>
    admin.from('match_chat').update(patch).eq('id', message_id).eq('status', 'pending').select('id').maybeSingle()
  );
  const fail = async () => {
    const result = await finish({ status: 'failed', answer: REFUND_MSG });
    return result === 'unavailable'
      ? json({ ok: false, reason: 'chat_write_failed' }, 503)
      : json({ ok: false, result });
  };

  try {
    const dossier = await getDossier(msg.fixture_id);
    if (!dossier) {
      return await fail();
    }
    const input = buildAssistantInput(dossier, msg.question);
    const { data, usage } = await generateJson<{ a: string }>({
      apiKey: Deno.env.get('GEMINI_API_KEY')!,
      model: MODEL,
      system: assistantInstruction(dossier),
      input,
      schema: ASSISTANT_SCHEMA,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });
    const raw = data.a?.trim() ?? '';
    const answer = raw ? sanitizeAnswer(raw, dossier, msg.question) : null;
    const ok = !!answer;
    if (answer !== raw) console.warn(`[ask-assistant] ${message_id} doğrulanamayan kısım atıldı`);
    const result = await finish({
      status: ok ? 'answered' : 'failed',
      answer: ok ? answer : REFUND_MSG,
      model: MODEL,
      input_tokens: usage.input,
      output_tokens: usage.output + usage.thought,
    });
    if (result === 'unavailable') return await fail();
    if (result === 'closed') return json({ ok: false, result });
    console.log(`[ask-assistant] ${message_id} ${ok ? 'ok' : 'iade'} · in=${usage.input} out=${usage.output}`);
    return json({ ok });
  } catch (e) {
    console.error(`[ask-assistant] ${message_id}:`, e instanceof Error ? e.message : e);
    return await fail();
  }
});

/** Biten maçta önbellekten; yoksa veritabanından derle (bitmişse sakla) */
async function getDossier(fixtureId: number): Promise<string | null> {
  const { data: cached } = await admin.from('match_dossiers').select('dossier').eq('fixture_id', fixtureId).maybeSingle();
  // Eski sürüm dosya (çıkarımsız) yeniden derlenir
  if (cached?.dossier && isCurrentDossier(cached.dossier as string)) return cached.dossier as string;

  const base = 'fixture_id, sport_type, league_name, home_team, away_team, home_score, away_score, status_short, period_scores, home_coach, away_coach, stats, events, top_players, kickoff_at';
  // deno-lint-ignore no-explicit-any
  const sel = (cols: string) => admin.from('matches').select(cols).eq('fixture_id', fixtureId).maybeSingle<any>();
  // box_score (0014) yoksa onsuz derlenir
  let { data: m, error } = await sel(`${base}, box_score`);
  if (error) ({ data: m } = await sel(base));
  if (!m) return null;
  const [{ data: an }, { data: ht }, { data: al }] = await Promise.all([
    admin.from('match_analyses').select('tactical_payload').eq('fixture_id', fixtureId).maybeSingle(),
    admin.from('match_halftime_reports').select('report_payload').eq('fixture_id', fixtureId).maybeSingle(),
    admin.from('match_alerts').select('minute, title, body').eq('fixture_id', fixtureId).order('created_at'),
  ]);
  const dossier = buildDossier({
    match: m,
    analysis: an?.tactical_payload ?? null,
    halftime: ht?.report_payload ?? null,
    alerts: (al ?? []) as { minute: number | null; title: string; body: string }[],
  });
  // NBA box score henüz gelmediyse önbelleğe alınmaz (geldiğinde dosyaya girsin).
  // [] (denendi, veri yok) veya maç başlangıcından 9 sa geçtiyse box score'suz da saklanır.
  const boxPending = isNbaBoxPending(m);
  if (FINISHED.includes(m.status_short) && !boxPending) {
    await admin.from('match_dossiers').upsert({ fixture_id: fixtureId, dossier, built_at: new Date().toISOString() });
  }
  return dossier;
}
