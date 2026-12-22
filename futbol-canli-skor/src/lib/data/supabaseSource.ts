import type { SupabaseClient } from '@supabase/supabase-js';
import { teamWeekRowLimit } from '@/lib/teamWeek';
import { ensureSession } from '../supabase';
import {
  type AnalysisRequestResult,
  type AnyTacticalPayload,
  type AskResult,
  type ChatMessage,
  type HalftimePayload,
  type HalftimeRequestResult,
  type Match,
  type MatchAlert,
  type NbaRecap,
  type NotificationPrefs,
  type PreviewPayload,
  type PreviewRequestResult,
  type RedCardAnalysis,
  DEFAULT_PREFS,
  FINISHED_STATUSES,
  type FollowedTeam,
  type Sport,
} from '../types';
import { istanbulDayKey, istanbulDayStartMs } from '../days';
import { SHOWCASE_WINDOW_MS } from '../showcase';
import { allFeatures, parseFootballConfig } from '../paidFeatures';
import type { Standing } from '../standings';
import { localizeTeams, trTeam } from '../teamNames';
import { normalizeTransferInput, parseTransferCreate, parseTransferRedeem } from '../transfer';
import type { DataSource, RedeemResult } from './types';

// preview_status 0005_prematch.sql, halftime_* 0006_halftime.sql ile gelir.
// Liste (3 günün tüm maçları) yalnız MatchRow'un kullandığı hafif kolonları çeker; ağır JSON
// kolonları (events, stats, lineups) yalnız maç ekranında (getMatch). Realtime satırları tam gelir.
const LIST_COLUMNS =
  'fixture_id, sport_type, league_id, league_name, league_country, league_priority, kickoff_at, home_team, away_team, ' +
  'home_score, away_score, status_short, elapsed_minute, status_detail, period_scores, summary_teaser, ' +
  'analysis_status, preview_status, halftime_status, halftime_teaser, ' +
  'home_team_id, away_team_id, home_logo, away_logo, updated_at';
// league_id (0001): F10 puan durumu için yalnız maç ekranında
const MATCH_COLUMNS = `${LIST_COLUMNS}, events, stats, lineups`;

// 0013_lineups_freshness.sql: kadro + oyuncu puanları yalnız maç ekranında (liste sorgusu hafif kalsın)
const DETAIL_COLUMNS = `${MATCH_COLUMNS}, lineup_detail, player_ratings`;
// 0014_nba_box.sql: NBA box score yalnız maç ekranında
const FULL_COLUMNS = `${DETAIL_COLUMNS}, box_score`;

// F10 (0024): puan durumu satırı
const STANDING_COLUMNS =
  'league_id, season, group_name, rank, team_id, team_name, logo, points, played, win, draw, lose, ' +
  'goals_for, goals_against, goal_diff, form, description, updated_at';

/** Postgres "undefined_column": migration henüz çalıştırılmadıysa uygulama eski kolonlarla çalışmaya devam eder */
const isMissingColumn = (e: { code?: string } | null) => e?.code === '42703';
/** PostgREST "fonksiyon bulunamadı" (PGRST202) / "tablo bulunamadı" (PGRST205): migration henüz kurulmadı */
const isMissingRpc = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === 'PGRST205' || e?.code === '42883';

let channelSeq = 0;

export function createSupabaseSource(sb: SupabaseClient): DataSource {
  const primaryArchive = new Set<string>();
  const listen = (filter: string | undefined, onChange: (m: Match) => void) => {
    const channel = sb
      .channel(`matches:${filter ?? 'all'}:${++channelSeq}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'matches', ...(filter ? { filter } : {}) },
        (payload) => {
          if (payload.eventType === 'DELETE') return;
          onChange(localizeTeams(payload.new as Match));
        },
      )
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  };

  return {
    async listMatches(sport, daysAhead = 1) {
      // Tarih şeridi (Dün / Bugün / Yarın; ücretli futbolda +7'ye kadar) Europe/Istanbul gününe göre süzer
      // (bkz. useMatches): dünün başından son günün sonuna kadar tek sorgu. Gece yarısını geçen canlı maç da içeride kalır.
      const from = new Date(istanbulDayStartMs(-1)).toISOString();
      const to = new Date(istanbulDayStartMs(Math.max(1, Math.floor(daysAhead)) + 1)).toISOString();
      const [main, fallback] = await Promise.allSettled([
        sb.from('matches').select(LIST_COLUMNS).eq('sport_type', sport)
          .gte('kickoff_at', from).lt('kickoff_at', to).order('league_priority').order('kickoff_at'),
        sb.from(sport === 'football' ? 'football_backup' : 'nba_backup')
          .select('fixtures,fetched_at').gte('match_day', istanbulDayKey(from)).lt('match_day', istanbulDayKey(to)),
      ]);
      const primary = main.status === 'fulfilled' && !main.value.error
        ? ((main.value.data ?? []) as unknown as Match[]).map(m => localizeTeams({ ...m, events: null, stats: null }))
        : [];
      const backup: Match[] = [];
      if (fallback.status === 'fulfilled' && !fallback.value.error) {
        for (const { fixtures, fetched_at } of fallback.value.data ?? []) {
          if (!Array.isArray(fixtures) || !Number.isFinite(Date.parse(fetched_at)) ||
              Date.parse(fetched_at) <= Date.now() - 36 * 3600000) continue;
          for (const m of fixtures) {
            if (m?.sport_type !== sport || !m.backup_source || !Number.isSafeInteger(m.fixture_id) ||
                m.fixture_id >= 0 || typeof m.home_team !== 'string' || typeof m.away_team !== 'string' ||
                !Number.isFinite(Date.parse(m.kickoff_at))) continue;
            backup.push(localizeTeams({ ...m, updated_at: fetched_at }));
          }
        }
      }
      if (!backup.length) {
        if (main.status === 'rejected') throw main.reason;
        if (main.value.error) throw main.value.error;
        if (!primary.length && fallback.status === 'rejected') throw fallback.reason;
      }
      return [...primary, ...backup];
    },

    async syncHeartbeat(sport) {
      if (!(await ensureSession())) return null;
      const { data, error } = await sb.rpc('sync_heartbeat');
      if (error || !data || typeof data !== 'object') return null; // 0029 yok → null (eski kural)
      const v = (data as Record<string, unknown>)[sport];
      const t = typeof v === 'string' ? Date.parse(v) : NaN;
      return Number.isNaN(t) ? null : t;
    },

    async listArchive(sport, offset, limit, aiReady = false) {
      const combined = aiReady || (offset > 0 && primaryArchive.has(sport)) ? null : await sb.from('archive_results').select('result')
        .eq('sport_type', sport)
        .order('kickoff_at', { ascending: false }).order('fixture_id', { ascending: false })
        .range(offset, offset + limit - 1);
      if (combined && !combined.error) {
        if (!offset) primaryArchive.delete(sport);
        return combined.data.map(({ result }) => localizeTeams({ ...result, events: null, stats: null } as Match));
      }
      // 0033 henüz kurulmamışsa eski arşivi kullan.
      // İlk sayfada geçici ağ/sunucu hatasında ana maçları göster. İlerleyen
      // sayfalarda farklı sıralamaları karıştırıp sonuç atlamayalım.
      if (combined && !isMissingRpc(combined.error) && combined.error.code !== '42P01' &&
        (offset !== 0 || (combined.status !== 0 && combined.status < 500))) throw combined.error;
      if (!aiReady && !offset) primaryArchive.add(sport);
      const source = sb.from('matches').select(LIST_COLUMNS);
      if (aiReady) source.eq('analysis_status', 'completed');
      const { data, error } = await source
        .eq('sport_type', sport).in('status_short', [...FINISHED_STATUSES])
        .not('home_score', 'is', null).not('away_score', 'is', null)
        .order('kickoff_at', { ascending: false }).order('fixture_id', { ascending: false })
        .range(offset, offset + limit - 1);
      if (error) throw error;
      return ((data ?? []) as unknown as Match[]).map(m => localizeTeams({ ...m, events: null, stats: null }));
    },
    async recentPastMatches(sport, limit = 5) {
      const cols = 'fixture_id, status_short, kickoff_at, updated_at';
      type Row = Pick<Match, 'fixture_id' | 'status_short' | 'kickoff_at' | 'updated_at'>;
      // Döngü 29: + sporun en son yazılan satırı (son veri yazımı; freshness.assessFallback uzun kesinti yolu)
      const [past, last] = await Promise.all([
        sb.from('matches').select(cols).eq('sport_type', sport).lt('kickoff_at', new Date().toISOString())
          .order('kickoff_at', { ascending: false }).limit(limit),
        sb.from('matches').select(cols).eq('sport_type', sport).order('updated_at', { ascending: false }).limit(1),
      ]);
      if (past.error) return [];
      const rows = (past.data ?? []) as Row[];
      for (const r of (last.error ? [] : (last.data ?? [])) as Row[]) if (!rows.some((x) => x.fixture_id === r.fixture_id)) rows.push(r);
      return rows;
    },

    async getMatch(fixtureId) {
      const query = (cols: string) => sb.from('matches').select(cols).eq('fixture_id', fixtureId).maybeSingle();
      let { data, error } = await query(FULL_COLUMNS);
      // 0014 / 0013 henüz kurulmadıysa ilgili sekme boş durum gösterir; maç ekranı yine açılır
      if (isMissingColumn(error)) ({ data, error } = await query(DETAIL_COLUMNS));
      if (isMissingColumn(error)) ({ data, error } = await query(MATCH_COLUMNS));
      if (error) throw error;
      return data ? localizeTeams(data as unknown as Match) : null;
    },

    // Realtime filtre: yalnızca seçili sporun satırları gelir
    subscribeMatches: (sport, onChange) => listen(`sport_type=eq.${sport}`, onChange),
    subscribeMatch: (fixtureId, onChange) => listen(`fixture_id=eq.${fixtureId}`, onChange),

    async isApiPaid(sport = 'football') {
      // 0018: spor başına api_paid_for(p_sport). Kurulmadıysa 0015'in api_paid()'i (futbolun bayrağı):
      // futbol için doğrudan; NBA için yalnız "false" güvenilir (futbol ücretsizse NBA de), "true" → bilinmiyor.
      if (!(await ensureSession())) return null;
      // Döngü 22 (0028): futbolda plan 'degraded' iken de ücretsiz arayüz (active = api_paid VE plan bitmedi)
      if (sport === 'football') {
        const c = await sb.rpc('football_paid_config');
        if (!c.error) return parseFootballConfig(c.data)?.active ?? null;
        if (!isMissingRpc(c.error)) return null;
      }
      const { data, error } = await sb.rpc('api_paid_for', { p_sport: sport });
      if (!error) return data === true;
      if (!isMissingRpc(error)) return null;
      const old = await sb.rpc('api_paid');
      if (old.error) return null;
      if (sport === 'nba') return old.data === true ? null : false;
      return old.data === true;
    },

    async footballPaidConfig() {
      if (!(await ensureSession())) return null;
      const { data, error } = await sb.rpc('football_paid_config');
      if (!error) return parseFootballConfig(data);
      if (!isMissingRpc(error)) return null;
      // 0028 kurulmadı: plan api_paid_for'dan, özellikler açık (eski davranış)
      const paid = await this.isApiPaid('football');
      return paid === null ? null : { active: paid, features: allFeatures(true) };
    },

    async getStandings(leagueId) {
      // 0024: herkese açık okuma (oturum gerekmez). Sezon geçişinde iki sezon gelebilir; seçim istemcide
      const { data, error } = await sb
        .from('standings')
        .select(STANDING_COLUMNS)
        .eq('league_id', leagueId)
        .order('season', { ascending: false })
        .order('rank')
        .limit(200);
      if (error) {
        if (isMissingRpc(error)) return []; // tablo yok (PGRST205): bölüm boş durum gösterir
        throw error;
      }
      return ((data ?? []) as unknown as Standing[]).map((r) => ({ ...r, team_name: trTeam(r.team_name) }));
    },

    async fixtureDaysAhead() {
      if (!(await ensureSession())) return null;
      const { data, error } = await sb.rpc('fixture_days_ahead');
      if (!error) return typeof data === 'number' ? data : null;
      return isMissingRpc(error) ? 7 : null; // 0019 yok: sunucu FIXTURE_DAYS_AHEAD (tanımsız → 7)
    },

    async requestAnalysis(fixtureId) {
      // Oturum yoksa RPC "permission denied" verir; bunun yerine anlaşılır bir durum döndür
      if (!(await ensureSession())) return 'unauthenticated';
      const { data, error } = await sb.rpc('request_match_analysis', { p_fixture_id: fixtureId });
      if (error) throw error;
      return data as AnalysisRequestResult;
    },

    async getAnalysis(fixtureId) {
      // RLS: yalnızca aktif abonelikli kullanıcılar okuyabilir; 0025: vitrin maçının raporu oturumlu herkese açık
      const { data, error } = await sb
        .from('match_analyses')
        .select('tactical_payload')
        .eq('fixture_id', fixtureId)
        .maybeSingle();
      if (error) throw error;
      return (data?.tactical_payload as AnyTacticalPayload | undefined) ?? null;
    },

    async requestPreview(fixtureId) {
      if (!(await ensureSession())) return 'unauthenticated';
      const { data, error } = await sb.rpc('request_match_preview', { p_fixture_id: fixtureId });
      if (error) throw error;
      return data as PreviewRequestResult;
    },

    async getPreview(fixtureId) {
      // RLS: yalnızca aktif abonelikli kullanıcılar okuyabilir
      const { data, error } = await sb
        .from('match_previews')
        .select('preview_payload')
        .eq('fixture_id', fixtureId)
        .maybeSingle();
      if (error) throw error;
      return (data?.preview_payload as PreviewPayload | undefined) ?? null;
    },

    async requestHalftime(fixtureId) {
      if (!(await ensureSession())) return 'unauthenticated';
      const { data, error } = await sb.rpc('request_halftime_report', { p_fixture_id: fixtureId });
      if (error) throw error;
      return data as HalftimeRequestResult;
    },

    async getHalftime(fixtureId) {
      // RLS: yalnızca aktif abonelikli kullanıcılar okuyabilir
      const { data, error } = await sb
        .from('match_halftime_reports')
        .select('report_payload')
        .eq('fixture_id', fixtureId)
        .maybeSingle();
      if (error) throw error;
      return (data?.report_payload as HalftimePayload | undefined) ?? null;
    },

    async toggleFollow(fixtureId) {
      await ensureSession();
      const { data, error } = await sb.rpc('toggle_follow', { p_fixture_id: fixtureId });
      if (error) throw error;
      return data === true;
    },

    async listFollowedIds() {
      if (!(await ensureSession())) return [];
      const { data, error } = await sb.from('match_follows').select('fixture_id');
      if (error) throw error;
      return (data ?? []).map((r) => r.fixture_id as number);
    },

    async registerPushToken(token, platform) {
      await ensureSession();
      const { error } = await sb.rpc('register_push_token', { p_token: token, p_platform: platform });
      if (error) throw error;
    },

    async toggleTeamFollow(t) {
      await ensureSession();
      const { data, error } = await sb.rpc('toggle_team_follow', {
        p_sport: t.sport_type,
        p_team_id: t.team_id,
        p_team_name: t.team_name,
        p_team_logo: t.team_logo,
      });
      if (error) throw error;
      return data === true;
    },

    async listFollowedTeams() {
      if (!(await ensureSession())) return [];
      const { data, error } = await sb.from('team_follows').select('sport_type, team_id, team_name, team_logo').order('created_at');
      if (error) throw error;
      return (data ?? []) as FollowedTeam[];
    },

    async listAlerts(fixtureId) {
      const { data, error } = await sb
        .from('match_alerts')
        .select('id, fixture_id, kind, side, minute, title, body, analysis_status, created_at')
        .eq('fixture_id', fixtureId)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as MatchAlert[];
    },

    // Yeni alarm (INSERT) ve analiz durumu değişimi (UPDATE) canlı gelir
    subscribeAlerts(fixtureId, onAlert) {
      const channel = sb
        .channel(`alerts:${fixtureId}:${++channelSeq}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'match_alerts', filter: `fixture_id=eq.${fixtureId}` },
          (payload) => {
            if (payload.eventType !== 'DELETE') onAlert(payload.new as MatchAlert);
          },
        )
        .subscribe();
      return () => {
        sb.removeChannel(channel);
      };
    },

    async getAlertAnalysis(alertId) {
      // RLS: yalnızca aktif abonelikli kullanıcılar okuyabilir
      const { data, error } = await sb.from('match_alert_analyses').select('payload').eq('alert_id', alertId).maybeSingle();
      if (error) throw error;
      return (data?.payload as RedCardAnalysis | undefined) ?? null;
    },

    async getNotificationPrefs() {
      // Oturum yoksa varsayılan dönülmez: ekran varsayılanları kayıtlı tercih sanıp üzerine yazmasın
      if (!(await ensureSession())) throw new Error('Oturum açılamadı');
      const cols = 'kickoff, halftime, pressure, nba_run, red_card, nba_digest';
      let { data, error } = await sb.from('notification_prefs').select(`${cols}, quiet_enabled, quiet_start, quiet_end`).maybeSingle();
      // Döngü 31: 0030 öncesi / geri dönüş: sessiz saat kolonları yok (42703) → satır gizlenir (quiet_enabled null)
      const quiet = !error;
      if (error?.code === '42703') ({ data, error } = await sb.from('notification_prefs').select(cols).maybeSingle());
      // 0027 öncesi / geri dönüş: nba_digest kolonu yok (42703) → eski 5 kolonla oku, ayarlar kırılmasın
      if (error?.code === '42703') ({ data, error } = await sb.from('notification_prefs').select('kickoff, halftime, pressure, nba_run, red_card').maybeSingle());
      if (error) throw error;
      const out: NotificationPrefs = { ...DEFAULT_PREFS, ...((data as Partial<NotificationPrefs> | null) ?? {}) };
      if (!quiet) out.quiet_enabled = null;
      return out;
    },

    async setNotificationPrefs(p) {
      await ensureSession();
      const base = {
        p_halftime: p.halftime,
        p_pressure: p.pressure,
        p_nba_run: p.nba_run,
        p_red_card: p.red_card,
        p_kickoff: p.kickoff,
      };
      const six = { ...base, p_nba_digest: p.nba_digest };
      // Döngü 31 (0030): sessiz saat yalnız sunucu destekliyorsa gönderilir; yoksa 6 adla (0027) çağrılır
      let { error } =
        p.quiet_enabled === null
          ? await sb.rpc('set_notification_prefs', six)
          : await sb.rpc('set_notification_prefs', { ...six, p_quiet_enabled: p.quiet_enabled, p_quiet_start: p.quiet_start, p_quiet_end: p.quiet_end });
      if (error?.code === 'PGRST202' && p.quiet_enabled !== null) ({ error } = await sb.rpc('set_notification_prefs', six));
      // 0027 öncesi / geri dönüş: 6 parametreli fonksiyon yok (PGRST202) → 5 parametreyle yeniden dene
      if (error?.code === 'PGRST202') ({ error } = await sb.rpc('set_notification_prefs', base));
      if (error) throw error;
    },

    async listNightNba(teamIds, fromMs, toMs) {
      const ids = [...new Set(teamIds)].filter(Number.isFinite).slice(0, 50);
      if (!ids.length) return [];
      const list = ids.join(',');
      const { data, error } = await sb
        .from('matches')
        .select(LIST_COLUMNS)
        .eq('sport_type', 'nba')
        .eq('status_short', 'FT')
        .gte('kickoff_at', new Date(fromMs).toISOString())
        .lt('kickoff_at', new Date(toMs).toISOString())
        .or(`home_team_id.in.(${list}),away_team_id.in.(${list})`)
        .order('kickoff_at')
        .limit(20);
      if (error) throw error;
      return ((data ?? []) as unknown as Match[]).map((m) => localizeTeams({ ...m, events: null, stats: null }));
    },

    async listTeamWeek(sport, teamIds, fromMs, toMs) {
      const ids = [...new Set(teamIds)].filter(Number.isFinite).slice(0, 20);
      if (!ids.length) return [];
      const list = ids.join(',');
      const { data, error } = await sb
        .from('matches')
        .select(LIST_COLUMNS)
        .eq('sport_type', sport)
        .gte('kickoff_at', new Date(fromMs).toISOString())
        .lt('kickoff_at', new Date(toMs).toISOString())
        .or(`home_team_id.in.(${list}),away_team_id.in.(${list})`)
        .order('kickoff_at')
        .limit(teamWeekRowLimit(ids.length)); // Döngü 37: takip sayısıyla ölçeklenir
      if (error) throw error;
      return ((data ?? []) as unknown as Match[]).map((m) => localizeTeams({ ...m, events: null, stats: null }));
    },

    async getNbaRecaps(ids) {
      const out = new Map<number, NbaRecap>();
      if (!ids.length) return out;
      if (!(await ensureSession())) throw new Error('Oturum açılamadı');
      const { data, error } = await sb.from('nba_game_recaps').select('fixture_id, recap, source').in('fixture_id', ids.slice(0, 100));
      // 0027 kurulmadıysa (tablo yok) kart özetsiz, yalnız skorla çalışır
      if (error && ['42P01', 'PGRST205'].includes(error.code ?? '')) return out;
      if (error) throw error;
      for (const r of (data ?? []) as NbaRecap[]) out.set(Number(r.fixture_id), { ...r, fixture_id: Number(r.fixture_id) });
      return out;
    },

    async markNbaDigestOpened(date) {
      try {
        if (!(await ensureSession())) return;
        await sb.rpc('mark_nba_digest_opened', { p_date: date });
      } catch {
        // KPI ölçümü: hata kullanıcıyı etkilemesin
      }
    },

    async listChat(fixtureId) {
      if (!(await ensureSession())) return [];
      // RLS: yalnız kendi soruları
      const { data, error } = await sb
        .from('match_chat')
        .select('id, fixture_id, question, answer, status, created_at')
        .eq('fixture_id', fixtureId)
        .order('created_at');
      if (error) throw error;
      return (data ?? []) as ChatMessage[];
    },

    async askAssistant(fixtureId, question) {
      if (!(await ensureSession())) return 'unauthenticated';
      const { data, error } = await sb.rpc('ask_assistant', { p_fixture_id: fixtureId, p_question: question });
      if (error) throw error;
      return data as AskResult;
    },

    subscribeChat(fixtureId, onMessage) {
      const channel = sb
        .channel(`chat:${fixtureId}:${++channelSeq}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'match_chat', filter: `fixture_id=eq.${fixtureId}` },
          (payload) => {
            if (payload.eventType !== 'DELETE') onMessage(payload.new as ChatMessage);
          },
        )
        .subscribe();
      return () => {
        sb.removeChannel(channel);
      };
    },

    async isTestUser() {
      if (!(await ensureSession())) return false;
      const { data, error } = await sb.rpc('is_test_user');
      if (error) return false; // 0012 kurulmadıysa test aboneliği kapalı sayılır
      return data === true;
    },

    async getAccountId() {
      return ensureSession();
    },

    async deleteAccount() {
      if (!(await ensureSession())) return;
      const { error } = await sb.rpc('delete_my_account');
      if (error) throw error;
      // Silinen hesabın oturumu geçersiz: yerel oturumu temizle, sonraki istekte yeni anonim oturum açılır
      await sb.auth.signOut({ scope: 'local' });
    },

    async getPremium() {
      const uid = await ensureSession();
      if (!uid) throw Error('session');
      const { data, error } = await sb.rpc('is_premium_user');
      if (error || typeof data !== 'boolean') throw Error('premium_status');
      return data;
    },

    // ── F3/F4 (0017_growth_invites.sql). Kurulmadıysa: davet kartı gizlenir, aktif gün atlanır.
    async touchActivity() {
      try {
        if (!(await ensureSession())) return false;
        const { error } = await sb.rpc('touch_activity');
        if (!error || isMissingRpc(error)) return true; // 0017 yoksa sessiz; bugün yeniden denenmez
        // Başka hata yalnız konsola (ölçüm akışı durdurmaz); sonraki açılışta yeniden denenir
        console.warn('[growth] touch_activity:', error.message);
        return false;
      } catch {
        return false;
      }
    },

    async getInvite() {
      if (!(await ensureSession())) return null;
      const { data, error } = await sb.rpc('get_my_invite');
      if (error) {
        if (isMissingRpc(error)) return null; // 0017 kurulmadı: kart gizlenir
        throw error; // ağ vb.: kart içinde "Davet bilgisi yüklenemedi" + "Tekrar dene"
      }
      const r = (Array.isArray(data) ? data[0] : data) as
        | { code?: string; total?: number; active?: number | null; invited?: boolean; can_redeem?: boolean }
        | undefined;
      if (!r?.code) return null;
      const total = r.total ?? 0;
      // Sunucu active'i total < 3 iken null döner; istemci de aynı kuralı uygular (KVKK, Döngü 6 bulgu 5)
      const active = total >= 3 && typeof r.active === 'number' ? r.active : null;
      return { code: r.code, total, active, invited: !!r.invited, canRedeem: !!r.can_redeem };
    },

    async redeemInvite(code) {
      if (!(await ensureSession())) return 'unauthenticated';
      const { data, error } = await sb.rpc('redeem_invite', { p_code: code });
      if (error) throw error;
      return data as RedeemResult;
    },

    // ── F14 (0031_follow_transfer.sql). Kurulmadıysa (PGRST202) 'unavailable': kart gizlenir / metin söyler.
    async createFollowTransfer() {
      if (!(await ensureSession())) return { status: 'unauthenticated' };
      const { data, error } = await sb.rpc('create_follow_transfer');
      if (error?.code === 'PGRST202') return { status: 'unavailable' };
      if (error) throw error;
      return parseTransferCreate(data);
    },

    async redeemFollowTransfer(code) {
      if (!(await ensureSession())) return { status: 'unauthenticated' };
      const { data, error } = await sb.rpc('redeem_follow_transfer', { p_code: normalizeTransferInput(code) });
      if (error?.code === 'PGRST202') return { status: 'unavailable' };
      if (error) throw error;
      return parseTransferRedeem(data);
    },

    // ── F7 (0020_ai_reports.sql). Kurulmadıysa 'unavailable': sayfa "şu an alınamıyor" der, uygulama bozulmaz.
    async reportAiOutput(r) {
      if (!(await ensureSession())) return 'unauthenticated';
      const { data, error } = await sb.rpc('report_ai_output', {
        p_fixture_id: r.fixtureId,
        p_surface: r.surface,
        p_item_ref: r.itemRef,
        p_reason: r.reason,
        p_note: r.note,
      });
      if (error) {
        if (isMissingRpc(error)) return 'unavailable';
        throw error; // ağ vb.: sayfada friendlyError, yazılan not kaybolmaz
      }
      const v = data as string;
      return v === 'ok' || v === 'rate_limited' || v === 'invalid' || v === 'unauthenticated' ? v : 'invalid';
    },

    // ── F2 (0025_ai_showcase.sql). Kurulmadıysa vitrin [] ve bekleme listesi null: tüm F2 yüzeyleri gizlenir.
    async getShowcase() {
      const since = new Date(Date.now() - SHOWCASE_WINDOW_MS).toISOString();
      const { data, error } = await sb
        .from('ai_showcase')
        .select('fixture_id, sport_type, showcased_at, matches(home_team, away_team)')
        .is('hidden_at', null)
        .gte('showcased_at', since)
        .order('showcased_at', { ascending: false })
        .limit(6);
      if (error) return []; // tablo yok (PGRST205) / ağ: bant ve rozet çizilmez, hata gösterilmez
      type Row = { fixture_id: number; sport_type: Sport; showcased_at: string; matches: Teams | Teams[] | null };
      type Teams = { home_team: string; away_team: string };
      return ((data ?? []) as unknown as Row[]).flatMap((r) => {
        const t = Array.isArray(r.matches) ? r.matches[0] : r.matches;
        if (!t) return [];
        return [{ fixture_id: Number(r.fixture_id), sport_type: r.sport_type, showcased_at: r.showcased_at, home_team: trTeam(t.home_team), away_team: trTeam(t.away_team) }];
      });
    },

    async getWaitlist() {
      // Oturum açılamadı (çoğunlukla ağ): fırlatır → useWaitlist sonra yeniden dener (Döngü 12 bulgu 6)
      if (!(await ensureSession())) throw new Error('unauthenticated');
      const { data, error } = await sb.rpc('get_waitlist_status');
      if (error) {
        if (isMissingRpc(error)) return null; // 0025 kurulmadı: CTA'lar gizli, paywall bugünkü hâlinde
        throw error;
      }
      const v = (data ?? {}) as { joined?: boolean; founder?: boolean };
      return { joined: v.joined === true, founder: v.founder === true };
    },

    async joinWaitlist({ source, sport = null, fixtureId = null, founder }) {
      if (!(await ensureSession())) throw new Error('unauthenticated');
      const { data, error } = await sb.rpc('join_pro_waitlist', {
        p_source: source,
        p_sport: sport,
        p_fixture_id: fixtureId,
        // Belirtilmediyse null: sunucu mevcut Kurucu Destekçi işaretini korur (Döngü 12 bulgu 4)
        p_founder: founder ?? null,
      });
      if (error) throw error;
      const v = (data ?? {}) as { joined?: boolean; founder?: boolean };
      return { joined: v.joined !== false, founder: v.founder === true };
    },

    async leaveWaitlist() {
      if (!(await ensureSession())) throw new Error('unauthenticated');
      const { error } = await sb.rpc('leave_pro_waitlist');
      if (error) throw error;
    },

    async simulateSubscription(plan) {
      await ensureSession();
      const { data, error } = await sb.rpc('simulate_subscription', { p_plan: plan });
      if (error) throw error;
      return data === true;
    },
  };
}
