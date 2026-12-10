#!/usr/bin/env node
/**
 * API-Football Pro doğrulama betiği (Döngü 22; docs/ucretli-gecis.md B5).
 *
 *   npm run verify:api                 → /status (kotaya sayılmaz) + 1 örnek istek (/fixtures?live=all, 1 istek)
 *   npm run verify:api -- --no-sample  → yalnız /status (0 istek)
 *
 * Anahtar YALNIZ ortam değişkeninden okunur: API_FOOTBALL_KEY. Dosyaya yazılmaz, ekrana basılmaz, repoda yoktur.
 * PowerShell 5.1:
 *   $env:API_FOOTBALL_KEY = Read-Host 'API-Football anahtari'; npm run verify:api; Remove-Item Env:API_FOOTBALL_KEY
 * bash / Git Bash:
 *   read -rs -p 'API-Football anahtari: ' API_FOOTBALL_KEY; echo; export API_FOOTBALL_KEY; npm run verify:api; unset API_FOOTBALL_KEY
 *
 * Çıkış kodu: 0 = Pro planı doğrulandı (ve örnek istek başarılı), 1 = plan Pro değil / istek hatası, 2 = anahtar yok,
 * 3 = HESAP ASKIDA ("access … suspended"; Döngü 24 — ödeme/plan işlemi yapmadan önce panodan çözülmeli).
 * Karar kuralları Edge ile aynıdır (supabase/functions/_shared/quota.ts paidPlanVerdict): plan "Free",
 * active=false, end geçmiş ya da limit_day ≤ 100 → ücretli değil.
 */
const BASE = 'https://v3.football.api-sports.io';
const FREE_LIMIT = 100;
const PRO_LIMIT = 7500;
const WARN_DAYS = 3;

const key = (process.env.API_FOOTBALL_KEY ?? '').trim();
const noSample = process.argv.includes('--no-sample');

if (!key) {
  console.error('API_FOOTBALL_KEY ortam değişkeni tanımlı değil. Anahtarı dosyaya yazmayın; betik başındaki komutla girin.');
  process.exit(2);
}

const headers = { 'x-apisports-key': key };

async function get(path) {
  const res = await fetch(`${BASE}${path}`, { headers, signal: AbortSignal.timeout(15000) });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* gövde JSON değil */
  }
  return { res, body };
}

/** "Your account is suspended" (errors.access ya da kökte access); supabase/functions/_shared/quota.ts suspendedReason ile aynı */
function suspendedReason(body) {
  const errs = body?.errors;
  for (const c of [body?.access, errs?.access, ...(Array.isArray(errs) ? errs : [])]) {
    const s = typeof c === 'string' ? c : c && typeof c === 'object' ? JSON.stringify(c) : '';
    if (/suspend/i.test(s)) return s.slice(0, 200);
  }
  return null;
}

function suspendedExit(why) {
  console.error('\nSONUÇ: HESAP ASKIDA. API-Sports bu anahtarın tüm isteklerini reddediyor.');
  console.error(`  API yanıtı: ${why}`);
  console.error('  dashboard.api-football.com → hesap ve abonelik durumunu kontrol edin; gerekirse destekle yazışın.');
  console.error('  Askı kalkmadan ödeme/plan adımlarına (B6–B8) GEÇMEYİN; api_paid\'i açmayın.');
  return 3;
}

function errorsOf(body) {
  const e = body?.errors;
  if (!e) return [];
  return Array.isArray(e) ? e : Object.entries(e).map(([k, v]) => `${k}: ${v}`);
}

function verdict(st, now) {
  const reasons = [];
  if (st.plan && /^free$/i.test(st.plan)) reasons.push(`plan=${st.plan}`);
  if (st.active === false) reasons.push('active=false');
  if (st.endMs !== null && st.endMs <= now) reasons.push(`end=${st.end} (geçti)`);
  if (st.limitDay !== null && st.limitDay <= FREE_LIMIT) reasons.push(`limit_day=${st.limitDay}`);
  return reasons;
}

const line = (label, value) => console.log(`  ${label.padEnd(22)} ${value}`);

async function main() {
  console.log('API-Football doğrulama (anahtar env\'den; ekrana yazılmaz)\n');

  // 1) /status — günlük kotaya sayılmaz
  const { res, body } = await get('/status');
  const susp = suspendedReason(body);
  if (susp) return suspendedExit(susp);
  const errs = errorsOf(body);
  if (!res.ok || errs.length) {
    console.error(`/status HATA: HTTP ${res.status}${errs.length ? ` · ${errs.join('; ')}` : ''}`);
    console.error('  "token" hatası: anahtar yanlış yapıştırılmış. Panodaki (dashboard.api-football.com) anahtarı kullanın.');
    return 1;
  }
  const r = Array.isArray(body?.response) ? body.response[0] : body?.response;
  const s = r?.subscription ?? {};
  const endMs = typeof s.end === 'string' ? Date.parse(s.end) : NaN;
  const st = {
    plan: typeof s.plan === 'string' ? s.plan : null,
    end: typeof s.end === 'string' ? s.end : null,
    endMs: Number.isFinite(endMs) ? endMs : null,
    active: typeof s.active === 'boolean' ? s.active : null,
    limitDay: Number.isFinite(Number(r?.requests?.limit_day)) ? Number(r.requests.limit_day) : null,
    current: Number.isFinite(Number(r?.requests?.current)) ? Number(r.requests.current) : null,
  };
  const now = Date.now();
  const daysLeft = st.endMs === null ? null : (st.endMs - now) / 86_400_000;
  console.log('1) Plan (/status, kotaya sayılmaz)');
  line('plan', st.plan ?? '?');
  line('active', String(st.active));
  line('bitiş (subscription.end)', st.end ?? '?');
  line('kalan gün', daysLeft === null ? '?' : daysLeft.toFixed(1));
  line('günlük limit', st.limitDay ?? '?');
  line('bugün kullanılan', st.current ?? '?');
  line('kalan kota', st.limitDay !== null && st.current !== null ? st.limitDay - st.current : '?');

  const reasons = verdict(st, now);
  if (reasons.length) {
    console.error(`\nSONUÇ: Pro DEĞİL (${reasons.join(', ')}). Ödeme işlenmemiş olabilir. DURUN; api_paid'i açmayın.`);
    return 1;
  }
  if (st.limitDay !== null && st.limitDay < PRO_LIMIT) console.warn(`  UYARI: limit_day ${st.limitDay} < ${PRO_LIMIT} (beklenen Pro limiti).`);
  if (daysLeft !== null && daysLeft <= WARN_DAYS) console.warn(`  UYARI: abonelik ${daysLeft.toFixed(1)} gün içinde bitiyor (otomatik yenilenmez).`);

  if (noSample) {
    console.log('\nSONUÇ: Pro planı doğrulandı (örnek istek atlandı: --no-sample).');
    return 0;
  }

  // 2) Örnek istek — 1 istek harcar
  console.log('\n2) Örnek istek (/fixtures?live=all, 1 istek)');
  const t0 = Date.now();
  const sample = await get('/fixtures?live=all');
  const sSusp = suspendedReason(sample.body);
  if (sSusp) return suspendedExit(sSusp);
  const sErrs = errorsOf(sample.body);
  line('HTTP', `${sample.res.status} (${Date.now() - t0} ms)`);
  line('canlı maç (tüm ligler)', Array.isArray(sample.body?.response) ? sample.body.response.length : '?');
  line('kalan (yanıt başlığı)', sample.res.headers.get('x-ratelimit-requests-remaining') ?? '?');
  line('dakika limiti (başlık)', sample.res.headers.get('x-ratelimit-limit') ?? '?');
  if (!sample.res.ok || sErrs.length) {
    console.error(`\nSONUÇ: plan Pro görünüyor ama örnek istek başarısız: ${sErrs.join('; ') || `HTTP ${sample.res.status}`}`);
    return 1;
  }
  console.log('\nSONUÇ: Pro planı doğrulandı, örnek istek başarılı. Sıradaki adım: docs/ucretli-gecis.md B6.');
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error('Doğrulama hatası:', e instanceof Error ? e.message : e);
    process.exit(1);
  });
