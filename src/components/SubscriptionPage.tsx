import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Handshake,
  Megaphone,
  MessageSquare,
  Phone,
  Send,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  AppConfig,
  DEFAULT_SPONSOR_OFFERS,
  Offer,
  PaymentNetwork,
  PaymentRequest,
  SPONSOR_BLOCK_LABELS,
  SponsorOffer,
  SponsorSubscription,
  UserProfile,
} from '../types';
import { PaymentModule } from './PaymentModule';
import { PartnerContactModal } from './PartnerContactModal';

interface SubscriptionPageProps {
  profile: UserProfile;
  offers: Offer[];
  sponsorOffers?: SponsorOffer[];
  sponsorSubscription?: SponsorSubscription | null;
  networks: PaymentNetwork[];
  userRequests: PaymentRequest[];
  pendingCount: number;
  appConfig?: AppConfig | null;
  isAdmin?: boolean;
  onOpenGuide: () => void;
  onGoToSponsorSpace?: () => void;
  onContactAdmin?: () => void;
}

export const SubscriptionPage: React.FC<SubscriptionPageProps> = ({
  profile,
  offers,
  sponsorOffers = [],
  sponsorSubscription = null,
  networks,
  userRequests,
  pendingCount,
  appConfig = null,
  isAdmin = false,
  onOpenGuide,
  onGoToSponsorSpace,
  onContactAdmin,
}) => {
  const effectiveSponsorOffers: SponsorOffer[] = useMemo(() => {
    if (sponsorOffers.length === 0) {
      return DEFAULT_SPONSOR_OFFERS.map((o) => ({ ...o }));
    }
    return sponsorOffers.map((o) => {
      const def = DEFAULT_SPONSOR_OFFERS.find((d) => d.id === o.id);
      return {
        ...o,
        maxCampaignsPerSub: o.maxCampaignsPerSub ?? def?.maxCampaignsPerSub ?? 1,
        limitsSummary: o.limitsSummary || def?.limitsSummary || '',
      };
    });
  }, [sponsorOffers]);

  const activeOffers = offers.filter((o) => o.isActive);
  const activeNetworks = useMemo(() => networks.filter((n) => n.isActive), [networks]);

  const getOfferNetworks = (allowedIds?: string[]) => {
    if (allowedIds && allowedIds.length > 0) {
      const matched = activeNetworks.filter((n) => allowedIds.includes(n.id));
      if (matched.length > 0) return matched;
    }
    return activeNetworks;
  };

  const activeSponsorOffers = effectiveSponsorOffers
    .filter((o) => o.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const payableSponsorOffers = activeSponsorOffers.filter(
    (o) => !o.isPartnerContactOnly && o.priceFcfa > 0
  );

  const [adminViewRole, setAdminViewRole] = useState<'student' | 'sponsor'>(
    profile.role === 'sponsor' ? 'sponsor' : 'student'
  );
  const viewRole: 'student' | 'sponsor' = isAdmin ? adminViewRole : profile.role;

  const [selectedOfferId, setSelectedOfferId] = useState<string>(
    viewRole === 'sponsor'
      ? payableSponsorOffers[0]?.id || ''
      : activeOffers[0]?.id || ''
  );

  const [contactOffer, setContactOffer] = useState<SponsorOffer | null>(null);
  const [negTarget, setNegTarget] = useState<{
    kind: 'student' | 'sponsor';
    title: string;
    basePriceLabel: string;
    negotiationNote?: string;
    whatsappContact?: string;
  } | null>(null);
  const [negProposedPrice, setNegProposedPrice] = useState('');
  const [negWhatsapp, setNegWhatsapp] = useState('');
  const [negMessage, setNegMessage] = useState('');
  const [negSending, setNegSending] = useState(false);
  const [negFeedback, setNegFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  const openNegotiationModal = (target: {
    kind: 'student' | 'sponsor';
    title: string;
    basePriceLabel: string;
    negotiationNote?: string;
    whatsappContact?: string;
  }) => {
    setNegTarget(target);
    setNegProposedPrice('');
    setNegMessage('');
    setNegFeedback(null);
  };

  const handleSubmitNegotiation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!negTarget || !negMessage.trim()) {
      setNegFeedback({ type: 'error', text: 'Explique ta demande ou proposition de tarif.' });
      return;
    }
    setNegSending(true);
    setNegFeedback(null);
    try {
      const uid = auth.currentUser?.uid || profile.uid;
      const inqId = `neg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const summaryText = `Négociation ${negTarget.kind === 'sponsor' ? 'Sponsor' : 'Élève'} · ${negTarget.title} (tarif affiché : ${negTarget.basePriceLabel}) | Proposition : ${negProposedPrice.trim() || 'À discuter'} | Message : ${negMessage.trim()}`;

      const batch = writeBatch(db);
      batch.set(doc(db, 'sponsorInquiries', inqId), {
        id: inqId,
        userId: uid,
        contactName: (profile.displayName || 'Membre YAKO').slice(0, 120),
        company: negTarget.kind === 'sponsor' ? 'Sponsor / Partenaire' : 'Élève / Parent',
        commune: 'Côte d\'Ivoire',
        promotionGoal: `Discussion offre : ${negTarget.title}`.slice(0, 400),
        budget: (negProposedPrice.trim() || negTarget.basePriceLabel).slice(0, 100),
        duration: negTarget.basePriceLabel.slice(0, 100),
        whatsapp: negWhatsapp.trim().slice(0, 40),
        summary: summaryText.slice(0, 1000),
        status: 'new',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(
        doc(db, 'privateThreads', uid),
        {
          userId: uid,
          userName: (profile.displayName || 'Membre YAKO').slice(0, 120),
          lastMessage: `[Négociation ${negTarget.title}] ${negMessage.trim()}`.slice(0, 500),
          unreadForAdmin: true,
          unreadForUser: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      batch.set(doc(db, 'privateThreads', uid, 'messages', msgId), {
        id: msgId,
        threadUserId: uid,
        senderId: uid,
        senderRole: 'user',
        text: `[Négociation / Discussion — ${negTarget.title}]\nTarif proposé : ${negProposedPrice.trim() || 'À discuter'}\nWhatsApp : ${negWhatsapp.trim() || 'Non précisé'}\n\n${negMessage.trim()}`.slice(
          0,
          2000
        ),
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setNegFeedback({
        type: 'success',
        text: "Ta demande de discussion / négociation a bien été transmise à l'administrateur ! Il peut te répondre ici ou sur WhatsApp.",
      });
      setNegProposedPrice('');
      setNegMessage('');
    } catch (err) {
      setNegFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : "Impossible d'envoyer la négociation pour le moment.",
      });
    } finally {
      setNegSending(false);
    }
  };

  useEffect(() => {
    if (viewRole === 'sponsor') {
      if (!payableSponsorOffers.some((o) => o.id === selectedOfferId)) {
        setSelectedOfferId(payableSponsorOffers[0]?.id || '');
      }
    } else if (!activeOffers.some((o) => o.id === selectedOfferId)) {
      setSelectedOfferId(activeOffers[0]?.id || '');
    }
  }, [viewRole, activeOffers, payableSponsorOffers, selectedOfferId]);

  useEffect(() => {
    if (
      !isAdmin &&
      profile.role === 'student' &&
      !profile.hasSeenOnboardingGuide &&
      profile.subscriptionStatus !== 'active'
    ) {
      onOpenGuide();
    }
  }, [isAdmin, profile.role, profile.hasSeenOnboardingGuide, profile.subscriptionStatus, onOpenGuide]);

  const scrollToPayment = () => {
    const el = document.getElementById('payment-module-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const formatHoursPerDay = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) return `${h} h/jour`;
    return `${h} h ${m}/jour`;
  };

  const endDateStr = profile.subscriptionEnd
    ? new Date(profile.subscriptionEnd).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
    : '';

  const sponsorEndDateStr = sponsorSubscription?.endIso
    ? new Date(sponsorSubscription.endIso).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
    : '';

  // SPONSOR VIEW (11 paid offers + 2 partner contact-only offers + SAME PaymentModule)
  if (viewRole === 'sponsor') {
    const isSponsorActive =
      isAdmin ||
      (sponsorSubscription?.status === 'active' &&
        (!sponsorSubscription.endIso ||
          new Date(sponsorSubscription.endIso).getTime() > Date.now()));

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {isAdmin && (
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06] border border-black/8 dark:border-white/10">
            <button
              type="button"
              onClick={() => setAdminViewRole('student')}
              className="min-h-[36px] px-4 rounded-xl text-xs font-semibold cursor-pointer text-[#5E5B55] dark:text-[#A8A49E]"
            >
              Offres Élèves
            </button>
            <button
              type="button"
              onClick={() => setAdminViewRole('sponsor')}
              className="min-h-[36px] px-4 rounded-xl text-xs font-semibold cursor-pointer bg-[#E86F2C] text-white"
            >
              Offres Sponsors (13)
            </button>
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">
              Offres Sponsors &amp; Partenaires (Côte d&apos;Ivoire)
            </h1>
            <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
              Chaque pack affiche sa durée, ses limites, ses fonctionnalités, ses avantages et les moyens de paiement acceptés.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {onContactAdmin && (
              <button
                type="button"
                onClick={onContactAdmin}
                className="min-h-[44px] px-4 rounded-2xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4 text-[#E86F2C]" />
                <span>Contacter l&apos;administrateur</span>
              </button>
            )}
            {isSponsorActive && onGoToSponsorSpace && (
              <button
                type="button"
                onClick={onGoToSponsorSpace}
                className="min-h-[44px] px-5 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Megaphone className="w-4 h-4" />
                <span>Mon Espace Sponsor</span>
              </button>
            )}
          </div>
        </div>

        {/* Sponsor Active Status Banner */}
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <CalendarClock className="w-6 h-6 text-[#E86F2C] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-medium text-[#5E5B55] dark:text-[#A8A49E]">
                Statut sponsor actuel
              </p>
              {isSponsorActive && sponsorSubscription ? (
                <>
                  <p className="text-lg font-bold flex items-center gap-2">
                    <span>{sponsorSubscription.offerTitle}</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  </p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                    Valable jusqu&apos;au {sponsorEndDateStr} · Blocs inclus :{' '}
                    {sponsorSubscription.blocks.map((b) => SPONSOR_BLOCK_LABELS[b]).join(', ')}
                    {sponsorSubscription.maxCampaignsPerSub
                      ? ` · Limite : ${sponsorSubscription.maxCampaignsPerSub} publication(s)`
                      : ''}
                    {sponsorSubscription.isFreeExchange ? ' · Partenariat échange sans argent' : ''}
                  </p>
                  {sponsorSubscription.limitsSummary && (
                    <p className="text-[11px] text-[#E86F2C] mt-0.5">
                      {sponsorSubscription.limitsSummary}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-lg font-bold">Aucun pack sponsor actif</p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                    Choisis une offre (1 à 11) ci-dessous, copie le numéro de dépôt et envoie ta capture Mobile Money pour débloquer ton Espace Sponsor.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* 13 Sponsor & Partner Offers Grid */}
        <section>
          <h2 className="font-display text-lg font-semibold mb-3">
            Les 13 formules Sponsors &amp; Partenaires actives en Côte d&apos;Ivoire
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeSponsorOffers.map((offer) => {
              const isSelected = !offer.isPartnerContactOnly && offer.id === selectedOfferId;
              const acceptedNets = getOfferNetworks(offer.allowedNetworkIds);
              return (
                <div
                  key={offer.id}
                  onClick={() => {
                    if (!offer.isPartnerContactOnly) {
                      setSelectedOfferId(offer.id);
                    }
                  }}
                  className={`rounded-3xl p-5 border transition-all flex flex-col justify-between ${
                    offer.isPartnerContactOnly
                      ? 'border-[#E86F2C]/40 bg-[#E86F2C]/5 dark:bg-[#E86F2C]/10'
                      : isSelected
                      ? 'border-[#E86F2C] bg-[#E86F2C]/8 dark:bg-[#E86F2C]/12 shadow-sm cursor-pointer'
                      : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/50 cursor-pointer'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-display font-bold text-base">
                        {offer.number}. {offer.title}
                      </span>
                      <span className="font-mono text-sm font-bold text-[#E86F2C] tabular-nums shrink-0 text-right">
                        {offer.priceLabel}
                      </span>
                    </div>

                    <div className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                      <span>
                        <strong>Durée :</strong> {offer.durationDays} jour{offer.durationDays > 1 ? 's' : ''}
                      </span>
                      <span>
                        <strong>Limite :</strong>{' '}
                        {(offer.maxCampaignsPerSub || 1) >= 99
                          ? 'Illimitée'
                          : `${offer.maxCampaignsPerSub || 1} pub`}
                      </span>
                    </div>

                    {offer.limitsSummary && (
                      <p className="text-[11px] font-medium text-[#E86F2C] bg-[#E86F2C]/10 rounded-lg px-2.5 py-1.5">
                        {offer.limitsSummary}
                      </p>
                    )}

                    <p className="text-xs sm:text-sm text-[#2C2A27] dark:text-[#E7E4DE] leading-snug">
                      <strong className="text-[11px] uppercase tracking-wide text-[#5E5B55] dark:text-[#A8A49E] block mb-0.5">
                        Avantages :
                      </strong>
                      {offer.advantages}
                    </p>

                    <div>
                      <p className="text-[11px] font-semibold text-[#5E5B55] dark:text-[#A8A49E] mb-1">
                        Fonctionnalités incluses :
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {offer.blocks.map((b) => (
                          <span
                            key={b}
                            className="text-[11px] px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/10 text-[#3F3D39] dark:text-[#D0CCC4]"
                          >
                            {SPONSOR_BLOCK_LABELS[b]}
                          </span>
                        ))}
                      </div>
                    </div>

                    {!offer.isPartnerContactOnly && acceptedNets.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[11px] font-semibold text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1 mb-1">
                          <CreditCard className="w-3 h-3 text-[#E86F2C]" />
                          <span>Moyens de paiement acceptés :</span>
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {acceptedNets.map((net) => (
                            <span
                              key={net.id}
                              className="text-[10px] font-medium px-2 py-0.5 rounded-md border border-black/10 dark:border-white/15 bg-black/[0.02] dark:bg-white/[0.04]"
                            >
                              {net.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {(offer.negotiable || offer.negotiationNote || offer.whatsappContact) && (
                      <div className="rounded-xl bg-amber-500/8 border border-amber-500/20 p-2.5 text-[11px] space-y-1">
                        {offer.negotiable && (
                          <p className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                            <Handshake className="w-3.5 h-3.5" /> Négociation &amp; discussion ouvertes
                          </p>
                        )}
                        {offer.negotiationNote && (
                          <p className="text-[#5E5B55] dark:text-[#A8A49E]">{offer.negotiationNote}</p>
                        )}
                        {offer.whatsappContact && (
                          <a
                            href={`https://wa.me/${offer.whatsappContact.replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour, je souhaite discuter de l'offre sponsor "${offer.title}" sur YAKO.`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Phone className="w-3 h-3" /> WhatsApp responsable : {offer.whatsappContact}
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-black/8 dark:border-white/10 space-y-2">
                    {offer.isPartnerContactOnly ? (
                      <button
                        type="button"
                        onClick={() => setContactOffer(offer)}
                        className="w-full min-h-[42px] px-4 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Contacter l&apos;administrateur</span>
                      </button>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs font-medium">
                        <span className="text-[#5E5B55] dark:text-[#A8A49E] truncate">
                          {acceptedNets.map((n) => n.name.split(' ')[0]).join(' · ') || 'Mobile Money'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedOfferId(offer.id);
                            scrollToPayment();
                          }}
                          className={`font-semibold shrink-0 cursor-pointer ${
                            isSelected ? 'text-[#E86F2C]' : 'hover:text-[#E86F2C]'
                          }`}
                        >
                          {isSelected ? 'Sélectionné · Payer ↓' : 'Choisir & payer'}
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openNegotiationModal({
                          kind: 'sponsor',
                          title: offer.title,
                          basePriceLabel: offer.priceLabel,
                          negotiationNote: offer.negotiationNote,
                          whatsappContact: offer.whatsappContact,
                        });
                      }}
                      className="w-full min-h-[34px] px-3 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Handshake className="w-3.5 h-3.5 text-[#E86F2C]" />
                      <span>Discuter / Négocier avec l&apos;admin</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SAME Reusable Payment Module for Sponsor Offers 1-11 */}
        {payableSponsorOffers.length > 0 && (
          <PaymentModule
            profile={profile}
            offers={offers}
            sponsorOffers={effectiveSponsorOffers}
            networks={networks}
            selectedOfferId={selectedOfferId}
            onSelectOfferId={setSelectedOfferId}
            userRequests={userRequests}
            pendingCount={pendingCount}
            appConfig={appConfig}
            onContactAdmin={onContactAdmin}
          />
        )}

        <PartnerContactModal
          isOpen={Boolean(contactOffer)}
          onClose={() => setContactOffer(null)}
          profile={profile}
          offer={contactOffer}
          appConfig={appConfig}
        />

        {negTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#1E1E1C] border border-black/10 dark:border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#E86F2C]">Discussion &amp; Négociation</p>
                  <h3 className="font-display text-lg font-bold">{negTarget.title}</h3>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                    Tarif affiché : {negTarget.basePriceLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNegTarget(null)}
                  className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {negTarget.negotiationNote && (
                <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-3 text-xs">
                  {negTarget.negotiationNote}
                </div>
              )}

              {(negTarget.whatsappContact || appConfig?.adminWhatsapp) && (
                <a
                  href={`https://wa.me/${(negTarget.whatsappContact || appConfig?.adminWhatsapp || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour, je souhaite discuter de l'offre "${negTarget.title}" sur YAKO.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Phone className="w-4 h-4" />
                  <span>Discuter directement sur WhatsApp privé</span>
                </a>
              )}

              <form onSubmit={handleSubmitNegotiation} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Budget ou prix proposé (FCFA ou échange)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex : 35 000 F ou partenariat matériel"
                    value={negProposedPrice}
                    onChange={(e) => setNegProposedPrice(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ton WhatsApp (optionnel)</label>
                  <input
                    type="text"
                    placeholder="+225 07..."
                    value={negWhatsapp}
                    onChange={(e) => setNegWhatsapp(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ton message à l&apos;admin *</label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Explique ta proposition ou pose tes questions sur les avantages..."
                    value={negMessage}
                    onChange={(e) => setNegMessage(e.target.value)}
                    className="w-full p-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
                {negFeedback && (
                  <div
                    className={`rounded-xl p-3 text-xs ${
                      negFeedback.type === 'error'
                        ? 'bg-red-500/10 text-red-700 dark:text-red-300'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {negFeedback.text}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={negSending}
                  className="w-full min-h-[44px] rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{negSending ? 'Envoi...' : 'Envoyer ma proposition'}</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // STUDENT VIEW
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      {isAdmin && (
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06] border border-black/8 dark:border-white/10">
          <button
            type="button"
            onClick={() => setAdminViewRole('student')}
            className="min-h-[36px] px-4 rounded-xl text-xs font-semibold cursor-pointer bg-[#E86F2C] text-white"
          >
            Offres Élèves
          </button>
          <button
            type="button"
            onClick={() => setAdminViewRole('sponsor')}
            className="min-h-[36px] px-4 rounded-xl text-xs font-semibold cursor-pointer text-[#5E5B55] dark:text-[#A8A49E]"
          >
            Offres Sponsors (13)
          </button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Abonnement YAKO</h1>
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
            Choisis ton pass, consulte les moyens de paiement affichés, copie le numéro et envoie ta capture.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onContactAdmin && (
            <button
              type="button"
              onClick={onContactAdmin}
              className="min-h-[44px] px-4 py-2 rounded-2xl border border-[#E86F2C]/40 bg-[#E86F2C]/10 hover:bg-[#E86F2C]/15 text-[#E86F2C] text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Contacter l&apos;administrateur</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenGuide}
            className="min-h-[44px] px-4 py-2 rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-[#1E1E1C] hover:bg-black/5 dark:hover:bg-white/5 text-sm font-medium flex items-center gap-2 cursor-pointer"
          >
            <BookOpenCheck className="w-4 h-4 text-[#E86F2C]" />
            <span>Revoir le guide (5 bulles)</span>
          </button>
        </div>
      </div>

      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <CalendarClock className="w-6 h-6 text-[#E86F2C] shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-medium text-[#5E5B55] dark:text-[#A8A49E]">
              Statut actuel
            </p>
            {profile.subscriptionStatus === 'active' ? (
              <>
                <p className="text-lg font-bold flex items-center gap-2">
                  <span>{profile.activeOfferTitle || 'Pass Actif'}</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                </p>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5 tabular-nums">
                  Valable jusqu&apos;au {endDateStr} · {formatHoursPerDay(profile.dailyMinutesLimit)} ·{' '}
                  {profile.photoLimitPerDay} photos/j
                  {profile.voiceEnabled ? ' · Vocal actif' : ''}
                  {profile.webSearchLimitPerDay > 0
                    ? ` · Recherche web ${profile.webSearchLimitPerDay}/j`
                    : ''}
                </p>
              </>
            ) : (
              <>
                <p className="text-lg font-bold">Aucun abonnement actif</p>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                  Sélectionne une offre ci-dessous, copie le numéro affiché puis envoie ta capture Mobile Money.
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      <section>
        <h2 className="font-display text-lg font-semibold mb-3">Les pass élèves disponibles</h2>
        {activeOffers.length === 0 ? (
          <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
            Les offres sont en cours de mise en ligne par l&apos;administrateur. Reviens dans un instant.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeOffers.map((offer) => {
              const pricePerDay = Math.round(offer.priceFcfa / Math.max(1, offer.durationDays));
              const isSelected = offer.id === selectedOfferId;
              const acceptedNets = getOfferNetworks(offer.allowedNetworkIds);
              return (
                <div
                  key={offer.id}
                  onClick={() => setSelectedOfferId(offer.id)}
                  className={`text-left rounded-3xl p-5 border transition-all flex flex-col justify-between cursor-pointer ${
                    isSelected
                      ? 'border-[#E86F2C] bg-[#E86F2C]/8 dark:bg-[#E86F2C]/12 shadow-sm'
                      : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/50'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2 mb-2">
                      <span className="font-display font-bold text-base">{offer.title}</span>
                      <span className="font-mono text-xl font-bold text-[#E86F2C] tabular-nums shrink-0">
                        {offer.priceFcfa} F
                      </span>
                    </div>

                    <div className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex flex-wrap items-center gap-x-2 gap-y-1 mb-3 tabular-nums">
                      <span>Durée : {offer.durationDays} j</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatHoursPerDay(offer.dailyMinutes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{pricePerDay} F/jour</span>
                    </div>

                    <p className="text-sm text-[#2C2A27] dark:text-[#E7E4DE] leading-snug mb-3">
                      {offer.featuresSummary}
                    </p>

                    {acceptedNets.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-[#5E5B55] dark:text-[#A8A49E] flex items-center gap-1 mb-1">
                          <CreditCard className="w-3 h-3 text-[#E86F2C]" />
                          <span>Payer par :</span>
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {acceptedNets.map((net) => (
                            <span
                              key={net.id}
                              className="text-[10px] font-medium px-2 py-0.5 rounded-md border border-black/10 dark:border-white/15 bg-black/[0.02] dark:bg-white/[0.04]"
                            >
                              {net.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {(offer.negotiable || offer.negotiationNote || offer.whatsappContact) && (
                      <div className="mt-3 rounded-xl bg-amber-500/8 border border-amber-500/20 p-2.5 text-[11px] space-y-1">
                        {offer.negotiable && (
                          <p className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                            <Handshake className="w-3.5 h-3.5" /> Discussion / négociation possible
                          </p>
                        )}
                        {offer.negotiationNote && (
                          <p className="text-[#5E5B55] dark:text-[#A8A49E]">{offer.negotiationNote}</p>
                        )}
                        {offer.whatsappContact && (
                          <a
                            href={`https://wa.me/${offer.whatsappContact.replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour, je me renseigne sur le pass "${offer.title}" sur YAKO.`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Phone className="w-3 h-3" /> WhatsApp : {offer.whatsappContact}
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-black/8 dark:border-white/10 space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-[#5E5B55] dark:text-[#A8A49E] tabular-nums">
                        {offer.photoLimit} photos/j
                        {offer.voiceEnabled ? ' · Vocal' : ''}
                        {offer.webSearchPerDay > 0 ? ` · Web ${offer.webSearchPerDay}/j` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedOfferId(offer.id);
                          scrollToPayment();
                        }}
                        className={`font-semibold cursor-pointer ${
                          isSelected ? 'text-[#E86F2C]' : 'hover:text-[#E86F2C]'
                        }`}
                      >
                        {isSelected ? 'Sélectionné · Payer ↓' : 'Choisir'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openNegotiationModal({
                          kind: 'student',
                          title: offer.title,
                          basePriceLabel: `${offer.priceFcfa} F`,
                          negotiationNote: offer.negotiationNote,
                          whatsappContact: offer.whatsappContact,
                        });
                      }}
                      className="w-full min-h-[34px] px-3 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Handshake className="w-3.5 h-3.5 text-[#E86F2C]" />
                      <span>Discuter / Négocier</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {activeOffers.length > 0 && (
        <PaymentModule
          profile={profile}
          offers={offers}
          networks={networks}
          selectedOfferId={selectedOfferId}
          onSelectOfferId={setSelectedOfferId}
          userRequests={userRequests}
          pendingCount={pendingCount}
          appConfig={appConfig}
          onContactAdmin={onContactAdmin}
        />
      )}

      {negTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#1E1E1C] border border-black/10 dark:border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#E86F2C]">Discussion &amp; Négociation</p>
                <h3 className="font-display text-lg font-bold">{negTarget.title}</h3>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                  Tarif affiché : {negTarget.basePriceLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNegTarget(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {negTarget.negotiationNote && (
              <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-3 text-xs">
                {negTarget.negotiationNote}
              </div>
            )}

            {(negTarget.whatsappContact || appConfig?.adminWhatsapp) && (
              <a
                href={`https://wa.me/${(negTarget.whatsappContact || appConfig?.adminWhatsapp || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour, je souhaite discuter du pass "${negTarget.title}" sur YAKO.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[42px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4" />
                <span>Discuter directement sur WhatsApp privé</span>
              </a>
            )}

            <form onSubmit={handleSubmitNegotiation} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Budget ou tarif proposé (optionnel)
                </label>
                <input
                  type="text"
                  placeholder="Ex : Groupe de 5 élèves à..."
                  value={negProposedPrice}
                  onChange={(e) => setNegProposedPrice(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ton WhatsApp (optionnel)</label>
                <input
                  type="text"
                  placeholder="+225 07..."
                  value={negWhatsapp}
                  onChange={(e) => setNegWhatsapp(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ton message à l&apos;admin *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Explique ta demande ou ta question..."
                  value={negMessage}
                  onChange={(e) => setNegMessage(e.target.value)}
                  className="w-full p-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
              </div>
              {negFeedback && (
                <div
                  className={`rounded-xl p-3 text-xs ${
                    negFeedback.type === 'error'
                      ? 'bg-red-500/10 text-red-700 dark:text-red-300'
                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {negFeedback.text}
                </div>
              )}
              <button
                type="submit"
                disabled={negSending}
                className="w-full min-h-[44px] rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{negSending ? 'Envoi...' : 'Envoyer ma proposition'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
