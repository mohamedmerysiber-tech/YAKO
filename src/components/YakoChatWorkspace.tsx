import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Plus,
  Image as ImageIcon,
  Camera,
  FileUp,
  Mic,
  MicOff,
  Globe,
  FileText,
  Languages,
  Compass,
  MessageSquare,
  X,
  BookmarkPlus,
  Check,
  ExternalLink,
  Volume2,
  Square,
  FileAudio,
  Loader2,
  History,
  Trash2,
  Brain,
  GraduationCap,
  HeartHandshake,
  Clock,
  AlertTriangle,
  Sparkles,
  Lock,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AccessSnapshot,
  AiPersona,
  BRAND_IMAGES,
  Conversation,
  ConversationMessage,
  LessonQuizRequest,
  Offer,
  UserProfile,
} from '../types';
import { compressPhoto1024Under200KB } from '../utils/imageCompress';
import { float32ToPcm16Base64, pcm16Base64ToFloat32 } from '../utils/pcmAudio';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  persona?: AiPersona;
  attachmentNames?: string[];
  sources?: Array<{ title: string; uri: string }>;
}

interface AttachedFile {
  name: string;
  mimeType: string;
  data: string; // raw base64
}

type WorkspaceMode = 'chat' | 'docs' | 'translate' | 'research';

interface YakoChatWorkspaceProps {
  profile: UserProfile;
  offers: Offer[];
  access: AccessSnapshot | null;
  deviceId: string;
  isAdmin?: boolean;
  onAccessUpdate: (next: AccessSnapshot) => void;
  onNavigateToSubscriptions: () => void;
  onLaunchLessonQuiz: (req: LessonQuizRequest) => void;
}

const TARGET_LANGUAGES = [
  { code: 'en', label: 'Anglais' },
  { code: 'es', label: 'Espagnol' },
  { code: 'de', label: 'Allemand' },
  { code: 'fr', label: 'Français' },
  { code: 'ar', label: 'Arabe' },
  { code: 'zh', label: 'Chinois' },
];

const QUIZ_SUBJECT_GUESSES = [
  { key: 'math', subject: 'Mathématiques' },
  { key: 'thalès', subject: 'Mathématiques' },
  { key: 'pythagore', subject: 'Mathématiques' },
  { key: 'équation', subject: 'Mathématiques' },
  { key: 'physique', subject: 'Physique-Chimie' },
  { key: 'chimie', subject: 'Physique-Chimie' },
  { key: 'svt', subject: 'SVT' },
  { key: 'cellule', subject: 'SVT' },
  { key: 'dissertation', subject: 'Français' },
  { key: 'français', subject: 'Français' },
  { key: 'grammaire', subject: 'Français' },
  { key: 'anglais', subject: 'Anglais' },
  { key: 'histoire', subject: 'Histoire-Géographie' },
  { key: 'géographie', subject: 'Histoire-Géographie' },
  { key: 'philo', subject: 'Philosophie' },
  { key: 'économie', subject: 'Économie & Gestion' },
  { key: 'informatique', subject: 'Informatique' },
];

function inferSubjectFromText(text: string): string {
  const lower = text.toLowerCase();
  for (const item of QUIZ_SUBJECT_GUESSES) {
    if (lower.includes(item.key)) return item.subject;
  }
  return 'Mathématiques';
}

function formatRemainingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) return `${hours} h ${mins.toString().padStart(2, '0')} min`;
  if (mins > 0) return `${mins} min`;
  return `${secs} s`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Impossible de lire ce fichier.'));
    reader.readAsDataURL(file);
  });
}

function inferMimeType(file: File): string {
  if (file.type && file.type.trim()) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/pdf';
}

export const YakoChatWorkspace: React.FC<YakoChatWorkspaceProps> = ({
  profile,
  offers,
  access,
  deviceId,
  isAdmin = false,
  onAccessUpdate,
  onNavigateToSubscriptions,
  onLaunchLessonQuiz,
}) => {
  const [mode, setMode] = useState<WorkspaceMode>('chat');

  // Role & learning preference
  const [persona, setPersona] = useState<AiPersona>('frere');
  const [teasingEnabled, setTeasingEnabled] = useState(true);
  const [learningStyle, setLearningStyle] = useState<string>('');

  // Firestore Conversations History
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [savedMsgId, setSavedMsgId] = useState<string | null>(null);
  const [cooldownLeftSec, setCooldownLeftSec] = useState(0);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const pendingOptimisticIdsRef = useRef<Set<string>>(new Set());

  // Hidden file inputs for "+" menu
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docAttachInputRef = useRef<HTMLInputElement | null>(null);

  // Voice Dictation (max 60s)
  const [isDictating, setIsDictating] = useState(false);
  const [dictateSecondsLeft, setDictateSecondsLeft] = useState(60);
  const [interimText, setInterimText] = useState('');
  const [transcribingFile, setTranscribingFile] = useState(false);
  const dictateWsRef = useRef<WebSocket | null>(null);
  const dictateCtxRef = useRef<AudioContext | null>(null);
  const dictateStreamRef = useRef<MediaStream | null>(null);
  const dictateProcRef = useRef<ScriptProcessorNode | null>(null);

  // Dedicated Doc Analyzer state
  const [docFile, setDocFile] = useState<AttachedFile | null>(null);
  const [docPrompt, setDocPrompt] = useState('');
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docResult, setDocResult] = useState<{
    summary: string;
    keyPoints: string[];
    structuredData: Array<{ label: string; value: string }>;
    answer: string;
  } | null>(null);

  // Live Translation state
  const [targetLang, setTargetLang] = useState('en');
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translateLog, setTranslateLog] = useState<Array<{ side: 'in' | 'out'; text: string }>>([]);
  const transWsRef = useRef<WebSocket | null>(null);
  const transInCtxRef = useRef<AudioContext | null>(null);
  const transOutCtxRef = useRef<AudioContext | null>(null);
  const transStreamRef = useRef<MediaStream | null>(null);
  const transProcRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);

  // Deep Research state
  const [researchTopic, setResearchTopic] = useState('');
  const [researchId, setResearchId] = useState<string | null>(null);
  const [researchStatus, setResearchStatus] = useState<string>('');
  const [researchSteps, setResearchSteps] = useState<Array<{ type: string; detail: string }>>([]);
  const [researchOutput, setResearchOutput] = useState<string>('');
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);

  // Cheapest offers unlocking gated features
  const cheapestVoiceOffer = useMemo(
    () =>
      offers
        .filter((o) => o.isActive && o.voiceEnabled)
        .sort((a, b) => a.priceFcfa - b.priceFcfa)[0],
    [offers]
  );
  const cheapestWebOffer = useMemo(
    () =>
      offers
        .filter((o) => o.isActive && o.webSearchPerDay > 0)
        .sort((a, b) => a.priceFcfa - b.priceFcfa)[0],
    [offers]
  );
  const cheapestPhotoOffer = useMemo(
    () =>
      offers
        .filter((o) => o.isActive && o.photoLimit > 0)
        .sort((a, b) => a.priceFcfa - b.priceFcfa)[0],
    [offers]
  );

  // Subscribe to student's conversations list in Firestore
  useEffect(() => {
    const q = query(
      collection(db, 'conversations'),
      where('userId', '==', profile.uid),
      orderBy('updatedAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => setConversations(snap.docs.map((d) => d.data() as Conversation)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
    return () => unsub();
  }, [profile.uid]);

  // Subscribe to messages of active conversation
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      where('userId', '==', profile.uid),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const syncedList: ChatMessage[] = snap.docs.map((d) => {
          const data = d.data() as ConversationMessage;
          pendingOptimisticIdsRef.current.delete(data.id);
          return {
            id: data.id,
            role: data.role,
            text: data.text,
            persona: data.persona,
            attachmentNames: data.attachmentNames || [],
            sources: data.sources || [],
          };
        });
        setMessages((prev) => {
          const syncedIds = new Set(syncedList.map((m) => m.id));
          const pendingLocal = prev.filter(
            (m) => !syncedIds.has(m.id) && pendingOptimisticIdsRef.current.has(m.id)
          );
          return [...syncedList, ...pendingLocal];
        });
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `conversations/${activeConvId}/messages`)
    );
    return () => unsub();
  }, [activeConvId, profile.uid]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sendingChat]);

  // Cleanup voice / TTS / live sessions on unmount
  useEffect(() => {
    return () => {
      stopDictation();
      stopLiveTranslate();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // 60-second voice dictation timer
  useEffect(() => {
    if (!isDictating) {
      setDictateSecondsLeft(60);
      return;
    }
    const timer = setInterval(() => {
      setDictateSecondsLeft((prev) => {
        if (prev <= 1) {
          stopDictation();
          setChatNotice('Question vocale limitée à 60 secondes. Tu peux envoyer ou compléter par écrit.');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isDictating]);

  // 3-second cooldown ticker
  useEffect(() => {
    if (cooldownLeftSec <= 0) return;
    const t = setTimeout(() => setCooldownLeftSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownLeftSec]);

  // Disable web search toggle automatically if economyMode or quota unavailable (non-admin only)
  useEffect(() => {
    if (!isAdmin && access && (access.economyMode || access.webSearchLimitPerDay <= 0)) {
      setUseWebSearch(false);
    }
  }, [access, isAdmin]);

  // Poll Deep Research interaction when active
  useEffect(() => {
    if (!researchId || researchStatus === 'completed' || researchStatus === 'failed') return;
    let consecutivePollErrors = 0;
    const timer = setInterval(async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const resp = await fetch(`/api/ai/deep-research/${researchId}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'x-device-id': deviceId,
          },
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Erreur de suivi.');
        consecutivePollErrors = 0;
        setResearchStatus(data.status || '');
        if (Array.isArray(data.progressSteps)) setResearchSteps(data.progressSteps);
        if (data.fullOutput) setResearchOutput(data.fullOutput);
        if (data.error) setResearchError(data.error);
        if (data.status === 'completed' || data.status === 'failed') setResearchLoading(false);
      } catch (err) {
        consecutivePollErrors += 1;
        if (consecutivePollErrors >= 3) {
          setResearchError(err instanceof Error ? err.message : 'Erreur de suivi.');
          setResearchLoading(false);
        }
      }
    }, 4500);
    return () => clearInterval(timer);
  }, [deviceId, researchId, researchStatus]);

  const stopDictation = () => {
    dictateProcRef.current?.disconnect();
    dictateProcRef.current = null;
    dictateStreamRef.current?.getTracks().forEach((t) => t.stop());
    dictateStreamRef.current = null;
    void dictateCtxRef.current?.close();
    dictateCtxRef.current = null;
    dictateWsRef.current?.close();
    dictateWsRef.current = null;
    setIsDictating(false);
    setInterimText('');
  };

  const toggleDictation = async () => {
    if (isDictating) {
      stopDictation();
      return;
    }
    if (!isAdmin && access && !access.voiceEnabled) {
      setChatNotice(
        `Disponible avec l'offre ${cheapestVoiceOffer?.title || 'Pass Semaine 300 F'}.`
      );
      return;
    }
    setChatNotice(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Connecte-toi d\'abord.');
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(
        `${proto}://${window.location.host}/ws/live?mode=transcribe&token=${encodeURIComponent(token)}`
      );
      dictateWsRef.current = ws;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      dictateStreamRef.current = stream;
      const ctx = new AudioContext({ sampleRate: 16000 });
      dictateCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      dictateProcRef.current = processor;

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as {
          interimTranscript?: string;
          transcript?: string;
          error?: string;
        };
        if (msg.error) {
          setChatNotice('Micro momentanément indisponible. Tu peux écrire ta question.');
          stopDictation();
          return;
        }
        if (msg.interimTranscript) setInterimText(msg.interimTranscript);
        if (msg.transcript) {
          setInterimText('');
          setInput((prev) => (prev ? `${prev} ${msg.transcript}` : msg.transcript || ''));
        }
      };

      ws.onopen = () => {
        setDictateSecondsLeft(60);
        setIsDictating(true);
        source.connect(processor);
        processor.connect(ctx.destination);
        processor.onaudioprocess = (e) => {
          if (ws.readyState === WebSocket.OPEN) {
            const b64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
            ws.send(JSON.stringify({ audio: b64 }));
          }
        };
      };

      ws.onerror = () => {
        setChatNotice('Connexion vocale impossible pour le moment. Écris ta question.');
        stopDictation();
      };
    } catch {
      setChatNotice('Autorise le micro sur ton appareil pour poser une question vocale.');
      stopDictation();
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isAdmin && access && !access.voiceEnabled) {
      setChatNotice(
        `Disponible avec l'offre ${cheapestVoiceOffer?.title || 'Pass Semaine 300 F'}.`
      );
      return;
    }
    setChatNotice(null);
    setTranscribingFile(true);
    try {
      const b64 = await fileToBase64(file);
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-device-id': deviceId,
        },
        body: JSON.stringify({
          audioBase64: b64,
          mimeType: file.type || 'audio/mp3',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Échec audio.');
      if (data.transcript) {
        setInput((prev) => (prev ? `${prev}\n${data.transcript}` : data.transcript));
      }
    } catch {
      setChatNotice('Impossible de lire cet audio. Essaie un enregistrement plus court.');
    } finally {
      setTranscribingFile(false);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setPlusMenuOpen(false);
    if (files.length === 0) return;

    if (!isAdmin && access && access.photoLimitPerDay <= 0) {
      setChatNotice(
        `Disponible avec l'offre ${cheapestPhotoOffer?.title || 'Pass Découverte 100 F'}.`
      );
      return;
    }
    if (!isAdmin && access && access.photosUsedToday >= access.photoLimitPerDay) {
      setChatNotice(
        `Tu as utilisé tes ${access.photoLimitPerDay} photos du jour. Passe à une offre supérieure ou continue en texte.`
      );
      return;
    }

    setChatNotice(null);
    try {
      const next: AttachedFile[] = [];
      for (const f of files.slice(0, 2)) {
        const compressed = await compressPhoto1024Under200KB(f);
        next.push({
          name: f.name || `photo_${Date.now()}.jpg`,
          mimeType: compressed.mimeType,
          data: compressed.base64,
        });
      }
      setAttachments((prev) => [...prev, ...next].slice(0, 4));
    } catch (err) {
      setChatNotice(err instanceof Error ? err.message : 'Photo trop lourde.');
    }
  };

  const handleAttachDocInChat = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setPlusMenuOpen(false);
    if (files.length === 0) return;
    setChatNotice(null);
    try {
      const next: AttachedFile[] = [];
      for (const f of files.slice(0, 2)) {
        if (f.type.startsWith('image/')) {
          const compressed = await compressPhoto1024Under200KB(f);
          next.push({ name: f.name, mimeType: compressed.mimeType, data: compressed.base64 });
        } else {
          const data = await fileToBase64(f);
          next.push({
            name: f.name,
            mimeType: inferMimeType(f),
            data,
          });
        }
      }
      setAttachments((prev) => [...prev, ...next].slice(0, 4));
    } catch {
      setChatNotice('Impossible de joindre ce document.');
    }
  };

  const handleSpeakResponse = (msgId: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setChatNotice('La lecture audio n\'est pas supportée sur ce navigateur.');
      return;
    }
    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/[*#_`]/g, ' '));
    const voices = window.speechSynthesis.getVoices();
    const frVoice = voices.find((v) => v.lang.toLowerCase().startsWith('fr'));
    if (frVoice) utter.voice = frVoice;
    utter.lang = 'fr-FR';
    utter.rate = 0.98;
    utter.onend = () => setSpeakingMsgId(null);
    utter.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utter);
  };

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setAttachments([]);
    setChatNotice(null);
    setHistoryOpen(false);
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      const msgsSnap = await getDocs(
        query(collection(db, 'conversations', convId, 'messages'), where('userId', '==', profile.uid))
      );
      const batch = writeBatch(db);
      msgsSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'conversations', convId));
      await batch.commit();
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `conversations/${convId}`);
    }
  };

  const handleSendChat = async (customText?: string) => {
    if (!isAdmin && access && !access.hasAccess) {
      setChatNotice(access.reason || 'Active un pass ou profite de l\'essai gratuit pour poser ta question.');
      return;
    }
    if (!isAdmin && cooldownLeftSec > 0) {
      setChatNotice(`Attends encore ${cooldownLeftSec} s avant d'envoyer un nouveau message.`);
      return;
    }

    const promptText = (customText ?? input).trim();
    if (!promptText && attachments.length === 0) return;

    const finalUserText = promptText || 'Explique-moi cet exercice étape par étape s\'il te plaît.';
    const currentAtts = [...attachments];
    const attachmentNames = currentAtts.map((a) => a.name);

    setChatNotice(null);
    if (customText === undefined) {
      setInput('');
    }
    setAttachments([]);
    setSendingChat(true);
    if (!isAdmin) {
      setCooldownLeftSec(3);
    }

    const userMsgId = `msg_${Date.now()}_u`;
    const userChatMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      text: finalUserText,
      persona,
      attachmentNames,
    };
    const historyForApi = [...messages, userChatMsg].slice(-10);
    pendingOptimisticIdsRef.current.add(userMsgId);
    setMessages((prev) => [...prev, userChatMsg]);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65000);

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Ta session a expiré. Reconnecte-toi puis réessaie.');
      }
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-device-id': deviceId,
        },
        signal: controller.signal,
        body: JSON.stringify({
          messages: historyForApi.map((m) => ({ role: m.role, text: m.text })),
          attachments: currentAtts.map((a) => ({
            mimeType: a.mimeType,
            data: a.data,
            name: a.name,
          })),
          useWebSearch,
          persona,
          teasingEnabled: persona === 'frere' ? teasingEnabled : false,
          learningStyle,
          studentContext: {
            role: profile.role,
            level: profile.level,
            className: profile.className,
            name: profile.displayName,
          },
        }),
      });
      const data = await resp.json();
      if (data.access) {
        onAccessUpdate(data.access as AccessSnapshot);
      }
      if (!resp.ok) {
        if (resp.status !== 429) {
          setCooldownLeftSec(0);
        }
        throw new Error(data.error || 'Un petit souci passager est survenu. Réessaie dans un instant.');
      }

      const modelMsgId = `msg_${Date.now()}_m`;
      const modelSources = Array.isArray(data.sources) ? data.sources.slice(0, 8) : [];
      const modelText = String(data.text || '').slice(0, 7800);

      // Show reply immediately in UI while persisting both user & model messages to Firestore
      const modelChatMsg: ChatMessage = {
        id: modelMsgId,
        role: 'model',
        text: modelText,
        persona,
        attachmentNames: [],
        sources: modelSources,
      };
      pendingOptimisticIdsRef.current.add(modelMsgId);
      setMessages((prev) => (prev.some((m) => m.id === modelMsgId) ? prev : [...prev, modelChatMsg]));
      setSendingChat(false);

      let convId = activeConvId;
      if (!convId) {
        convId = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        setActiveConvId(convId);
        await setDoc(doc(db, 'conversations', convId), {
          id: convId,
          userId: profile.uid,
          title: finalUserText.slice(0, 80),
          persona,
          lastMessagePreview: modelText.slice(0, 140),
          messageCount: historyForApi.length + 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await setDoc(doc(db, 'conversations', convId, 'messages', userMsgId), {
        id: userMsgId,
        conversationId: convId,
        userId: profile.uid,
        role: 'user',
        text: finalUserText.slice(0, 7800),
        persona,
        attachmentNames: attachmentNames.slice(0, 6),
        sources: [],
        createdAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'conversations', convId, 'messages', modelMsgId), {
        id: modelMsgId,
        conversationId: convId,
        userId: profile.uid,
        role: 'model',
        text: modelText,
        persona,
        attachmentNames: [],
        sources: modelSources,
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'conversations', convId), {
        persona,
        lastMessagePreview: modelText.slice(0, 140),
        messageCount: historyForApi.length + 1,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      // Remove failed optimistic turn so Firestore/UI history never keeps dangling user turns
      pendingOptimisticIdsRef.current.delete(userMsgId);
      setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
      if (customText === undefined && promptText) {
        setInput((curr) => (curr.trim() ? curr : promptText));
      }
      if (currentAtts.length > 0) {
        setAttachments((curr) => (curr.length > 0 ? curr : currentAtts));
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        setChatNotice('YAKO a mis trop de temps à répondre. Renvoie ta question, on gère ça vite !');
      } else {
        setChatNotice(
          err instanceof Error
            ? err.message
            : 'Impossible de joindre YAKO pour le moment. Réessaie dans quelques secondes.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      setSendingChat(false);
    }
  };

  const handleSaveNote = async (
    id: string,
    title: string,
    category: 'chat' | 'doc' | 'research' | 'translation',
    content: string
  ) => {
    const noteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'studyNotes', noteId), {
        id: noteId,
        userId: profile.uid,
        title: title.slice(0, 155) || 'Fiche de révision YAKO',
        category,
        content: content.slice(0, 11800),
        createdAt: serverTimestamp(),
      });
      setSavedMsgId(id);
      setTimeout(() => setSavedMsgId(null), 2200);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studyNotes/${noteId}`);
    }
  };

  const triggerQuizFromMessage = (text: string) => {
    const firstUser = messages.find((m) => m.role === 'user')?.text || text;
    const topicGuess = firstUser.slice(0, 90).replace(/\n/g, ' ');
    const subjectGuess = inferSubjectFromText(`${firstUser} ${text}`);
    onLaunchLessonQuiz({
      subject: subjectGuess,
      topic: topicGuess,
      persona,
      nonce: Date.now(),
    });
  };

  // Document Analyzer handler
  const handleAnalyzeDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setDocError(null);
    setDocLoading(true);
    setDocResult(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 50000);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-device-id': deviceId,
        },
        signal: controller.signal,
        body: JSON.stringify({
          fileBase64: docFile.data,
          mimeType: docFile.mimeType,
          fileName: docFile.name,
          prompt: docPrompt.trim(),
          studentContext: { level: profile.level, className: profile.className },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Erreur analyse document.');
      setDocResult(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setDocError('L\'analyse du document a pris trop de temps. Essaie avec un fichier plus léger.');
      } else {
        setDocError(err instanceof Error ? err.message : 'Erreur analyse.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setDocLoading(false);
    }
  };

  // Live Translation handlers
  const stopLiveTranslate = () => {
    transProcRef.current?.disconnect();
    transProcRef.current = null;
    transStreamRef.current?.getTracks().forEach((t) => t.stop());
    transStreamRef.current = null;
    void transInCtxRef.current?.close();
    transInCtxRef.current = null;
    void transOutCtxRef.current?.close();
    transOutCtxRef.current = null;
    transWsRef.current?.close();
    transWsRef.current = null;
    nextStartTimeRef.current = 0;
    setIsTranslating(false);
  };

  const playPcm24k = (base64: string) => {
    const outCtx = transOutCtxRef.current;
    if (!outCtx) return;
    const float32 = pcm16Base64ToFloat32(base64);
    if (float32.length === 0) return;
    const buffer = outCtx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);
    const source = outCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outCtx.destination);
    const startAt = Math.max(nextStartTimeRef.current, outCtx.currentTime);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
  };

  const toggleLiveTranslate = async () => {
    if (isTranslating) {
      stopLiveTranslate();
      return;
    }
    setTranslateError(null);
    setTranslateLog([]);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentification requise.');
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(
        `${proto}://${window.location.host}/ws/live?mode=translate&targetLang=${encodeURIComponent(
          targetLang
        )}&token=${encodeURIComponent(token)}`
      );
      transWsRef.current = ws;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      transStreamRef.current = stream;
      const inCtx = new AudioContext({ sampleRate: 16000 });
      const outCtx = new AudioContext({ sampleRate: 24000 });
      transInCtxRef.current = inCtx;
      transOutCtxRef.current = outCtx;
      nextStartTimeRef.current = 0;

      const source = inCtx.createMediaStreamSource(stream);
      const proc = inCtx.createScriptProcessor(4096, 1, 1);
      transProcRef.current = proc;

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as {
          audio?: string;
          inputTranscript?: string;
          outputTranscript?: string;
          interrupted?: boolean;
          error?: string;
        };
        if (msg.error) {
          setTranslateError('La session vocale s\'est interrompue.');
          stopLiveTranslate();
          return;
        }
        if (msg.interrupted) nextStartTimeRef.current = 0;
        if (msg.audio) playPcm24k(msg.audio);
        if (msg.inputTranscript) {
          setTranslateLog((prev) => [...prev, { side: 'in', text: msg.inputTranscript! }]);
        }
        if (msg.outputTranscript) {
          setTranslateLog((prev) => [...prev, { side: 'out', text: msg.outputTranscript! }]);
        }
      };

      ws.onopen = () => {
        setIsTranslating(true);
        source.connect(proc);
        proc.connect(inCtx.destination);
        proc.onaudioprocess = (e) => {
          if (ws.readyState === WebSocket.OPEN) {
            const b64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
            ws.send(JSON.stringify({ audio: b64 }));
          }
        };
      };

      ws.onerror = () => {
        setTranslateError('Connexion vocale impossible pour le moment.');
        stopLiveTranslate();
      };
    } catch {
      setTranslateError('Micro indisponible.');
      stopLiveTranslate();
    }
  };

  // Deep Research start handler
  const handleStartResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchTopic.trim()) return;
    setResearchError(null);
    setResearchOutput('');
    setResearchSteps([]);
    setResearchId(null);
    setResearchStatus('in_progress');
    setResearchLoading(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65000);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/ai/deep-research/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-device-id': deviceId,
        },
        signal: controller.signal,
        body: JSON.stringify({
          topic: researchTopic.trim(),
          level: profile.level,
          className: profile.className,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Impossible de démarrer la recherche.');
      if (data.mode === 'direct' || data.status === 'completed') {
        setResearchStatus('completed');
        if (Array.isArray(data.progressSteps)) setResearchSteps(data.progressSteps);
        setResearchOutput(String(data.fullOutput || ''));
        setResearchLoading(false);
      } else {
        setResearchId(data.interactionId);
        setResearchStatus(data.status || 'in_progress');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setResearchError('La recherche a mis trop de temps. Réessaie avec un sujet plus précis.');
      } else {
        setResearchError(err instanceof Error ? err.message : 'Erreur recherche.');
      }
      setResearchLoading(false);
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const isLocked = !isAdmin && Boolean(access && !access.hasAccess);

  return (
    <div className="flex-1 flex flex-col h-full max-w-5xl w-full mx-auto px-3 sm:px-6 relative">
      {/* Access / Free Trial / 3-Day Renewal Banners */}
      {access && (
        <div className="pt-2.5 space-y-2">
          {access.show3DayRenewalWarning && (
            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/12 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Ton abonnement expire dans {access.daysLeft} jour{access.daysLeft > 1 ? 's' : ''}. Pense à renouveler pour garder ton rythme !
                </span>
              </div>
              <button
                type="button"
                onClick={onNavigateToSubscriptions}
                className="min-h-[34px] px-3 rounded-xl bg-amber-600 text-white text-xs font-semibold cursor-pointer"
              >
                Renouveler
              </button>
            </div>
          )}

          {access.mode === 'trial' && (
            <div
              className={`rounded-2xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm ${
                access.show15MinWarning
                  ? 'border-[#E86F2C]/50 bg-[#E86F2C]/14 text-[#B44A10] dark:text-[#FFA976]'
                  : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium tabular-nums">
                <Sparkles className="w-4 h-4 text-[#E86F2C] shrink-0" />
                <span>
                  Essai gratuit : il te reste {formatRemainingDuration(access.trialSecondsRemaining)}
                  {access.show15MinWarning ? ' — Bientôt terminé !' : ' · Recherche web 3/jour'}
                </span>
              </div>
              <button
                type="button"
                onClick={onNavigateToSubscriptions}
                className="min-h-[32px] px-3 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold cursor-pointer"
              >
                Voir les abonnements
              </button>
            </div>
          )}

          {(isAdmin || access.mode === 'admin') && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#E86F2C] font-semibold">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Accès Administrateur Illimité</span>
              </span>
              <span className="text-[#5E5B55] dark:text-[#A8A49E] font-normal">
                Temps, Photos, Vocal &amp; Recherche Web illimités
              </span>
            </div>
          )}

          {!isAdmin && access.mode === 'subscription' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#5E5B55] dark:text-[#A8A49E] tabular-nums">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#E86F2C]" />
                <span>
                  Temps restant aujourd&apos;hui :{' '}
                  <strong className="text-[#1A1917] dark:text-[#F1EFEA]">
                    {formatRemainingDuration(access.remainingSecondsToday)}
                  </strong>
                </span>
              </span>
              <span>
                Photos : {access.photosUsedToday}/{access.photoLimitPerDay}
                {access.webSearchLimitPerDay > 0 && !access.economyMode
                  ? ` · Web : ${access.webSearchUsedToday}/${access.webSearchLimitPerDay}`
                  : ''}
                {access.economyMode ? ' · Mode économie actif' : ''}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Workspace Mode Bar + History & New Conversation Controls */}
      <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {mode === 'chat' && (
            <>
              <button
                type="button"
                onClick={() => setHistoryOpen((o) => !o)}
                className="min-h-[38px] px-3 rounded-xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/50 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-[#E86F2C]" />
                <span>Historique ({conversations.length})</span>
              </button>
              <button
                type="button"
                onClick={handleNewConversation}
                className="min-h-[38px] px-3 rounded-xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/50 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#E86F2C]" />
                <span className="hidden sm:inline">Nouvelle conversation</span>
              </button>
            </>
          )}
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06] border border-black/8 dark:border-white/10">
          {[
            { id: 'chat', label: 'Grand Frère IA', icon: MessageSquare },
            { id: 'docs', label: 'Docs & Fichiers', icon: FileText },
            { id: 'translate', label: 'Traduction Live', icon: Languages },
            { id: 'research', label: 'Recherche Pro', icon: Compass },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id as WorkspaceMode)}
                className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#262624] text-[#1A1917] dark:text-[#F1EFEA] shadow-sm'
                    : 'text-[#5E5B55] dark:text-[#A8A49E] hover:text-[#1A1917] dark:hover:text-[#F1EFEA]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#E86F2C]' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Persona Switcher: Grand frère / Professeur */}
        {mode === 'chat' && (
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06] border border-black/8 dark:border-white/10">
            <button
              type="button"
              onClick={() => setPersona('frere')}
              className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                persona === 'frere'
                  ? 'bg-[#E86F2C] text-white'
                  : 'text-[#5E5B55] dark:text-[#A8A49E]'
              }`}
            >
              <HeartHandshake className="w-3.5 h-3.5" />
              <span>Grand frère</span>
            </button>
            <button
              type="button"
              onClick={() => setPersona('prof')}
              className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                persona === 'prof'
                  ? 'bg-[#E86F2C] text-white'
                  : 'text-[#5E5B55] dark:text-[#A8A49E]'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Professeur</span>
            </button>
          </div>
        )}
      </div>

      {/* Conversation History Drawer */}
      {historyOpen && mode === 'chat' && (
        <div className="fixed inset-0 z-50 flex">
          <div onClick={() => setHistoryOpen(false)} className="fixed inset-0 bg-black/50" />
          <aside className="relative z-10 w-80 max-w-[85vw] h-full bg-[#FAF8F4] dark:bg-[#1A1A19] border-r border-black/10 dark:border-white/10 p-4 flex flex-col gap-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Mes conversations</h2>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleNewConversation}
              className="min-h-[42px] px-4 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle conversation</span>
            </button>
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {conversations.length === 0 ? (
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] py-6 text-center">
                  Aucune conversation enregistrée pour le moment.
                </p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`rounded-2xl p-3 border flex items-start justify-between gap-2 transition-colors ${
                      activeConvId === conv.id
                        ? 'border-[#E86F2C] bg-[#E86F2C]/10'
                        : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#222220]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveConvId(conv.id);
                        setPersona(conv.persona || 'frere');
                        setHistoryOpen(false);
                      }}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <p className="text-xs font-semibold truncate">{conv.title}</p>
                      <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E] truncate mt-0.5">
                        {conv.persona === 'prof' ? 'Professeur' : 'Grand frère'} ·{' '}
                        {conv.lastMessagePreview}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversation(conv.id)}
                      aria-label="Supprimer cette conversation"
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {/* MODE 1: CHATBOT + LARGE CLAUDE-STYLE COMPOSER */}
      {mode === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          {isLocked ? (
            <div className="flex-1 flex items-center justify-center py-8">
              <div className="max-w-md w-full rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 sm:p-8 text-center space-y-4 shadow-md">
                <div className="w-14 h-14 rounded-2xl bg-[#E86F2C]/15 text-[#E86F2C] flex items-center justify-center mx-auto">
                  <Lock className="w-7 h-7" />
                </div>
                <h2 className="font-display text-xl font-bold">
                  {access?.trialFinished ? 'Essai gratuit terminé' : 'Accès YAKO requis'}
                </h2>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] leading-relaxed">
                  {access?.reason ||
                    'Active un pass ou démarre ton essai gratuit pour réviser avec YAKO.'}
                </p>
                <button
                  type="button"
                  onClick={onNavigateToSubscriptions}
                  className="w-full min-h-[48px] rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  Voir les abonnements
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto py-3 space-y-5">
                {messages.length === 0 && !sendingChat ? (
                  <div className="max-w-2xl mx-auto text-center py-5 sm:py-8 space-y-5">
                    <img
                      src={BRAND_IMAGES.grandFrere}
                      alt="Grand Frère YAKO"
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-3xl object-cover mx-auto border-2 border-[#E86F2C]/40 shadow-md"
                    />
                    <div className="space-y-2">
                      <h1 className="font-display text-2xl sm:text-3xl font-bold">
                        {persona === 'frere'
                          ? `Salut ${profile.displayName.split(' ')[0] || 'champion'}, ça dit quoi ?`
                          : `Bonjour ${profile.displayName.split(' ')[0] || 'élève'}, prêt pour réviser ?`}
                      </h1>
                      <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                        {profile.role === 'student'
                          ? persona === 'frere'
                            ? `Tu es en ${profile.level} · ${profile.className}. Ton grand frère t'explique tes leçons, te taquine en nouchi et t'en donne la signification ! Dis-moi comment tu comprends le mieux :`
                            : `Tu es bien en ${profile.level} · ${profile.className} ! Dis-moi comment tu comprends le mieux :`
                          : 'Espace Sponsor — Pose tes questions ou teste l\'accompagnement YAKO.'}
                      </p>
                    </div>

                    {/* Learning Style Confirmation Chips */}
                    {profile.role === 'student' && (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {[
                          'Avec des exemples simples de la vie courante',
                          'Étape par étape bien détaillé',
                          'Résumé court et exercices pratiques',
                        ].map((styleOpt) => (
                          <button
                            key={styleOpt}
                            type="button"
                            onClick={() => setLearningStyle(styleOpt)}
                            className={`min-h-[38px] px-3.5 rounded-2xl border text-xs font-medium cursor-pointer transition-colors ${
                              learningStyle === styleOpt
                                ? 'border-[#E86F2C] bg-[#E86F2C]/15 text-[#E86F2C]'
                                : 'border-black/10 dark:border-white/12 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/45'
                            }`}
                          >
                            {styleOpt}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                      {[
                        'Explique-moi le théorème de Thalès avec un exemple simple',
                        'Aide-moi à faire un plan de dissertation en Français',
                        'Résume ma leçon de SVT et donne-moi les mots clés',
                        'J\'ai un exercice de maths, guide-moi étape par étape',
                      ].map((prompt, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => void handleSendChat(prompt)}
                          className="p-4 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/60 text-sm text-[#2C2A27] dark:text-[#E7E4DE] transition-colors text-left cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="max-w-3xl mx-auto space-y-5 pb-4">
                    {messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[90%] sm:max-w-[82%] rounded-3xl px-5 py-4 text-sm sm:text-[15px] leading-relaxed ${
                            m.role === 'user'
                              ? 'bg-[#2A2926] dark:bg-[#2A2926] text-white'
                              : 'bg-white dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10'
                          }`}
                        >
                          {m.role === 'model' && (
                            <p className="text-[11px] font-semibold text-[#E86F2C] mb-1">
                              {m.persona === 'prof' ? 'Professeur YAKO' : 'Grand Frère YAKO'}
                            </p>
                          )}
                          {m.attachmentNames && m.attachmentNames.length > 0 && (
                            <p className="text-xs opacity-75 mb-2 font-mono">
                              Pièces jointes : {m.attachmentNames.join(', ')}
                            </p>
                          )}
                          <div className="whitespace-pre-wrap">{m.text}</div>

                          {m.sources && m.sources.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-black/10 dark:border-white/10 space-y-1">
                              <p className="text-xs font-semibold text-[#E86F2C]">Sources Web :</p>
                              <div className="flex flex-wrap gap-2">
                                {m.sources.map((s, idx) => (
                                  <a
                                    key={idx}
                                    href={s.uri}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs underline text-[#5E5B55] dark:text-[#B4B0A9] hover:text-[#E86F2C]"
                                  >
                                    <span className="truncate max-w-[200px]">{s.title}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {m.role === 'model' && (
                            <div className="mt-3 pt-2.5 border-t border-black/8 dark:border-white/8 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSpeakResponse(m.id, m.text)}
                                  className="min-h-[32px] px-2.5 rounded-xl bg-black/5 dark:bg-white/8 hover:text-[#E86F2C] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                                >
                                  {speakingMsgId === m.id ? (
                                    <>
                                      <Square className="w-3.5 h-3.5 text-[#E86F2C]" />
                                      <span>Arrêter</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3.5 h-3.5 text-[#E86F2C]" />
                                      <span>Écouter</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => triggerQuizFromMessage(m.text)}
                                  className="min-h-[32px] px-2.5 rounded-xl bg-[#E86F2C]/12 hover:bg-[#E86F2C]/20 text-[#E86F2C] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Brain className="w-3.5 h-3.5" />
                                  <span>Quiz sur cette leçon</span>
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  handleSaveNote(
                                    m.id,
                                    m.text.split('\n')[0] || 'Réponse YAKO',
                                    'chat',
                                    m.text
                                  )
                                }
                                className="text-xs text-[#5E5B55] dark:text-[#A8A49E] hover:text-[#E86F2C] flex items-center gap-1 cursor-pointer"
                              >
                                {savedMsgId === m.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                    <span>Sauvegardé</span>
                                  </>
                                ) : (
                                  <>
                                    <BookmarkPlus className="w-3.5 h-3.5" />
                                    <span>Sauvegarder en note</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}

                    {sendingChat && (
                      <div className="flex justify-start">
                        <div className="rounded-3xl px-5 py-3.5 bg-white dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10 text-sm text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-[#E86F2C]" />
                          <span>
                            {persona === 'prof'
                              ? 'Le Professeur prépare ton explication...'
                              : 'Ton grand frère réfléchit...'}
                          </span>
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                )}
              </div>

              {/* Large Claude-inspired bottom composer */}
              <div className="pb-4 pt-2 relative">
                <div className="max-w-3xl mx-auto rounded-3xl border border-black/12 dark:border-white/15 bg-white dark:bg-[#1E1E1C] p-3 sm:p-4 shadow-md">
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2.5">
                      {attachments.map((att, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-1.5 text-xs bg-black/5 dark:bg-white/10 rounded-xl px-2.5 py-1"
                        >
                          <span className="truncate max-w-[160px]">{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="cursor-pointer hover:text-red-500"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {isDictating && (
                    <div className="flex items-center justify-between gap-2 text-xs text-[#E86F2C] font-medium mb-1.5 px-1 tabular-nums">
                      <span>
                        Écoute vocale active{interimText ? ` : ${interimText}` : '...'}
                      </span>
                      <span className="font-mono font-bold">00:{dictateSecondsLeft.toString().padStart(2, '0')} / 60s</span>
                    </div>
                  )}

                  {chatNotice && (
                    <p className="text-xs text-[#E86F2C] dark:text-[#F48A4E] mb-2 px-1 font-medium">
                      {chatNotice}
                    </p>
                  )}

                  <textarea
                    rows={2}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendChat();
                      }
                    }}
                    placeholder="Pose ta question ou envoie la photo de ton exercice..."
                    className="w-full resize-none bg-transparent text-sm sm:text-base focus:outline-none px-1 py-1 placeholder:text-[#8A857E]"
                  />

                  <div className="mt-2 pt-2 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 relative">
                      {/* "+" Menu Button with Galerie, Appareil photo & Document */}
                      <button
                        type="button"
                        onClick={() => setPlusMenuOpen((o) => !o)}
                        aria-label="Ajouter une photo ou un document"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-black/5 dark:bg-white/8 hover:bg-[#E86F2C]/15 hover:text-[#E86F2C] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span className="hidden sm:inline">Photo</span>
                      </button>

                      {plusMenuOpen && (
                        <div className="absolute bottom-12 left-0 z-30 w-52 rounded-2xl border border-black/12 dark:border-white/15 bg-white dark:bg-[#242422] shadow-xl p-1.5 space-y-1">
                          <button
                            type="button"
                            onClick={() => galleryInputRef.current?.click()}
                            className="w-full min-h-[40px] px-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/8 text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <ImageIcon className="w-4 h-4 text-[#E86F2C]" />
                            <span>Galerie (max 1024px)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => cameraInputRef.current?.click()}
                            className="w-full min-h-[40px] px-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/8 text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <Camera className="w-4 h-4 text-[#E86F2C]" />
                            <span>Appareil photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => docAttachInputRef.current?.click()}
                            className="w-full min-h-[40px] px-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/8 text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <FileUp className="w-4 h-4 text-[#E86F2C]" />
                            <span>Document (PDF/Word)</span>
                          </button>
                        </div>
                      )}

                      <input
                        ref={galleryInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoSelect}
                        className="sr-only"
                      />
                      <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handlePhotoSelect}
                        className="sr-only"
                      />
                      <input
                        ref={docAttachInputRef}
                        type="file"
                        accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,image/*"
                        onChange={handleAttachDocInChat}
                        className="sr-only"
                      />

                      <button
                        type="button"
                        onClick={toggleDictation}
                        className={`min-h-[40px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                          isDictating
                            ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                            : 'hover:bg-black/5 dark:hover:bg-white/8 text-[#5E5B55] dark:text-[#B4B0A9]'
                        }`}
                      >
                        {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                        <span className="hidden sm:inline">
                          {isDictating ? `Stop (${dictateSecondsLeft}s)` : 'Vocal (60s)'}
                        </span>
                      </button>

                      <label
                        title="Importer un audio"
                        className="min-h-[40px] px-2.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/8 text-xs font-medium flex items-center gap-1.5 cursor-pointer text-[#5E5B55] dark:text-[#B4B0A9]"
                      >
                        <FileAudio className="w-4 h-4" />
                        <span className="hidden md:inline">
                          {transcribingFile ? 'Audio...' : 'Fichier audio'}
                        </span>
                        <input
                          type="file"
                          accept="audio/*"
                          onChange={handleAudioFileUpload}
                          className="sr-only"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          if (!isAdmin && access?.economyMode) {
                            setChatNotice('Recherche web en pause (mode économie activé par l\'admin).');
                            return;
                          }
                          if (!isAdmin && access && access.webSearchLimitPerDay <= 0) {
                            setChatNotice(
                              `Disponible avec l'offre ${
                                cheapestWebOffer?.title || 'Pass Mois Plus 800 F'
                              }.`
                            );
                            return;
                          }
                          setUseWebSearch((v) => !v);
                        }}
                        className={`min-h-[40px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                          useWebSearch
                            ? 'bg-[#E86F2C]/15 text-[#E86F2C]'
                            : 'hover:bg-black/5 dark:hover:bg-white/8 text-[#5E5B55] dark:text-[#B4B0A9]'
                        }`}
                      >
                        <Globe className="w-4 h-4" />
                        <span>
                          {isAdmin
                            ? 'Web (Illimité)'
                            : `Web${
                                access && access.webSearchLimitPerDay > 0 && !access.economyMode
                                  ? ` (${Math.max(
                                      0,
                                      access.webSearchLimitPerDay - access.webSearchUsedToday
                                    )})`
                                  : ''
                              }`}
                        </span>
                      </button>

                      {persona === 'frere' && (
                        <button
                          type="button"
                          onClick={() => setTeasingEnabled((v) => !v)}
                          title="Taquineries avec mots ivoiriens de la rue et leur signification"
                          className={`min-h-[40px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                            teasingEnabled
                              ? 'bg-[#E86F2C]/15 text-[#E86F2C]'
                              : 'hover:bg-black/5 dark:hover:bg-white/8 text-[#5E5B55] dark:text-[#B4B0A9]'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Nouchi</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleSendChat()}
                      disabled={
                        sendingChat ||
                        cooldownLeftSec > 0 ||
                        (!input.trim() && attachments.length === 0)
                      }
                      aria-label="Envoyer le message"
                      className="min-h-[40px] min-w-[40px] px-4 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white flex items-center justify-center gap-1.5 text-xs font-semibold disabled:opacity-45 cursor-pointer transition-colors tabular-nums"
                    >
                      <Send className="w-4 h-4" />
                      <span className="hidden sm:inline">
                        {cooldownLeftSec > 0 ? `${cooldownLeftSec}s` : 'Envoyer'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* MODE 2: ANALYZE DOCS & FILES */}
      {mode === 'docs' && (
        <div className="flex-1 overflow-y-auto py-4">
          <div className="max-w-3xl mx-auto space-y-6">
            <form
              onSubmit={handleAnalyzeDoc}
              className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4"
            >
              <div>
                <h2 className="font-display text-xl font-bold">Analyseur de Cours &amp; Documents</h2>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
                  Importe un fichier PDF, Word (.docx), Excel (.xlsx) ou PowerPoint (.pptx) pour obtenir un résumé structuré.
                </p>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-black/20 dark:border-white/20 p-4 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-6 h-6 text-[#E86F2C] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {docFile ? docFile.name : 'Sélectionner un document (.pdf, .docx, .xlsx, .pptx)'}
                    </p>
                    <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                      Lecture directe par YAKO sans perdre la mise en forme
                    </p>
                  </div>
                </div>
                <input
                  type="file"
                  accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const data = await fileToBase64(f);
                    setDocFile({
                      name: f.name,
                      mimeType: inferMimeType(f),
                      data,
                    });
                  }}
                  className="sr-only"
                />
              </label>

              <div>
                <label htmlFor="doc-q" className="block text-xs font-medium mb-1.5">
                  Question spécifique (optionnel)
                </label>
                <input
                  id="doc-q"
                  type="text"
                  value={docPrompt}
                  onChange={(e) => setDocPrompt(e.target.value)}
                  placeholder="Ex : Extrais les formules clés du chapitre..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
              </div>

              {docError && <p className="text-sm text-red-600 dark:text-red-400">{docError}</p>}

              <button
                type="submit"
                disabled={!docFile || docLoading}
                className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {docLoading ? 'Analyse du document...' : 'Analyser le document'}
              </button>
            </form>

            {docResult && (
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-bold">Synthèse du document</h3>
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveNote(
                        'doc_res',
                        docFile?.name || 'Analyse de document',
                        'doc',
                        `${docResult.summary}\n\nPoints clés :\n- ${docResult.keyPoints.join('\n- ')}\n\n${docResult.answer}`
                      )
                    }
                    className="text-xs font-medium text-[#E86F2C] flex items-center gap-1 cursor-pointer"
                  >
                    {savedMsgId === 'doc_res' ? <Check className="w-4 h-4" /> : <BookmarkPlus className="w-4 h-4" />}
                    <span>{savedMsgId === 'doc_res' ? 'Sauvegardé' : 'Sauvegarder'}</span>
                  </button>
                </div>

                <p className="text-sm leading-relaxed">{docResult.summary}</p>

                <div>
                  <h4 className="text-xs font-semibold text-[#E86F2C] mb-2">Points clés à retenir</h4>
                  <ul className="space-y-1.5 text-sm list-disc pl-5">
                    {docResult.keyPoints.map((kp, idx) => (
                      <li key={idx}>{kp}</li>
                    ))}
                  </ul>
                </div>

                {docResult.structuredData?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[#E86F2C] mb-2">Notions &amp; données extraites</h4>
                    <div className="divide-y divide-black/8 dark:divide-white/10 border border-black/10 dark:border-white/10 rounded-2xl">
                      {docResult.structuredData.map((row, idx) => (
                        <div key={idx} className="px-4 py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1 text-sm">
                          <span className="font-medium">{row.label}</span>
                          <span className="text-[#5E5B55] dark:text-[#A8A49E]">{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-semibold text-[#E86F2C] mb-1.5">Explication détaillée</h4>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">{docResult.answer}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE 3: LIVE SPEECH-TO-SPEECH TRANSLATION */}
      {mode === 'translate' && (
        <div className="flex-1 overflow-y-auto py-4">
          <div className="max-w-2xl mx-auto rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display text-xl font-bold">Traducteur Vocal en Direct</h2>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
                Pratique ton oral d&apos;Anglais, Espagnol ou Allemand en temps réel.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1">
                <label htmlFor="target-lang" className="block text-xs font-medium mb-1.5">
                  Traduire vers
                </label>
                <select
                  id="target-lang"
                  disabled={isTranslating}
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                >
                  {TARGET_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={toggleLiveTranslate}
                className={`min-h-[46px] px-6 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  isTranslating
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-[#E86F2C] hover:bg-[#D45F20] text-white'
                }`}
              >
                {isTranslating ? <MicOff className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{isTranslating ? 'Arrêter la session' : 'Démarrer la traduction'}</span>
              </button>
            </div>

            {translateError && (
              <p className="text-sm text-red-600 dark:text-red-400">{translateError}</p>
            )}

            <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-4 min-h-[200px] max-h-80 overflow-y-auto space-y-2.5">
              {translateLog.length === 0 ? (
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] text-center py-10">
                  {isTranslating
                    ? 'Micro actif — parle maintenant...'
                    : 'Appuie sur « Démarrer la traduction » et parle naturellement.'}
                </p>
              ) : (
                translateLog.map((item, idx) => (
                  <div
                    key={idx}
                    className={`text-sm p-3 rounded-xl ${
                      item.side === 'in'
                        ? 'bg-black/5 dark:bg-white/5'
                        : 'bg-[#E86F2C]/12 border border-[#E86F2C]/25'
                    }`}
                  >
                    <span className="text-[11px] font-semibold text-[#E86F2C] block mb-0.5">
                      {item.side === 'in' ? 'Parole détectée' : 'Traduction vocale'}
                    </span>
                    {item.text}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODE 4: DEEP RESEARCH AGENT */}
      {mode === 'research' && (
        <div className="flex-1 overflow-y-auto py-4">
          <div className="max-w-3xl mx-auto space-y-6">
            <form
              onSubmit={handleStartResearch}
              className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4"
            >
              <div>
                <h2 className="font-display text-xl font-bold">Recherche Approfondie (Exposés &amp; Mémoires)</h2>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
                  L&apos;agent explore plusieurs sources web en arrière-plan et rédige un dossier complet avec citations.
                </p>
              </div>

              <textarea
                rows={3}
                value={researchTopic}
                onChange={(e) => setResearchTopic(e.target.value)}
                placeholder="Ex : Impact du cacao durable sur l'économie ivoirienne..."
                className="w-full p-3.5 rounded-2xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm focus:outline-none focus:ring-2 focus:ring-[#E86F2C]"
              />

              {researchError && (
                <p className="text-sm text-red-600 dark:text-red-400">{researchError}</p>
              )}

              <button
                type="submit"
                disabled={researchLoading || !researchTopic.trim()}
                className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                <span>{researchLoading ? 'Recherche en cours...' : 'Lancer la recherche approfondie'}</span>
              </button>
            </form>

            {(researchSteps.length > 0 || researchOutput) && (
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E86F2C]">
                    Statut : {researchStatus === 'completed' ? 'Terminé' : 'Exploration en cours...'}
                  </span>
                  {researchOutput && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSaveNote(
                          'res_out',
                          researchTopic.slice(0, 100),
                          'research',
                          researchOutput
                        )
                      }
                      className="text-xs font-medium text-[#E86F2C] flex items-center gap-1 cursor-pointer"
                    >
                      {savedMsgId === 'res_out' ? <Check className="w-4 h-4" /> : <BookmarkPlus className="w-4 h-4" />}
                      <span>{savedMsgId === 'res_out' ? 'Sauvegardé' : 'Sauvegarder'}</span>
                    </button>
                  )}
                </div>

                {researchSteps.length > 0 && (
                  <div className="space-y-1.5 border-b border-black/10 dark:border-white/10 pb-3">
                    {researchSteps.map((st, idx) => (
                      <p key={idx} className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                        <strong className="text-[#1A1917] dark:text-[#F1EFEA]">{st.type} :</strong>{' '}
                        {st.detail}
                      </p>
                    ))}
                  </div>
                )}

                {researchOutput && (
                  <div className="text-sm whitespace-pre-wrap leading-relaxed">{researchOutput}</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
