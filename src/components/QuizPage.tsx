import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Trophy,
  BarChart2,
  Flame,
  AlertCircle,
  Lock,
  Sparkles,
  GraduationCap,
  HeartHandshake,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AccessSnapshot,
  AiPersona,
  LessonQuizRequest,
  QuizAttempt,
  QuizQuestionItem,
  SharedQuiz,
  UserProfile,
} from '../types';

interface QuizPageProps {
  profile: UserProfile;
  attempts: QuizAttempt[];
  access: AccessSnapshot | null;
  deviceId: string;
  isAdmin?: boolean;
  initialLesson: LessonQuizRequest | null;
  onNavigateToSubscriptions: () => void;
}

const SUBJECTS = [
  'Mathématiques',
  'Physique-Chimie',
  'SVT',
  'Français',
  'Anglais',
  'Histoire-Géographie',
  'Philosophie',
  'Économie & Gestion',
  'Informatique',
];

function buildSharedQuizKey(
  className: string,
  subject: string,
  topic: string,
  persona: AiPersona
): string {
  const raw = `${className}|${subject}|${topic.trim().toLowerCase() || 'general'}|${persona}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const slug = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `sq_${slug || 'quiz'}_${(hash >>> 0).toString(36)}`;
}

function getAbidjanDayKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Abidjan',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function toJsDate(ts: unknown): Date | null {
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate();
  }
  return null;
}

export const QuizPage: React.FC<QuizPageProps> = ({
  profile,
  attempts,
  access,
  deviceId,
  isAdmin = false,
  initialLesson,
  onNavigateToSubscriptions,
}) => {
  const [subTab, setSubTab] = useState<'play' | 'progress'>('play');
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [topic, setTopic] = useState('');
  const [persona, setPersona] = useState<AiPersona>('frere');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reusedFromShared, setReusedFromShared] = useState(false);

  const [quizTitle, setQuizTitle] = useState('');
  const [questions, setQuestions] = useState<QuizQuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [savingResult, setSavingResult] = useState(false);
  const [lastHandledNonce, setLastHandledNonce] = useState<number>(0);

  const launchQuiz = useCallback(
    async (opts: {
      subj: string;
      top: string;
      pers: AiPersona;
      forceNew: boolean;
      previousQuestions?: string[];
    }) => {
      if (!isAdmin && access && !access.hasAccess) {
        setError(
          access.reason ||
            'Tu as besoin d\'un abonnement actif ou d\'un essai gratuit pour faire un quiz.'
        );
        return;
      }

      setError(null);
      setLoading(true);
      setQuestions([]);
      setAnswers({});
      setSubmitted(false);
      setReusedFromShared(false);

      const effectiveClass = profile.className || '3e';
      const cleanTopic = opts.top.trim().slice(0, 130);
      const quizKey = buildSharedQuizKey(effectiveClass, opts.subj, cleanTopic, opts.pers);

      try {
        // Check reusable shared quiz in Firestore unless user clicked "Refaire" (forceNew)
        if (!opts.forceNew) {
          const sharedRef = doc(db, 'sharedQuizzes', quizKey);
          const sharedSnap = await getDoc(sharedRef);
          if (sharedSnap.exists()) {
            const shared = sharedSnap.data() as SharedQuiz;
            if (Array.isArray(shared.questions) && shared.questions.length > 0) {
              setQuizTitle(shared.title);
              setQuestions(shared.questions.slice(0, 5));
              setReusedFromShared(true);

              // Increment reuseCount cleanly & record server telemetry
              try {
                await updateDoc(sharedRef, {
                  reuseCount: (shared.reuseCount || 0) + 1,
                  updatedAt: serverTimestamp(),
                });
                const token = await auth.currentUser?.getIdToken();
                void fetch('/api/ai/track-quiz', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ kind: 'reused' }),
                });
              } catch {
                // Non-blocking telemetry update
              }
              setLoading(false);
              return;
            }
          }
        }

        // Generate fresh 5-question x 4-choice quiz via Gemini API
        const token = await auth.currentUser?.getIdToken();
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 45000);
        let resp: Response;
        try {
          resp = await fetch('/api/ai/quiz', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
              'x-device-id': deviceId,
            },
            signal: controller.signal,
            body: JSON.stringify({
              subject: opts.subj,
              topic: cleanTopic,
              level: profile.level || 'Secondaire',
              className: effectiveClass,
              persona: opts.pers,
              avoidQuestions: opts.previousQuestions || [],
            }),
          });
        } finally {
          window.clearTimeout(timeoutId);
        }
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Impossible de préparer le quiz pour le moment.');
        }

        const generatedQuestions: QuizQuestionItem[] = Array.isArray(data.questions)
          ? data.questions.slice(0, 5)
          : [];
        const generatedTitle = String(data.title || `Quiz de ${opts.subj}`).slice(0, 150);

        setQuizTitle(generatedTitle);
        setQuestions(generatedQuestions);

        // Save to sharedQuizzes so future classmates reuse it instantly (only if not yet stored or overwrite not allowed for non-admin)
        if (generatedQuestions.length > 0) {
          try {
            const sharedRef = doc(db, 'sharedQuizzes', quizKey);
            const existing = await getDoc(sharedRef);
            if (!existing.exists()) {
              await setDoc(sharedRef, {
                quizKey,
                className: effectiveClass.slice(0, 80),
                subject: opts.subj.slice(0, 100),
                topic: cleanTopic,
                persona: opts.pers,
                title: generatedTitle,
                questions: generatedQuestions,
                createdBy: profile.uid,
                reuseCount: 0,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } catch {
            // Ignore cache save race if classmate created simultaneously
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setError('La création du quiz a pris trop de temps. Réessaie dans un instant.');
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Un petit souci passager est survenu. Réessaie dans un instant.'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [access, deviceId, isAdmin, profile.className, profile.level, profile.uid]
  );

  // Auto-launch when triggered from Chat ("Quiz sur cette leçon")
  useEffect(() => {
    if (initialLesson && initialLesson.nonce !== lastHandledNonce) {
      setLastHandledNonce(initialLesson.nonce);
      setSubTab('play');
      setSubject(initialLesson.subject || SUBJECTS[0]);
      setTopic(initialLesson.topic || '');
      setPersona(initialLesson.persona || 'frere');
      void launchQuiz({
        subj: initialLesson.subject || SUBJECTS[0],
        top: initialLesson.topic || '',
        pers: initialLesson.persona || 'frere',
        forceNew: false,
      });
    }
  }, [initialLesson, lastHandledNonce, launchQuiz]);

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void launchQuiz({ subj: subject, top: topic, pers: persona, forceNew: false });
  };

  const handleRedoNewQuestions = () => {
    void launchQuiz({
      subj: subject,
      top: topic,
      pers: persona,
      forceNew: true,
      previousQuestions: questions.map((q) => q.question),
    });
  };

  const handleFinishQuiz = async () => {
    if (questions.length === 0) return;
    setSubmitted(true);
    setSavingResult(true);

    let correct = 0;
    questions.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) correct += 1;
    });
    const scorePct = Math.round((correct / questions.length) * 100);
    const quizId = `quiz_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    try {
      await setDoc(doc(db, 'quizzes', quizId), {
        id: quizId,
        userId: profile.uid,
        subject,
        level: profile.level || 'Secondaire',
        className: profile.className || 'Général',
        score: scorePct,
        totalQuestions: questions.length,
        summary: `${quizTitle} (${correct}/${questions.length})`.slice(0, 950),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `quizzes/${quizId}`);
    } finally {
      setSavingResult(false);
    }
  };

  // "Mes progrès" Real Analytics
  const progressStats = useMemo(() => {
    if (attempts.length === 0) {
      return null;
    }
    const bySubject = new Map<string, { sum: number; count: number }>();
    const activeDays = new Set<string>();

    for (const a of attempts) {
      const curr = bySubject.get(a.subject) || { sum: 0, count: 0 };
      curr.sum += Number(a.score) || 0;
      curr.count += 1;
      bySubject.set(a.subject, curr);

      const d = toJsDate(a.createdAt);
      if (d) activeDays.add(getAbidjanDayKey(d));
    }

    const subjectAverages = Array.from(bySubject.entries())
      .map(([subj, val]) => ({
        subject: subj,
        average: Math.round(val.sum / val.count),
        count: val.count,
      }))
      .sort((a, b) => a.average - b.average);

    const weakest = subjectAverages[0] || null;
    const globalAverage = Math.round(
      attempts.reduce((acc, a) => acc + (Number(a.score) || 0), 0) / attempts.length
    );

    // Consecutive days streak ending today or yesterday in Abidjan
    let streakDays = 0;
    const cursor = new Date();
    const todayKey = getAbidjanDayKey(cursor);
    if (!activeDays.has(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (activeDays.has(getAbidjanDayKey(cursor))) {
      streakDays += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    return {
      globalAverage,
      subjectAverages,
      weakest,
      streakDays,
    };
  }, [attempts]);

  const correctCount = questions.reduce(
    (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
    0
  );

  const isLocked = !isAdmin && Boolean(access && !access.hasAccess);

  return (
    <div className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Quiz &amp; Mes progrès</h1>
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
            5 questions à 4 choix adaptées à ta classe ({profile.level || 'Général'} ·{' '}
            {profile.className || 'Élève'}).
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06] border border-black/8 dark:border-white/10 self-start">
          <button
            type="button"
            onClick={() => setSubTab('play')}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === 'play'
                ? 'bg-white dark:bg-[#262624] text-[#1A1917] dark:text-[#F1EFEA] shadow-sm'
                : 'text-[#5E5B55] dark:text-[#A8A49E]'
            }`}
          >
            <Brain className="w-3.5 h-3.5 text-[#E86F2C]" />
            <span>Faire un quiz</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('progress')}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === 'progress'
                ? 'bg-white dark:bg-[#262624] text-[#1A1917] dark:text-[#F1EFEA] shadow-sm'
                : 'text-[#5E5B55] dark:text-[#A8A49E]'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5 text-[#E86F2C]" />
            <span>Mes progrès</span>
          </button>
        </div>
      </div>

      {/* TAB 1: PLAY QUIZ */}
      {subTab === 'play' && (
        <div className="space-y-6">
          {isLocked ? (
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 sm:p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#E86F2C]/15 text-[#E86F2C] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="font-display text-lg font-bold">Abonnement ou essai gratuit requis</h2>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] max-w-md mx-auto">
                {access?.reason ||
                  'Active un abonnement ou profite de l\'essai gratuit pour lancer des quiz.'}
              </p>
              <button
                type="button"
                onClick={onNavigateToSubscriptions}
                className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold cursor-pointer"
              >
                Voir les abonnements
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmitForm}
              className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="quiz-subject" className="block text-xs font-medium mb-1.5">
                    Matière
                  </label>
                  <select
                    id="quiz-subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="quiz-topic" className="block text-xs font-medium mb-1.5">
                    Leçon / Chapitre
                  </label>
                  <input
                    id="quiz-topic"
                    type="text"
                    placeholder="Ex : Théorème de Thalès"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5">Ton des explications</label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05]">
                    <button
                      type="button"
                      onClick={() => setPersona('frere')}
                      className={`min-h-[36px] rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                        persona === 'frere' ? 'bg-[#E86F2C] text-white' : ''
                      }`}
                    >
                      <HeartHandshake className="w-3.5 h-3.5" />
                      <span>Grand frère</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPersona('prof')}
                      className={`min-h-[36px] rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                        persona === 'prof' ? 'bg-[#E86F2C] text-white' : ''
                      }`}
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>Professeur</span>
                    </button>
                  </div>
                </div>
              </div>

              {error && <p className="text-sm text-[#E86F2C] font-medium">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60 cursor-pointer transition-colors"
              >
                <Brain className="w-4 h-4" />
                <span>{loading ? 'Préparation du quiz...' : 'Lancer le quiz (5 questions)'}</span>
              </button>
            </form>
          )}

          {/* Active Quiz Questions */}
          {questions.length > 0 && (
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 dark:border-white/10 pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold">{quizTitle}</h2>
                  {reusedFromShared && (
                    <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1 mt-0.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#E86F2C]" />
                      <span>Quiz partagé de la classe {profile.className} (chargement instantané)</span>
                    </p>
                  )}
                </div>
                {submitted && (
                  <div className="flex items-center gap-2 text-sm font-bold text-[#E86F2C] tabular-nums">
                    <Trophy className="w-4 h-4" />
                    <span>
                      Score : {correctCount}/{questions.length} (
                      {Math.round((correctCount / questions.length) * 100)}%)
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-6">
                {questions.map((q, qIdx) => {
                  const userChoice = answers[qIdx];
                  return (
                    <div key={qIdx} className="space-y-3">
                      <p className="font-medium text-sm sm:text-base">
                        <span className="font-mono text-[#E86F2C] mr-2">0{qIdx + 1}.</span>
                        {q.question}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {q.options.map((opt, oIdx) => {
                          const isSelected = userChoice === oIdx;
                          const isCorrect = q.correctIndex === oIdx;
                          let stateCls =
                            'border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5';
                          if (!submitted && isSelected) {
                            stateCls = 'border-[#E86F2C] bg-[#E86F2C]/12 font-semibold';
                          } else if (submitted && isCorrect) {
                            stateCls =
                              'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold';
                          } else if (submitted && isSelected && !isCorrect) {
                            stateCls = 'border-red-500 bg-red-500/12 text-red-700 dark:text-red-300';
                          }

                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={submitted}
                              onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                              className={`min-h-[44px] px-4 py-2.5 rounded-2xl border text-left text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:cursor-default ${stateCls}`}
                            >
                              <span>{opt}</span>
                              {submitted && isCorrect && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                              )}
                              {submitted && isSelected && !isCorrect && (
                                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {submitted && (
                        <p className="text-xs sm:text-sm text-[#5E5B55] dark:text-[#B4B0A9] bg-black/[0.03] dark:bg-white/[0.04] rounded-xl p-3">
                          <strong>Explication ({persona === 'prof' ? 'Professeur' : 'Grand frère'}) :</strong>{' '}
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                {!submitted ? (
                  <button
                    type="button"
                    onClick={handleFinishQuiz}
                    disabled={Object.keys(answers).length < questions.length || savingResult}
                    className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {savingResult ? 'Enregistrement...' : 'Valider mes réponses'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRedoNewQuestions}
                    disabled={loading}
                    className="min-h-[46px] px-5 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Refaire (nouvelles questions)</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: MES PROGRÈS */}
      {subTab === 'progress' && (
        <div className="space-y-6">
          {!progressStats ? (
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-10 text-center space-y-3">
              <BarChart2 className="w-10 h-10 text-[#E86F2C] mx-auto" />
              <h2 className="font-display text-lg font-bold">Aucun quiz pour l&apos;instant</h2>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                Lance ton premier quiz dans l&apos;onglet « Faire un quiz » pour suivre ta moyenne et ta série de jours !
              </p>
              <button
                type="button"
                onClick={() => setSubTab('play')}
                className="min-h-[44px] px-5 rounded-2xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer"
              >
                Faire mon premier quiz
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Moyenne générale</p>
                  <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#E86F2C]">
                    {progressStats.globalAverage}%
                  </p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-1 tabular-nums">
                    Sur {attempts.length} quiz terminé{attempts.length > 1 ? 's' : ''}
                  </p>
                </div>

                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-[#E86F2C]" />
                    <span>Jours consécutifs</span>
                  </p>
                  <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                    {progressStats.streakDays} jour{progressStats.streakDays > 1 ? 's' : ''}
                  </p>
                </div>

                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-[#E86F2C]" />
                    <span>Matière la plus faible</span>
                  </p>
                  <p className="font-display text-lg font-bold mt-1.5 truncate">
                    {progressStats.weakest ? progressStats.weakest.subject : '—'}
                  </p>
                  {progressStats.weakest && (
                    <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] tabular-nums">
                      Moyenne : {progressStats.weakest.average}%
                    </p>
                  )}
                </div>
              </div>

              {/* Moyenne par matière */}
              <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-lg font-bold">Moyenne par matière</h2>
                <div className="space-y-3">
                  {progressStats.subjectAverages.map((item) => (
                    <div key={item.subject} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">
                          {item.subject}{' '}
                          <span className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                            ({item.count} quiz)
                          </span>
                        </span>
                        <span className="font-mono font-bold text-[#E86F2C] tabular-nums">
                          {item.average}%
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                        <div
                          style={{ width: `${Math.max(4, item.average)}%` }}
                          className="h-full bg-[#E86F2C] rounded-full"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Liste des scores */}
              <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6">
                <h2 className="font-display text-lg font-semibold mb-3">Historique de mes scores</h2>
                <div className="divide-y divide-black/10 dark:divide-white/10">
                  {attempts.map((a) => (
                    <div key={a.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm">{a.summary}</p>
                        <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                          {a.subject} · {a.level} {a.className}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#E86F2C] tabular-nums">
                        {a.score}%
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
};
