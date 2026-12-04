import React, { useState } from 'react';
import { X, Send, MessageSquare, Bot, CheckCircle2, Phone } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { AppConfig, SponsorOffer, UserProfile } from '../types';

interface PartnerContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  offer: SponsorOffer | null;
  appConfig: AppConfig | null;
}

interface InquiryFields {
  contactName: string;
  company: string;
  commune: string;
  promotionGoal: string;
  budget: string;
  duration: string;
  whatsapp: string;
}

export const PartnerContactModal: React.FC<PartnerContactModalProps> = ({
  isOpen,
  onClose,
  profile,
  offer,
  appConfig,
}) => {
  const adminPresent = Boolean(appConfig?.adminPresent);

  // Direct Admin Chat state (when adminPresent === true)
  const [directMsg, setDirectMsg] = useState('');
  const [directSent, setDirectSent] = useState(false);
  const [sendingDirect, setSendingDirect] = useState(false);

  // Reception Agent state (when adminPresent === false)
  const [agentHistory, setAgentHistory] = useState<Array<{ role: 'user' | 'model'; text: string }>>([
    {
      role: 'model',
      text: `Bonjour ${profile.displayName || 'cher partenaire'} ! Je suis l'agent d'accueil de YAKO. Pour transmettre votre demande (${offer?.title || 'Partenariat'}) à l'administrateur, indiquez-moi votre nom, votre entreprise, votre commune, ce que vous souhaitez promouvoir, votre budget, la durée et votre numéro WhatsApp. Note : seul l'administrateur confirme les tarifs et la disponibilité.`,
    },
  ]);
  const [agentInput, setAgentInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [fields, setFields] = useState<InquiryFields>({
    contactName: profile.displayName || '',
    company: '',
    commune: '',
    promotionGoal: offer?.title || '',
    budget: '',
    duration: '',
    whatsapp: '',
  });
  const [agentSummary, setAgentSummary] = useState('');
  const [submittedInquiry, setSubmittedInquiry] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSendDirectToAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = directMsg.trim();
    if (!clean) return;
    setSendingDirect(true);
    setErrorMsg(null);
    try {
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const inqId = `inq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const fullText = `[Offre : ${offer?.title || 'Partenaire'}] ${clean}`;
      const batch = writeBatch(db);

      batch.set(
        doc(db, 'privateThreads', profile.uid),
        {
          userId: profile.uid,
          userName: profile.displayName || 'Sponsor',
          lastMessage: fullText.slice(0, 480),
          unreadForAdmin: true,
          unreadForUser: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(db, 'privateThreads', profile.uid, 'messages', msgId), {
        id: msgId,
        threadUserId: profile.uid,
        senderId: profile.uid,
        senderRole: 'user',
        text: fullText.slice(0, 1950),
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'sponsorInquiries', inqId), {
        id: inqId,
        userId: profile.uid,
        contactName: fields.contactName || profile.displayName || 'Sponsor',
        company: fields.company || 'Non précisée',
        commune: fields.commune || 'Non précisée',
        promotionGoal: offer?.title || 'Partenariat',
        budget: fields.budget || 'À discuter avec l\'admin',
        duration: fields.duration || 'À définir',
        whatsapp: fields.whatsapp || '',
        summary: fullText.slice(0, 950),
        status: 'new',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setDirectSent(true);
      setDirectMsg('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `privateThreads/${profile.uid}`);
      setErrorMsg('Impossible d\'envoyer le message pour le moment.');
    } finally {
      setSendingDirect(false);
    }
  };

  const handleSendToAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = agentInput.trim();
    if (!clean || agentLoading) return;
    setErrorMsg(null);
    const nextHistory = [...agentHistory, { role: 'user' as const, text: clean }];
    setAgentHistory(nextHistory);
    setAgentInput('');
    setAgentLoading(true);

    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/sponsors/reception-agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          history: nextHistory.slice(-8),
          currentFields: fields,
          message: clean,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'L\'agent d\'accueil est momentanément indisponible.');

      const updatedFields: InquiryFields = {
        contactName: data.extracted?.contactName || fields.contactName,
        company: data.extracted?.company || fields.company,
        commune: data.extracted?.commune || fields.commune,
        promotionGoal: data.extracted?.promotionGoal || fields.promotionGoal,
        budget: data.extracted?.budget || fields.budget,
        duration: data.extracted?.duration || fields.duration,
        whatsapp: data.extracted?.whatsapp || fields.whatsapp,
      };
      setFields(updatedFields);
      if (data.summary) setAgentSummary(data.summary);

      setAgentHistory((prev) => [...prev, { role: 'model', text: data.reply }]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur de communication.');
    } finally {
      setAgentLoading(false);
    }
  };

  const handleSaveInquiryToAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fields.contactName.trim() || !fields.whatsapp.trim()) {
      setErrorMsg('Indique au moins ton nom et ton numéro WhatsApp pour que l\'admin te réponde.');
      return;
    }
    setSendingDirect(true);
    setErrorMsg(null);
    try {
      const inqId = `inq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const summaryText =
        agentSummary ||
        `${fields.contactName} (${fields.company || 'Entreprise'} · ${fields.commune || 'Abidjan'}) souhaite promouvoir : ${fields.promotionGoal}. Budget : ${fields.budget || 'À préciser'}, Durée : ${fields.duration || 'À préciser'}, WhatsApp : ${fields.whatsapp}.`;

      const batch = writeBatch(db);
      batch.set(doc(db, 'sponsorInquiries', inqId), {
        id: inqId,
        userId: profile.uid,
        contactName: fields.contactName.trim().slice(0, 120),
        company: fields.company.trim().slice(0, 120),
        commune: fields.commune.trim().slice(0, 100),
        promotionGoal: fields.promotionGoal.trim().slice(0, 400),
        budget: fields.budget.trim().slice(0, 100),
        duration: fields.duration.trim().slice(0, 100),
        whatsapp: fields.whatsapp.trim().slice(0, 40),
        summary: summaryText.slice(0, 950),
        status: 'new',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'privateThreads', profile.uid),
        {
          userId: profile.uid,
          userName: fields.contactName.trim().slice(0, 120),
          lastMessage: `[Boîte Sponsors] ${summaryText.slice(0, 400)}`,
          unreadForAdmin: true,
          unreadForUser: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(db, 'privateThreads', profile.uid, 'messages', msgId), {
        id: msgId,
        threadUserId: profile.uid,
        senderId: profile.uid,
        senderRole: 'user',
        text: `[Demande Partenaire — ${offer?.title || 'Sur mesure'}]\n${summaryText}`.slice(0, 1950),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setSubmittedInquiry(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'sponsorInquiries');
      setErrorMsg('Impossible d\'enregistrer votre demande.');
    } finally {
      setSendingDirect(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#FAF8F4] dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10 shadow-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#E86F2C]">
              {offer ? `${offer.number}. ${offer.title}` : 'Partenariat YAKO'}
            </p>
            <h2 className="font-display text-xl font-bold mt-0.5">
              {adminPresent ? 'Message direct à l\'administrateur' : 'Agent d\'accueil Partenaires YAKO'}
            </h2>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-1">
              {adminPresent
                ? 'L\'administrateur est actuellement présent : ton message arrive directement dans sa boîte prioritaire.'
                : 'L\'administrateur est absent pour le moment. Notre agent d\'accueil prépare ta fiche pour la Boîte Sponsors (aucun tarif ni disponibilité n\'est garanti avant réponse de l\'admin).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {adminPresent ? (
          directSent ? (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-5 text-center space-y-3">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="font-semibold text-sm">Message envoyé directement à l&apos;administrateur !</p>
              <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                Tu peux suivre sa réponse dans l&apos;onglet Aide &amp; Messages.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer"
              >
                Fermer
              </button>
            </div>
          ) : (
            <form onSubmit={handleSendDirectToAdmin} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Nom / Entreprise"
                  value={fields.company}
                  onChange={(e) => setFields((f) => ({ ...f, company: e.target.value }))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#161615] text-sm"
                />
                <input
                  type="tel"
                  placeholder="Numéro WhatsApp (ex : +225 07...)"
                  value={fields.whatsapp}
                  onChange={(e) => setFields((f) => ({ ...f, whatsapp: e.target.value }))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#161615] text-sm font-mono"
                />
              </div>
              <textarea
                rows={4}
                required
                placeholder="Décris ton projet, ta commune, ton budget et la durée souhaitée..."
                value={directMsg}
                onChange={(e) => setDirectMsg(e.target.value)}
                className="w-full p-3 rounded-2xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#161615] text-sm"
              />
              {errorMsg && <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}
              <button
                type="submit"
                disabled={sendingDirect || !directMsg.trim()}
                className="w-full min-h-[46px] rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{sendingDirect ? 'Envoi...' : 'Envoyer directement à l\'administrateur'}</span>
              </button>
            </form>
          )
        ) : submittedInquiry ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-5 text-center space-y-3">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <p className="font-semibold text-sm">Demande enregistrée dans la Boîte Sponsors !</p>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
              L&apos;administrateur étudiera votre projet et vous recontactera sur WhatsApp ou via la messagerie YAKO.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer"
            >
              Terminer
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Chat avec l'Agent d'accueil */}
            <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#161615] p-3.5 max-h-56 overflow-y-auto space-y-2.5">
              {agentHistory.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm ${
                      m.role === 'user'
                        ? 'bg-[#E86F2C] text-white'
                        : 'bg-[#FAF8F4] dark:bg-[#242422] border border-black/8 dark:border-white/10'
                    }`}
                  >
                    {m.role === 'model' && (
                      <p className="text-[10px] font-semibold text-[#E86F2C] flex items-center gap-1 mb-0.5">
                        <Bot className="w-3 h-3" /> Agent d&apos;accueil YAKO
                      </p>
                    )}
                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleSendToAgent} className="flex gap-2">
              <input
                type="text"
                value={agentInput}
                onChange={(e) => setAgentInput(e.target.value)}
                placeholder="Réponds à l'agent (ex : Je suis Koné de Cocody, budget 150 000 F...)"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#161615] text-sm"
              />
              <button
                type="submit"
                disabled={agentLoading || !agentInput.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{agentLoading ? '...' : 'Parler'}</span>
              </button>
            </form>

            {/* Fiche structurée envoyée à l'admin */}
            <form
              onSubmit={handleSaveInquiryToAdmin}
              className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#161615] p-4 space-y-3"
            >
              <p className="text-xs font-semibold text-[#5E5B55] dark:text-[#A8A49E]">
                Fiche à transmettre à la Boîte Sponsors (complète ou ajuste si besoin)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  placeholder="Nom complet *"
                  value={fields.contactName}
                  onChange={(e) => setFields((f) => ({ ...f, contactName: e.target.value }))}
                  className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm"
                />
                <input
                  type="text"
                  placeholder="Entreprise / Marque"
                  value={fields.company}
                  onChange={(e) => setFields((f) => ({ ...f, company: e.target.value }))}
                  className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm"
                />
                <input
                  type="text"
                  placeholder="Commune (ex : Cocody)"
                  value={fields.commune}
                  onChange={(e) => setFields((f) => ({ ...f, commune: e.target.value }))}
                  className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm"
                />
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-[#E86F2C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    placeholder="WhatsApp *"
                    value={fields.whatsapp}
                    onChange={(e) => setFields((f) => ({ ...f, whatsapp: e.target.value }))}
                    className="w-full min-h-[40px] pl-8 pr-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm font-mono"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Budget estimé"
                  value={fields.budget}
                  onChange={(e) => setFields((f) => ({ ...f, budget: e.target.value }))}
                  className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm"
                />
                <input
                  type="text"
                  placeholder="Durée souhaitée"
                  value={fields.duration}
                  onChange={(e) => setFields((f) => ({ ...f, duration: e.target.value }))}
                  className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm"
                />
              </div>
              <input
                type="text"
                placeholder="Ce que vous souhaitez promouvoir"
                value={fields.promotionGoal}
                onChange={(e) => setFields((f) => ({ ...f, promotionGoal: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#1E1E1C] text-xs sm:text-sm"
              />
              {errorMsg && <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}
              <button
                type="submit"
                disabled={sendingDirect}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {sendingDirect ? 'Enregistrement...' : 'Transmettre ma demande à l\'administrateur'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
