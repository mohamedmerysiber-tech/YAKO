import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Brain,
  CheckCircle2,
  Clock,
  Eye,
  ImagePlus,
  Link2,
  Megaphone,
  MousePointerClick,
  Phone,
  Send,
  Sparkles,
  Target,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppConfig,
  CLASSES_BY_LEVEL,
  QuizQuestionItem,
  SPONSOR_BLOCK_LABELS,
  SponsorBlock,
  SponsorCampaign,
  SponsorOffer,
  SponsorSubscription,
  UserProfile,
} from '../types';
import { compressSponsorImage, processShortVideo } from '../utils/imageCompress';
import { PartnerContactModal } from './PartnerContactModal';

interface SponsorWorkspaceProps {
  profile: UserProfile;
  sponsorSubscription: SponsorSubscription | null;
  campaigns: SponsorCampaign[];
  sponsorOffers: SponsorOffer[];
  appConfig: AppConfig | null;
  isAdmin?: boolean;
  onNavigateToOffers: () => void;
}

export const SponsorWorkspace: React.FC<SponsorWorkspaceProps> = ({
  profile,
  sponsorSubscription,
  campaigns,
  sponsorOffers,
  appConfig,
  isAdmin = false,
  onNavigateToOffers,
}) => {
  const isSubActive =
    isAdmin ||
    (sponsorSubscription?.status === 'active' &&
      (!sponsorSubscription.endIso || new Date(sponsorSubscription.endIso).getTime() > Date.now()));

  const blocks: SponsorBlock[] = isAdmin
    ? ['ad', 'stats', 'targeting', 'quiz']
    : sponsorSubscription?.blocks || [];
  const hasAdBlock = blocks.includes('ad');
  const hasStatsBlock = blocks.includes('stats');
  const hasTargetingBlock = blocks.includes('targeting');
  const hasQuizBlock = blocks.includes('quiz');

  const myCampaigns = useMemo(
    () => campaigns.filter((c) => c.sponsorId === profile.uid),
    [campaigns, profile.uid]
  );

  const statsSummary = useMemo(() => {
    let views = 0;
    let clicks = 0;
    let activeCount = 0;
    for (const c of myCampaigns) {
      views += c.viewsCount || 0;
      clicks += c.clicksCount || 0;
      if (c.status === 'published') activeCount += 1;
    }
    const ctr = views > 0 ? Math.round((clicks / views) * 1000) / 10 : 0;
    return { views, clicks, activeCount, ctr };
  }, [myCampaigns]);

  // Composer State
  const defaultType: 'ad' | 'banner' | 'mot' | 'quiz' = hasAdBlock
    ? sponsorSubscription?.offerTitle.toLowerCase().includes('bannière')
      ? 'banner'
      : sponsorSubscription?.offerTitle.toLowerCase().includes('mot')
      ? 'mot'
      : 'ad'
    : 'quiz';

  const [campaignType, setCampaignType] = useState<'ad' | 'banner' | 'mot' | 'quiz'>(defaultType);
  const [title, setTitle] = useState('');
  const [shortText, setShortText] = useState('');
  const [imageBase64, setImageBase64] = useState('');
  const [imageSizeKo, setImageSizeKo] = useState(0);
  const [compressing, setCompressing] = useState(false);
  const [videoBase64, setVideoBase64] = useState('');
  const [videoInfo, setVideoInfo] = useState<{ sizeKo: number; durationSec: number } | null>(null);
  const [compressingVideo, setCompressingVideo] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState(
    () => sponsorSubscription?.whatsappContact || ''
  );
  const [responsibleName, setResponsibleName] = useState(() => profile.displayName || '');

  // Targeting State
  const [targetType, setTargetType] = useState<'all' | 'level' | 'class'>('all');
  const [targetValue, setTargetValue] = useState('');

  // Brand Quiz State
  const [quizTheme, setQuizTheme] = useState('');
  const [quizTitle, setQuizTitle] = useState('');
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionItem[]>([]);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);

  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [contactOpen, setContactOpen] = useState(false);

  const allClasses = [
    ...CLASSES_BY_LEVEL.Primaire,
    ...CLASSES_BY_LEVEL.Secondaire,
    ...CLASSES_BY_LEVEL.Supérieur,
  ];

  const matchedOffer = useMemo(
    () => sponsorOffers.find((o) => o.id === sponsorSubscription?.offerId) || null,
    [sponsorOffers, sponsorSubscription?.offerId]
  );

  const maxCampaignsAllowed = isAdmin
    ? 999999
    : sponsorSubscription?.maxCampaignsPerSub ?? matchedOffer?.maxCampaignsPerSub ?? 10;

  const activeOrPendingCount = useMemo(
    () => myCampaigns.filter((c) => c.status !== 'removed').length,
    [myCampaigns]
  );

  const limitsText =
    sponsorSubscription?.limitsSummary ||
    matchedOffer?.limitsSummary ||
    `${maxCampaignsAllowed} publication${maxCampaignsAllowed > 1 ? 's' : ''} active${maxCampaignsAllowed > 1 ? 's' : ''} · Côte d'Ivoire`;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setCompressing(true);
    try {
      const { dataUrl, sizeBytes } = await compressSponsorImage(file);
      setImageBase64(dataUrl);
      setImageSizeKo(Math.max(1, Math.round(sizeBytes / 1024)));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur de compression de la photo.',
      });
    } finally {
      setCompressing(false);
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setCompressingVideo(true);
    try {
      const res = await processShortVideo(file);
      setVideoBase64(res.dataUrl);
      setVideoInfo({
        sizeKo: Math.max(1, Math.round(res.sizeBytes / 1024)),
        durationSec: res.durationSec,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur de traitement de la vidéo courte.',
      });
    } finally {
      setCompressingVideo(false);
    }
  };

  const handleGenerateBrandQuiz = async () => {
    setFeedback(null);
    setGeneratingQuiz(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/sponsors/generate-quiz', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          brandName: profile.displayName || 'Notre Marque',
          theme: quizTheme || title || 'Culture générale et réussite scolaire en Côte d\'Ivoire',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Impossible de générer le quiz.');
      setQuizTitle(data.quizTitle || `Quiz ${profile.displayName}`);
      setQuizQuestions(data.questions || []);
      if (!title.trim()) setTitle(data.quizTitle || 'Quiz de la marque');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la création du quiz.',
      });
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handlePublishCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin && (!sponsorSubscription || !isSubActive)) return;
    setFeedback(null);

    if (!isAdmin && activeOrPendingCount >= maxCampaignsAllowed) {
      setFeedback({
        type: 'error',
        text: `Limite atteinte pour ton pack (${activeOrPendingCount} / ${maxCampaignsAllowed} publications actives). Retire une ancienne campagne ou passe à un pack supérieur.`,
      });
      return;
    }

    if (!title.trim()) {
      setFeedback({ type: 'error', text: 'Indique un titre pour ta publication.' });
      return;
    }

    const effectiveType: 'ad' | 'banner' | 'mot' | 'quiz' =
      !hasAdBlock && hasQuizBlock ? 'quiz' : campaignType;

    if (effectiveType === 'quiz' && quizQuestions.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Génère ou ajoute au moins une question pour publier un Quiz de la marque.',
      });
      return;
    }

    setPublishing(true);
    try {
      // 1) Server safety screening (blocks alcohol, gambling, tobacco, adult, politics, false promises + invalid video URLs)
      const token = await auth.currentUser?.getIdToken();
      const modResp = await fetch('/api/sponsors/moderate-campaign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          shortText: shortText.trim(),
          videoUrl: videoUrl.trim(),
          ctaUrl: ctaUrl.trim(),
        }),
      });
      const modData = await modResp.json();
      if (!modResp.ok || modData.allowed === false) {
        setFeedback({
          type: 'error',
          text:
            modData.reason ||
            modData.error ||
            'Contenu bloqué par la modération YAKO (alcool, paris, tabac, adulte, politique et fausses promesses interdits).',
        });
        setPublishing(false);
        return;
      }

      const status = isAdmin ? 'published' : 'pending_admin';
      const campaignId = `camp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      await setDoc(doc(db, 'sponsorCampaigns', campaignId), {
        id: campaignId,
        sponsorId: profile.uid,
        sponsorName: (profile.displayName || 'Sponsor YAKO').slice(0, 120),
        offerId: sponsorSubscription?.offerId || 'admin_unlimited',
        offerTitle: sponsorSubscription?.offerTitle || 'Accès Administrateur Illimité',
        campaignType: effectiveType,
        title: title.trim().slice(0, 160),
        shortText: shortText.trim().slice(0, 1000),
        imageBase64,
        videoBase64,
        videoUrl: videoUrl.trim().slice(0, 300),
        ctaUrl: ctaUrl.trim().slice(0, 300),
        whatsappNumber: whatsappNumber.trim().slice(0, 40),
        responsibleName: responsibleName.trim().slice(0, 120),
        targetType: hasTargetingBlock ? targetType : 'all',
        targetValue: hasTargetingBlock && targetType !== 'all' ? targetValue : '',
        quizTitle: hasQuizBlock ? quizTitle.trim().slice(0, 160) : '',
        quizQuestions: hasQuizBlock ? quizQuestions : [],
        status,
        removalReason: '',
        viewsCount: 0,
        clicksCount: 0,
        expiresAtIso: sponsorSubscription?.endIso || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setTitle('');
      setShortText('');
      setImageBase64('');
      setImageSizeKo(0);
      setVideoBase64('');
      setVideoInfo(null);
      setVideoUrl('');
      setCtaUrl('');
      setQuizTitle('');
      setQuizQuestions([]);

      setFeedback({
        type: 'success',
        text: isAdmin
          ? 'Publication Admin diffusée immédiatement !'
          : "Ta publication (texte, photo ou vidéo courte) a été envoyée à l'administrateur pour validation avant mise en ligne.",
      });
    } catch (err) {
      console.error('Sponsor campaign publish failed:', err);
      setFeedback({
        type: 'error',
        text: "Impossible d'enregistrer la publication pour le moment. Réessaie dans un instant.",
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'sponsorCampaigns', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `sponsorCampaigns/${id}`);
    }
  };

  if (!isAdmin && (!isSubActive || !sponsorSubscription)) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#E86F2C]/15 text-[#E86F2C] flex items-center justify-center mx-auto">
            <Megaphone className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold">Espace privé Sponsor</h1>
            <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] max-w-lg mx-auto leading-relaxed">
              Le sponsor doit régler son offre avant de publier sur YAKO. Choisis l&apos;une des 11 offres sponsors (à partir de 2 000 F) ou contacte l&apos;administrateur pour un partenariat officiel / sur mesure.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onNavigateToOffers}
              className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold cursor-pointer"
            >
              Voir les offres sponsors &amp; payer
            </button>
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              className="min-h-[46px] px-5 rounded-2xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-sm font-medium cursor-pointer"
            >
              Contacter l&apos;administrateur
            </button>
          </div>
        </div>

        <PartnerContactModal
          isOpen={contactOpen}
          onClose={() => setContactOpen(false)}
          profile={profile}
          offer={sponsorOffers.find((o) => o.isPartnerContactOnly) || null}
          appConfig={appConfig}
        />
      </div>
    );
  }

  const endDateStr = sponsorSubscription?.endIso
    ? new Date(sponsorSubscription.endIso).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
    : '';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      {/* Header & Active Blocks */}
      <div className="rounded-3xl border border-[#E86F2C]/35 bg-[#E86F2C]/8 dark:bg-[#E86F2C]/12 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#C85517] dark:text-[#F48A4E]">
            Espace privé Sponsor{' '}
            {isAdmin
              ? '· Accès Administrateur Illimité'
              : sponsorSubscription?.isPartner
              ? '· Partenaire officiel'
              : ''}
          </p>
          <h1 className="font-display text-2xl font-bold mt-0.5">
            {isAdmin && !sponsorSubscription
              ? 'Pack Complet Admin (Tous les blocs)'
              : sponsorSubscription?.offerTitle || 'Espace Sponsor'}
          </h1>
          <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-1">
            {isAdmin
              ? 'Accès illimité : publication immédiate, tous les blocs débloqués, aucune expiration.'
              : `Durée active jusqu'au ${endDateStr} · Quota utilisé : ${activeOrPendingCount} / ${maxCampaignsAllowed} · Chaque publicité est vérifiée et validée par l'administrateur avant diffusion`}
          </p>
          {!isAdmin && (
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-1">
              Limite &amp; cadre (Côte d&apos;Ivoire) : <span className="font-medium text-[#1A1917] dark:text-[#F1EFEA]">{limitsText}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-1.5 mt-3">
            {blocks.map((b) => (
              <span
                key={b}
                className="text-xs px-2.5 py-1 rounded-xl bg-white/80 dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10 font-medium"
              >
                Bloc : {SPONSOR_BLOCK_LABELS[b]}
              </span>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onNavigateToOffers}
          className="min-h-[42px] px-4 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-xs font-semibold self-start sm:self-center cursor-pointer"
        >
          Voir mes offres / renouveler
        </button>
      </div>

      {/* BLOC STATISTIQUES (only if 'stats' in subscription blocks) */}
      {hasStatsBlock && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#E86F2C]" />
            <span>Statistiques en temps réel</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
              <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#E86F2C]" /> Vues réelles
              </p>
              <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                {statsSummary.views}
              </p>
            </div>
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
              <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1.5">
                <MousePointerClick className="w-3.5 h-3.5 text-[#E86F2C]" /> Clics réels
              </p>
              <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                {statsSummary.clicks}
              </p>
            </div>
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
              <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Taux de clic (CTR)</p>
              <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#E86F2C]">
                {statsSummary.ctr} %
              </p>
            </div>
          </div>
        </section>
      )}

      {/* BLOC MON ANNONCE / CIBLAGE / QUIZ DE LA MARQUE */}
      {(hasAdBlock || hasQuizBlock) && (
        <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold">
              {hasAdBlock ? 'Publier une annonce ou campagne' : 'Publier un Quiz de la marque'}
            </h2>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-1">
              Sont strictement interdits : alcool, paris sportifs, tabac, contenu adulte, politique et fausses promesses.
            </p>
          </div>

          <form onSubmit={handlePublishCampaign} className="space-y-4">
            {hasAdBlock && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1.5">Format de diffusion</label>
                  <select
                    value={campaignType}
                    onChange={(e) =>
                      setCampaignType(e.target.value as 'ad' | 'banner' | 'mot' | 'quiz')
                    }
                    className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="ad">Annonce (onglet Annonces + bannière)</option>
                    <option value="banner">Bannière rotative en haut</option>
                    <option value="mot">Mot du grand frère</option>
                    {hasQuizBlock && <option value="quiz">Quiz de la marque</option>}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5">Titre *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex : Rentrée scolaire — Cahiers à -20%"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
              </div>
            )}

            {!hasAdBlock && hasQuizBlock && (
              <div>
                <label className="block text-xs font-medium mb-1.5">Titre de la campagne Quiz *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex : Grand Quiz Culture CI avec..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1.5">Texte court</label>
              <textarea
                rows={3}
                maxLength={950}
                placeholder="Présente ton message de façon claire, utile et adaptée aux élèves..."
                value={shortText}
                onChange={(e) => setShortText(e.target.value)}
                className="w-full p-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
              />
            </div>

            {hasAdBlock && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Lien vidéo TikTok / WhatsApp / YouTube / Facebook (optionnel)
                  </label>
                  <div className="relative">
                    <Link2 className="w-4 h-4 text-[#E86F2C] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      placeholder="https://www.tiktok.com/... ou https://wa.me/..."
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Lien d&apos;action / site web (optionnel)
                  </label>
                  <input
                    type="url"
                    placeholder="https://mon-site.ci"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
              </div>
            )}

            {/* Private WhatsApp & Responsible contact */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  WhatsApp privé du responsable (pour renseignements)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Ex : +225 07 00 00 00 00"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Nom du responsable (affiché sur le bouton WhatsApp)
                </label>
                <input
                  type="text"
                  placeholder="Ex : Kouassi Jean"
                  value={responsibleName}
                  onChange={(e) => setResponsibleName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
              </div>
            </div>

            {/* Image publicitaire compressée (disponible pour toutes les campagnes sponsors) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium">
                  Image / Visuel de la publicité (PNG, JPG, WebP — compressée automatiquement)
                </label>
                {imageBase64 && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageBase64('');
                      setImageSizeKo(0);
                    }}
                    className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Retirer l&apos;image
                  </button>
                )}
              </div>
              <label className="flex items-center justify-between gap-4 rounded-2xl border border-dashed border-black/20 dark:border-white/20 p-3.5 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                <div className="flex items-center gap-3">
                  <ImagePlus className="w-5 h-5 text-[#E86F2C] shrink-0" />
                  <span className="text-xs sm:text-sm">
                    {compressing
                      ? 'Compression en cours...'
                      : imageBase64
                      ? `Image prête (${imageSizeKo} Ko) — Cliquer pour changer`
                      : 'Ajouter une image publicitaire (recommandé)'}
                  </span>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="sr-only"
                />
                {imageBase64 && (
                  <img
                    src={imageBase64}
                    alt="Aperçu"
                    className="w-16 h-16 rounded-xl object-cover border border-black/10 shrink-0"
                  />
                )}
              </label>
            </div>

            {/* Vidéo courte (quelques secondes, 15 s max) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium">
                  Vidéo courte (quelques secondes, 15 s max — optionnel)
                </label>
                {videoBase64 && (
                  <button
                    type="button"
                    onClick={() => {
                      setVideoBase64('');
                      setVideoInfo(null);
                    }}
                    className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Retirer la vidéo
                  </button>
                )}
              </div>
              <label className="flex items-center justify-between gap-4 rounded-2xl border border-dashed border-black/20 dark:border-white/20 p-3.5 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                <div className="flex items-center gap-3">
                  <Video className="w-5 h-5 text-[#E86F2C] shrink-0" />
                  <span className="text-xs sm:text-sm">
                    {compressingVideo
                      ? 'Traitement de la vidéo courte...'
                      : videoInfo
                      ? `Vidéo prête (${videoInfo.durationSec} s · ${videoInfo.sizeKo} Ko) — Cliquer pour changer`
                      : 'Importer une vidéo courte (MP4/WebM, max 15 s)'}
                  </span>
                </div>
                <input
                  type="file"
                  accept="video/*"
                  onChange={handleVideoUpload}
                  className="sr-only"
                />
              </label>
              {videoBase64 && (
                <video
                  src={videoBase64}
                  controls
                  playsInline
                  className="w-full max-h-56 rounded-2xl border border-black/10 dark:border-white/10 bg-black"
                />
              )}
            </div>

            {/* BLOC CIBLAGE (only if 'targeting' in blocks) */}
            {hasTargetingBlock && (
              <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#161615] p-4 space-y-3">
                <p className="text-xs font-semibold flex items-center gap-1.5 text-[#E86F2C]">
                  <Target className="w-4 h-4" /> Bloc Ciblage
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={targetType}
                    onChange={(e) => {
                      const next = e.target.value as 'all' | 'level' | 'class';
                      setTargetType(next);
                      if (next === 'level') setTargetValue('Secondaire');
                      else if (next === 'class') setTargetValue('BEPC_BAC');
                      else setTargetValue('');
                    }}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                  >
                    <option value="all">Tous les élèves</option>
                    <option value="level">Par niveau scolaire</option>
                    <option value="class">Par classe / Examens BEPC &amp; BAC</option>
                  </select>

                  {targetType === 'level' && (
                    <select
                      value={targetValue}
                      onChange={(e) => setTargetValue(e.target.value)}
                      className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                    >
                      <option value="Primaire">Primaire</option>
                      <option value="Secondaire">Secondaire</option>
                      <option value="Supérieur">Supérieur</option>
                    </select>
                  )}

                  {targetType === 'class' && (
                    <select
                      value={targetValue}
                      onChange={(e) => setTargetValue(e.target.value)}
                      className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                    >
                      <option value="BEPC_BAC">Examens BEPC (3e) &amp; BAC (Terminales)</option>
                      {allClasses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}

            {/* BLOC QUIZ DE LA MARQUE (only if 'quiz' in blocks) */}
            {hasQuizBlock && (
              <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#161615] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold flex items-center gap-1.5 text-[#E86F2C]">
                    <Brain className="w-4 h-4" /> Bloc Quiz de la marque
                  </p>
                  <button
                    type="button"
                    disabled={generatingQuiz}
                    onClick={handleGenerateBrandQuiz}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{generatingQuiz ? 'Création...' : 'Générer le quiz avec l\'IA'}</span>
                  </button>
                </div>

                <input
                  type="text"
                  placeholder="Thème du quiz éducatif de votre marque (ex : Énergie solaire, Anglais facile...)"
                  value={quizTheme}
                  onChange={(e) => setQuizTheme(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                />

                {quizQuestions.length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    <p className="text-xs font-semibold">
                      Quiz prêt : {quizTitle} ({quizQuestions.length} questions)
                    </p>
                    {quizQuestions.map((q, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl bg-white dark:bg-[#1E1E1C] border border-black/8 dark:border-white/10 p-3 text-xs space-y-1"
                      >
                        <p className="font-semibold">
                          {idx + 1}. {q.question}
                        </p>
                        <p className="text-[#5E5B55] dark:text-[#A8A49E]">
                          Réponse : {q.options[q.correctIndex]}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {feedback && (
              <div
                className={`rounded-2xl p-3.5 text-sm ${
                  feedback.type === 'error'
                    ? 'bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300'
                    : 'bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={publishing || compressing || compressingVideo}
              className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>
                {publishing
                  ? 'Vérification & envoi...'
                  : isAdmin
                  ? 'Publier immédiatement'
                  : "Envoyer pour validation de l'admin"}
              </span>
            </button>
          </form>
        </section>
      )}

      {/* Mes publications & statuts */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Mes publications</h2>
        {myCampaigns.length === 0 ? (
          <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
            Aucune publication envoyée pour l&apos;instant.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {myCampaigns.map((c) => (
              <div
                key={c.id}
                className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#E86F2C]">
                      {c.campaignType === 'banner'
                        ? 'Bannière'
                        : c.campaignType === 'mot'
                        ? 'Mot du grand frère'
                        : c.campaignType === 'quiz'
                        ? 'Quiz de la marque'
                        : 'Annonce'}
                    </span>
                    <h3 className="font-display font-bold text-base">{c.title}</h3>
                  </div>

                  {c.status === 'pending_admin' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      <Clock className="w-3.5 h-3.5" /> En attente de validation admin
                    </span>
                  )}
                  {c.status === 'published' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Publiée
                    </span>
                  )}
                  {c.status === 'removed' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
                      <XCircle className="w-3.5 h-3.5" /> Supprimée
                    </span>
                  )}
                </div>

                {c.imageBase64 && (
                  <img
                    src={c.imageBase64}
                    alt={c.title}
                    className="w-full max-h-44 object-cover rounded-2xl border border-black/10 dark:border-white/10"
                  />
                )}

                {c.videoBase64 && (
                  <video
                    src={c.videoBase64}
                    controls
                    playsInline
                    className="w-full max-h-48 rounded-2xl border border-black/10 dark:border-white/10 bg-black"
                  />
                )}

                {c.shortText && (
                  <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4]">{c.shortText}</p>
                )}

                {c.whatsappNumber && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" />
                    <span>
                      WhatsApp : {c.whatsappNumber}
                      {c.responsibleName ? ` (${c.responsibleName})` : ''}
                    </span>
                  </p>
                )}

                {c.status === 'removed' && c.removalReason && (
                  <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-700 dark:text-red-300">
                    Motif de suppression (Admin) : {c.removalReason}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-black/8 dark:border-white/10 text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                  <span className="tabular-nums">
                    {c.viewsCount} vues · {c.clicksCount} clics
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCampaign(c.id)}
                    className="min-h-[32px] px-2.5 rounded-lg text-red-600 hover:bg-red-500/10 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Retirer</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
