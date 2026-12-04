import React, { useState } from 'react';
import { HelpCircle, MessageSquareLock, Send, BookOpenCheck } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { PrivateMessage, UserProfile } from '../types';

interface HelpMessagesPageProps {
  profile: UserProfile;
  messages: PrivateMessage[];
  onOpenGuide: () => void;
}

const FAQ_ITEMS = [
  {
    q: 'Comment activer mon abonnement après un dépôt Mobile Money ?',
    a: 'Rends-toi dans Abonnement, copie le numéro du réseau choisi, effectue le dépôt puis envoie le formulaire « J\'ai payé » avec ta référence et ta capture. Dès validation par l\'équipe, ton pass démarre immédiatement.',
  },
  {
    q: 'Pourquoi ma capture d\'écran est-elle refusée ou compressée ?',
    a: 'YAKO réduit automatiquement ta capture sous 150 Ko pour que l\'envoi soit rapide même avec une faible connexion. Assure-toi que la référence de transaction et le montant soient bien lisibles.',
  },
  {
    q: 'Combien de demandes en attente puis-je envoyer ?',
    a: 'Tu peux avoir jusqu\'à 3 demandes de paiement « En attente » en même temps, et chaque référence de transaction ne peut servir qu\'une seule fois.',
  },
  {
    q: 'Puis-je changer de classe ou réviser avec des PDF ?',
    a: 'Oui ! Dans Profil tu peux changer ta classe à tout moment, et dans la barre du bas tu peux importer tes cours PDF, Word, Excel ou PowerPoint.',
  },
];

export const HelpMessagesPage: React.FC<HelpMessagesPageProps> = ({
  profile,
  messages,
  onOpenGuide,
}) => {
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean) return;
    setSending(true);
    setErr(null);

    try {
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const threadRef = doc(db, 'privateThreads', profile.uid);
      const msgRef = doc(db, 'privateThreads', profile.uid, 'messages', msgId);

      const batch = writeBatch(db);
      batch.set(
        threadRef,
        {
          userId: profile.uid,
          userName: profile.displayName || 'Élève',
          lastMessage: clean.slice(0, 480),
          unreadForAdmin: true,
          unreadForUser: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(msgRef, {
        id: msgId,
        threadUserId: profile.uid,
        senderId: profile.uid,
        senderRole: 'user',
        text: clean.slice(0, 1950),
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `privateThreads/${profile.uid}/messages/${msgId}`);
      }
      setReplyText('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Erreur d\'envoi du message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Aide &amp; Support privé</h1>
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
            Questions fréquentes et messagerie directe avec l&apos;équipe YAKO.
          </p>
        </div>

        <button
          onClick={onOpenGuide}
          className="min-h-[44px] px-4 py-2 rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-[#1E1E1C] hover:bg-black/5 dark:hover:bg-white/5 text-sm font-medium flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <BookOpenCheck className="w-4 h-4 text-[#E86F2C]" />
          <span>Revoir le guide</span>
        </button>
      </div>

      {/* Private User <-> Admin Thread */}
      <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <MessageSquareLock className="w-5 h-5 text-[#E86F2C]" />
          <div>
            <h2 className="font-display text-lg font-semibold">Messagerie privée avec l&apos;administration</h2>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
              Cet échange est strictement privé entre toi et l&apos;administrateur YAKO.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-4 max-h-80 overflow-y-auto space-y-3">
          {messages.length === 0 ? (
            <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] text-center py-6">
              Aucun message pour le moment. Tu peux écrire ici pour poser une question sur ton abonnement ou ton compte.
            </p>
          ) : (
            messages.map((m) => {
              const isMe = m.senderRole === 'user';
              return (
                <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm ${
                      isMe
                        ? 'bg-[#E86F2C] text-white'
                        : 'bg-white dark:bg-[#242422] border border-black/10 dark:border-white/10'
                    }`}
                  >
                    <p className="text-[11px] opacity-75 mb-0.5 font-medium">
                      {isMe ? 'Toi' : 'Administration YAKO'}
                    </p>
                    <p className="whitespace-pre-wrap">{m.text}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSendReply} className="flex gap-2">
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Écrire un message privé à l'administrateur..."
            className="flex-1 min-h-[46px] px-4 rounded-2xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm focus:outline-none focus:ring-2 focus:ring-[#E86F2C]"
          />
          <button
            type="submit"
            disabled={sending || !replyText.trim()}
            className="min-h-[46px] px-5 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Envoyer</span>
          </button>
        </form>
        {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
      </section>

      {/* FAQ */}
      <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-[#E86F2C]" />
          <h2 className="font-display text-lg font-semibold">Questions fréquentes</h2>
        </div>
        <div className="divide-y divide-black/10 dark:divide-white/10">
          {FAQ_ITEMS.map((item, idx) => (
            <div key={idx} className="py-3.5 space-y-1">
              <h3 className="font-semibold text-sm">{item.q}</h3>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
