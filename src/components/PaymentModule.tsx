import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  UploadCloud,
  AlertCircle,
  Clock,
  CheckCircle2,
  XCircle,
  Send,
  MessageSquare,
  Phone,
  ExternalLink,
} from 'lucide-react';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppConfig,
  Offer,
  PaymentNetwork,
  PaymentRequest,
  SponsorOffer,
  UserProfile,
} from '../types';
import { compressImageUnder150KB } from '../utils/imageCompress';

interface PaymentModuleProps {
  profile: UserProfile;
  offers: Offer[];
  sponsorOffers?: SponsorOffer[];
  networks: PaymentNetwork[];
  selectedOfferId: string;
  onSelectOfferId: (offerId: string) => void;
  userRequests: PaymentRequest[];
  pendingCount: number;
  appConfig?: AppConfig | null;
  onContactAdmin?: () => void;
}

export const PaymentModule: React.FC<PaymentModuleProps> = ({
  profile,
  offers,
  sponsorOffers = [],
  networks,
  selectedOfferId,
  onSelectOfferId,
  userRequests,
  pendingCount,
  appConfig = null,
  onContactAdmin,
}) => {
  const activeOffers = useMemo(
    () =>
      profile.role === 'sponsor'
        ? sponsorOffers
            .filter((o) => o.isActive && !o.isPartnerContactOnly && o.priceFcfa > 0)
            .map((o) => ({
              id: o.id,
              title: `${o.number}. ${o.title}`,
              priceFcfa: o.priceFcfa,
              durationDays: o.durationDays,
              allowedNetworkIds: o.allowedNetworkIds || [],
            }))
        : offers
            .filter((o) => o.isActive)
            .map((o) => ({
              id: o.id,
              title: o.title,
              priceFcfa: o.priceFcfa,
              durationDays: o.durationDays,
              allowedNetworkIds: o.allowedNetworkIds || [],
            })),
    [profile.role, sponsorOffers, offers]
  );

  const activeNetworks = useMemo(() => networks.filter((n) => n.isActive), [networks]);

  const selectedOffer =
    activeOffers.find((o) => o.id === selectedOfferId) || activeOffers[0] || null;

  const displayedNetworks = useMemo(() => {
    const allowedIds = selectedOffer?.allowedNetworkIds || [];
    if (allowedIds.length > 0) {
      const matched = activeNetworks.filter((n) => allowedIds.includes(n.id));
      if (matched.length > 0) return matched;
    }
    return activeNetworks;
  }, [activeNetworks, selectedOffer]);

  const isFilteredByOffer = Boolean(
    selectedOffer?.allowedNetworkIds &&
      selectedOffer.allowedNetworkIds.length > 0 &&
      activeNetworks.some((n) => selectedOffer.allowedNetworkIds.includes(n.id))
  );

  const [selectedNetworkId, setSelectedNetworkId] = useState<string>(
    displayedNetworks[0]?.id || ''
  );

  useEffect(() => {
    if (
      displayedNetworks.length > 0 &&
      !displayedNetworks.some((n) => n.id === selectedNetworkId)
    ) {
      setSelectedNetworkId(displayedNetworks[0].id);
    }
  }, [displayedNetworks, selectedNetworkId]);

  const effectiveNetwork =
    displayedNetworks.find((n) => n.id === selectedNetworkId) || displayedNetworks[0] || null;

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [senderName, setSenderName] = useState<string>(profile.displayName || '');
  const [senderPhone, setSenderPhone] = useState<string>('');
  const [senderCoordinates, setSenderCoordinates] = useState<string>('');
  const [reference, setReference] = useState<string>('');
  const [screenshotBase64, setScreenshotBase64] = useState<string>('');
  const [screenshotSizeKo, setScreenshotSizeKo] = useState<number>(0);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setFeedback({ type: 'error', text: 'Impossible de copier automatiquement. Copie le numéro manuellement.' });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setCompressing(true);
    try {
      const { dataUrl, sizeBytes } = await compressImageUnder150KB(file);
      setScreenshotBase64(dataUrl);
      setScreenshotSizeKo(Math.round(sizeBytes / 1024));
    } catch (err) {
      setScreenshotBase64('');
      setScreenshotSizeKo(0);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur de compression de la capture.',
      });
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!selectedOffer) {
      setFeedback({ type: 'error', text: 'Aucune offre active disponible pour le moment.' });
      return;
    }
    if (!effectiveNetwork) {
      setFeedback({ type: 'error', text: 'Aucun réseau Mobile Money actif configuré pour cette offre.' });
      return;
    }
    if (pendingCount >= 3) {
      setFeedback({
        type: 'error',
        text: 'Tu as déjà 3 demandes en attente. Attends la décision de l\'administrateur avant d\'en envoyer une nouvelle.',
      });
      return;
    }

    const cleanName = senderName.trim();
    const cleanPhone = senderPhone.trim();
    const cleanCoords = senderCoordinates.trim().slice(0, 280);
    const cleanRef = reference.trim();
    if (!cleanName || cleanPhone.length < 4 || cleanCoords.length < 4 || cleanRef.length < 3) {
      setFeedback({
        type: 'error',
        text: 'Remplis ton nom complet, ton numéro expéditeur, tes coordonnées (WhatsApp / quartier / email) et la référence de transaction.',
      });
      return;
    }
    if (!screenshotBase64) {
      setFeedback({
        type: 'error',
        text: 'La capture d\'écran du dépôt validé est obligatoire.',
      });
      return;
    }

    const refKey = cleanRef.toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    if (refKey.length < 3 || refKey.length > 80) {
      setFeedback({
        type: 'error',
        text: 'Format de référence invalide (utilise les lettres et chiffres du reçu).',
      });
      return;
    }

    setSubmitting(true);
    try {
      // Check uniqueness of reference before batch
      const refDocRef = doc(db, 'paymentReferences', refKey);
      let existingRefSnap;
      try {
        existingRefSnap = await getDoc(refDocRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `paymentReferences/${refKey}`);
      }
      if (existingRefSnap?.exists()) {
        setFeedback({
          type: 'error',
          text: 'Cette référence de transaction a déjà été utilisée. Une référence ne peut servir qu\'une seule fois.',
        });
        setSubmitting(false);
        return;
      }

      // Read userPaymentMeta to determine create vs update
      const metaRef = doc(db, 'userPaymentMeta', profile.uid);
      let metaSnap;
      try {
        metaSnap = await getDoc(metaRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `userPaymentMeta/${profile.uid}`);
      }
      const existingPending = metaSnap?.exists()
        ? Number((metaSnap.data() as { pendingCount?: number }).pendingCount || 0)
        : 0;
      if (existingPending >= 3) {
        setFeedback({
          type: 'error',
          text: 'Maximum 3 demandes en attente atteint.',
        });
        setSubmitting(false);
        return;
      }

      const requestId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const reqRef = doc(db, 'paymentRequests', requestId);
      const batch = writeBatch(db);

      batch.set(reqRef, {
        id: requestId,
        userId: profile.uid,
        userName: profile.displayName || cleanName,
        userRole: profile.role,
        offerId: selectedOffer.id,
        offerTitle: selectedOffer.title,
        amountFcfa: selectedOffer.priceFcfa,
        networkId: effectiveNetwork.id,
        networkName: effectiveNetwork.name,
        senderName: cleanName,
        senderPhone: cleanPhone,
        senderCoordinates: cleanCoords,
        reference: cleanRef,
        referenceKey: refKey,
        screenshotBase64,
        status: 'pending',
        rejectionReason: '',
        decidedAt: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(refDocRef, {
        refKey,
        reference: cleanRef,
        userId: profile.uid,
        requestId,
        createdAt: serverTimestamp(),
      });

      if (metaSnap?.exists()) {
        batch.update(metaRef, {
          pendingCount: existingPending + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(metaRef, {
          userId: profile.uid,
          pendingCount: 1,
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${requestId}`);
      }

      setReference('');
      setScreenshotBase64('');
      setScreenshotSizeKo(0);
      setFeedback({
        type: 'success',
        text: 'Demande envoyée ! L\'administrateur va vérifier ta capture de dépôt et tes coordonnées pour activer ton accès.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de l\'envoi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappDigits = (appConfig?.adminWhatsapp || '').replace(/[^0-9]/g, '');

  return (
    <div id="payment-module-section" className="space-y-8">
      {/* 4-step "Comment payer" */}
      <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6">
        <h3 className="font-display text-lg font-semibold mb-4">Comment payer en 4 étapes</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              n: '01',
              t: profile.role === 'sponsor' ? 'Choisis ton pack' : 'Choisis ton pass',
              d:
                profile.role === 'sponsor'
                  ? 'Sélectionne une offre sponsor (1 à 11) avant de publier.'
                  : 'Sélectionne la formule adaptée à ton rythme de révision.',
            },
            {
              n: '02',
              t: 'Copie le numéro',
              d: 'Clique sur « Copier le numéro » sur le moyen de paiement accepté pour cette offre.',
            },
            {
              n: '03',
              t: 'Dépôt & capture',
              d: 'Fais le dépôt exact et prends la capture d\'écran du dépôt validé.',
            },
            {
              n: '04',
              t: 'Coordonnées & envoi',
              d: 'Indique ton nom, tes coordonnées et envoie la capture pour validation admin.',
            },
          ].map((step) => (
            <div
              key={step.n}
              className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-4 border border-black/5 dark:border-white/5"
            >
              <p className="font-mono text-xs font-semibold text-[#E86F2C] mb-1">{step.n}</p>
              <p className="font-semibold text-sm mb-1">{step.t}</p>
              <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] leading-relaxed">{step.d}</p>
            </div>
          ))}
        </div>

        {/* Payment Networks with Copy Button */}
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-sm font-semibold">Numéros officiels de dépôt à copier</p>
            {selectedOffer && (
              <span className="text-xs text-[#E86F2C] font-medium">
                {isFilteredByOffer
                  ? `Moyens acceptés pour : ${selectedOffer.title}`
                  : 'Tous les réseaux actifs acceptés'}
              </span>
            )}
          </div>
          {displayedNetworks.length === 0 ? (
            <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
              Aucun réseau actif configuré pour le moment. Contacte l&apos;administrateur ci-dessous.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {displayedNetworks.map((net) => {
                const isSelectedNet = effectiveNetwork?.id === net.id;
                return (
                  <div
                    key={net.id}
                    onClick={() => setSelectedNetworkId(net.id)}
                    className={`rounded-2xl border p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelectedNet
                        ? 'border-[#E86F2C] bg-[#E86F2C]/[0.05]'
                        : 'border-black/10 dark:border-white/10 hover:border-[#E86F2C]/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm">{net.name}</p>
                      <p className="font-mono text-base font-semibold text-[#E86F2C] tabular-nums">
                        {net.phoneNumber}
                      </p>
                      <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] truncate">
                        Titulaire : {net.accountHolder}
                      </p>
                      {net.instructions && (
                        <p className="text-[11px] text-[#6B6760] dark:text-[#9D9890] mt-1">
                          {net.instructions}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedNetworkId(net.id);
                        void handleCopy(net.id, net.phoneNumber);
                      }}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {copiedId === net.id ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Numéro copié !</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copier le numéro</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* "J'ai payé" Form */}
      <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="font-display text-lg font-semibold">Envoyer la capture du dépôt validé</h3>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
              Renseigne ton nom, tes coordonnées complètes et ta capture pour que l&apos;administrateur vérifie et active ton compte.
            </p>
          </div>
          <span className="text-xs text-[#5E5B55] dark:text-[#A8A49E] tabular-nums">
            Demandes en attente : {pendingCount} / 3 max
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pay-offer" className="block text-xs font-medium mb-1.5">
                Offre choisie
              </label>
              <select
                id="pay-offer"
                value={selectedOffer?.id || ''}
                onChange={(e) => onSelectOfferId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
              >
                {activeOffers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title} — {o.priceFcfa} F ({o.durationDays} j)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pay-amount" className="block text-xs font-medium mb-1.5">
                Montant à payer (FCFA)
              </label>
              <input
                id="pay-amount"
                type="text"
                readOnly
                value={selectedOffer ? `${selectedOffer.priceFcfa} F` : '0 F'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.04] text-sm font-mono font-semibold tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="pay-network" className="block text-xs font-medium mb-1.5">
                Moyen de paiement utilisé
              </label>
              <select
                id="pay-network"
                value={effectiveNetwork?.id || ''}
                onChange={(e) => setSelectedNetworkId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
              >
                {displayedNetworks.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pay-ref" className="block text-xs font-medium mb-1.5">
                Référence / ID de transaction (unique)
              </label>
              <input
                id="pay-ref"
                type="text"
                required
                placeholder="Ex : TXN847291CI"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="pay-sender-name" className="block text-xs font-medium mb-1.5">
                Nom complet (tel que sur le compte)
              </label>
              <input
                id="pay-sender-name"
                type="text"
                required
                placeholder="Ex : Kouadio Jean"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
              />
            </div>

            <div>
              <label htmlFor="pay-sender-phone" className="block text-xs font-medium mb-1.5">
                Numéro utilisé pour le dépôt
              </label>
              <input
                id="pay-sender-phone"
                type="tel"
                required
                placeholder="Ex : 07 08 09 10 11"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="pay-sender-coords" className="block text-xs font-medium mb-1.5">
                Toutes tes coordonnées (WhatsApp, commune / quartier, email ou classe)
              </label>
              <input
                id="pay-sender-coords"
                type="text"
                required
                maxLength={280}
                placeholder="Ex : WhatsApp +225 07 08 09 10 11, Cocody Angré, kouadio@gmail.com"
                value={senderCoordinates}
                onChange={(e) => setSenderCoordinates(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">
              Capture d&apos;écran du dépôt validé (obligatoire, compressée automatiquement &lt; 150 Ko)
            </label>
            <label className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl border border-dashed border-black/20 dark:border-white/20 p-4 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
              <div className="flex items-center gap-3">
                <UploadCloud className="w-6 h-6 text-[#E86F2C] shrink-0" />
                <div>
                  <p className="text-sm font-medium">
                    {compressing
                      ? 'Compression en cours...'
                      : screenshotBase64
                      ? `Capture du dépôt prête (${screenshotSizeKo} Ko)`
                      : 'Choisir la capture d\'écran du dépôt validé'}
                  </p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                    PNG, JPG ou WebP — réduit automatiquement sous 150 Ko
                  </p>
                </div>
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="sr-only"
              />
              {screenshotBase64 && (
                <img
                  src={screenshotBase64}
                  alt="Aperçu du reçu"
                  className="w-16 h-16 rounded-xl object-cover border border-black/10 dark:border-white/10"
                />
              )}
            </label>
          </div>

          {feedback && (
            <div
              className={`rounded-2xl p-3.5 text-sm flex items-start gap-2.5 ${
                feedback.type === 'error'
                  ? 'bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300'
                  : 'bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || compressing || pendingCount >= 3 || !selectedOffer || !effectiveNetwork}
            className="w-full sm:w-auto min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Envoi en cours...' : 'Envoyer la preuve & mes coordonnées'}</span>
          </button>
        </form>
      </section>

      {/* Contact Admin Directly Section */}
      <section className="rounded-3xl border border-[#E86F2C]/25 bg-[#E86F2C]/[0.05] dark:bg-[#E86F2C]/[0.08] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold">
            Besoin d&apos;aide, de changer d&apos;offre ou de confirmer ton dépôt ?
          </h3>
          <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] leading-relaxed">
            {appConfig?.adminContactNote?.trim()
              ? appConfig.adminContactNote
              : 'Écris directement à l\'administrateur YAKO pour un suivi rapide de ton abonnement ou un changement de formule.'}
          </p>
          {(appConfig?.adminContactPhone || appConfig?.adminWhatsapp) && (
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              {appConfig?.adminContactPhone && (
                <button
                  type="button"
                  onClick={() => void handleCopy('admin_phone', appConfig.adminContactPhone || '')}
                  className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#E86F2C] hover:underline cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{appConfig.adminContactPhone}</span>
                  <span className="text-[11px] font-sans">
                    {copiedId === 'admin_phone' ? '(Copié !)' : '(Copier)'}
                  </span>
                </button>
              )}
              {whatsappDigits && (
                <a
                  href={`https://wa.me/${whatsappDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>WhatsApp Admin ({appConfig?.adminWhatsapp})</span>
                </a>
              )}
            </div>
          )}
        </div>

        {onContactAdmin && (
          <button
            type="button"
            onClick={onContactAdmin}
            className="min-h-[44px] px-5 rounded-2xl bg-[#1A1917] dark:bg-white text-white dark:text-[#1A1917] text-xs font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer hover:opacity-90"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Contacter l&apos;administrateur</span>
          </button>
        )}
      </section>

      {/* User's Payment Requests History */}
      <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6">
        <h3 className="font-display text-lg font-semibold mb-4">Mes demandes de paiement</h3>
        {userRequests.length === 0 ? (
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
            Aucune demande envoyée pour l&apos;instant.
          </p>
        ) : (
          <div className="divide-y divide-black/10 dark:divide-white/10">
            {userRequests.map((req) => (
              <div key={req.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm">
                    {req.offerTitle} · <span className="tabular-nums">{req.amountFcfa} F</span>
                  </p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                    {req.networkName} · Réf : <span className="font-mono">{req.reference}</span>
                  </p>
                  {req.senderCoordinates && (
                    <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                      Coordonnées transmises : {req.senderCoordinates}
                    </p>
                  )}
                  {req.status === 'rejected' && req.rejectionReason && (
                    <p className="mt-1.5 text-xs text-red-600 dark:text-red-400 font-medium">
                      Motif du refus : {req.rejectionReason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {req.status === 'pending' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      <Clock className="w-4 h-4" />
                      En attente
                    </span>
                  )}
                  {req.status === 'approved' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      Validé
                    </span>
                  )}
                  {req.status === 'rejected' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                      <XCircle className="w-4 h-4" />
                      Refusé
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
