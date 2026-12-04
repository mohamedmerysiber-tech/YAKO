import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Megaphone,
  Search,
  Sparkles,
  BookMarked,
  Trash2,
  ExternalLink,
  Brain,
  PlayCircle,
  CheckCircle2,
  Phone,
  ShoppingBag,
  MessageSquare,
} from 'lucide-react';
import { deleteDoc, doc, increment, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminCatalogItem,
  Announcement,
  CampaignTargetType,
  SponsorCampaign,
  StudyNote,
  UserProfile,
} from '../types';
import { doesCampaignMatchProfile } from './SponsorBanner';

interface AnnouncementsPageProps {
  profile: UserProfile;
  announcements: Announcement[];
  sponsorCampaigns?: SponsorCampaign[];
  adminCatalog?: AdminCatalogItem[];
  myGroupIds?: string[];
  isAdmin?: boolean;
  studyNotes: StudyNote[];
  onContactAdmin?: () => void;
}

function doesCatalogTargetMatch(
  targetType: CampaignTargetType,
  targetValue: string,
  profile: UserProfile,
  myGroupIds: string[],
  isAdmin: boolean
): boolean {
  if (isAdmin) return true;
  if (targetType === 'all') return true;
  if (targetType === 'sponsors') return profile.role === 'sponsor';
  if (targetType === 'students') return profile.role === 'student';
  if (targetType === 'group') {
    return Boolean(targetValue && myGroupIds.includes(targetValue));
  }
  if (profile.role !== 'student') return false;
  if (!targetValue) return true;
  if (targetType === 'level') return targetValue === profile.level;
  if (targetType === 'class') {
    if (targetValue === 'BEPC_BAC') {
      return profile.className === '3e' || profile.className.startsWith('Terminale');
    }
    return targetValue === profile.className;
  }
  return true;
}

const CATALOG_CAT_LABELS: Record<AdminCatalogItem['category'], string> = {
  produit: 'Produit',
  publicite: 'Publicité',
  partenaire: 'Partenaire',
  video: 'Vidéo',
  promo: 'Promo',
};

export const AnnouncementsPage: React.FC<AnnouncementsPageProps> = ({
  profile,
  announcements,
  sponsorCampaigns = [],
  adminCatalog = [],
  myGroupIds = [],
  isAdmin = false,
  studyNotes,
  onContactAdmin,
}) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [rankedScores, setRankedScores] = useState<Record<string, number> | null>(null);

  // Brand Quiz local play state: campaignId -> questionIndex -> chosenIndex
  const [brandQuizAnswers, setBrandQuizAnswers] = useState<Record<string, Record<number, number>>>({});
  const viewedCampaignsRef = useRef<Set<string>>(new Set());

  const visibleAnnouncements = useMemo(() => {
    return announcements.filter((a) => {
      if (profile.role !== 'student') return true;
      if (a.targetType === 'all') return true;
      if (a.targetType === 'level') return a.targetValue === profile.level;
      if (a.targetType === 'class') return a.targetValue === profile.className;
      return false;
    });
  }, [announcements, profile.role, profile.level, profile.className]);

  const visibleCatalog = useMemo(() => {
    return adminCatalog.filter(
      (item) =>
        item.isActive &&
        doesCatalogTargetMatch(item.targetType, item.targetValue, profile, myGroupIds, isAdmin)
    );
  }, [adminCatalog, profile, myGroupIds, isAdmin]);

  const visibleCampaigns = useMemo(() => {
    return sponsorCampaigns.filter((c) =>
      doesCampaignMatchProfile(c, profile, myGroupIds, isAdmin)
    );
  }, [sponsorCampaigns, profile, myGroupIds, isAdmin]);

  // Increment real views once per session for visible sponsor campaigns
  useEffect(() => {
    if (isAdmin) return;
    for (const c of visibleCampaigns) {
      if (viewedCampaignsRef.current.has(c.id)) continue;
      viewedCampaignsRef.current.add(c.id);
      void updateDoc(doc(db, 'sponsorCampaigns', c.id), {
        viewsCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [visibleCampaigns, isAdmin]);

  const handleTrackCampaignClick = (campaignId: string) => {
    void updateDoc(doc(db, 'sponsorCampaigns', campaignId), {
      clicksCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  const combinedItems = useMemo(() => {
    const catItems = visibleCatalog.map((item) => ({
      id: `cat_${item.id}`,
      rawId: item.id,
      kind: `Catalogue (${CATALOG_CAT_LABELS[item.category] || item.category})`,
      meta: item.priceLabel || 'Offre YAKO',
      title: item.title,
      text: item.description || item.title,
    }));
    const annItems = visibleAnnouncements.map((a) => ({
      id: `ann_${a.id}`,
      rawId: a.id,
      kind: 'Annonce',
      meta:
        a.targetType === 'all'
          ? 'Pour tous'
          : a.targetType === 'level'
          ? `Niveau ${a.targetValue}`
          : `Classe ${a.targetValue}`,
      title: a.title,
      text: a.body,
    }));
    const noteItems = studyNotes.map((n) => ({
      id: `note_${n.id}`,
      rawId: n.id,
      kind: `Note (${n.category})`,
      meta: 'Mes notes sauvegardées',
      title: n.title,
      text: n.content,
    }));
    return [...catItems, ...annItems, ...noteItems];
  }, [visibleCatalog, visibleAnnouncements, studyNotes]);

  const handleSmartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setRankedScores(null);
      return;
    }
    if (combinedItems.length === 0) return;

    setSearching(true);
    setSearchError(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/ai/smart-search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          query: query.trim(),
          items: combinedItems.map((c) => ({
            id: c.id,
            title: c.title,
            text: c.text,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Erreur de recherche sémantique.');
      }
      const scores: Record<string, number> = {};
      for (const item of data.ranked || []) {
        scores[item.id] = item.score;
      }
      setRankedScores(scores);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setSearchError('La recherche a mis trop de temps. Réessaie dans un instant.');
      } else {
        setSearchError(err instanceof Error ? err.message : 'Erreur lors de la recherche.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setSearching(false);
    }
  };

  const sortedItems = useMemo(() => {
    if (!rankedScores) return combinedItems;
    return [...combinedItems].sort((a, b) => (rankedScores[b.id] || 0) - (rankedScores[a.id] || 0));
  }, [combinedItems, rankedScores]);

  const handleDeleteNote = async (noteId: string) => {
    try {
      await deleteDoc(doc(db, 'studyNotes', noteId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `studyNotes/${noteId}`);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">
          Annonces &amp; Partenaires
        </h1>
        <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
          Retrouve les annonces officielles YAKO, les messages partenaires vérifiés et tes fiches sauvegardées.
        </p>
      </div>

      {/* Smart Search & Match Bar (gemini-embedding-2) */}
      <form
        onSubmit={handleSmartSearch}
        className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#5E5B55] dark:text-[#A8A49E] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setRankedScores(null);
              }}
              placeholder="Recherche sémantique (ex : date examen BEPC, formule physique, paiement Wave)..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm focus:outline-none focus:ring-2 focus:ring-[#E86F2C]"
            />
          </div>
          <button
            type="submit"
            disabled={searching || combinedItems.length === 0}
            className="min-h-[44px] px-5 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>{searching ? 'Analyse...' : 'Trouver par sens'}</span>
          </button>
        </div>
        {searchError && <p className="text-xs text-red-600 dark:text-red-400">{searchError}</p>}
      </form>

      {rankedScores ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Résultats classés par pertinence</h2>
            <button
              onClick={() => {
                setQuery('');
                setRankedScores(null);
              }}
              className="text-xs font-medium text-[#E86F2C] hover:underline cursor-pointer"
            >
              Réinitialiser
            </button>
          </div>
          {sortedItems.map((item) => {
            const pct = Math.max(0, Math.round((rankedScores[item.id] || 0) * 100));
            return (
              <div
                key={item.id}
                className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                  <span>
                    {item.kind} · {item.meta}
                  </span>
                  <span className="font-mono font-semibold text-[#E86F2C] tabular-nums">
                    Pertinence {pct}%
                  </span>
                </div>
                <h3 className="font-semibold text-base">{item.title}</h3>
                <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] whitespace-pre-wrap leading-relaxed">
                  {item.text}
                </p>
              </div>
            );
          })}
        </section>
      ) : (
        <div className="space-y-8">
          {/* Admin Catalogue: Produits, Publicités, Vidéos & Liens Partenaires */}
          {visibleCatalog.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[#E86F2C]" />
                <span>Catalogue, Produits &amp; Bons plans YAKO</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleCatalog.map((item) => {
                  const waDigits = (item.whatsappNumber || '').replace(/\D/g, '');
                  const waText = encodeURIComponent(
                    `Bonjour ${item.responsibleName || ''}, je souhaite me renseigner sur "${item.title}" vu sur YAKO.`
                  );
                  return (
                    <article
                      key={item.id}
                      className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#E86F2C]">
                              {CATALOG_CAT_LABELS[item.category] || item.category}
                              {item.targetType === 'group' && item.targetGroupName
                                ? ` · Groupe ${item.targetGroupName}`
                                : item.targetType === 'students'
                                ? ' · Élèves'
                                : item.targetType === 'sponsors'
                                ? ' · Sponsors'
                                : item.targetValue
                                ? ` · ${item.targetValue === 'BEPC_BAC' ? 'BEPC / BAC' : item.targetValue}`
                                : ''}
                            </span>
                            <h3 className="font-display font-bold text-base sm:text-lg">
                              {item.title}
                            </h3>
                          </div>
                          {item.priceLabel && (
                            <span className="font-mono text-sm font-bold text-[#E86F2C] shrink-0">
                              {item.priceLabel}
                            </span>
                          )}
                        </div>

                        {item.imageBase64 && (
                          <img
                            src={item.imageBase64}
                            alt={item.title}
                            className="w-full max-h-52 rounded-2xl object-cover border border-black/10 dark:border-white/10"
                          />
                        )}

                        {item.videoBase64 && (
                          <video
                            src={item.videoBase64}
                            controls
                            playsInline
                            className="w-full max-h-56 rounded-2xl border border-black/10 dark:border-white/10 bg-black"
                          />
                        )}

                        {item.description && (
                          <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] whitespace-pre-wrap leading-relaxed">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-2 border-t border-black/8 dark:border-white/10">
                        {item.videoUrl && (
                          <a
                            href={item.videoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[36px] px-3 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <PlayCircle className="w-3.5 h-3.5 text-[#E86F2C]" />
                            <span>Voir la vidéo / lien</span>
                          </a>
                        )}
                        {item.externalUrl && (
                          <a
                            href={item.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[36px] px-3 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <span>Découvrir</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {waDigits && (
                          <a
                            href={`https://wa.me/${waDigits}?text=${waText}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>
                              WhatsApp privé · {item.responsibleName || 'Responsable'}
                            </span>
                          </a>
                        )}
                        {onContactAdmin && (
                          <button
                            type="button"
                            onClick={onContactAdmin}
                            className="min-h-[36px] px-3 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#E86F2C]" />
                            <span>Discuter sur YAKO</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Published Sponsor & Partner Campaigns */}
          {visibleCampaigns.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#E86F2C]" />
                <span>Partenaires &amp; Quiz de marque</span>
              </h2>
              <div className="space-y-4">
                {visibleCampaigns.map((c) => {
                  const ansMap = brandQuizAnswers[c.id] || {};
                  const campWaDigits = (c.whatsappNumber || '').replace(/\D/g, '');
                  const campWaText = encodeURIComponent(
                    `Bonjour ${c.responsibleName || c.sponsorName}, je souhaite plus d'infos sur "${c.title}" vu sur YAKO.`
                  );
                  return (
                    <article
                      key={c.id}
                      className={`rounded-3xl border p-5 space-y-3 ${
                        c.campaignType === 'mot'
                          ? 'border-[#E86F2C]/40 bg-[#E86F2C]/8 dark:bg-[#E86F2C]/12'
                          : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#E86F2C]">
                          {c.campaignType === 'mot'
                            ? 'Mot du grand frère'
                            : c.campaignType === 'quiz'
                            ? 'Quiz de la marque'
                            : 'Sponsor vérifié'}{' '}
                          · {c.sponsorName}
                        </span>
                        {c.targetType !== 'all' && (
                          <span className="text-[#5E5B55] dark:text-[#A8A49E]">
                            Cible :{' '}
                            {c.targetType === 'students'
                              ? 'Élèves'
                              : c.targetType === 'sponsors'
                              ? 'Sponsors'
                              : c.targetType === 'group'
                              ? 'Groupe ciblé'
                              : c.targetValue === 'BEPC_BAC'
                              ? 'BEPC / BAC'
                              : c.targetValue}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-4">
                        {c.imageBase64 && (
                          <img
                            src={c.imageBase64}
                            alt={c.title}
                            className="w-full sm:w-44 h-36 rounded-2xl object-cover border border-black/10 dark:border-white/10 shrink-0"
                          />
                        )}
                        <div className="flex-1 space-y-2.5">
                          <h3 className="font-display font-bold text-base sm:text-lg">{c.title}</h3>
                          {c.videoBase64 && (
                            <video
                              src={c.videoBase64}
                              controls
                              playsInline
                              className="w-full max-h-60 rounded-2xl border border-black/10 dark:border-white/10 bg-black"
                            />
                          )}
                          {c.shortText && (
                            <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] whitespace-pre-wrap leading-relaxed">
                              {c.shortText}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2 pt-1">
                            {c.videoUrl && (
                              <a
                                href={c.videoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleTrackCampaignClick(c.id)}
                                className="min-h-[36px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <PlayCircle className="w-3.5 h-3.5 text-[#E86F2C]" />
                                <span>Vidéo TikTok / WhatsApp / YouTube</span>
                              </a>
                            )}
                            {c.ctaUrl && (
                              <a
                                href={c.ctaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleTrackCampaignClick(c.id)}
                                className="min-h-[36px] px-3.5 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <span>En savoir plus</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {campWaDigits && (
                              <a
                                href={`https://wa.me/${campWaDigits}?text=${campWaText}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleTrackCampaignClick(c.id)}
                                className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Phone className="w-3.5 h-3.5" />
                                <span>
                                  WhatsApp privé · {c.responsibleName || c.sponsorName}
                                </span>
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Interactive Brand Quiz */}
                      {Array.isArray(c.quizQuestions) && c.quizQuestions.length > 0 && (
                        <div className="pt-3 border-t border-black/8 dark:border-white/10 space-y-3">
                          <p className="text-xs font-semibold flex items-center gap-1.5 text-[#E86F2C]">
                            <Brain className="w-4 h-4" />
                            <span>{c.quizTitle || 'Quiz interactif de la marque'}</span>
                          </p>
                          <div className="space-y-3">
                            {c.quizQuestions.map((q, qIdx) => {
                              const picked = ansMap[qIdx];
                              const hasPicked = typeof picked === 'number';
                              return (
                                <div
                                  key={qIdx}
                                  className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-3.5 space-y-2"
                                >
                                  <p className="text-sm font-medium">
                                    {qIdx + 1}. {q.question}
                                  </p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {q.options.map((opt, oIdx) => {
                                      const isSelected = picked === oIdx;
                                      const isRight = oIdx === q.correctIndex;
                                      let cls =
                                        'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]';
                                      if (hasPicked) {
                                        if (isRight) {
                                          cls =
                                            'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold';
                                        } else if (isSelected) {
                                          cls =
                                            'border-red-500 bg-red-500/12 text-red-700 dark:text-red-300';
                                        }
                                      }
                                      return (
                                        <button
                                          key={oIdx}
                                          type="button"
                                          disabled={hasPicked}
                                          onClick={() => {
                                            handleTrackCampaignClick(c.id);
                                            setBrandQuizAnswers((prev) => ({
                                              ...prev,
                                              [c.id]: { ...(prev[c.id] || {}), [qIdx]: oIdx },
                                            }));
                                          }}
                                          className={`text-left min-h-[38px] px-3 py-2 rounded-xl border text-xs transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                                        >
                                          {opt}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  {hasPicked && q.explanation && (
                                    <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex items-start gap-1.5 pt-1">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#E86F2C] shrink-0 mt-0.5" />
                                      <span>{q.explanation}</span>
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Official Announcements */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-[#E86F2C]" />
              <span>Annonces officielles</span>
            </h2>
            {visibleAnnouncements.length === 0 ? (
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                Aucune annonce pour le moment.
              </div>
            ) : (
              visibleAnnouncements.map((ann) => (
                <article
                  key={ann.id}
                  className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-2"
                >
                  <div className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                    {ann.targetType === 'all'
                      ? 'Annonce générale'
                      : ann.targetType === 'level'
                      ? `Niveau : ${ann.targetValue}`
                      : `Classe : ${ann.targetValue}`}
                  </div>
                  <h3 className="font-display font-bold text-base sm:text-lg">{ann.title}</h3>
                  <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] whitespace-pre-wrap leading-relaxed">
                    {ann.body}
                  </p>
                </article>
              ))
            )}
          </section>

          {profile.role === 'student' && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <BookMarked className="w-5 h-5 text-[#E86F2C]" />
                <span>Mes notes &amp; fiches sauvegardées</span>
              </h2>
              {studyNotes.length === 0 ? (
                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Sauvegarde une réponse de YAKO ou une analyse de document pour la retrouver ici.
                </div>
              ) : (
                studyNotes.map((note) => (
                  <article
                    key={note.id}
                    className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[#E86F2C] font-medium">
                        Fiche {note.category}
                      </span>
                      <button
                        onClick={() => handleDeleteNote(note.id)}
                        aria-label="Supprimer cette note"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[#5E5B55] hover:text-red-500 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <h3 className="font-semibold text-base">{note.title}</h3>
                    <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] whitespace-pre-wrap leading-relaxed line-clamp-6">
                      {note.content}
                    </p>
                  </article>
                ))
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
