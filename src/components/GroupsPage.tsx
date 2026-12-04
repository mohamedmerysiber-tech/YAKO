import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Flag,
  Lock,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  Group,
  GroupAlert,
  GroupBan,
  GroupMember,
  GroupMessage,
  UserProfile,
} from '../types';

interface GroupsPageProps {
  profile: UserProfile;
  isAdmin?: boolean;
}

const REPORT_REASONS = [
  'Insulte ou harcèlement',
  'Partage de numéro, adresse ou lien',
  'Contenu violent, sexuel ou drogue',
  'Autre comportement non adapté',
];

export const GroupsPage: React.FC<GroupsPageProps> = ({ profile, isAdmin = false }) => {
  const [banRecord, setBanRecord] = useState<GroupBan | null>(null);
  const [memberships, setMemberships] = useState<GroupMember[]>([]);
  const [groupsById, setGroupsById] = useState<Record<string, Group>>({});
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [groupAlerts, setGroupAlerts] = useState<GroupAlert[]>([]);

  const [msgText, setMsgText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [reportingMsg, setReportingMsg] = useState<GroupMessage | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reporting, setReporting] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const isEligibleLevel =
    isAdmin ||
    (profile.role === 'student' &&
      (profile.level === 'Secondaire' || profile.level === 'Supérieur'));

  // 1. Listen to global ban status for this user (non-admin only)
  useEffect(() => {
    if (!isEligibleLevel || isAdmin) {
      setBanRecord(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'groupBans', profile.uid),
      (snap) => {
        setBanRecord(snap.exists() ? (snap.data() as GroupBan) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `groupBans/${profile.uid}`)
    );
    return () => unsub();
  }, [profile.uid, isEligibleLevel, isAdmin]);

  // 2. Listen to user's own group memberships OR all groups if Admin
  useEffect(() => {
    if (!isEligibleLevel) return;
    if (isAdmin) {
      const unsub = onSnapshot(
        query(collection(db, 'groups'), orderBy('createdAt', 'desc')),
        (snap) => {
          const allGroups = snap.docs.map((d) => d.data() as Group);
          const map: Record<string, Group> = {};
          const virtualMemberships: GroupMember[] = [];
          for (const g of allGroups) {
            map[g.id] = g;
            virtualMemberships.push({
              id: `${g.id}_${profile.uid}`,
              groupId: g.id,
              userId: profile.uid,
              userName: profile.displayName || 'Administrateur YAKO',
              userClassName: 'Admin',
              space: g.space,
              inviteReason: 'Accès Administrateur Illimité',
              status: 'accepted',
              mutedUntilIso: '',
              createdAt: g.createdAt,
              updatedAt: g.updatedAt,
            });
          }
          setGroupsById(map);
          setMemberships(virtualMemberships);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'groups')
      );
      return () => unsub();
    }

    const q = query(
      collection(db, 'groupMembers'),
      where('userId', '==', profile.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as GroupMember)
          .filter((m) => m.space === profile.level);
        setMemberships(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupMembers')
    );
    return () => unsub();
  }, [profile.uid, profile.level, profile.displayName, isEligibleLevel, isAdmin]);

  // 3. Load Group documents for memberships (non-admin)
  useEffect(() => {
    if (isAdmin || !isEligibleLevel || memberships.length === 0) return;
    const activeIds = Array.from(new Set(memberships.map((m) => m.groupId)));
    const unsubs: Array<() => void> = [];
    for (const gid of activeIds) {
      const unsub = onSnapshot(
        doc(db, 'groups', gid),
        (snap) => {
          if (snap.exists()) {
            const g = snap.data() as Group;
            if (g.space === profile.level) {
              setGroupsById((prev) => ({ ...prev, [gid]: g }));
            }
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `groups/${gid}`)
      );
      unsubs.push(unsub);
    }
    return () => {
      for (const u of unsubs) u();
    };
  }, [memberships, profile.level, isEligibleLevel, isAdmin]);

  const pendingInvites = useMemo(
    () => (isAdmin ? [] : memberships.filter((m) => m.status === 'invited')),
    [memberships, isAdmin]
  );

  const acceptedMemberships = useMemo(
    () => memberships.filter((m) => m.status === 'accepted'),
    [memberships]
  );

  useEffect(() => {
    if (
      acceptedMemberships.length > 0 &&
      !acceptedMemberships.some((m) => m.groupId === selectedGroupId)
    ) {
      setSelectedGroupId(acceptedMemberships[0].groupId);
    } else if (acceptedMemberships.length === 0) {
      setSelectedGroupId('');
    }
  }, [acceptedMemberships, selectedGroupId]);

  // 4. Listen to last 50 messages & active alerts in the selected group
  useEffect(() => {
    if (!selectedGroupId || (!isAdmin && banRecord)) {
      setMessages([]);
      setGroupAlerts([]);
      return;
    }

    const msgQuery = isAdmin
      ? query(
          collection(db, 'groups', selectedGroupId, 'messages'),
          orderBy('createdAt', 'asc'),
          limitToLast(50)
        )
      : query(
          collection(db, 'groups', selectedGroupId, 'messages'),
          where('hiddenByReports', '==', false),
          orderBy('createdAt', 'asc'),
          limitToLast(50)
        );
    const unsubMsgs = onSnapshot(
      msgQuery,
      (snap) => setMessages(snap.docs.map((d) => d.data() as GroupMessage)),
      (err) => handleFirestoreError(err, OperationType.LIST, `groups/${selectedGroupId}/messages`)
    );

    const alertQuery = query(
      collection(db, 'groupAlerts'),
      where('status', 'in', ['watching', 'pending', 'resolved'])
    );
    const unsubAlerts = onSnapshot(
      alertQuery,
      (snap) => {
        setGroupAlerts(
          snap.docs
            .map((d) => d.data() as GroupAlert)
            .filter((a) => a.groupId === selectedGroupId)
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupAlerts')
    );

    return () => {
      unsubMsgs();
      unsubAlerts();
    };
  }, [selectedGroupId, banRecord, isAdmin]);

  const hiddenTargetUserIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of groupAlerts) {
      if (a.status === 'pending') {
        set.add(a.targetUserId);
      }
    }
    return set;
  }, [groupAlerts]);

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (m) => isAdmin || m.senderRole === 'admin' || !hiddenTargetUserIds.has(m.senderId)
      ),
    [messages, hiddenTargetUserIds, isAdmin]
  );

  const handleRespondInvite = async (
    membership: GroupMember,
    decision: 'accepted' | 'declined'
  ) => {
    try {
      await updateDoc(doc(db, 'groupMembers', membership.id), {
        status: decision,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `groupMembers/${membership.id}`);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = msgText.trim();
    if (!clean || !selectedGroupId || sending) return;
    setSendError(null);
    setSending(true);

    try {
      const token = await auth.currentUser?.getIdToken();
      const modResp = await fetch('/api/groups/moderate-message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: clean }),
      });
      const modData = await modResp.json();
      if (!modResp.ok || modData.allowed === false) {
        setSendError(
          modData.reason ||
            modData.error ||
            'Ton message n\'a pas pu être publié par mesure de sécurité.'
        );
        setSending(false);
        return;
      }

      const msgId = `gmsg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = writeBatch(db);
      batch.set(doc(db, 'groups', selectedGroupId, 'messages', msgId), {
        id: msgId,
        groupId: selectedGroupId,
        senderId: profile.uid,
        senderName: isAdmin
          ? 'Administrateur YAKO'
          : (profile.displayName || 'Élève YAKO').slice(0, 120),
        senderRole: isAdmin ? 'admin' : 'student',
        text: clean.slice(0, 1000),
        hiddenByReports: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setMsgText('');
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Impossible d\'envoyer le message pour le moment.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingMsg || !selectedGroupId || reporting) return;
    setReporting(true);
    setReportFeedback(null);

    try {
      const reportId = `${reportingMsg.id}_${profile.uid}`;
      const existingReport = await getDoc(doc(db, 'groupReports', reportId));
      if (existingReport.exists()) {
        setReportFeedback('Tu as déjà signalé ce message.');
        setReportingMsg(null);
        setReporting(false);
        return;
      }

      // Check daily cap (max 10 reports/student/day)
      const token = await auth.currentUser?.getIdToken();
      const quotaResp = await fetch('/api/groups/check-report', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const quotaData = await quotaResp.json();
      if (!quotaResp.ok || !quotaData.allowed) {
        setReportFeedback(
          quotaData.reason || 'Tu as atteint la limite de 10 signalements aujourd\'hui.'
        );
        setReportingMsg(null);
        setReporting(false);
        return;
      }

      const alertId = `${selectedGroupId}_${reportingMsg.senderId}`;
      const alertRef = doc(db, 'groupAlerts', alertId);
      const alertSnap = await getDoc(alertRef);
      const groupObj = groupsById[selectedGroupId];

      const batch = writeBatch(db);

      batch.set(doc(db, 'groupReports', reportId), {
        id: reportId,
        groupId: selectedGroupId,
        messageId: reportingMsg.id,
        messageText: reportingMsg.text.slice(0, 1000),
        targetUserId: reportingMsg.senderId,
        targetUserName: reportingMsg.senderName.slice(0, 120),
        reporterId: profile.uid,
        reason: reportReason.slice(0, 240),
        abidjanDateKey: quotaData.abidjanDateKey,
        createdAt: serverTimestamp(),
      });

      if (!isAdmin) {
        batch.set(doc(db, 'userReportMeta', profile.uid), {
          userId: profile.uid,
          dateKey: quotaData.abidjanDateKey,
          count: Math.min(10, Number(quotaData.countToday) || 1),
          updatedAt: serverTimestamp(),
        });
      }

      if (alertSnap.exists()) {
        const prev = alertSnap.data() as GroupAlert;
        const nextReporters = prev.reporterIds.includes(profile.uid)
          ? prev.reporterIds
          : [...prev.reporterIds, profile.uid].slice(0, 50);
        const nextSamples = prev.sampleMessages.includes(reportingMsg.text)
          ? prev.sampleMessages
          : [...prev.sampleMessages, reportingMsg.text].slice(0, 15);
        const nextStatus =
          prev.status === 'resolved'
            ? prev.status
            : nextReporters.length >= 3
            ? 'pending'
            : 'watching';

        batch.update(alertRef, {
          reporterIds: nextReporters,
          sampleMessages: nextSamples,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(alertRef, {
          id: alertId,
          groupId: selectedGroupId,
          groupName: groupObj?.name || 'Groupe YAKO',
          targetUserId: reportingMsg.senderId,
          targetUserName: reportingMsg.senderName.slice(0, 120),
          reporterIds: [profile.uid],
          sampleMessages: [reportingMsg.text.slice(0, 300)],
          status: 'watching',
          actionTaken: '',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setReportFeedback(
        `Signalement enregistré (${quotaData.countToday}/10 aujourd'hui). Merci pour ta vigilance.`
      );
      setReportingMsg(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'groupReports');
      setReportFeedback('Erreur lors du signalement.');
    } finally {
      setReporting(false);
    }
  };

  if (!isEligibleLevel) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 sm:p-8 text-center space-y-3">
          <Lock className="w-10 h-10 text-[#E86F2C] mx-auto" />
          <h1 className="font-display text-xl font-bold">Groupes non disponibles pour ce profil</h1>
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] max-w-md mx-auto">
            Pour protéger les plus jeunes, les groupes sécurisés sont strictement séparés entre le Secondaire et le Supérieur, sur invitation de l&apos;administrateur uniquement.
          </p>
        </div>
      </div>
    );
  }

  if (!isAdmin && banRecord) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-3xl border border-red-500/30 bg-red-500/10 p-6 sm:p-8 text-center space-y-3">
          <Ban className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="font-display text-xl font-bold">Accès aux groupes suspendu</h1>
          <p className="text-sm text-red-700 dark:text-red-300 max-w-md mx-auto">
            L&apos;administrateur a restreint ton accès aux groupes YAKO.
            {banRecord.reason ? ` Motif : ${banRecord.reason}` : ''}
          </p>
        </div>
      </div>
    );
  }

  const activeGroup = selectedGroupId ? groupsById[selectedGroupId] : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Welcome Safety Bubble */}
      <div className="rounded-3xl border border-[#E86F2C]/35 bg-[#E86F2C]/10 p-4 sm:p-5 flex items-start gap-3">
        <ShieldCheck className="w-6 h-6 text-[#E86F2C] shrink-0 mt-0.5" />
        <div>
          <p className="font-display font-bold text-sm sm:text-base">
            {isAdmin
              ? 'Groupes sécurisés YAKO · Accès Administrateur Illimité (Secondaire & Supérieur)'
              : `Groupes sécurisés YAKO · Espace ${profile.level}`}
          </p>
          <p className="text-xs sm:text-sm text-[#2C2A27] dark:text-[#E7E4DE] mt-0.5">
            Les groupes sont créés par l&apos;admin, tu es invité, tout est surveillé. Texte uniquement : aucun lien, numéro de téléphone, adresse ou photo autorisé.
          </p>
        </div>
      </div>

      {/* Pending Invitations */}
      {pendingInvites.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Invitations en attente</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {pendingInvites.map((inv) => {
              const g = groupsById[inv.groupId];
              return (
                <div
                  key={inv.id}
                  className="rounded-3xl border border-[#E86F2C]/40 bg-white dark:bg-[#1E1E1C] p-5 space-y-3"
                >
                  <div>
                    <span className="text-[11px] font-semibold text-[#E86F2C]">
                      Invitation · Espace {inv.space}
                    </span>
                    <h3 className="font-display font-bold text-base">
                      {g?.name || 'Groupe d\'étude YAKO'}
                    </h3>
                    {g?.description && (
                      <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-1">
                        {g.description}
                      </p>
                    )}
                    <p className="text-xs bg-black/[0.04] dark:bg-white/[0.05] rounded-xl p-2.5 mt-2">
                      <strong>Raison de l&apos;invitation :</strong>{' '}
                      {inv.inviteReason || 'Groupe d\'entraide encadré par l\'administrateur.'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleRespondInvite(inv, 'accepted')}
                      className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>ACCEPTER</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondInvite(inv, 'declined')}
                      className="flex-1 min-h-[42px] rounded-xl border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>REFUSER</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Accepted Groups Layout */}
      {acceptedMemberships.length === 0 ? (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-8 text-center space-y-2">
          <Users className="w-10 h-10 text-[#E86F2C] mx-auto opacity-80" />
          <p className="font-semibold text-base">Aucun groupe actif pour le moment</p>
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] max-w-md mx-auto">
            Seul l&apos;administrateur crée des groupes et t&apos;envoie une invitation. Lorsque tu seras invité dans un groupe de ton niveau ({profile.level}), ton invitation apparaîtra ici.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Group List */}
          <div className="space-y-2">
            <h2 className="font-display text-sm font-bold text-[#5E5B55] dark:text-[#A8A49E] px-1">
              Mes groupes ({acceptedMemberships.length})
            </h2>
            {acceptedMemberships.map((m) => {
              const g = groupsById[m.groupId];
              const isSelected = m.groupId === selectedGroupId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedGroupId(m.groupId)}
                  className={`w-full text-left rounded-2xl p-4 border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#E86F2C] bg-[#E86F2C]/10'
                      : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] hover:border-[#E86F2C]/50'
                  }`}
                >
                  <p className="font-semibold text-sm">{g?.name || 'Groupe'}</p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                    {g?.category === 'etude'
                      ? 'Étude'
                      : g?.category === 'echange'
                      ? 'Échange'
                      : 'Discussion'}{' '}
                    · {g?.status === 'closed' ? 'Fermé' : 'Ouvert'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Active Group Chat */}
          <div className="lg:col-span-2 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] flex flex-col h-[560px]">
            <div className="p-4 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base">
                  {activeGroup?.name || 'Discussion de groupe'}
                </h3>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                  {activeGroup?.description || '50 derniers messages · Texte uniquement · Modération active'}
                </p>
              </div>
              {activeGroup?.status === 'closed' && (
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  Groupe fermé
                </span>
              )}
            </div>

            {reportFeedback && (
              <div className="mx-4 mt-3 rounded-xl bg-[#E86F2C]/10 border border-[#E86F2C]/25 px-3.5 py-2 text-xs text-[#C85517] dark:text-[#F48A4E] flex items-center justify-between gap-2">
                <span>{reportFeedback}</span>
                <button
                  type="button"
                  onClick={() => setReportFeedback(null)}
                  className="text-xs font-bold cursor-pointer"
                >
                  OK
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAF8F4]/60 dark:bg-[#161615]/60">
              {visibleMessages.length === 0 ? (
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] text-center py-12">
                  Aucun message pour l&apos;instant. Lance une discussion utile autour des révisions !
                </p>
              ) : (
                visibleMessages.map((msg) => {
                  const isMe = msg.senderId === profile.uid;
                  const isMsgAdmin = msg.senderRole === 'admin';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                          isMsgAdmin
                            ? 'bg-[#1A1917] dark:bg-[#2F2D29] text-white border border-[#E86F2C]/50'
                            : isMe
                            ? 'bg-[#E86F2C] text-white'
                            : 'bg-white dark:bg-[#242422] border border-black/10 dark:border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <span className="text-[11px] font-semibold flex items-center gap-1.5 opacity-90">
                            <span>{msg.senderName}</span>
                            {isMsgAdmin && (
                              <span className="px-1.5 py-0.5 rounded bg-[#E86F2C] text-white text-[10px]">
                                Admin
                              </span>
                            )}
                          </span>
                          {!isMe && !isMsgAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportingMsg(msg);
                                setReportReason(REPORT_REASONS[0]);
                              }}
                              title="Signaler ce message"
                              className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E] hover:text-red-500 flex items-center gap-1 cursor-pointer"
                            >
                              <Flag className="w-3 h-3" />
                              <span>Signaler</span>
                            </button>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {sendError && (
              <div className="mx-4 mt-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{sendError}</span>
              </div>
            )}

            <form
              onSubmit={handleSendMessage}
              className="p-3.5 border-t border-black/10 dark:border-white/10 flex gap-2"
            >
              <input
                type="text"
                disabled={(!isAdmin && activeGroup?.status === 'closed') || sending}
                maxLength={950}
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder={
                  !isAdmin && activeGroup?.status === 'closed'
                    ? 'Ce groupe a été fermé par l\'administrateur.'
                    : 'Écris un message texte (pas de lien, pas de numéro, pas de photo)...'
                }
                className="flex-1 min-h-[44px] px-4 rounded-2xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm focus:outline-none focus:ring-2 focus:ring-[#E86F2C]"
              />
              <button
                type="submit"
                disabled={(!isAdmin && activeGroup?.status === 'closed') || sending || !msgText.trim()}
                className="min-h-[44px] px-5 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">{sending ? 'Vérif...' : 'Envoyer'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportingMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-3xl bg-[#FAF8F4] dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg flex items-center gap-2">
                <Flag className="w-5 h-5 text-red-500" />
                <span>Signaler ce message</span>
              </h3>
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-3 text-xs">
              <p className="font-semibold">{reportingMsg.senderName}</p>
              <p className="text-[#5E5B55] dark:text-[#A8A49E] mt-0.5 line-clamp-3">
                « {reportingMsg.text} »
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium">Motif du signalement</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#161615] text-sm"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E]">
              À partir de 3 signalements d&apos;élèves différents, une alerte est envoyée à l&apos;administrateur qui décidera manuellement de la suite. Max 10 signalements par jour.
            </p>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={reporting}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {reporting ? 'Envoi...' : 'Confirmer le signalement'}
              </button>
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="min-h-[44px] px-4 rounded-xl border border-black/15 dark:border-white/15 text-sm cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
