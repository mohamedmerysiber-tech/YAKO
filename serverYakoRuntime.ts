import fs from 'fs';
import path from 'path';

export interface AppConfigValues {
  freeTrialEnabled: boolean;
  freeTrialMaxUsers: number;
  freeTrialDurationMinutes: number;
  economyMode: boolean;
  adminPresent: boolean;
}

export interface FirestoreUserSnapshot {
  uid: string;
  role: 'student' | 'sponsor';
  level: string;
  className: string;
  subscriptionStatus: 'none' | 'active' | 'expired';
  activeOfferId: string;
  activeOfferTitle: string;
  subscriptionStart: string;
  subscriptionEnd: string;
  dailyMinutesLimit: number;
  photoLimitPerDay: number;
  voiceEnabled: boolean;
  webSearchLimitPerDay: number;
}

export interface UserRuntimeRecord {
  uid: string;
  role: 'student' | 'sponsor';
  trialClaimed: boolean;
  trialStartedAt: string;
  trialFinished: boolean;
  trialSecondsUsed: number;
  trialDurationMinutesAtStart: number;
  dailyDateKey: string;
  dailySecondsUsed: number;
  webSearchUsedToday: number;
  photosUsedToday: number;
  convertedAfterTrial: boolean;
}

export interface DailyUsageStats {
  dateKey: string;
  questionsToday: number;
  quotaErrorsToday: number;
  quizzesGenerated: number;
  quizzesReused: number;
  trialsStarted: number;
  trialsFinished: number;
}

interface GroupModerationRecord {
  blockedCount: number;
  mutedUntilIso: string;
}

interface DailyReportRecord {
  dateKey: string;
  count: number;
}

interface PersistedRuntimeState {
  trialClaimOrder: string[];
  users: Record<string, UserRuntimeRecord>;
  dailyStats: Record<string, DailyUsageStats>;
  convertedFromTrialUids: string[];
  groupModeration: Record<string, GroupModerationRecord>;
  dailyReports: Record<string, DailyReportRecord>;
}

export interface AccessSnapshot {
  hasAccess: boolean;
  mode: 'subscription' | 'trial' | 'admin' | 'locked';
  reason: string;
  abidjanDateKey: string;
  dailyLimitSeconds: number;
  dailySecondsUsed: number;
  remainingSecondsToday: number;
  trialAvailable: boolean;
  trialClaimed: boolean;
  trialActive: boolean;
  trialFinished: boolean;
  trialSecondsRemaining: number;
  trialTotalSeconds: number;
  show15MinWarning: boolean;
  show3DayRenewalWarning: boolean;
  daysLeft: number;
  photoLimitPerDay: number;
  photosUsedToday: number;
  voiceEnabled: boolean;
  webSearchLimitPerDay: number;
  webSearchUsedToday: number;
  economyMode: boolean;
  lockedDeviceConflict: boolean;
  activeDeviceId: string;
}

export const DEFAULT_APP_CONFIG: AppConfigValues = {
  freeTrialEnabled: true,
  freeTrialMaxUsers: 100,
  freeTrialDurationMinutes: 120,
  economyMode: false,
  adminPresent: false,
};

const STATE_FILE = path.resolve(process.cwd(), '.yako-runtime-state.json');

export function getAbidjanDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Abidjan',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function createEmptyState(): PersistedRuntimeState {
  return {
    trialClaimOrder: [],
    users: {},
    dailyStats: {},
    convertedFromTrialUids: [],
    groupModeration: {},
    dailyReports: {},
  };
}

function loadState(): PersistedRuntimeState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as Partial<PersistedRuntimeState>;
      return {
        trialClaimOrder: Array.isArray(parsed.trialClaimOrder) ? parsed.trialClaimOrder : [],
        users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
        dailyStats: parsed.dailyStats && typeof parsed.dailyStats === 'object' ? parsed.dailyStats : {},
        convertedFromTrialUids: Array.isArray(parsed.convertedFromTrialUids)
          ? parsed.convertedFromTrialUids
          : [],
        groupModeration:
          parsed.groupModeration && typeof parsed.groupModeration === 'object'
            ? parsed.groupModeration
            : {},
        dailyReports:
          parsed.dailyReports && typeof parsed.dailyReports === 'object' ? parsed.dailyReports : {},
      };
    }
  } catch (err) {
    console.error('Failed to read runtime state:', err);
  }
  return createEmptyState();
}

const runtimeState: PersistedRuntimeState = loadState();

let saveQueued = false;
function persistState() {
  if (saveQueued) return;
  saveQueued = true;
  setTimeout(() => {
    saveQueued = false;
    try {
      fs.writeFileSync(STATE_FILE, JSON.stringify(runtimeState, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to write runtime state:', err);
    }
  }, 150);
}

function getOrCreateDailyStats(dateKey: string): DailyUsageStats {
  if (!runtimeState.dailyStats[dateKey]) {
    runtimeState.dailyStats[dateKey] = {
      dateKey,
      questionsToday: 0,
      quotaErrorsToday: 0,
      quizzesGenerated: 0,
      quizzesReused: 0,
      trialsStarted: 0,
      trialsFinished: 0,
    };
  }
  return runtimeState.dailyStats[dateKey];
}

function getOrCreateUserRecord(uid: string, role: 'student' | 'sponsor'): UserRuntimeRecord {
  const today = getAbidjanDateKey();
  const existing = runtimeState.users[uid];
  if (!existing) {
    const fresh: UserRuntimeRecord = {
      uid,
      role,
      trialClaimed: false,
      trialStartedAt: '',
      trialFinished: false,
      trialSecondsUsed: 0,
      trialDurationMinutesAtStart: 120,
      dailyDateKey: today,
      dailySecondsUsed: 0,
      webSearchUsedToday: 0,
      photosUsedToday: 0,
      convertedAfterTrial: false,
    };
    runtimeState.users[uid] = fresh;
    persistState();
    return fresh;
  }

  existing.role = role;
  if (existing.dailyDateKey !== today) {
    existing.dailyDateKey = today;
    existing.dailySecondsUsed = 0;
    existing.webSearchUsedToday = 0;
    existing.photosUsedToday = 0;
    persistState();
  }
  return existing;
}

// Firestore REST field decoders (reads authoritative documents using caller's Bearer ID token)
interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
}

function readFsString(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = ''): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : fallback;
}

function readFsNumber(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = 0): number {
  const entry = fields?.[key];
  if (!entry) return fallback;
  if (entry.integerValue !== undefined) return Number(entry.integerValue) || fallback;
  if (typeof entry.doubleValue === 'number') return entry.doubleValue;
  return fallback;
}

function readFsBool(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = false): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === 'boolean' ? val : fallback;
}

interface FirestoreFetchResult {
  ok: boolean;
  notFound: boolean;
  fields: Record<string, FirestoreValue> | null;
  error?: string;
}

async function fetchFirestoreDoc(
  projectId: string,
  databaseId: string,
  docPath: string,
  idToken: string
): Promise<FirestoreFetchResult> {
  if (!projectId || !databaseId || !idToken) {
    return { ok: false, notFound: false, fields: null, error: 'Missing Firestore config or token' };
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${docPath}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (resp.status === 404) {
      return { ok: true, notFound: true, fields: null };
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      console.error(`[YAKO Firestore REST] ${resp.status} on ${docPath}:`, errText.slice(0, 300));
      return { ok: false, notFound: false, fields: null, error: `HTTP ${resp.status}` };
    }
    const json = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
    return { ok: true, notFound: false, fields: json.fields || null };
  } catch (err) {
    console.error(`[YAKO Firestore REST] Fetch failed on ${docPath}:`, err);
    return {
      ok: false,
      notFound: false,
      fields: null,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function fetchAuthoritativeContext(
  projectId: string,
  databaseId: string,
  uid: string,
  idToken: string
): Promise<{
  user: FirestoreUserSnapshot | null;
  userReadFailed: boolean;
  appConfig: AppConfigValues;
  activeDeviceId: string;
}> {
  const [userRes, configRes, deviceRes] = await Promise.all([
    fetchFirestoreDoc(projectId, databaseId, `users/${encodeURIComponent(uid)}`, idToken),
    fetchFirestoreDoc(projectId, databaseId, 'appConfig/global', idToken),
    fetchFirestoreDoc(projectId, databaseId, `deviceSessions/${encodeURIComponent(uid)}`, idToken),
  ]);

  const userFields = userRes.fields;
  const configFields = configRes.fields;
  const deviceFields = deviceRes.fields;

  const user: FirestoreUserSnapshot | null = userFields
    ? {
        uid: readFsString(userFields, 'uid', uid),
        role: readFsString(userFields, 'role', 'student') === 'sponsor' ? 'sponsor' : 'student',
        level: readFsString(userFields, 'level', ''),
        className: readFsString(userFields, 'className', ''),
        subscriptionStatus: ((): 'none' | 'active' | 'expired' => {
          const s = readFsString(userFields, 'subscriptionStatus', 'none');
          if (s === 'active' || s === 'expired') return s;
          return 'none';
        })(),
        activeOfferId: readFsString(userFields, 'activeOfferId', ''),
        activeOfferTitle: readFsString(userFields, 'activeOfferTitle', ''),
        subscriptionStart: readFsString(userFields, 'subscriptionStart', ''),
        subscriptionEnd: readFsString(userFields, 'subscriptionEnd', ''),
        dailyMinutesLimit: readFsNumber(userFields, 'dailyMinutesLimit', 0),
        photoLimitPerDay: readFsNumber(userFields, 'photoLimitPerDay', 0),
        voiceEnabled: readFsBool(userFields, 'voiceEnabled', false),
        webSearchLimitPerDay: readFsNumber(userFields, 'webSearchLimitPerDay', 0),
      }
    : null;

  const appConfig: AppConfigValues = configFields
    ? {
        freeTrialEnabled: readFsBool(configFields, 'freeTrialEnabled', DEFAULT_APP_CONFIG.freeTrialEnabled),
        freeTrialMaxUsers: readFsNumber(
          configFields,
          'freeTrialMaxUsers',
          DEFAULT_APP_CONFIG.freeTrialMaxUsers
        ),
        freeTrialDurationMinutes: readFsNumber(
          configFields,
          'freeTrialDurationMinutes',
          DEFAULT_APP_CONFIG.freeTrialDurationMinutes
        ),
        economyMode: readFsBool(configFields, 'economyMode', DEFAULT_APP_CONFIG.economyMode),
        adminPresent: readFsBool(configFields, 'adminPresent', DEFAULT_APP_CONFIG.adminPresent),
      }
    : { ...DEFAULT_APP_CONFIG };

  const activeDeviceId = deviceFields ? readFsString(deviceFields, 'activeDeviceId', '') : '';
  return {
    user,
    userReadFailed: !userRes.ok && !userRes.notFound,
    appConfig,
    activeDeviceId,
  };
}

export function evaluateAndSyncAccess(params: {
  uid: string;
  isAdmin: boolean;
  user: FirestoreUserSnapshot | null;
  appConfig: AppConfigValues;
  activeDeviceId: string;
  clientDeviceId: string;
  incrementActiveSeconds?: number;
}): AccessSnapshot {
  const { uid, isAdmin, user, appConfig, activeDeviceId, clientDeviceId, incrementActiveSeconds = 0 } = params;
  const dateKey = getAbidjanDateKey();
  const stats = getOrCreateDailyStats(dateKey);
  const role: 'student' | 'sponsor' = user?.role || 'student';
  const rec = getOrCreateUserRecord(uid, role);

  // Check single-device session lock (only blocks if Firestore has an active device AND client sends a different deviceId)
  const lockedDeviceConflict =
    !isAdmin &&
    Boolean(activeDeviceId) &&
    Boolean(clientDeviceId) &&
    activeDeviceId !== clientDeviceId;

  // Admin always has truly unlimited access across the entire platform
  if (isAdmin) {
    return {
      hasAccess: true,
      mode: 'admin',
      reason: '',
      abidjanDateKey: dateKey,
      dailyLimitSeconds: 999999 * 60,
      dailySecondsUsed: rec.dailySecondsUsed,
      remainingSecondsToday: 999999 * 60,
      trialAvailable: false,
      trialClaimed: false,
      trialActive: false,
      trialFinished: false,
      trialSecondsRemaining: 0,
      trialTotalSeconds: 0,
      show15MinWarning: false,
      show3DayRenewalWarning: false,
      daysLeft: 9999,
      photoLimitPerDay: 999999,
      photosUsedToday: rec.photosUsedToday,
      voiceEnabled: true,
      webSearchLimitPerDay: 999999,
      webSearchUsedToday: rec.webSearchUsedToday,
      economyMode: false,
      lockedDeviceConflict: false,
      activeDeviceId,
    };
  }

  // Check active paid subscription
  const nowMs = Date.now();
  const endMs = user?.subscriptionEnd ? new Date(user.subscriptionEnd).getTime() : 0;
  const hasPaidSubscription =
    Boolean(user) &&
    user?.subscriptionStatus === 'active' &&
    Number.isFinite(endMs) &&
    endMs > nowMs;

  if (hasPaidSubscription && user) {
    // Record conversion from trial if applicable
    if (rec.trialClaimed && !rec.convertedAfterTrial) {
      rec.convertedAfterTrial = true;
      if (!runtimeState.convertedFromTrialUids.includes(uid)) {
        runtimeState.convertedFromTrialUids.push(uid);
      }
      persistState();
    }

    const dailyLimitSeconds = Math.max(60, (user.dailyMinutesLimit || 60) * 60);
    if (!lockedDeviceConflict && incrementActiveSeconds > 0) {
      const clamped = Math.min(35, Math.max(0, Math.round(incrementActiveSeconds)));
      rec.dailySecondsUsed = Math.min(dailyLimitSeconds, rec.dailySecondsUsed + clamped);
      persistState();
    }

    const remainingSecondsToday = Math.max(0, dailyLimitSeconds - rec.dailySecondsUsed);
    const msLeft = endMs - nowMs;
    const daysLeft = Math.ceil(msLeft / (24 * 60 * 60 * 1000));
    const show3DayRenewalWarning = daysLeft > 0 && daysLeft <= 3;

    const webLimit = appConfig.economyMode ? 0 : Math.max(0, user.webSearchLimitPerDay || 0);

    return {
      hasAccess: !lockedDeviceConflict && remainingSecondsToday > 0,
      mode: !lockedDeviceConflict && remainingSecondsToday > 0 ? 'subscription' : 'locked',
      reason: lockedDeviceConflict
        ? 'Ton compte est actif sur un autre appareil.'
        : remainingSecondsToday <= 0
        ? 'Ton temps quotidien est terminé pour aujourd\'hui. Il sera remis à zéro à minuit (heure d\'Abidjan).'
        : '',
      abidjanDateKey: dateKey,
      dailyLimitSeconds,
      dailySecondsUsed: rec.dailySecondsUsed,
      remainingSecondsToday,
      trialAvailable: false,
      trialClaimed: rec.trialClaimed,
      trialActive: false,
      trialFinished: rec.trialFinished,
      trialSecondsRemaining: 0,
      trialTotalSeconds: rec.trialDurationMinutesAtStart * 60,
      show15MinWarning: false,
      show3DayRenewalWarning,
      daysLeft,
      photoLimitPerDay: Math.max(0, user.photoLimitPerDay || 0),
      photosUsedToday: rec.photosUsedToday,
      voiceEnabled: Boolean(user.voiceEnabled),
      webSearchLimitPerDay: webLimit,
      webSearchUsedToday: rec.webSearchUsedToday,
      economyMode: appConfig.economyMode,
      lockedDeviceConflict,
      activeDeviceId,
    };
  }

  // Otherwise evaluate Free Trial (ONLY for students, NEVER for sponsors)
  if (role === 'sponsor') {
    return {
      hasAccess: false,
      mode: 'locked',
      reason: 'L\'essai gratuit est réservé aux élèves. Choisis un abonnement sur la page Abonnement.',
      abidjanDateKey: dateKey,
      dailyLimitSeconds: 0,
      dailySecondsUsed: 0,
      remainingSecondsToday: 0,
      trialAvailable: false,
      trialClaimed: false,
      trialActive: false,
      trialFinished: false,
      trialSecondsRemaining: 0,
      trialTotalSeconds: 0,
      show15MinWarning: false,
      show3DayRenewalWarning: false,
      daysLeft: 0,
      photoLimitPerDay: 0,
      photosUsedToday: 0,
      voiceEnabled: false,
      webSearchLimitPerDay: 0,
      webSearchUsedToday: 0,
      economyMode: appConfig.economyMode,
      lockedDeviceConflict,
      activeDeviceId,
    };
  }

  // Student without active subscription: check if trial already claimed or can be started
  const canClaimTrialNow =
    !rec.trialClaimed &&
    appConfig.freeTrialEnabled &&
    runtimeState.trialClaimOrder.length < Math.max(0, appConfig.freeTrialMaxUsers);

  if (canClaimTrialNow && !lockedDeviceConflict) {
    rec.trialClaimed = true;
    rec.trialStartedAt = new Date().toISOString();
    rec.trialDurationMinutesAtStart = Math.max(5, appConfig.freeTrialDurationMinutes || 120);
    rec.trialSecondsUsed = 0;
    rec.trialFinished = false;
    if (!runtimeState.trialClaimOrder.includes(uid)) {
      runtimeState.trialClaimOrder.push(uid);
    }
    stats.trialsStarted += 1;
    persistState();
  }

  const trialTotalSeconds = Math.max(
    300,
    (rec.trialClaimed ? rec.trialDurationMinutesAtStart : appConfig.freeTrialDurationMinutes || 120) * 60
  );

  if (rec.trialClaimed && !rec.trialFinished && !lockedDeviceConflict && incrementActiveSeconds > 0) {
    const clamped = Math.min(35, Math.max(0, Math.round(incrementActiveSeconds)));
    rec.trialSecondsUsed = Math.min(trialTotalSeconds, rec.trialSecondsUsed + clamped);
    if (rec.trialSecondsUsed >= trialTotalSeconds && !rec.trialFinished) {
      rec.trialFinished = true;
      stats.trialsFinished += 1;
    }
    persistState();
  }

  const trialSecondsRemaining = rec.trialClaimed
    ? Math.max(0, trialTotalSeconds - rec.trialSecondsUsed)
    : 0;
  const trialActive = rec.trialClaimed && !rec.trialFinished && trialSecondsRemaining > 0;
  const show15MinWarning = trialActive && trialSecondsRemaining <= 15 * 60;
  const webLimit = appConfig.economyMode ? 0 : trialActive ? 3 : 0;

  let lockReason = '';
  if (lockedDeviceConflict) {
    lockReason = 'Ton compte est déjà actif sur un autre appareil.';
  } else if (rec.trialFinished || (rec.trialClaimed && trialSecondsRemaining <= 0)) {
    lockReason =
      'Ton essai gratuit est terminé ! Pour continuer à bosser avec ton grand frère YAKO, choisis un pass à partir de 100 F.';
  } else if (!rec.trialClaimed) {
    lockReason =
      'Les places d\'essai gratuit sont complètes ou l\'essai est désactivé. Prends un abonnement à partir de 100 F pour commencer.';
  }

  return {
    hasAccess: !lockedDeviceConflict && trialActive,
    mode: !lockedDeviceConflict && trialActive ? 'trial' : 'locked',
    reason: lockReason,
    abidjanDateKey: dateKey,
    dailyLimitSeconds: trialTotalSeconds,
    dailySecondsUsed: rec.trialSecondsUsed,
    remainingSecondsToday: trialSecondsRemaining,
    trialAvailable: canClaimTrialNow,
    trialClaimed: rec.trialClaimed,
    trialActive,
    trialFinished: rec.trialFinished || (rec.trialClaimed && trialSecondsRemaining <= 0),
    trialSecondsRemaining,
    trialTotalSeconds,
    show15MinWarning,
    show3DayRenewalWarning: false,
    daysLeft: 0,
    photoLimitPerDay: trialActive ? 20 : 0,
    photosUsedToday: rec.photosUsedToday,
    voiceEnabled: trialActive,
    webSearchLimitPerDay: webLimit,
    webSearchUsedToday: rec.webSearchUsedToday,
    economyMode: appConfig.economyMode,
    lockedDeviceConflict,
    activeDeviceId,
  };
}

export function consumeWebSearchQuota(uid: string, limit: number): boolean {
  const rec = getOrCreateUserRecord(uid, 'student');
  if (rec.webSearchUsedToday >= limit) return false;
  rec.webSearchUsedToday += 1;
  persistState();
  return true;
}

export function refundWebSearchQuota(uid: string): void {
  const rec = runtimeState.users[uid];
  if (!rec) return;
  if (rec.webSearchUsedToday > 0) {
    rec.webSearchUsedToday -= 1;
    persistState();
  }
}

export function consumePhotoQuota(uid: string, count: number, limit: number): boolean {
  if (count <= 0) return true;
  const rec = getOrCreateUserRecord(uid, 'student');
  if (rec.photosUsedToday + count > limit) return false;
  rec.photosUsedToday += count;
  persistState();
  return true;
}

export function refundPhotoQuota(uid: string, count: number): void {
  if (count <= 0) return;
  const rec = runtimeState.users[uid];
  if (!rec) return;
  if (rec.photosUsedToday > 0) {
    rec.photosUsedToday = Math.max(0, rec.photosUsedToday - count);
    persistState();
  }
}

export function recordQuestionUsage() {
  const stats = getOrCreateDailyStats(getAbidjanDateKey());
  stats.questionsToday += 1;
  persistState();
}

export function recordQuotaErrorUsage() {
  const stats = getOrCreateDailyStats(getAbidjanDateKey());
  stats.quotaErrorsToday += 1;
  persistState();
}

export function recordQuizTelemetry(kind: 'generated' | 'reused') {
  const stats = getOrCreateDailyStats(getAbidjanDateKey());
  if (kind === 'generated') stats.quizzesGenerated += 1;
  else stats.quizzesReused += 1;
  persistState();
}

// Per-student 3-second cooldown guard
const lastMessageTimestampByUid = new Map<string, number>();

export function checkAndTouchMessageCooldown(uid: string, cooldownMs = 3000): { ok: boolean; waitMs: number } {
  const now = Date.now();
  const prev = lastMessageTimestampByUid.get(uid) || 0;
  const elapsed = now - prev;
  if (elapsed < cooldownMs) {
    return { ok: false, waitMs: cooldownMs - elapsed };
  }
  lastMessageTimestampByUid.set(uid, now);
  return { ok: true, waitMs: 0 };
}

// Global Gemini concurrency semaphore: max 5 simultaneous calls, FIFO queue waiting up to 20s
const MAX_CONCURRENT_GEMINI = 5;
const MAX_QUEUE_WAIT_MS = 20000;
let activeGeminiCalls = 0;
const waitQueue: Array<{ resolve: () => void; reject: (err: Error) => void; timer: NodeJS.Timeout }> = [];

async function acquireGeminiSlot(): Promise<void> {
  if (activeGeminiCalls < MAX_CONCURRENT_GEMINI) {
    activeGeminiCalls += 1;
    return;
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      const idx = waitQueue.findIndex((item) => item.resolve === resolve);
      if (idx >= 0) waitQueue.splice(idx, 1);
      reject(new Error('QUEUE_TIMEOUT'));
    }, MAX_QUEUE_WAIT_MS);

    waitQueue.push({
      resolve: () => {
        clearTimeout(timer);
        activeGeminiCalls += 1;
        resolve();
      },
      reject,
      timer,
    });
  });
}

function releaseGeminiSlot() {
  activeGeminiCalls = Math.max(0, activeGeminiCalls - 1);
  const next = waitQueue.shift();
  if (next) {
    next.resolve();
  }
}

export function isQuota429Error(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    /exceeded.*quota|quota.*exceeded|rate[- ]?limit/i.test(msg)
  );
}

function isTransientUpstreamError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const upper = msg.toUpperCase();
  return (
    upper.includes('500') ||
    upper.includes('502') ||
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('INTERNAL') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('FETCH FAILED')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function runWithGeminiGuard<T>(
  fn: () => Promise<T>,
  options?: { timeoutMs?: number; fallbackFn?: () => Promise<T> }
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? 32000;
  await acquireGeminiSlot();
  try {
    let attempt = 0;
    let triedFallback = false;
    while (true) {
      try {
        const exec = triedFallback && options?.fallbackFn ? options.fallbackFn : fn;
        return await withTimeout(exec(), timeoutMs);
      } catch (err) {
        if (isQuota429Error(err)) {
          recordQuotaErrorUsage();
          const detail = err instanceof Error ? err.message : String(err);
          console.warn(`[YAKO Gemini 429] attempt=${attempt} fallback=${triedFallback}: ${detail.slice(0, 220)}`);
          if (!triedFallback && options?.fallbackFn) {
            triedFallback = true;
            await sleep(500);
            continue;
          }
          if (attempt < 2) {
            attempt += 1;
            await sleep(attempt === 1 ? 1500 : 2500);
            continue;
          }
          throw new Error('FRIENDLY_QUOTA_EXCEEDED');
        }
        if (isTransientUpstreamError(err) && attempt < 1) {
          attempt += 1;
          await sleep(600);
          continue;
        }
        throw err;
      }
    }
  } finally {
    releaseGeminiSlot();
  }
}

export function getFriendlyErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);

  if (raw === 'QUEUE_TIMEOUT' || raw === 'GEMINI_TIMEOUT' || raw.includes('AbortError')) {
    console.warn('[YAKO AI Timeout]', raw);
    return {
      status: 504,
      message: 'YAKO a mis un peu trop de temps à répondre cette fois. Renvoie ta question, on gère ça vite !',
    };
  }
  if (raw === 'FRIENDLY_QUOTA_EXCEEDED' || isQuota429Error(err)) {
    console.warn('[YAKO AI Rate Limit]', raw);
    return {
      status: 429,
      message: 'YAKO est un peu débordé en ce moment ! Réessaie doucement dans quelques secondes.',
    };
  }

  console.error('[YAKO AI Error]', raw, err);
  if (
    raw.includes('GEMINI_API_KEY') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('403')
  ) {
    return {
      status: 503,
      message:
        'Le service IA est momentanément indisponible. Vérifie la clé API Gemini dans Settings > Secrets.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 502,
      message:
        'Le service de recherche demandé est momentanément indisponible. Réessaie dans un instant ou sans recherche web.',
    };
  }
  if (raw.includes('INVALID_ARGUMENT') || raw.includes('400') || raw.includes('Unsupported MIME')) {
    return {
      status: 400,
      message:
        'Cette demande ou ce fichier n\'a pas pu être lu correctement. Vérifie ton texte ou ta pièce jointe et réessaie.',
    };
  }
  return {
    status: 500,
    message: 'Un petit souci passager est survenu pendant la réponse. Réessaie dans un instant.',
  };
}

export function getAdminUsageSnapshot() {
  const dateKey = getAbidjanDateKey();
  const todayStats = getOrCreateDailyStats(dateKey);

  let totalTrialsStarted = 0;
  let totalTrialsFinished = 0;
  for (const s of Object.values(runtimeState.dailyStats)) {
    totalTrialsStarted += s.trialsStarted || 0;
    totalTrialsFinished += s.trialsFinished || 0;
  }

  return {
    dateKey,
    questionsToday: todayStats.questionsToday,
    quotaErrorsToday: todayStats.quotaErrorsToday,
    quizzesGeneratedToday: todayStats.quizzesGenerated,
    quizzesReusedToday: todayStats.quizzesReused,
    quizzesGeneratedTotal: Object.values(runtimeState.dailyStats).reduce(
      (acc, d) => acc + (d.quizzesGenerated || 0),
      0
    ),
    quizzesReusedTotal: Object.values(runtimeState.dailyStats).reduce(
      (acc, d) => acc + (d.quizzesReused || 0),
      0
    ),
    trialsStartedTotal: totalTrialsStarted,
    trialsFinishedTotal: totalTrialsFinished,
    convertedAfterTrialCount: runtimeState.convertedFromTrialUids.length,
    trialSeatsClaimed: runtimeState.trialClaimOrder.length,
    activeConcurrentGemini: activeGeminiCalls,
  };
}

// ---------- PART 3: SPONSORS & SECURE GROUPS HELPERS ----------

export function validateSponsorVideoUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const clean = (rawUrl || '').trim();
  if (!clean) return { valid: true };
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: 'Le lien vidéo doit commencer par https://.' };
    }
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = [
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'youtu.be',
      'tiktok.com',
      'www.tiktok.com',
      'vm.tiktok.com',
      'facebook.com',
      'www.facebook.com',
      'm.facebook.com',
      'fb.watch',
      'fb.com',
      'wa.me',
      'whatsapp.com',
      'www.whatsapp.com',
      'chat.whatsapp.com',
      'api.whatsapp.com',
      'instagram.com',
      'www.instagram.com',
    ];
    if (!allowedHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      return {
        valid: false,
        reason: 'Seuls les liens TikTok, WhatsApp, YouTube, Facebook ou Instagram sont autorisés.',
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Lien vidéo invalide.' };
  }
}

export function checkInstantSponsorForbidden(text: string): { allowed: boolean; reason?: string } {
  const normalized = (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const checks: Array<{ regex: RegExp; reason: string }> = [
    {
      regex: /\b(alcool|biere|bierre|whisky|vodka|liqueur|champagne|rhum|vin rouge|vin blanc|boisson alcoolisee|guinness|flag|beaufort)\b/,
      reason: 'Contenu interdit : la promotion d\'alcool est interdite sur YAKO.',
    },
    {
      regex: /\b(pari|paris sportif|1xbet|betclic|bet365|melbet|lonaci|casino|loto|poker|pronostic payant|bookmaker|jeux d'argent)\b/,
      reason: 'Contenu interdit : les paris sportifs et jeux d\'argent sont interdits sur YAKO.',
    },
    {
      regex: /\b(tabac|cigarette|clope|chicha|shisha|hookah|vape|e-cigarette|cigare|nicotine)\b/,
      reason: 'Contenu interdit : le tabac et le vapotage sont interdits sur YAKO.',
    },
    {
      regex: /\b(porno|pornographie|sexe|escort|nude|xxx|adulte 18\+|contenu adulte|erotique)\b/,
      reason: 'Contenu interdit : le contenu adulte est strictement interdit sur YAKO.',
    },
    {
      regex: /\b(parti politique|election|votez|candidat|presidentielle|legislatives|meeting politique|propagande|rhdp|pdci|ppa-ci)\b/,
      reason: 'Contenu interdit : les publicités politiques sont interdites sur YAKO.',
    },
    {
      regex: /\b(argent facile|devenir riche en|sans effort|guerison miracle|100% garanti|multiplie ton argent|doubler ton argent|marabout|retour d'affection)\b/,
      reason: 'Contenu interdit : les fausses promesses et gains miracles sont interdits sur YAKO.',
    },
  ];

  for (const item of checks) {
    if (item.regex.test(normalized)) {
      return { allowed: false, reason: item.reason };
    }
  }
  return { allowed: true };
}

export function checkGroupMuteStatus(uid: string): { muted: boolean; mutedUntilIso: string } {
  const rec = runtimeState.groupModeration[uid];
  if (!rec || !rec.mutedUntilIso) return { muted: false, mutedUntilIso: '' };
  const untilMs = new Date(rec.mutedUntilIso).getTime();
  if (Number.isFinite(untilMs) && untilMs > Date.now()) {
    return { muted: true, mutedUntilIso: rec.mutedUntilIso };
  }
  rec.mutedUntilIso = '';
  persistState();
  return { muted: false, mutedUntilIso: '' };
}

export function recordGroupBlockedAttempt(uid: string): {
  muted: boolean;
  mutedUntilIso: string;
  blockedCount: number;
} {
  if (!runtimeState.groupModeration[uid]) {
    runtimeState.groupModeration[uid] = { blockedCount: 0, mutedUntilIso: '' };
  }
  const rec = runtimeState.groupModeration[uid];
  rec.blockedCount += 1;
  if (rec.blockedCount >= 3) {
    rec.blockedCount = 0;
    rec.mutedUntilIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    persistState();
    return { muted: true, mutedUntilIso: rec.mutedUntilIso, blockedCount: 3 };
  }
  persistState();
  return { muted: false, mutedUntilIso: '', blockedCount: rec.blockedCount };
}

export function checkInstantGroupMessage(text: string): { allowed: boolean; reason?: string } {
  const raw = (text || '').trim();
  if (!raw) return { allowed: false, reason: 'Message vide.' };

  // Links / URLs
  if (/(https?:\/\/|www\.|\bwa\.me\b|\bt\.me\b|\bbit\.ly\b|\.[a-z]{2,4}\/|\b[a-z0-9-]+\.(com|ci|fr|net|org|io|co|ly)\b)/i.test(raw)) {
    return {
      allowed: false,
      reason: 'Les liens internet sont interdits dans les groupes sécurisés.',
    };
  }

  // Phone numbers (7+ digits separated or contiguous)
  const digitsOnly = raw.replace(/\D/g, '');
  if (/(?:\+?\d[\d\s.\-()]{6,}\d)/.test(raw) || digitsOnly.length >= 8) {
    return {
      allowed: false,
      reason: 'Le partage de numéros de téléphone est interdit pour protéger les élèves.',
    };
  }

  const normalized = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Addresses / locations
  if (/\b(rue|avenue|boulevard|carrefour|ilot|lot|bp\s+\d+|mon adresse|mon domicile|viens chez moi|retrouve moi a)\b/.test(normalized)) {
    return {
      allowed: false,
      reason: 'Le partage d\'adresses personnelles ou de lieux de rendez-vous est interdit.',
    };
  }

  // Insults, violence, sex, drugs, harassment
  if (/\b(con|connard|connasse|putain|salope|pute|fdp|encule|batard|merde|nique|ta gueule|ferme ta gueule|va crever|je vais te tuer|frapper|tabasser|couteau|arme|sexe|nude|porno|cul|penis|vagin|seins|drogue|cannabis|cocaine|tramol|kadhafi|herbe|beuh|harcele|suicide)\b/.test(normalized)) {
    return {
      allowed: false,
      reason: 'Message bloqué par la protection : les insultes, menaces, contenus sexuels ou drogues sont strictement interdits.',
    };
  }

  return { allowed: true };
}

export function checkAndIncrementDailyReport(uid: string): {
  allowed: boolean;
  countToday: number;
  abidjanDateKey: string;
} {
  const dateKey = getAbidjanDateKey();
  const current = runtimeState.dailyReports[uid];
  if (!current || current.dateKey !== dateKey) {
    runtimeState.dailyReports[uid] = { dateKey, count: 1 };
    persistState();
    return { allowed: true, countToday: 1, abidjanDateKey: dateKey };
  }
  if (current.count >= 10) {
    return { allowed: false, countToday: current.count, abidjanDateKey: dateKey };
  }
  current.count += 1;
  persistState();
  return { allowed: true, countToday: current.count, abidjanDateKey: dateKey };
}

