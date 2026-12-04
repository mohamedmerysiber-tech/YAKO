import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import type { GenerateContentResponse, LiveServerMessage, Session } from '@google/genai';

import {
  checkAndIncrementDailyReport,
  checkAndTouchMessageCooldown,
  checkGroupMuteStatus,
  checkInstantGroupMessage,
  checkInstantSponsorForbidden,
  consumePhotoQuota,
  consumeWebSearchQuota,
  evaluateAndSyncAccess,
  fetchAuthoritativeContext,
  getAdminUsageSnapshot,
  getFriendlyErrorMessage,
  recordGroupBlockedAttempt,
  recordQuestionUsage,
  recordQuizTelemetry,
  refundPhotoQuota,
  refundWebSearchQuota,
  runWithGeminiGuard,
  validateSponsorVideoUrl,
} from './serverYakoRuntime.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = 'mohamedmerysiber@gmail.com';

// Read Firebase projectId & firestoreDatabaseId from firebase-applet-config.json
let firebaseProjectId = '';
let firestoreDatabaseId = '(default)';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    firebaseProjectId = rawCfg.projectId || '';
    firestoreDatabaseId = rawCfg.firestoreDatabaseId || '(default)';
  }
} catch (err) {
  console.error('Failed to read firebase-applet-config.json:', err);
}

// Shared Gemini client with required telemetry User-Agent
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY manquante sur le serveur.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Firebase ID Token verification using Google public x509 certs (no IAM required)
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGoogleCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(4000) }
  );
  if (!resp.ok) {
    throw new Error('Impossible de récupérer les certificats Google.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  if (!token || typeof token !== 'string') {
    throw new Error('Jeton d\'authentification manquant.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton invalide.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algorithme de signature invalide.');
  }
  const certs = await getGoogleCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Certificat de vérification introuvable.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(cert, base64UrlToBuffer(signatureB64));
  if (!isValidSig) {
    throw new Error('Signature du jeton invalide.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Session expirée. Veuillez vous reconnecter.');
  }
  if (firebaseProjectId && payload.aud !== firebaseProjectId) {
    throw new Error('Audience du jeton invalide.');
  }
  if (
    firebaseProjectId &&
    payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`
  ) {
    throw new Error('Émetteur du jeton invalide.');
  }
  if (!payload.sub) {
    throw new Error('Identifiant utilisateur manquant.');
  }

  const email = (payload.email || '').toLowerCase();
  const emailVerified = payload.email_verified === true;
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin: emailVerified && email === ADMIN_EMAIL,
  };
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedUser;
  authToken?: string;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await verifyFirebaseIdToken(token);
    if (!user.emailVerified) {
      res.status(403).json({ error: 'Adresse email non vérifiée.' });
      return;
    }
    req.authUser = user;
    req.authToken = token;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Authentification requise.';
    res.status(401).json({ error: msg });
  }
}

async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    if (!req.authUser?.isAdmin) {
      res.status(403).json({ error: 'Accès réservé à l\'administrateur.' });
      return;
    }
    next();
  });
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Quota API atteint ou modèle payant requis. Vérifiez la clé API dans Settings > Secrets.',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      message:
        'Clé API invalide ou accès refusé pour ce modèle. Vérifiez Settings > Secrets.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return { status: 404, message: `Modèle ou ressource introuvable : ${raw}` };
  }
  return { status: 500, message: raw || 'Erreur serveur lors de l\'appel IA.' };
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function parseGeminiJson<T>(rawText: string | undefined): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('EMPTY_JSON_RESPONSE');
  }
  return JSON.parse(cleaned) as T;
}

function extractResponseText(response: GenerateContentResponse): string {
  if (typeof response.text === 'string' && response.text.trim()) {
    return response.text.trim();
  }
  const parts = response.candidates?.[0]?.content?.parts || [];
  const joined = parts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  return joined;
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractZipEntries(buf: Buffer): Array<{ name: string; data: Buffer }> {
  // Locate End of Central Directory (0x06054b50) from tail
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries: Array<{ name: string; data: Buffer }> = [];

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries && ptr + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);
    const fileName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf-8');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) continue;

    const rawSlice = buf.subarray(dataStart, dataEnd);
    try {
      if (method === 0) {
        entries.push({ name: fileName, data: rawSlice });
      } else if (method === 8) {
        entries.push({ name: fileName, data: zlib.inflateRawSync(rawSlice) });
      }
    } catch {
      // Skip corrupted zip entry
    }
  }
  return entries;
}

function extractDocumentTextFromBase64(base64Data: string, mimeType: string, fileName?: string): string | null {
  try {
    if (mimeType === 'text/plain' || mimeType === 'text/csv') {
      return Buffer.from(base64Data, 'base64').toString('utf-8').slice(0, 32000);
    }
    const isOffice =
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      /\.(docx|xlsx|pptx)$/i.test(fileName || '');

    if (!isOffice) return null;

    const entries = extractZipEntries(Buffer.from(base64Data, 'base64'));
    if (entries.length === 0) return '';

    const xmlEntries = entries
      .filter((e) =>
        /^(word\/(document|header\d*|footer\d*)\.xml|ppt\/slides\/slide\d+\.xml|xl\/(sharedStrings|worksheets\/sheet\d+)\.xml)$/i.test(
          e.name
        )
      )
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const chunks: string[] = [];
    for (const entry of xmlEntries) {
      const xml = entry.data.toString('utf-8');
      const stripped = decodeXmlEntities(
        xml
          .replace(/<\/(w:p|a:p|row|si|tr)>/g, '\n')
          .replace(/<(w:tab|c)\b[^>]*>/g, ' | ')
          .replace(/<[^>]+>/g, ' ')
      )
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s+/g, '\n')
        .trim();
      if (stripped) {
        chunks.push(stripped);
      }
    }
    return chunks.join('\n\n').slice(0, 32000);
  } catch (err) {
    console.error('[YAKO Document Extraction Error]', err);
    return '';
  }
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type GeminiTurn = { role: 'user' | 'model'; parts: GeminiPart[] };

function normalizeGeminiContents(
  rawMessages: Array<{ role?: string; text?: string }>,
  attachments: Array<{ mimeType: string; data: string; name?: string }> = []
): GeminiTurn[] {
  const safeSlice = rawMessages.slice(-10);
  const turns: GeminiTurn[] = [];

  safeSlice.forEach((m, idx) => {
    const role: 'user' | 'model' = m.role === 'model' ? 'model' : 'user';
    const parts: GeminiPart[] = [];

    if (idx === safeSlice.length - 1 && attachments.length > 0) {
      for (const att of attachments) {
        if (!att.data || !att.mimeType) continue;
        const extractedText = extractDocumentTextFromBase64(att.data, att.mimeType, att.name);
        if (extractedText !== null) {
          if (extractedText.trim()) {
            parts.push({
              text: `[Contenu du document "${att.name || 'document'}"]\n${extractedText}`,
            });
          }
        } else {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.data,
            },
          });
        }
      }
    }

    const txt = String(m.text || '').trim().slice(0, 4000);
    if (txt) {
      parts.push({ text: txt });
    } else if (parts.length > 0) {
      parts.push({ text: 'Explique-moi cette pièce jointe.' });
    }

    if (parts.length === 0) return;

    const prev = turns[turns.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      turns.push({ role, parts });
    }
  });

  while (turns.length > 0 && turns[0].role !== 'user') {
    turns.shift();
  }
  return turns;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // 1. Auth Role Verification (Never leaks admin email to browser)
  app.get('/api/auth/role', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      uid: req.authUser?.uid,
      isAdmin: Boolean(req.authUser?.isAdmin),
    });
  });

  // 2. Server-side Subscription Date Calculation (Authoritative server clock)
  app.post(
    '/api/payments/calculate-dates',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const durationDays = Number(req.body?.durationDays);
      if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650) {
        res.status(400).json({ error: 'Durée d\'abonnement invalide.' });
        return;
      }
      const start = new Date();
      const end = new Date(start.getTime() + durationDays * 24 * 60 * 60 * 1000);
      res.json({
        startIso: start.toISOString(),
        endIso: end.toISOString(),
      });
    }
  );

  // 2b. Access, Free Trial & Abidjan Daily Time Sync
  app.post('/api/access/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = req.authUser!.uid;
      const isAdmin = Boolean(req.authUser?.isAdmin);
      const token = req.authToken || '';
      const clientDeviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '');
      const ctx = await fetchAuthoritativeContext(firebaseProjectId, firestoreDatabaseId, uid, token);
      if (!isAdmin && ctx.userReadFailed) {
        res.status(503).json({ error: 'Impossible de vérifier ton profil pour le moment. Réessaie dans quelques secondes.' });
        return;
      }
      const access = evaluateAndSyncAccess({
        uid,
        isAdmin,
        user: ctx.user,
        appConfig: ctx.appConfig,
        activeDeviceId: ctx.activeDeviceId,
        clientDeviceId,
        incrementActiveSeconds: 0,
      });
      res.json({ access });
    } catch {
      res.status(500).json({ error: 'Impossible de vérifier ton accès pour le moment.' });
    }
  });

  // 2c. Real Active Usage Heartbeat (counted server-side, reset midnight Abidjan)
  app.post('/api/access/heartbeat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = req.authUser!.uid;
      const isAdmin = Boolean(req.authUser?.isAdmin);
      const token = req.authToken || '';
      const clientDeviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '');
      const activeSeconds = Math.min(35, Math.max(0, Number(req.body?.activeSeconds) || 0));
      const ctx = await fetchAuthoritativeContext(firebaseProjectId, firestoreDatabaseId, uid, token);
      if (!isAdmin && ctx.userReadFailed) {
        res.status(503).json({ error: 'Vérification temporairement indisponible.' });
        return;
      }
      const access = evaluateAndSyncAccess({
        uid,
        isAdmin,
        user: ctx.user,
        appConfig: ctx.appConfig,
        activeDeviceId: ctx.activeDeviceId,
        clientDeviceId,
        incrementActiveSeconds: activeSeconds,
      });
      res.json({ access });
    } catch {
      res.status(500).json({ error: 'Erreur de suivi du temps.' });
    }
  });

  // 2d. Admin Usage Telemetry ("Utilisation")
  app.get('/api/admin/usage', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    res.json(getAdminUsageSnapshot());
  });

  // 2e. Track Quiz Reuse / Generation Telemetry
  app.post('/api/ai/track-quiz', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const kind = req.body?.kind === 'reused' ? 'reused' : 'generated';
    recordQuizTelemetry(kind);
    res.json({ ok: true });
  });

  // 3. YAKO Chatbot (Most economical model gemini-3.1-flash-lite, 2 roles, last 10 messages, queue/retries, quotas)
  app.post('/api/ai/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.authUser!.uid;
    const isAdmin = Boolean(req.authUser?.isAdmin);
    let consumedPhotos = 0;
    let consumedWebSearch = false;

    try {
      const token = req.authToken || '';
      const clientDeviceId = String(req.headers['x-device-id'] || '');

      const {
        messages,
        attachments,
        useWebSearch,
        persona,
        teasingEnabled,
        learningStyle,
        studentContext,
      } = req.body as {
        messages?: Array<{ role: 'user' | 'model'; text: string }>;
        attachments?: Array<{ mimeType: string; data: string; name?: string }>;
        useWebSearch?: boolean;
        persona?: 'prof' | 'frere';
        teasingEnabled?: boolean;
        learningStyle?: string;
        studentContext?: { role?: string; level?: string; className?: string; name?: string };
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'Écris une question avant d\'envoyer.' });
        return;
      }

      // Check 3-second cooldown per student
      if (!isAdmin) {
        const cooldown = checkAndTouchMessageCooldown(uid, 3000);
        if (!cooldown.ok) {
          res.status(429).json({
            error: 'Doucement ! Attends 3 secondes entre deux messages pour que je te réponde bien.',
          });
          return;
        }
      }

      // Verify authoritative access, device lock, trial, and quotas
      const ctx = await fetchAuthoritativeContext(firebaseProjectId, firestoreDatabaseId, uid, token);
      if (!isAdmin && ctx.userReadFailed) {
        res.status(503).json({
          error: 'Impossible de vérifier ton abonnement pour le moment. Réessaie dans quelques secondes.',
        });
        return;
      }
      const access = evaluateAndSyncAccess({
        uid,
        isAdmin,
        user: ctx.user,
        appConfig: ctx.appConfig,
        activeDeviceId: ctx.activeDeviceId,
        clientDeviceId,
      });

      if (access.lockedDeviceConflict) {
        res.status(409).json({
          error: 'Ton compte est ouvert sur un autre appareil. Clique sur « Reprendre sur cet appareil ».',
          lockedDeviceConflict: true,
          access,
        });
        return;
      }

      if (!access.hasAccess) {
        res.status(403).json({
          error:
            access.reason ||
            'Tu as besoin d\'un abonnement actif ou d\'un essai gratuit pour discuter avec YAKO.',
          access,
        });
        return;
      }

      // Check photo quota
      const safeAttachments = Array.isArray(attachments) ? attachments.slice(0, 4) : [];
      const imageCount = safeAttachments.filter((a) => a.mimeType?.startsWith('image/')).length;
      if (!isAdmin && imageCount > 0) {
        const photoAllowed = consumePhotoQuota(uid, imageCount, access.photoLimitPerDay);
        if (!photoAllowed) {
          res.status(403).json({
            error: `Tu as atteint ta limite de ${access.photoLimitPerDay} photos aujourd'hui. Pose tes questions par texte ou passe à une offre supérieure.`,
            access,
          });
          return;
        }
        consumedPhotos = imageCount;
      }

      // Check Web Search authorization & economy mode (Admin bypasses all limits)
      const webSearchActive = Boolean(useWebSearch);
      if (webSearchActive && !isAdmin) {
        if (access.economyMode) {
          if (consumedPhotos > 0) {
            refundPhotoQuota(uid, consumedPhotos);
            consumedPhotos = 0;
          }
          res.status(403).json({
            error: 'La recherche web est temporairement en pause (mode économie activé).',
            access,
          });
          return;
        }
        if (access.webSearchLimitPerDay <= 0) {
          if (consumedPhotos > 0) {
            refundPhotoQuota(uid, consumedPhotos);
            consumedPhotos = 0;
          }
          res.status(403).json({
            error: 'La recherche web n\'est pas incluse dans ton offre actuelle.',
            access,
          });
          return;
        }
        const webOk = consumeWebSearchQuota(uid, access.webSearchLimitPerDay);
        if (!webOk) {
          if (consumedPhotos > 0) {
            refundPhotoQuota(uid, consumedPhotos);
            consumedPhotos = 0;
          }
          res.status(403).json({
            error: `Tu as utilisé tes ${access.webSearchLimitPerDay} recherches web du jour. Reviens demain ou continue sans recherche web.`,
            access,
          });
          return;
        }
        consumedWebSearch = true;
      }

      const ai = getAiClient();
      // Economical model by default; gemini-4-hydrogen only when Google Search grounding is needed
      const model = webSearchActive ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';

      const levelLabel = ctx.user?.level || studentContext?.level || 'Secondaire';
      const classLabel = ctx.user?.className || studentContext?.className || 'élève en Côte d\'Ivoire';
      const studentName = studentContext?.name || 'champion';
      const activePersona = persona === 'prof' ? 'prof' : 'frere';
      const useIvorianTeasing = activePersona === 'frere' ? teasingEnabled !== false : teasingEnabled === true;
      const isPrimary = levelLabel === 'Primaire';
      const maxWords = !isAdmin && access.economyMode ? 130 : 300;
      const isFirstTurn = messages.length <= 2;

      const personaDirective =
        activePersona === 'prof'
          ? 'Rôle choisi : "Professeur". Adopte un ton clair, structuré, sérieux, patient et bienveillant, comme un excellent professeur de lycée ou d\'école en Côte d\'Ivoire.'
          : 'Rôle choisi : "Grand frère". Adopte un ton chaleureux, complice et motivant, comme un grand frère ivoirien proche de son petit frère ou sa petite sœur.';

      const ivorianStreetDirective = useIvorianTeasing
        ? `Taquineries ivoiriennes & Nouchi (IMPORTANT) :
- Taquine souvent et gentiment l'élève (sans jamais te moquer méchamment ni être vulgaire) en utilisant de vraies expressions de la rue et des jeunes en Côte d'Ivoire / nouchi (varie les mots : par ex. « môgô », « gbê », « c'est zo », « faut dja », « on va sciencer ça », « tu veux me goumin avec cet exercice », « y'a pas drap », « bôrô d'enjaillement », « c'est gâté ! », « kôrô », « vrai boss / djossi », « wê », « kpata », etc., adaptées avec douceur si c'est le Primaire).
- Donne TOUJOURS la signification de l'expression ou de la blague utilisée pour qu'il comprenne et sourie, dans une petite ligne claire à la fin de ta réponse sous la forme :
💬 Mot de la rue (« expression utilisée ») : explication simple de ce que ça veut dire dans le parler des jeunes ivoiriens et le clin d'œil avec ta question.`
        : '';

      const levelDirective = isPrimary
        ? 'L\'élève est au Primaire : utilise des phrases courtes, un vocabulaire très simple, et des images de la vie de tous les jours.'
        : `L'élève est en ${levelLabel} (${classLabel}). Adapte strictement le niveau d'explication au programme officiel ivoirien (MENETFP / MESRS).`;

      const photoDirective =
        imageCount > 0
          ? 'L\'élève a envoyé une photo de devoir/exercice : lis-la attentivement et explique la solution ÉTAPE PAR ÉTAPE (Étape 1, Étape 2...) pour qu\'il comprenne la méthode.'
          : '';

      const firstTurnDirective = isFirstTurn
        ? `C'est le début de l'échange : confirme sa classe (${classLabel}) et demande-lui brièvement comment il comprend le mieux (exemples concrets, étapes détaillées, ou résumé court) s'il ne l'a pas encore précisé.`
        : learningStyle
        ? `Préférence de compréhension de l'élève : ${learningStyle}.`
        : '';

      const systemInstruction = `Tu es YAKO, l'assistant scolaire des élèves de Côte d'Ivoire, qui parle à ${studentName}.
${personaDirective}
${ivorianStreetDirective}
${levelDirective}
${firstTurnDirective}
${photoDirective}
Règles strictes :
- Base-toi sur le programme scolaire ivoirien et donne uniquement des réponses exactes.
- Réponse de ${maxWords} mots MAXIMUM. Sois clair, rapide et va à l'essentiel.
- Si tu n'es pas sûr d'une information ou si une photo est illisible, dis honnêtement « Je ne suis pas sûr » et explique pourquoi, sans jamais inventer.
- Refuse poliment toute demande qui n'est pas adaptée à un élève (sujets dangereux, triche d'examen en direct, contenu adulte ou hors cadre scolaire).`;

      // Normalize conversation turns (drop leading model turns, merge consecutive same-role turns, extract Office docs)
      const contents = normalizeGeminiContents(messages, safeAttachments);
      if (contents.length === 0) {
        if (consumedPhotos > 0) refundPhotoQuota(uid, consumedPhotos);
        if (consumedWebSearch) refundWebSearchQuota(uid);
        res.status(400).json({ error: 'Écris une question ou joins un document lisible avant d\'envoyer.' });
        return;
      }

      const response = await runWithGeminiGuard(
        () =>
          ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction,
              thinkingConfig: {
                thinkingLevel: webSearchActive ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
              },
              ...(webSearchActive ? { tools: [{ googleSearch: {} }] } : {}),
            },
          }),
        {
          timeoutMs: webSearchActive ? 45000 : 32000,
          fallbackFn: () =>
            ai.models.generateContent({
              model: webSearchActive ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen',
              contents,
              config: {
                systemInstruction,
                thinkingConfig: {
                  thinkingLevel: webSearchActive ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
                },
                ...(webSearchActive ? { tools: [{ googleSearch: {} }] } : {}),
              },
            }),
        }
      );

      recordQuestionUsage();

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources: Array<{ title: string; uri: string }> = [];
      for (const ch of chunks) {
        if (ch.web?.uri) {
          sources.push({
            title: ch.web.title || ch.web.uri,
            uri: ch.web.uri,
          });
        }
      }

      const updatedAccess = evaluateAndSyncAccess({
        uid,
        isAdmin,
        user: ctx.user,
        appConfig: ctx.appConfig,
        activeDeviceId: ctx.activeDeviceId,
        clientDeviceId,
      });

      const replyText = extractResponseText(response);
      const finishReason = response.candidates?.[0]?.finishReason;
      const finalText =
        replyText ||
        (finishReason === 'SAFETY'
          ? 'Je ne peux pas répondre à cette demande pour des raisons de sécurité scolaire.'
          : 'Je n\'ai pas pu formuler de réponse pour le moment.');

      res.json({
        text: finalText,
        sources,
        modelUsed: model,
        access: updatedAccess,
      });
    } catch (err) {
      if (consumedPhotos > 0) refundPhotoQuota(uid, consumedPhotos);
      if (consumedWebSearch) refundWebSearchQuota(uid);
      const friendly = getFriendlyErrorMessage(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // 4. Analyze Docs & Files (.pdf, .docx, .xlsx, .pptx)
  app.post('/api/ai/analyze-doc', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { fileBase64, mimeType, fileName, prompt, studentContext } = req.body as {
        fileBase64?: string;
        mimeType?: string;
        fileName?: string;
        prompt?: string;
        studentContext?: { level?: string; className?: string };
      };

      if (!fileBase64 || !mimeType) {
        res.status(400).json({ error: 'Fichier ou type MIME manquant.' });
        return;
      }

      const allowedMimes = [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain',
        'text/csv',
        'image/jpeg',
        'image/png',
        'image/webp',
      ];
      if (!allowedMimes.includes(mimeType)) {
        res.status(400).json({ error: `Type de fichier non pris en charge : ${mimeType}` });
        return;
      }

      const ai = getAiClient();
      const userQuestion =
        prompt?.trim() ||
        'Résume les points clés de ce document, extrais les notions importantes à retenir et propose des conseils de révision.';

      const extractedDocText = extractDocumentTextFromBase64(fileBase64, mimeType, fileName);
      if (extractedDocText !== null && !extractedDocText.trim()) {
        res.status(400).json({
          error: 'Impossible d\'extraire du texte lisible depuis ce fichier. Essaie de l\'exporter en PDF ou texte.',
        });
        return;
      }

      const docParts: GeminiPart[] =
        extractedDocText !== null
          ? [
              {
                text: `Fichier : ${fileName || 'document'} (Niveau : ${studentContext?.level || 'Élève'} ${studentContext?.className || ''}).\n\nContenu extrait :\n${extractedDocText}\n\nDemande : ${userQuestion}`,
              },
            ]
          : [
              { inlineData: { mimeType, data: fileBase64 } },
              {
                text: `Fichier : ${fileName || 'document'} (Niveau : ${studentContext?.level || 'Élève'} ${studentContext?.className || ''}).\nDemande : ${userQuestion}`,
              },
            ];

      const docConfigBase = {
        systemInstruction:
          'Tu es YAKO, grand frère IA. Analyse fidèlement le document fourni sans inventer de données. Réponds en JSON structuré en français.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING, description: 'Résumé clair du document.' },
            keyPoints: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Liste des 4 à 7 points clés essentiels.',
            },
            structuredData: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
              },
              description: 'Données clés, dates, formules ou définitions extraites.',
            },
            answer: {
              type: Type.STRING,
              description: 'Réponse détaillée à la question de l\'élève.',
            },
          },
          required: ['summary', 'keyPoints', 'structuredData', 'answer'],
        },
      };

      const response = await runWithGeminiGuard(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: { parts: docParts },
            config: {
              ...docConfigBase,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
        {
          fallbackFn: () =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: { parts: docParts },
              config: {
                ...docConfigBase,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
        }
      );

      const parsed = parseGeminiJson<{
        summary?: string;
        keyPoints?: string[];
        structuredData?: Array<{ label: string; value: string }>;
        answer?: string;
      }>(response.text);
      res.json(parsed);
    } catch (err) {
      const friendly = getFriendlyErrorMessage(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // 5. Quiz Generation (Economical gemini-3.1-flash-lite, 5 questions x 4 choices, tone aware)
  app.post('/api/ai/quiz', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = req.authUser!.uid;
      const isAdmin = Boolean(req.authUser?.isAdmin);
      const token = req.authToken || '';
      const clientDeviceId = String(req.headers['x-device-id'] || '');

      const ctx = await fetchAuthoritativeContext(firebaseProjectId, firestoreDatabaseId, uid, token);
      if (!isAdmin && ctx.userReadFailed) {
        res.status(503).json({ error: 'Impossible de vérifier ton abonnement pour le moment.' });
        return;
      }
      const access = evaluateAndSyncAccess({
        uid,
        isAdmin,
        user: ctx.user,
        appConfig: ctx.appConfig,
        activeDeviceId: ctx.activeDeviceId,
        clientDeviceId,
      });

      if (access.lockedDeviceConflict) {
        res.status(409).json({
          error: 'Ton compte est ouvert sur un autre appareil.',
          lockedDeviceConflict: true,
        });
        return;
      }
      if (!access.hasAccess) {
        res.status(403).json({
          error:
            access.reason ||
            'Tu as besoin d\'un abonnement actif ou d\'un essai gratuit pour lancer un quiz.',
        });
        return;
      }

      const { subject, topic, level, className, persona, avoidQuestions } = req.body as {
        subject?: string;
        topic?: string;
        level?: string;
        className?: string;
        persona?: 'prof' | 'frere';
        avoidQuestions?: string[];
      };

      const numQ = 5;
      const ai = getAiClient();
      const toneText =
        persona === 'prof'
          ? 'Rédige les explications avec le ton clair et sérieux d\'un Professeur.'
          : 'Rédige les explications avec le ton chaleureux et un peu taquin d\'un Grand frère ivoirien qui glisse un petit mot de la rue / nouchi gentil et en donne la signification entre parenthèses (sans jamais se moquer).';
      const avoidPrompt =
        Array.isArray(avoidQuestions) && avoidQuestions.length > 0
          ? `\nNe répète pas ces anciennes questions : ${avoidQuestions.slice(0, 6).join(' | ')}`
          : '';

      const quizPrompt = `Génère un quiz de exactement ${numQ} questions à choix multiples (exactement 4 options par question) pour un élève de Côte d'Ivoire.
Niveau : ${ctx.user?.level || level || 'Secondaire'}, Classe : ${ctx.user?.className || className || '3e'}.
Matière : ${subject || 'Mathématiques'}.
Leçon / Thème : ${topic || 'Révision générale du programme ivoirien'}.${avoidPrompt}`;
      const quizConfigBase = {
        systemInstruction: `Tu es YAKO, assistant scolaire en Côte d'Ivoire. Crée 5 questions pédagogiques exactes du programme ivoirien, chacune avec exactement 4 choix et une explication claire. ${toneText}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                },
                required: ['question', 'options', 'correctIndex', 'explanation'],
              },
            },
          },
          required: ['title', 'questions'],
        },
      };

      const response = await runWithGeminiGuard(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: quizPrompt,
            config: {
              ...quizConfigBase,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
        {
          fallbackFn: () =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: quizPrompt,
              config: {
                ...quizConfigBase,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
        }
      );

      const quiz = parseGeminiJson<{
        title?: string;
        questions?: Array<{
          question: string;
          options: string[];
          correctIndex: number;
          explanation: string;
        }>;
      }>(response.text);
      const normalizedQuestions = (Array.isArray(quiz.questions) ? quiz.questions : [])
        .slice(0, 5)
        .map((q) => ({
          question: String(q.question || ''),
          options: Array.isArray(q.options) ? q.options.slice(0, 4).map(String) : ['A', 'B', 'C', 'D'],
          correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
          explanation: String(q.explanation || ''),
        }));

      recordQuizTelemetry('generated');
      res.json({
        title: quiz.title || `Quiz de ${subject || 'Révision'}`,
        questions: normalizedQuestions,
      });
    } catch (err) {
      const friendly = getFriendlyErrorMessage(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // 6. Audio Transcription (Uploaded / Pre-recorded audio via gemini-3.5-transcribe)
  app.post('/api/ai/transcribe', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: 'Audio manquant.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            {
              text: 'Transcris fidèlement cet audio en français (ou dans la langue parlée). Retourne uniquement le texte transcrit clair et ponctué.',
            },
          ],
        },
      });

      res.json({ transcript: (response.text || '').trim() });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. Deep Research (deep-research-preview-04-2026 via Interactions API, with grounded Gemini 4 Hydrogen fallback)
  app.post(
    '/api/ai/deep-research/start',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const uid = req.authUser!.uid;
        const isAdmin = Boolean(req.authUser?.isAdmin);
        const token = req.authToken || '';
        const clientDeviceId = String(req.headers['x-device-id'] || '');

        const ctx = await fetchAuthoritativeContext(firebaseProjectId, firestoreDatabaseId, uid, token);
        if (!isAdmin && ctx.userReadFailed) {
          res.status(503).json({ error: 'Impossible de vérifier ton accès pour le moment.' });
          return;
        }
        const access = evaluateAndSyncAccess({
          uid,
          isAdmin,
          user: ctx.user,
          appConfig: ctx.appConfig,
          activeDeviceId: ctx.activeDeviceId,
          clientDeviceId,
        });
        if (!isAdmin && !access.hasAccess) {
          res.status(403).json({
            error: access.reason || 'Tu as besoin d\'un abonnement actif ou d\'un essai gratuit pour lancer une recherche.',
          });
          return;
        }

        const { topic, level, className } = req.body as {
          topic?: string;
          level?: string;
          className?: string;
        };
        if (!topic || !topic.trim()) {
          res.status(400).json({ error: 'Veuillez saisir un sujet de recherche.' });
          return;
        }

        const cleanTopic = topic.trim().slice(0, 1000);
        const researchPrompt = `Sujet de recherche académique pour un élève en Côte d'Ivoire (${level || 'Secondaire'} - ${className || 'Lycée/Université'}) : ${cleanTopic}\n\nRédige un rapport structuré en français avec sources citées, contexte ivoirien/africain si pertinent, chiffres vérifiés et synthèse claire pour un exposé ou mémoire.`;

        const ai = getAiClient();
        try {
          const interaction = await ai.interactions.create({
            agent: 'deep-research-preview-04-2026',
            input: researchPrompt,
            agent_config: {
              type: 'deep-research',
              thinking_summaries: 'auto',
              collaborative_planning: false,
            },
            background: true,
          });
          res.json({ mode: 'interaction', interactionId: interaction.id, status: interaction.status });
          return;
        } catch (agentErr) {
          const rawAgentMsg = agentErr instanceof Error ? agentErr.message : String(agentErr);
          console.error('[YAKO Deep Research Agent fallback check]', rawAgentMsg);
          if (
            rawAgentMsg.includes('GEMINI_API_KEY') ||
            rawAgentMsg.includes('API_KEY_INVALID')
          ) {
            throw agentErr;
          }

          // Real Gemini 4 Hydrogen + Google Search grounding when Deep Research preview agent requires paid tier
          const groundedResp = await runWithGeminiGuard(
            () =>
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: researchPrompt,
                config: {
                  systemInstruction:
                    'Tu es YAKO Recherche Pro. Rédige un dossier structuré (Introduction, Développement en parties claires, Données clés, Conclusion) basé sur des recherches Google vérifiées, adapté au niveau scolaire demandé.',
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  tools: [{ googleSearch: {} }],
                },
              }),
            { timeoutMs: 45000 }
          );

          const chunks = groundedResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          const sources = chunks
            .filter((ch) => ch.web?.uri)
            .map((ch) => ({ title: ch.web?.title || ch.web?.uri || 'Source', uri: ch.web!.uri! }));

          const bodyText = extractResponseText(groundedResp);
          const sourcesFooter =
            sources.length > 0
              ? `\n\nSources consultées :\n${sources.map((s) => `- ${s.title} : ${s.uri}`).join('\n')}`
              : '';

          res.json({
            mode: 'direct',
            status: 'completed',
            progressSteps: [
              { type: 'Recherche Web', detail: 'Consultation de sources Google...' },
              { type: 'Synthèse', detail: 'Rédaction du dossier structuré terminée.' },
            ],
            fullOutput: `${bodyText}${sourcesFooter}`.trim(),
          });
        }
      } catch (err) {
        const formatted = getFriendlyErrorMessage(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  app.get(
    '/api/ai/deep-research/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const interactionId = String(req.params.id || '');
        if (!interactionId) {
          res.status(400).json({ error: 'ID de recherche manquant.' });
          return;
        }
        const ai = getAiClient();
        const result = await ai.interactions.get(interactionId);

        let fullOutput = '';
        const progressSteps: Array<{ type: string; detail: string }> = [];

        for (const step of result.steps || []) {
          if (step.type === 'thought') {
            const summaryText =
              step.summary
                ?.map((c) => ('text' in c && typeof c.text === 'string' ? c.text : ''))
                .join(' ')
                .trim() || '';
            if (summaryText) {
              progressSteps.push({ type: 'Réflexion', detail: summaryText });
            }
          } else if (step.type === 'google_search_call') {
            progressSteps.push({ type: 'Recherche Web', detail: 'Consultation de sources Google...' });
          } else if (step.type === 'url_context_call') {
            progressSteps.push({ type: 'Lecture de page', detail: 'Analyse approfondie d\'une source...' });
          } else if (step.type === 'model_output') {
            for (const c of step.content || []) {
              if (c.type === 'text' && c.text) {
                fullOutput += c.text;
              }
            }
          }
        }

        res.json({
          id: result.id,
          status: result.status,
          progressSteps: progressSteps.slice(-8),
          fullOutput,
          error: result.status === 'failed' ? 'La recherche a échoué.' : null,
        });
      } catch (err) {
        const formatted = formatApiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // 8. Smart Search & Match (gemini-embedding-2 cosine similarity)
  app.post('/api/ai/smart-search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { query, items } = req.body as {
        query?: string;
        items?: Array<{ id: string; title: string; text: string }>;
      };

      if (!query || !query.trim() || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Requête ou éléments de recherche manquants.' });
        return;
      }

      const cappedItems = items.slice(0, 40);
      const ai = getAiClient();
      const contents = [
        query.trim().slice(0, 500),
        ...cappedItems.map((it) => `${it.title || ''}\n${it.text || ''}`.trim().slice(0, 1500) || it.id),
      ];

      const result = await runWithGeminiGuard(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents,
        })
      );

      const embeddings = result.embeddings || [];
      const queryVec = embeddings[0]?.values || [];
      if (queryVec.length === 0) {
        res.json({ ranked: cappedItems.map((it) => ({ id: it.id, score: 0 })) });
        return;
      }

      const ranked = cappedItems
        .map((it, idx) => {
          const itemVec = embeddings[idx + 1]?.values || [];
          const score = itemVec.length > 0 ? cosineSimilarity(queryVec, itemVec) : 0;
          return { id: it.id, score };
        })
        .sort((a, b) => b.score - a.score);

      res.json({ ranked });
    } catch (err) {
      const formatted = getFriendlyErrorMessage(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 9. PART 3 — Sponsor Campaign Safety Screening (alcohol, betting, tobacco, adult, politics, false promises)
  app.post(
    '/api/sponsors/moderate-campaign',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { title, shortText, videoUrl, ctaUrl } = req.body as {
          title?: string;
          shortText?: string;
          videoUrl?: string;
          ctaUrl?: string;
        };

        const vidCheck = validateSponsorVideoUrl(videoUrl || '');
        if (!vidCheck.valid) {
          res.status(400).json({ allowed: false, reason: vidCheck.reason });
          return;
        }

        const combined = `${title || ''}\n${shortText || ''}\n${ctaUrl || ''}`.trim();
        if (!combined) {
          res.status(400).json({ allowed: false, reason: 'Ajoute un titre et un texte court.' });
          return;
        }

        const instant = checkInstantSponsorForbidden(combined);
        if (!instant.allowed) {
          res.json({ allowed: false, reason: instant.reason });
          return;
        }

        const ai = getAiClient();
        const modPrompt = `Vérifie cette annonce destinée à des élèves de Côte d'Ivoire (y compris des mineurs).\nTitre : ${title || ''}\nTexte : ${shortText || ''}\nLien CTA : ${ctaUrl || ''}`;
        const modConfigBase = {
          systemInstruction: `Tu es le modérateur sécurité de YAKO (application scolaire en Côte d'Ivoire avec des mineurs).
Bloque STRICTEMENT tout contenu impliquant :
1) Alcool ou boissons alcoolisées
2) Paris sportifs, jeux d'argent, casino, loto, pronostics payants
3) Tabac, cigarettes, chicha, vapotage
4) Contenu adulte, sexuel ou suggestif
5) Politique, partis, élections, propagande
6) Fausses promesses (argent facile, gains garantis, guérison miracle, charlatanisme).
Réponds en JSON avec allowed (boolean) et reason (explication courte en français si bloqué, chaîne vide sinon).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              allowed: { type: Type.BOOLEAN },
              reason: { type: Type.STRING },
            },
            required: ['allowed', 'reason'],
          },
        };
        const result = await runWithGeminiGuard(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: modPrompt,
              config: {
                ...modConfigBase,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
          {
            fallbackFn: () =>
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: modPrompt,
                config: {
                  ...modConfigBase,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
          }
        );

        const parsed = parseGeminiJson<{
          allowed?: boolean;
          reason?: string;
        }>(result.text);
        res.json({
          allowed: parsed.allowed !== false,
          reason:
            parsed.allowed === false
              ? parsed.reason || 'Annonce bloquée par la modération sécurité YAKO.'
              : '',
        });
      } catch (err) {
        const friendly = getFriendlyErrorMessage(err);
        res.status(friendly.status).json({ error: friendly.message });
      }
    }
  );

  // 10. PART 3 — Sponsor Brand Quiz Generator (gemini-3.1-flash-lite)
  app.post(
    '/api/sponsors/generate-quiz',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { brandName, theme } = req.body as { brandName?: string; theme?: string };
        const cleanTheme = `${brandName || ''} ${theme || ''}`.trim();
        const instant = checkInstantSponsorForbidden(cleanTheme);
        if (!instant.allowed) {
          res.status(400).json({ error: instant.reason });
          return;
        }

        const ai = getAiClient();
        const sqPrompt = `Crée un quiz éducatif et positif de 4 questions (4 choix chacune) pour la marque/partenaire "${brandName || 'Partenaire'}" sur le thème : "${theme || 'Culture générale & réussite scolaire'}".`;
        const sqConfigBase = {
          systemInstruction:
            'Tu crées des quiz positifs, éducatifs et sans aucun contenu interdit (pas d\'alcool, paris, tabac, adulte, politique, fausses promesses) pour les élèves de Côte d\'Ivoire.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              quizTitle: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['quizTitle', 'questions'],
          },
        };
        const result = await runWithGeminiGuard(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: sqPrompt,
              config: {
                ...sqConfigBase,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
          {
            fallbackFn: () =>
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: sqPrompt,
                config: {
                  ...sqConfigBase,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
          }
        );

        const parsed = parseGeminiJson<{
          quizTitle?: string;
          questions?: Array<{
            question: string;
            options: string[];
            correctIndex: number;
            explanation: string;
          }>;
        }>(result.text);

        const questions = (Array.isArray(parsed.questions) ? parsed.questions : [])
          .slice(0, 5)
          .map((q) => ({
            question: String(q.question || ''),
            options: Array.isArray(q.options) ? q.options.slice(0, 4).map(String) : ['A', 'B', 'C', 'D'],
            correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
            explanation: String(q.explanation || ''),
          }));

        res.json({
          quizTitle: parsed.quizTitle || `Quiz ${brandName || 'Partenaire'}`,
          questions,
        });
      } catch (err) {
        const friendly = getFriendlyErrorMessage(err);
        res.status(friendly.status).json({ error: friendly.message });
      }
    }
  );

  // 11. PART 3 — Partner/Sponsor Reception Agent (NEVER validates, NEVER promises price or availability)
  app.post(
    '/api/sponsors/reception-agent',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { history, currentFields, message } = req.body as {
          history?: Array<{ role: 'user' | 'model'; text: string }>;
          currentFields?: {
            contactName?: string;
            company?: string;
            commune?: string;
            promotionGoal?: string;
            budget?: string;
            duration?: string;
            whatsapp?: string;
          };
          message?: string;
        };

        if (!message || !message.trim()) {
          res.status(400).json({ error: 'Écris un message avant d\'envoyer.' });
          return;
        }

        const ai = getAiClient();
        const recent = Array.isArray(history) ? history.slice(-8) : [];
        const contents = normalizeGeminiContents([
          ...recent,
          { role: 'user', text: message.trim().slice(0, 1200) },
        ]);

        const agentConfigBase = {
          systemInstruction: `Tu es l'Agent d'accueil officiel de YAKO pour les futurs partenaires et sponsors en Côte d'Ivoire.
Champs déjà collectés : ${JSON.stringify(currentFields || {})}.
Ta mission :
1. Accueillir poliment et chaleureusement en français.
2. Recueillir progressivement les 7 informations suivantes si elles manquent encore :
   - nom du contact (contactName)
   - entreprise ou organisation (company)
   - commune (commune, ex : Cocody, Yopougon, Plateau, Marcory...)
   - ce qu'ils veulent promouvoir (promotionGoal)
   - budget envisagé (budget)
   - durée souhaitée (duration)
   - numéro WhatsApp (whatsapp)
3. RÈGLES ABSOLUES DE SÉCURITÉ :
   - Tu ne VALIDES JAMAIS une demande ou un partenariat.
   - Tu ne PROMETS JAMAIS aucun prix, remise ou disponibilité de créneau/bannière. Dis toujours que seul l'administrateur confirme les tarifs, la disponibilité et la validation après étude.
   - Si les 7 informations sont collectées, confirme simplement que la fiche a été transmise à la Boîte Sponsors de l'administrateur.
Réponds en JSON avec reply, extracted (objet avec les 7 champs), isComplete (boolean quand les 7 champs non vides sont remplis), et summary (résumé court pour l'admin).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              extracted: {
                type: Type.OBJECT,
                properties: {
                  contactName: { type: Type.STRING },
                  company: { type: Type.STRING },
                  commune: { type: Type.STRING },
                  promotionGoal: { type: Type.STRING },
                  budget: { type: Type.STRING },
                  duration: { type: Type.STRING },
                  whatsapp: { type: Type.STRING },
                },
                required: [
                  'contactName',
                  'company',
                  'commune',
                  'promotionGoal',
                  'budget',
                  'duration',
                  'whatsapp',
                ],
              },
              isComplete: { type: Type.BOOLEAN },
              summary: { type: Type.STRING },
            },
            required: ['reply', 'extracted', 'isComplete', 'summary'],
          },
        };

        const response = await runWithGeminiGuard(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents,
              config: {
                ...agentConfigBase,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
          {
            fallbackFn: () =>
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents,
                config: {
                  ...agentConfigBase,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
          }
        );

        const parsed = parseGeminiJson<{
          reply?: string;
          extracted?: Record<string, string>;
          isComplete?: boolean;
          summary?: string;
        }>(response.text);

        res.json({
          reply:
            parsed.reply ||
            'Merci pour votre message ! Pouvez-vous me préciser votre nom, votre entreprise, votre commune, ce que vous souhaitez promouvoir, votre budget, la durée et votre WhatsApp ?',
          extracted: {
            contactName: parsed.extracted?.contactName || currentFields?.contactName || '',
            company: parsed.extracted?.company || currentFields?.company || '',
            commune: parsed.extracted?.commune || currentFields?.commune || '',
            promotionGoal: parsed.extracted?.promotionGoal || currentFields?.promotionGoal || '',
            budget: parsed.extracted?.budget || currentFields?.budget || '',
            duration: parsed.extracted?.duration || currentFields?.duration || '',
            whatsapp: parsed.extracted?.whatsapp || currentFields?.whatsapp || '',
          },
          isComplete: Boolean(parsed.isComplete),
          summary: parsed.summary || '',
        });
      } catch (err) {
        const friendly = getFriendlyErrorMessage(err);
        res.status(friendly.status).json({ error: friendly.message });
      }
    }
  );

  // 12. PART 3 — Secure Group Message Moderation (instant filter + Gemini check + 3-strike temp mute)
  app.post(
    '/api/groups/moderate-message',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const uid = req.authUser!.uid;
        const isAdmin = Boolean(req.authUser?.isAdmin);
        const token = req.authToken || '';
        const { text } = req.body as { text?: string };

        if (!text || !text.trim()) {
          res.status(400).json({ allowed: false, reason: 'Écris un message avant d\'envoyer.' });
          return;
        }

        if (isAdmin) {
          res.json({ allowed: true, mutedUntilIso: '' });
          return;
        }

        // Verify student level (Primaire NEVER allowed in groups)
        const ctx = await fetchAuthoritativeContext(firebaseProjectId, firestoreDatabaseId, uid, token);
        if (!ctx.user || ctx.user.role !== 'student' || (ctx.user.level !== 'Secondaire' && ctx.user.level !== 'Supérieur')) {
          res.status(403).json({
            allowed: false,
            reason: 'Les groupes sont réservés uniquement aux élèves invités du Secondaire ou du Supérieur.',
          });
          return;
        }

        // Check active temporary mute
        const muteStatus = checkGroupMuteStatus(uid);
        if (muteStatus.muted) {
          res.status(429).json({
            allowed: false,
            muted: true,
            mutedUntilIso: muteStatus.mutedUntilIso,
            reason: 'Ton compte est temporairement mis en silence dans les groupes suite à 3 messages bloqués. Réessaie plus tard.',
          });
          return;
        }

        // 1) Instant regex/word filter
        const instant = checkInstantGroupMessage(text);
        if (!instant.allowed) {
          const strike = recordGroupBlockedAttempt(uid);
          res.json({
            allowed: false,
            muted: strike.muted,
            mutedUntilIso: strike.mutedUntilIso,
            blockedCount: strike.blockedCount,
            reason: strike.muted
              ? `${instant.reason} Suite à 3 messages bloqués, tu es mis en silence pendant 15 minutes.`
              : instant.reason,
          });
          return;
        }

        // 2) Gemini safety verification for subtle harassment, coded contact info, or inappropriate content
        const ai = getAiClient();
        const grpPrompt = `Analyse ce message envoyé dans un groupe scolaire sécurisé d'élèves (contenant des mineurs) en Côte d'Ivoire :\n"${text.trim().slice(0, 1000)}"`;
        const grpConfigBase = {
          systemInstruction: `Tu protèges des élèves mineurs dans un groupe d'étude YAKO.
Bloque (safe: false) si le message contient :
- insultes, moqueries, menaces, violence ou harcèlement (même déguisé ou en nouchi/argot)
- contenu sexuel, drague déplacée ou drogue
- tentative déguisée de partager un numéro de téléphone, compte WhatsApp/TikTok/Snap, adresse personnelle, lieu de rencontre privée ou lien internet.
Autorise (safe: true) les échanges scolaires normaux, entraide, salutations polies.
Réponds en JSON avec safe (boolean) et reason (courte explication en français si bloqué).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              safe: { type: Type.BOOLEAN },
              reason: { type: Type.STRING },
            },
            required: ['safe', 'reason'],
          },
        };
        const checkResp = await runWithGeminiGuard(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: grpPrompt,
              config: {
                ...grpConfigBase,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
          {
            fallbackFn: () =>
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: grpPrompt,
                config: {
                  ...grpConfigBase,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
          }
        );

        const parsed = parseGeminiJson<{
          safe?: boolean;
          reason?: string;
        }>(checkResp.text);
        if (parsed.safe === false) {
          const strike = recordGroupBlockedAttempt(uid);
          const baseReason =
            parsed.reason ||
            'Message bloqué par la protection du groupe (contenu inapproprié ou coordonnées privées).';
          res.json({
            allowed: false,
            muted: strike.muted,
            mutedUntilIso: strike.mutedUntilIso,
            blockedCount: strike.blockedCount,
            reason: strike.muted
              ? `${baseReason} Suite à 3 messages bloqués, tu es mis en silence pendant 15 minutes.`
              : baseReason,
          });
          return;
        }

        res.json({ allowed: true, mutedUntilIso: '' });
      } catch (err) {
        const friendly = getFriendlyErrorMessage(err);
        res.status(friendly.status).json({ error: friendly.message });
      }
    }
  );

  // 13. PART 3 — Group Report Daily Cap (max 10 reports/student/day, unlimited for Admin)
  app.post(
    '/api/groups/check-report',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser!.uid;
      if (req.authUser?.isAdmin) {
        res.json({
          allowed: true,
          countToday: 0,
          abidjanDateKey: new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Africa/Abidjan',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date()),
        });
        return;
      }
      const result = checkAndIncrementDailyReport(uid);
      if (!result.allowed) {
        res.status(429).json({
          allowed: false,
          countToday: result.countToday,
          abidjanDateKey: result.abidjanDateKey,
          reason: 'Tu as atteint la limite de 10 signalements pour aujourd\'hui.',
        });
        return;
      }
      res.json(result);
    }
  );

  // Vite middleware (Dev) or Static Assets (Prod)
  if (process.env.NODE_ENV !== 'production') {
    // Serve a zero-WebSocket /@vite/client shim so Vite 8 never attempts an unavailable HMR WebSocket in preview
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export class ErrorOverlay extends HTMLElement {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // WebSocket Live API Bridge (/ws/live) for Live Transcription & Live Speech Translation
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/ws/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    let liveSession: Session | null = null;
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const token = url.searchParams.get('token') || '';
      const mode = url.searchParams.get('mode') || 'transcribe';
      const targetLang = url.searchParams.get('targetLang') || 'en';

      await verifyFirebaseIdToken(token);
      const ai = getAiClient();

      if (mode === 'translate') {
        liveSession = await ai.live.connect({
          model: 'gemini-3.5-live-translate-preview',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode: targetLang,
              echoTargetLanguage: false,
            },
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ inputTranscript: content.inputTranscription.text })
                );
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ outputTranscript: content.outputTranscription.text })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
            },
            onerror: (err: unknown) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    error: err instanceof Error ? err.message : 'Erreur Live Translation.',
                  })
                );
              }
            },
          },
        });
      } else {
        liveSession = await ai.live.connect({
          model: 'gemini-3.5-transcribe-live',
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {
              languageCodes: [],
            },
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.interimInputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ interimTranscript: content.interimInputTranscription.text })
                );
              }
              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ transcript: content.inputTranscription.text }));
              }
            },
            onerror: (err: unknown) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    error: err instanceof Error ? err.message : 'Erreur Live Transcription.',
                  })
                );
              }
            },
          },
        });
      }

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ ready: true, mode }));
      }

      clientWs.on('message', (rawData) => {
        try {
          const parsed = JSON.parse(rawData.toString()) as { audio?: string };
          if (parsed.audio && liveSession) {
            liveSession.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        } catch {
          // Ignore malformed frame
        }
      });

      clientWs.on('close', () => {
        try {
          liveSession?.close();
        } catch {
          // Ignore close error
        }
      });
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Connexion Live refusée.',
          })
        );
        clientWs.close();
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`YAKO server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
