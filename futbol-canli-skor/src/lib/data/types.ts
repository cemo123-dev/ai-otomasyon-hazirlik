import type {
  AiReport,
  AiReportResult,
  AnalysisRequestResult,
  AnyTacticalPayload,
  AskResult,
  ChatMessage,
  HalftimePayload,
  HalftimeRequestResult,
  Match,
  MatchAlert,
  FollowedTeam,
  NbaRecap,
  NotificationPrefs,
  PreviewPayload,
  RedCardAnalysis,
  PreviewRequestResult,
  Sport,
  SubscriptionPlan,
} from '../types';
import type { RedeemResult } from '../share';
import type { TransferCreate, TransferRedeem } from '../transfer';
import type { ShowcaseItem, WaitlistSource, WaitlistStatus } from '../showcase';
import type { FootballPaidConfig } from '../paidFeatures';
import type { Standing } from '../standings';

export type { RedeemResult };
/**
 * F3: Ayarlar davet kartının tek isteği (get_my_invite). `active` yalnız `total >= 3` iken dolu (KVKK, Döngü 6
 * bulgu 5): tek davetlinin kullanım günleri sayaçtan çıkarılamasın. null → kart "Aktif olan"ı göstermez.
 */
export type InviteState = { code: string; total: number; active: number | null; invited: boolean; canRedeem: boolean };

/**
 * UI'nin konuştuğu tek arayüz. İstemci ASLA harici spor API'sine gitmez;
 * gerçek uygulamada tüm çağrılar Supabase'e (tablo, Realtime, RPC) gider.
 */
export interface DataSource {
  /** daysAhead: sorgu penceresi dünün başından bugün+daysAhead gününün sonuna (varsayılan 1 = yarın) */
  listMatches(sport: Sport, daysAhead?: number): Promise<Match[]>;
  getMatch(fixtureId: number): Promise<Match | null>;
  /**
   * N1 boş liste yedeği (Döngü 27): sporun kickoff'u geçmiş son `limit` satırı (yeniden eskiye; yalnız tazelik alanları)
   * + Döngü 29: sporun en son yazılan (updated_at) satırı (son veri yazımı; yoksa eklenmez).
   * Yalnız Dün–Yarın listesi boşken çağrılır (askıda fikstür de gelmez; liste boş kalır). Hata → [] (şerit çıkmaz).
   */
  /**
   * Döngü 30: sunucu nabzı (0029 sync_heartbeat; sporun son başarılı senkron anı, ms). Yoksa / okunamazsa null
   * (istemci eski boş liste kuralına döner). Yalnız liste boşken çağrılır.
   */
  syncHeartbeat(sport: Sport): Promise<number | null>;
  recentPastMatches(sport: Sport, limit?: number): Promise<Pick<Match, 'fixture_id' | 'status_short' | 'kickoff_at' | 'updated_at'>[]>;
  listArchive(sport: Sport, offset: number, limit: number, aiReady?: boolean): Promise<Match[]>;
  /** matches tablosundaki (seçili spor) INSERT/UPDATE değişikliklerini dinler. Aboneliği iptal eden fonksiyonu döndürür. */
  subscribeMatches(sport: Sport, onChange: (m: Match) => void): () => void;
  subscribeMatch(fixtureId: number, onChange: (m: Match) => void): () => void;
  /** Ücretli API planı mı (akıllı alarmlar yalnız o zaman üretilir). null = bilinmiyor (0015 kurulmadı) */
  /** Spor başına API planı (0018 api_paid_for; yoksa futbol için eski api_paid). null = bilinmiyor */
  isApiPaid(sport?: Sport): Promise<boolean | null>;
  /**
   * Döngü 22: futbol ücretli modu + [K-API] özellik bayrakları (0028 football_paid_config). 0028 yoksa
   * api_paid_for ile, özellikler açık. null = bilinmiyor
   */
  footballPaidConfig(): Promise<FootballPaidConfig | null>;
  /**
   * Ücretli futbol planında fikstürün kaç gün ileri çekildiği (0019 fixture_days_ahead, 1…7; sunucu ile aynı
   * kaynak). 0019 kurulmadıysa 7 (sunucu da varsayılan 7 kullanır). null = bilinmiyor (oturum yok / ağ hatası)
   */
  fixtureDaysAhead(): Promise<number | null>;
  requestAnalysis(fixtureId: number): Promise<AnalysisRequestResult>;
  getAnalysis(fixtureId: number): Promise<AnyTacticalPayload | null>;
  /** Maç öncesi AI: request_match_preview RPC (singleflight) */
  requestPreview(fixtureId: number): Promise<PreviewRequestResult>;
  getPreview(fixtureId: number): Promise<PreviewPayload | null>;
  /** Canlı devre arası "Soyunma Odası Reçetesi": request_halftime_report RPC */
  requestHalftime(fixtureId: number): Promise<HalftimeRequestResult>;
  getHalftime(fixtureId: number): Promise<HalftimePayload | null>;
  /** Maç takibi: devre arası bildirimi yalnız takip edenlere gider. Dönüş: yeni durum */
  toggleFollow(fixtureId: number): Promise<boolean>;
  listFollowedIds(): Promise<number[]>;
  registerPushToken(token: string, platform: string): Promise<void>;
  /** Takım takibi: takımın başlamamış maçları da otomatik takibe alınır. Dönüş: yeni durum */
  toggleTeamFollow(t: FollowedTeam): Promise<boolean>;
  listFollowedTeams(): Promise<FollowedTeam[]>;
  /** Akıllı alarm: maçın alarm geçmişi (yeniden eskiye) ve canlı akış */
  listAlerts(fixtureId: number): Promise<MatchAlert[]>;
  subscribeAlerts(fixtureId: number, onAlert: (a: MatchAlert) => void): () => void;
  /** Kırmızı kart canlı taktik analizi (yalnız Pro, RLS) */
  getAlertAnalysis(alertId: number): Promise<RedCardAnalysis | null>;
  getNotificationPrefs(): Promise<NotificationPrefs>;
  setNotificationPrefs(p: NotificationPrefs): Promise<void>;
  /** F1: sabah NBA özeti bildirimine dokunuldu (0027 mark_nba_digest_opened; KPI). Hata yutulur. */
  markNbaDigestOpened(date: string): Promise<void>;
  /** F1: maç özetleri (nba_game_recaps). 0027 yoksa boş Map; ağ hatasında fırlatır. */
  getNbaRecaps(fixtureIds: number[]): Promise<Map<number, NbaRecap>>;
  /**
   * F1 kartı, ana liste NBA'da DEĞİLKEN: yalnız takip edilen takımların [fromMs, toMs) penceresindeki biten NBA maçları
   * (dar sorgu; listMatches değil). Ana liste NBA'dayken kart ekranın verisini kullanır, bu çağrılmaz.
   */
  listNightNba(teamIds: number[], fromMs: number, toMs: number): Promise<Match[]>;
  /**
   * F15 "Takımının haftası" kartı (Döngü 36): takip edilen takımların [fromMs, toMs) penceresindeki TÜM durumdaki maçları
   * (biten + takılı NS + sıradaki). Liste sütunları; en çok teamWeekRowLimit(takım sayısı) satır (Döngü 37; en az 40,
   * en çok 240). Migration yok (matches okuma).
   */
  listTeamWeek(sport: Sport, teamIds: number[], fromMs: number, toMs: number): Promise<Match[]>;
  /** Taktik Asistana Sor: kullanıcının bu maçtaki soruları, soru gönderme, canlı yanıt */
  listChat(fixtureId: number): Promise<ChatMessage[]>;
  askAssistant(fixtureId: number, question: string): Promise<AskResult>;
  subscribeChat(fixtureId: number, onMessage: (m: ChatMessage) => void): () => void;
  getPremium(): Promise<boolean>;
  /** Test aboneliği (simulate_subscription) yalnız izin listesindeki hesaplarda açık */
  isTestUser(): Promise<boolean>;
  /** Oturumdaki hesabın kimliği (Ayarlar'da gösterilir; test listesine eklemek için) */
  getAccountId(): Promise<string | null>;
  /** Hesabı ve ona bağlı tüm kullanıcı verisini kalıcı olarak siler; yeni anonim oturum açılır */
  deleteAccount(): Promise<void>;
  /**
   * F4: bugünü aktif gün olarak işaretler. true = kaydedildi ya da 0017 yok (bugün yeniden denenmez);
   * false = oturum yok / ağ hatası (sonraki açılışta yeniden denenir). Fırlatmaz.
   */
  touchActivity(): Promise<boolean>;
  /** F3: davet kodu + sayaç. null = 0017 kurulmadı / oturum yok (kart gizlenir); ağ hatasında fırlatır */
  getInvite(): Promise<InviteState | null>;
  /** F3: davet kodu girme. Ağ / oturum hatasında fırlatır (kart friendlyError gösterir) */
  redeemInvite(code: string): Promise<RedeemResult>;
  /**
   * F14 (0031): taşıma kodu üretir (8 karakter, 24 sa, tek kullanımlık; öncekini geçersiz kılar). 0031 yoksa
   * { status: 'unavailable' } (kart gizlenir). Ağ hatasında fırlatır.
   */
  createFollowTransfer(): Promise<TransferCreate>;
  /** F14 (0031): kodu bu hesaba uygular (takipler + tercihler kopyalanır, davet ilişkisi taşınır). Ağ hatasında fırlatır. */
  redeemFollowTransfer(code: string): Promise<TransferRedeem>;
  /**
   * F7: AI çıktısı için "Hata bildir" (report_ai_output RPC, 0020). 0020 kurulmadıysa 'unavailable'
   * (fırlatmaz); ağ / oturum hatasında fırlatır (sayfa friendlyError gösterir, form korunur).
   */
  reportAiOutput(r: AiReport): Promise<AiReportResult>;
  /**
   * F10 Puan durumu (0024 `standings`, herkese açık okuma): ligin tüm satırları (en yeni sezon önce; grup seçimi
   * istemcide, bkz. lib/standings.ts). Takım adları Türkçeleştirilir. 0024 kurulmadıysa [] (fırlatmaz);
   * ağ hatasında fırlatır (bölüm "Tekrar dene" gösterir).
   */
  getStandings(leagueId: number): Promise<Standing[]>;
  /**
   * F2 AI vitrini (0025 `ai_showcase`, herkese açık okuma): son 7 günün görünür vitrinleri, en yeni önce. 0025
   * kurulmadıysa ya da ağ hatasında [] (fırlatmaz; bant / rozet / açık AI sekmesi çizilmez, RLS zaten açmaz).
   */
  getShowcase(): Promise<ShowcaseItem[]>;
  /**
   * F2 Pro bekleme listesi (get_waitlist_status). null = 0025 kurulmadı (yüzeyler gizli). Ağ hatası / oturum
   * açılamadı → fırlatır (useWaitlist yeniden dener)
   */
  getWaitlist(): Promise<WaitlistStatus | null>;
  /**
   * join_pro_waitlist: tekrar çağrı yalnız Kurucu Destekçi bayrağını günceller (çift kayıt yok). `founder`
   * verilmezse mevcut işaret korunur. Hata fırlatır
   */
  joinWaitlist(p: { source: WaitlistSource; sport?: Sport | null; fixtureId?: number | null; founder?: boolean }): Promise<WaitlistStatus>;
  /** leave_pro_waitlist. Hata fırlatır */
  leaveWaitlist(): Promise<void>;
  /** YALNIZCA TEST: gerçek ödeme entegrasyonu (RevenueCat / IAP) gelene kadar */
  simulateSubscription(plan: SubscriptionPlan | null): Promise<boolean>;
}
