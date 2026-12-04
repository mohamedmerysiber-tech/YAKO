import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Inbox,
  Settings,
  Megaphone,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  Edit3,
  Power,
  Send,
  UserCheck,
  LogOut,
  Sun,
  Moon,
  Eye,
  MessageSquare,
  Gift,
  Activity,
  Zap,
  RefreshCw,
  ShieldAlert,
  Users,
  Briefcase,
  Radio,
  Ban,
  Phone,
  Lock,
  Unlock,
  Flag,
  Copy,
  Check,
  ShoppingBag,
  Video,
  ImagePlus,
  Link2,
  Handshake,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limitToLast,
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
  AdminCatalogItem,
  AdminUsageStats,
  Announcement,
  AppConfig,
  BRAND_IMAGES,
  CLASSES_BY_LEVEL,
  CampaignTargetType,
  DEFAULT_APP_CONFIG,
  DEFAULT_NETWORKS,
  DEFAULT_OFFERS,
  DEFAULT_SPONSOR_OFFERS,
  Group,
  GroupAlert,
  GroupBan,
  GroupMember,
  GroupMessage,
  Offer,
  PaymentNetwork,
  PaymentRequest,
  PrivateMessage,
  PrivateThread,
  SPONSOR_BLOCK_LABELS,
  SponsorBlock,
  SponsorCampaign,
  SponsorInquiry,
  SponsorOffer,
  SponsorSubscription,
  UserProfile,
} from '../types';
import { compressSponsorImage, processShortVideo } from '../utils/imageCompress';

type AdminTab =
  | 'todo'
  | 'catalog'
  | 'sponsor_flux'
  | 'sponsor_box'
  | 'groups'
  | 'dashboard'
  | 'usage'
  | 'trial'
  | 'settings'
  | 'comms';
type DashboardPeriod = 'today' | '7d' | '30d' | 'year';

interface AdminWorkspaceProps {
  adminUid: string;
  offers: Offer[];
  sponsorOffers: SponsorOffer[];
  sponsorCampaigns: SponsorCampaign[];
  adminCatalog: AdminCatalogItem[];
  networks: PaymentNetwork[];
  announcements: Announcement[];
  appConfig: AppConfig | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSignOut: () => Promise<void>;
  onSwitchToPreview?: () => void;
}

function toJsDate(ts: unknown, fallbackIso?: string): Date | null {
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate();
  }
  if (fallbackIso) {
    const d = new Date(fallbackIso);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  adminUid,
  offers,
  sponsorOffers,
  sponsorCampaigns,
  adminCatalog,
  networks,
  announcements,
  appConfig,
  darkMode,
  onToggleTheme,
  onSignOut,
  onSwitchToPreview,
}) => {
  const [tab, setTab] = useState<AdminTab>('todo');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allRequests, setAllRequests] = useState<PaymentRequest[]>([]);
  const [threads, setThreads] = useState<PrivateThread[]>([]);
  const [seededChecked, setSeededChecked] = useState(false);

  // Part 3 live collections for Admin
  const [sponsorInquiries, setSponsorInquiries] = useState<SponsorInquiry[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [groupAlerts, setGroupAlerts] = useState<GroupAlert[]>([]);
  const [groupBans, setGroupBans] = useState<GroupBan[]>([]);

  // Part 2 & 3: Free Trial, Economy Mode & Admin Presence Config + Server Usage Stats
  const [trialEnabled, setTrialEnabled] = useState(
    appConfig?.freeTrialEnabled ?? DEFAULT_APP_CONFIG.freeTrialEnabled
  );
  const [trialMaxUsers, setTrialMaxUsers] = useState(
    appConfig?.freeTrialMaxUsers ?? DEFAULT_APP_CONFIG.freeTrialMaxUsers
  );
  const [trialDurationMinutes, setTrialDurationMinutes] = useState(
    appConfig?.freeTrialDurationMinutes ?? DEFAULT_APP_CONFIG.freeTrialDurationMinutes
  );
  const [economyMode, setEconomyMode] = useState(
    appConfig?.economyMode ?? DEFAULT_APP_CONFIG.economyMode
  );
  const [adminPresent, setAdminPresent] = useState(
    appConfig?.adminPresent ?? DEFAULT_APP_CONFIG.adminPresent ?? false
  );
  const [adminContactPhone, setAdminContactPhone] = useState(
    appConfig?.adminContactPhone ?? ''
  );
  const [adminWhatsapp, setAdminWhatsapp] = useState(
    appConfig?.adminWhatsapp ?? ''
  );
  const [adminContactNote, setAdminContactNote] = useState(
    appConfig?.adminContactNote ?? ''
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [usageStats, setUsageStats] = useState<AdminUsageStats | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [copiedNetId, setCopiedNetId] = useState<string | null>(null);

  useEffect(() => {
    if (appConfig) {
      setTrialEnabled(appConfig.freeTrialEnabled);
      setTrialMaxUsers(appConfig.freeTrialMaxUsers);
      setTrialDurationMinutes(appConfig.freeTrialDurationMinutes);
      setEconomyMode(appConfig.economyMode);
      setAdminPresent(Boolean(appConfig.adminPresent));
      setAdminContactPhone(appConfig.adminContactPhone || '');
      setAdminWhatsapp(appConfig.adminWhatsapp || '');
      setAdminContactNote(appConfig.adminContactNote || '');
    }
  }, [appConfig]);

  const fetchUsageStats = async () => {
    setLoadingUsage(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/admin/usage', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        setUsageStats((await resp.json()) as AdminUsageStats);
      }
    } finally {
      setLoadingUsage(false);
    }
  };

  useEffect(() => {
    if (tab === 'usage' || tab === 'trial') {
      void fetchUsageStats();
    }
  }, [tab]);

  const persistAppConfig = async (overrides?: Partial<Omit<AppConfig, 'id' | 'updatedAt'>>) => {
    setSavingConfig(true);
    setConfigMsg(null);
    const payload = {
      id: 'global',
      freeTrialEnabled: overrides?.freeTrialEnabled ?? trialEnabled,
      freeTrialMaxUsers: Math.min(
        1000000,
        Math.max(0, Number(overrides?.freeTrialMaxUsers ?? trialMaxUsers) || 0)
      ),
      freeTrialDurationMinutes: Math.min(
        1440,
        Math.max(5, Number(overrides?.freeTrialDurationMinutes ?? trialDurationMinutes) || 120)
      ),
      economyMode: overrides?.economyMode ?? economyMode,
      adminPresent: overrides?.adminPresent ?? adminPresent,
      adminContactPhone: (overrides?.adminContactPhone ?? adminContactPhone).trim().slice(0, 40),
      adminWhatsapp: (overrides?.adminWhatsapp ?? adminWhatsapp).trim().slice(0, 40),
      adminContactNote: (overrides?.adminContactNote ?? adminContactNote).trim().slice(0, 240),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'appConfig', 'global'), payload);
      setConfigMsg('Réglages enregistrés et appliqués immédiatement.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appConfig/global');
    } finally {
      setSavingConfig(false);
    }
  };

  // Payment decision state
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  // Manual activation state
  const [manualUserId, setManualUserId] = useState('');
  const [manualOfferId, setManualOfferId] = useState('');
  const [manualActivating, setManualActivating] = useState(false);
  const [manualMsg, setManualMsg] = useState<string | null>(null);

  // Dashboard period
  const [period, setPeriod] = useState<DashboardPeriod>('30d');

  // Settings: Offer form
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerTitle, setOfferTitle] = useState('');
  const [offerPrice, setOfferPrice] = useState(100);
  const [offerDays, setOfferDays] = useState(1);
  const [offerMinutes, setOfferMinutes] = useState(60);
  const [offerPhotos, setOfferPhotos] = useState(3);
  const [offerVoice, setOfferVoice] = useState(false);
  const [offerWeb, setOfferWeb] = useState(0);
  const [offerSummary, setOfferSummary] = useState('');
  const [offerAllowedNetworks, setOfferAllowedNetworks] = useState<string[]>([]);
  const [offerNegotiable, setOfferNegotiable] = useState(false);
  const [offerNegNote, setOfferNegNote] = useState('');
  const [offerWhatsapp, setOfferWhatsapp] = useState('');

  // Settings: Network form
  const [editingNetId, setEditingNetId] = useState<string | null>(null);
  const [netName, setNetName] = useState('');
  const [netPhone, setNetPhone] = useState('');
  const [netHolder, setNetHolder] = useState('');
  const [netInstr, setNetInstr] = useState('');

  // Comms: Announcements & Private Threads
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annTargetType, setAnnTargetType] = useState<'all' | 'level' | 'class'>('all');
  const [annTargetValue, setAnnTargetValue] = useState('');
  const [selectedThreadUid, setSelectedThreadUid] = useState('');
  const [threadMessages, setThreadMessages] = useState<PrivateMessage[]>([]);
  const [adminMsgText, setAdminMsgText] = useState('');

  // Part 3 Admin Form States: Flux des sponsors & Admin Direct Ad
  const [removingCampaignId, setRemovingCampaignId] = useState<string | null>(null);
  const [removalReasonText, setRemovalReasonText] = useState('');
  const [showAdminAdForm, setShowAdminAdForm] = useState(false);
  const [admAdType, setAdmAdType] = useState<'ad' | 'banner' | 'mot'>('ad');
  const [admAdTitle, setAdmAdTitle] = useState('');
  const [admAdText, setAdmAdText] = useState('');
  const [admAdImage, setAdmAdImage] = useState('');
  const [admAdVideo, setAdmAdVideo] = useState('');
  const [admAdVideoUrl, setAdmAdVideoUrl] = useState('');
  const [admAdCtaUrl, setAdmAdCtaUrl] = useState('');
  const [admAdWhatsapp, setAdmAdWhatsapp] = useState('');
  const [admAdResponsible, setAdmAdResponsible] = useState('');
  const [admAdTargetType, setAdmAdTargetType] = useState<CampaignTargetType>('all');
  const [admAdTargetValue, setAdmAdTargetValue] = useState('');
  const [admAdMediaBusy, setAdmAdMediaBusy] = useState(false);
  const [admAdMsg, setAdmAdMsg] = useState<string | null>(null);

  // Admin Catalogue Tab State
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catTitle, setCatTitle] = useState('');
  const [catCategory, setCatCategory] = useState<AdminCatalogItem['category']>('produit');
  const [catDesc, setCatDesc] = useState('');
  const [catPriceLabel, setCatPriceLabel] = useState('');
  const [catImage, setCatImage] = useState('');
  const [catVideo, setCatVideo] = useState('');
  const [catVideoUrl, setCatVideoUrl] = useState('');
  const [catExternalUrl, setCatExternalUrl] = useState('');
  const [catWhatsapp, setCatWhatsapp] = useState('');
  const [catResponsible, setCatResponsible] = useState('');
  const [catTargetType, setCatTargetType] = useState<CampaignTargetType>('all');
  const [catTargetValue, setCatTargetValue] = useState('');
  const [catMediaBusy, setCatMediaBusy] = useState(false);
  const [catSaving, setCatSaving] = useState(false);
  const [catMsg, setCatMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Part 3: Boite Sponsors -> Create Partner / Negotiated Deal
  const [partnerUserId, setPartnerUserId] = useState('');
  const [partnerTitle, setPartnerTitle] = useState('Partenaire officiel YAKO');
  const [partnerDurationDays, setPartnerDurationDays] = useState(30);
  const [partnerFreeExchange, setPartnerFreeExchange] = useState(false);
  const [partnerPriceFcfa, setPartnerPriceFcfa] = useState(100000);
  const [partnerWhatsapp, setPartnerWhatsapp] = useState('');
  const [partnerBlocks, setPartnerBlocks] = useState<SponsorBlock[]>([
    'ad',
    'stats',
    'targeting',
    'quiz',
  ]);
  const [partnerMsg, setPartnerMsg] = useState<string | null>(null);
  const [creatingPartner, setCreatingPartner] = useState(false);

  // Part 3: Settings -> Sponsor Offers Editor (Edit existing OR Create new)
  const [editingSpOfferId, setEditingSpOfferId] = useState<string | null>(null);
  const [creatingSpOffer, setCreatingSpOffer] = useState(false);
  const [spTitle, setSpTitle] = useState('');
  const [spPrice, setSpPrice] = useState(2000);
  const [spPriceLabel, setSpPriceLabel] = useState('');
  const [spDays, setSpDays] = useState(7);
  const [spMaxCampaigns, setSpMaxCampaigns] = useState(2);
  const [spLimitsSummary, setSpLimitsSummary] = useState('');
  const [spAdv, setSpAdv] = useState('');
  const [spBlocks, setSpBlocks] = useState<SponsorBlock[]>(['ad', 'stats']);
  const [spAllowedNetworks, setSpAllowedNetworks] = useState<string[]>([]);
  const [spNegotiable, setSpNegotiable] = useState(false);
  const [spNegNote, setSpNegNote] = useState('');
  const [spWhatsapp, setSpWhatsapp] = useState('');
  const [spPartnerOnly, setSpPartnerOnly] = useState(false);

  // Part 3: Groups Admin State
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupCategory, setGroupCategory] = useState<'etude' | 'echange' | 'discussion'>('etude');
  const [groupSpace, setGroupSpace] = useState<'Secondaire' | 'Supérieur'>('Secondaire');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [inviteUserId, setInviteUserId] = useState('');
  const [inviteReason, setInviteReason] = useState('');
  const [adminGroupMessages, setAdminGroupMessages] = useState<GroupMessage[]>([]);
  const [adminGroupText, setAdminGroupText] = useState('');

  // Subscribe to users, paymentRequests, privateThreads + Part 3 collections
  useEffect(() => {
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserProfile);
        setAllUsers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubReqs = onSnapshot(
      query(collection(db, 'paymentRequests'), orderBy('createdAt', 'desc')),
      (snap) => {
        setAllRequests(snap.docs.map((d) => d.data() as PaymentRequest));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'paymentRequests')
    );

    const unsubThreads = onSnapshot(
      query(collection(db, 'privateThreads'), orderBy('updatedAt', 'desc')),
      (snap) => {
        setThreads(snap.docs.map((d) => d.data() as PrivateThread));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'privateThreads')
    );

    const unsubInquiries = onSnapshot(
      query(collection(db, 'sponsorInquiries'), orderBy('createdAt', 'desc')),
      (snap) => setSponsorInquiries(snap.docs.map((d) => d.data() as SponsorInquiry)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'sponsorInquiries')
    );

    const unsubGroups = onSnapshot(
      query(collection(db, 'groups'), orderBy('createdAt', 'desc')),
      (snap) => setGroups(snap.docs.map((d) => d.data() as Group)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'groups')
    );

    const unsubMembers = onSnapshot(
      collection(db, 'groupMembers'),
      (snap) => setGroupMembers(snap.docs.map((d) => d.data() as GroupMember)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupMembers')
    );

    const unsubAlerts = onSnapshot(
      collection(db, 'groupAlerts'),
      (snap) => setGroupAlerts(snap.docs.map((d) => d.data() as GroupAlert)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupAlerts')
    );

    const unsubBans = onSnapshot(
      collection(db, 'groupBans'),
      (snap) => setGroupBans(snap.docs.map((d) => d.data() as GroupBan)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupBans')
    );

    return () => {
      unsubUsers();
      unsubReqs();
      unsubThreads();
      unsubInquiries();
      unsubGroups();
      unsubMembers();
      unsubAlerts();
      unsubBans();
    };
  }, []);

  // Auto-seed missing default 7 student offers, 4 networks & 13 sponsor offers once from server state
  useEffect(() => {
    if (seededChecked) return;
    setSeededChecked(true);
    void seedDefaults();
  }, [seededChecked]);

  // Listen to selected private thread messages
  useEffect(() => {
    if (!selectedThreadUid) {
      setThreadMessages([]);
      return;
    }
    const q = query(
      collection(db, 'privateThreads', selectedThreadUid, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => setThreadMessages(snap.docs.map((d) => d.data() as PrivateMessage)),
      (err) =>
        handleFirestoreError(
          err,
          OperationType.LIST,
          `privateThreads/${selectedThreadUid}/messages`
        )
    );
    return () => unsub();
  }, [selectedThreadUid]);

  // Listen to messages of selected group in Admin Groups tab
  useEffect(() => {
    if (!selectedGroupId) {
      setAdminGroupMessages([]);
      return;
    }
    const q = query(
      collection(db, 'groups', selectedGroupId, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => setAdminGroupMessages(snap.docs.map((d) => d.data() as GroupMessage)),
      (err) => handleFirestoreError(err, OperationType.LIST, `groups/${selectedGroupId}/messages`)
    );
    return () => unsub();
  }, [selectedGroupId]);

  const seedDefaults = async (restoreExisting = false) => {
    try {
      const [existingOffersSnap, existingNetsSnap, existingSponsorSnap] = await Promise.all([
        getDocs(query(collection(db, 'offers'), where('isActive', 'in', [true, false]))),
        getDocs(query(collection(db, 'paymentNetworks'), where('isActive', 'in', [true, false]))),
        getDocs(query(collection(db, 'sponsorOffers'), where('isActive', 'in', [true, false]))),
      ]);

      const batch = writeBatch(db);
      let pendingWrites = 0;

      const existingOfferIds = new Set(existingOffersSnap.docs.map((d) => d.id));
      for (const o of DEFAULT_OFFERS) {
        if (existingOfferIds.has(o.id)) {
          if (restoreExisting) {
            batch.update(doc(db, 'offers', o.id), {
              ...o,
              updatedAt: serverTimestamp(),
            });
            pendingWrites++;
          }
        } else if (existingOffersSnap.empty || restoreExisting) {
          batch.set(doc(db, 'offers', o.id), {
            ...o,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pendingWrites++;
        }
      }

      const existingNetIds = new Set(existingNetsSnap.docs.map((d) => d.id));
      for (const n of DEFAULT_NETWORKS) {
        if (existingNetIds.has(n.id)) {
          if (restoreExisting) {
            batch.update(doc(db, 'paymentNetworks', n.id), {
              ...n,
              updatedAt: serverTimestamp(),
            });
            pendingWrites++;
          }
        } else if (existingNetsSnap.empty || restoreExisting) {
          batch.set(doc(db, 'paymentNetworks', n.id), {
            ...n,
            updatedAt: serverTimestamp(),
          });
          pendingWrites++;
        }
      }

      const existingSpIds = new Set(existingSponsorSnap.docs.map((d) => d.id));
      for (const so of DEFAULT_SPONSOR_OFFERS) {
        if (existingSpIds.has(so.id)) {
          if (restoreExisting) {
            batch.update(doc(db, 'sponsorOffers', so.id), {
              ...so,
              updatedAt: serverTimestamp(),
            });
            pendingWrites++;
          }
        } else {
          batch.set(doc(db, 'sponsorOffers', so.id), {
            ...so,
            updatedAt: serverTimestamp(),
          });
          pendingWrites++;
        }
      }

      if (pendingWrites > 0) {
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'offers/seed');
    }
  };

  const seedSponsorDefaults = async (restoreExisting = false) => {
    try {
      const existingSponsorSnap = await getDocs(
        query(collection(db, 'sponsorOffers'), where('isActive', 'in', [true, false]))
      );
      const existingSpIds = new Set(existingSponsorSnap.docs.map((d) => d.id));
      const batch = writeBatch(db);
      let pendingWrites = 0;
      for (const so of DEFAULT_SPONSOR_OFFERS) {
        if (existingSpIds.has(so.id)) {
          if (restoreExisting) {
            batch.update(doc(db, 'sponsorOffers', so.id), {
              ...so,
              updatedAt: serverTimestamp(),
            });
            pendingWrites++;
          }
        } else {
          batch.set(doc(db, 'sponsorOffers', so.id), {
            ...so,
            updatedAt: serverTimestamp(),
          });
          pendingWrites++;
        }
      }
      if (pendingWrites > 0) {
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'sponsorOffers/seed');
    }
  };

  const pendingRequests = useMemo(
    () => allRequests.filter((r) => r.status === 'pending'),
    [allRequests]
  );
  const pendingCampaigns = useMemo(
    () => sponsorCampaigns.filter((c) => c.status === 'pending_admin'),
    [sponsorCampaigns]
  );
  const pendingGroupAlerts = useMemo(
    () => groupAlerts.filter((a) => a.status === 'pending'),
    [groupAlerts]
  );
  const newInquiries = useMemo(
    () => sponsorInquiries.filter((i) => i.status === 'new'),
    [sponsorInquiries]
  );

  // Approve Payment (handles BOTH Student offers AND Sponsor offers 1-11 + server-side date calculation + wipe screenshotBase64)
  const handleApprove = async (req: PaymentRequest) => {
    setDecisionError(null);
    setDecidingId(req.id);
    try {
      const effectiveSpList =
        sponsorOffers.length > 0 ? sponsorOffers : DEFAULT_SPONSOR_OFFERS.map((s) => ({ ...s }));
      const sponsorOffer = effectiveSpList.find((o) => o.id === req.offerId);
      const isSponsorPayment = Boolean(sponsorOffer) || req.userRole === 'sponsor';
      const studentOffer = offers.find((o) => o.id === req.offerId);
      const durationDays = sponsorOffer?.durationDays || studentOffer?.durationDays || 30;

      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/payments/calculate-dates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ durationDays }),
      });
      const dates = await resp.json();
      if (!resp.ok) throw new Error(dates.error || 'Calcul serveur impossible.');

      const metaRef = doc(db, 'userPaymentMeta', req.userId);
      const metaSnap = await getDoc(metaRef);
      const currPending = metaSnap.exists()
        ? Number((metaSnap.data() as { pendingCount?: number }).pendingCount || 0)
        : 0;

      let existingPublishedOnce = false;
      if (isSponsorPayment) {
        const subSnap = await getDoc(doc(db, 'sponsorSubscriptions', req.userId));
        if (subSnap.exists()) {
          existingPublishedOnce = Boolean(
            (subSnap.data() as SponsorSubscription).hasPublishedOnce
          );
        }
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'paymentRequests', req.id), {
        status: 'approved',
        rejectionReason: '',
        screenshotBase64: '', // Capture supprimée après décision
        decidedAt: dates.startIso,
        updatedAt: serverTimestamp(),
      });

      if (isSponsorPayment) {
        batch.set(doc(db, 'sponsorSubscriptions', req.userId), {
          userId: req.userId,
          offerId: req.offerId,
          offerTitle: req.offerTitle.slice(0, 120),
          isPartner: false,
          isFreeExchange: false,
          priceFcfa: req.amountFcfa,
          blocks: sponsorOffer?.blocks || ['ad', 'stats'],
          maxCampaignsPerSub: sponsorOffer?.maxCampaignsPerSub || 4,
          limitsSummary:
            sponsorOffer?.limitsSummary ||
            `${sponsorOffer?.maxCampaignsPerSub || 4} publications actives · Durée ${durationDays} j · Côte d'Ivoire`,
          startIso: dates.startIso,
          endIso: dates.endIso,
          status: 'active',
          hasPublishedOnce: existingPublishedOnce,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'users', req.userId), {
          subscriptionStatus: 'active',
          activeOfferId: req.offerId,
          activeOfferTitle: req.offerTitle,
          subscriptionStart: dates.startIso,
          subscriptionEnd: dates.endIso,
          dailyMinutesLimit: studentOffer?.dailyMinutes || 60,
          photoLimitPerDay: studentOffer?.photoLimit || 3,
          voiceEnabled: studentOffer?.voiceEnabled ?? false,
          webSearchLimitPerDay: studentOffer?.webSearchPerDay || 0,
          updatedAt: serverTimestamp(),
        });
      }

      if (metaSnap.exists()) {
        batch.update(metaRef, {
          pendingCount: Math.max(0, currPending - 1),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Erreur lors de la validation.');
    } finally {
      setDecidingId(null);
    }
  };

  // Reject Payment (with visible reason + wipe screenshotBase64)
  const handleReject = async (req: PaymentRequest) => {
    if (!rejectReason.trim()) {
      setDecisionError('Indique le motif du refus (il sera visible par l\'élève).');
      return;
    }
    setDecisionError(null);
    setDecidingId(req.id);
    try {
      const metaRef = doc(db, 'userPaymentMeta', req.userId);
      const metaSnap = await getDoc(metaRef);
      const currPending = metaSnap.exists()
        ? Number((metaSnap.data() as { pendingCount?: number }).pendingCount || 0)
        : 0;

      const batch = writeBatch(db);
      batch.update(doc(db, 'paymentRequests', req.id), {
        status: 'rejected',
        rejectionReason: rejectReason.trim().slice(0, 390),
        screenshotBase64: '', // Capture supprimée après décision
        decidedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      if (metaSnap.exists()) {
        batch.update(metaRef, {
          pendingCount: Math.max(0, currPending - 1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setRejectingId(null);
      setRejectReason('');
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Erreur lors du refus.');
    } finally {
      setDecidingId(null);
    }
  };

  // Manual subscription activation by Admin
  const handleManualActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualMsg(null);
    const studentUsers = allUsers.filter((u) => u.role === 'student');
    const targetUid = manualUserId || studentUsers[0]?.uid;
    const targetOffer = offers.find((o) => o.id === (manualOfferId || offers[0]?.id));
    if (!targetUid || !targetOffer) {
      setManualMsg('Sélectionne un utilisateur et une offre.');
      return;
    }

    setManualActivating(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/payments/calculate-dates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ durationDays: targetOffer.durationDays }),
      });
      const dates = await resp.json();
      if (!resp.ok) throw new Error(dates.error || 'Calcul serveur impossible.');

      await updateDoc(doc(db, 'users', targetUid), {
        subscriptionStatus: 'active',
        activeOfferId: targetOffer.id,
        activeOfferTitle: targetOffer.title,
        subscriptionStart: dates.startIso,
        subscriptionEnd: dates.endIso,
        dailyMinutesLimit: targetOffer.dailyMinutes,
        photoLimitPerDay: targetOffer.photoLimit,
        voiceEnabled: targetOffer.voiceEnabled,
        webSearchLimitPerDay: targetOffer.webSearchPerDay,
        updatedAt: serverTimestamp(),
      });
      setManualMsg(`Abonnement « ${targetOffer.title} » activé manuellement !`);
    } catch (err) {
      setManualMsg(err instanceof Error ? err.message : 'Erreur activation.');
    } finally {
      setManualActivating(false);
    }
  };

  // Dashboard Real Analytics (Strictly 0 F when empty)
  const dashboardStats = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msDay = 24 * 60 * 60 * 1000;
    const approved = allRequests.filter((r) => r.status === 'approved');

    let revToday = 0;
    let rev7d = 0;
    let rev30d = 0;
    let revYear = 0;
    let revSponsorsTotal = 0;
    let revStudentsTotal = 0;
    const monthly = Array.from({ length: 12 }, () => 0);

    for (const r of approved) {
      const d = toJsDate(r.createdAt, r.decidedAt);
      if (!d) continue;
      const t = d.getTime();
      const amt = Number(r.amountFcfa) || 0;
      if (r.userRole === 'sponsor' || r.offerId.startsWith('sponsor_')) {
        revSponsorsTotal += amt;
      } else {
        revStudentsTotal += amt;
      }
      if (t >= startOfToday) revToday += amt;
      if (t >= now.getTime() - 7 * msDay) rev7d += amt;
      if (t >= now.getTime() - 30 * msDay) rev30d += amt;
      if (d.getFullYear() === now.getFullYear()) {
        revYear += amt;
        monthly[d.getMonth()] += amt;
      }
    }

    const activeSubscribers = allUsers.filter((u) => u.subscriptionStatus === 'active').length;
    const studentsCount = allUsers.filter((u) => u.role === 'student').length;
    const sponsorsCount = allUsers.filter((u) => u.role === 'sponsor').length;

    return {
      revToday,
      rev7d,
      rev30d,
      revYear,
      revSponsorsTotal,
      revStudentsTotal,
      monthly,
      activeSubscribers,
      studentsCount,
      sponsorsCount,
      pendingCount: pendingRequests.length,
    };
  }, [allRequests, allUsers, pendingRequests.length]);

  const selectedPeriodRevenue =
    period === 'today'
      ? dashboardStats.revToday
      : period === '7d'
      ? dashboardStats.rev7d
      : period === '30d'
      ? dashboardStats.rev30d
      : dashboardStats.revYear;

  const maxMonthlyVal = Math.max(1, ...dashboardStats.monthly);
  const MONTH_LABELS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];

  // Settings CRUD: Offers
  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerTitle.trim()) return;
    const id = editingOfferId || `offer_${Date.now()}`;
    try {
      if (editingOfferId) {
        await updateDoc(doc(db, 'offers', id), {
          title: offerTitle.trim().slice(0, 100),
          priceFcfa: Number(offerPrice),
          durationDays: Number(offerDays),
          dailyMinutes: Number(offerMinutes),
          photoLimit: Number(offerPhotos),
          voiceEnabled: Boolean(offerVoice),
          webSearchPerDay: Number(offerWeb),
          featuresSummary: offerSummary.trim().slice(0, 240),
          allowedNetworkIds: offerAllowedNetworks,
          negotiable: Boolean(offerNegotiable),
          negotiationNote: offerNegNote.trim().slice(0, 240),
          whatsappContact: offerWhatsapp.trim().slice(0, 40),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'offers', id), {
          id,
          title: offerTitle.trim().slice(0, 100),
          priceFcfa: Number(offerPrice),
          durationDays: Number(offerDays),
          dailyMinutes: Number(offerMinutes),
          photoLimit: Number(offerPhotos),
          voiceEnabled: Boolean(offerVoice),
          webSearchPerDay: Number(offerWeb),
          featuresSummary: offerSummary.trim().slice(0, 240) || 'Pass YAKO',
          allowedNetworkIds: offerAllowedNetworks,
          negotiable: Boolean(offerNegotiable),
          negotiationNote: offerNegNote.trim().slice(0, 240),
          whatsappContact: offerWhatsapp.trim().slice(0, 40),
          isActive: true,
          sortOrder: offers.length + 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEditingOfferId(null);
      setOfferTitle('');
      setOfferSummary('');
      setOfferAllowedNetworks([]);
      setOfferNegotiable(false);
      setOfferNegNote('');
      setOfferWhatsapp('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `offers/${id}`);
    }
  };

  const handleToggleOffer = async (o: Offer) => {
    try {
      await updateDoc(doc(db, 'offers', o.id), {
        isActive: !o.isActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `offers/${o.id}`);
    }
  };

  const handleDeleteOffer = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'offers', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `offers/${id}`);
    }
  };

  // Settings CRUD: Networks
  const handleSaveNetwork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!netName.trim() || !netPhone.trim() || !netHolder.trim()) return;
    const id = editingNetId || `net_${Date.now()}`;
    try {
      if (editingNetId) {
        await updateDoc(doc(db, 'paymentNetworks', id), {
          name: netName.trim().slice(0, 80),
          phoneNumber: netPhone.trim().slice(0, 40),
          accountHolder: netHolder.trim().slice(0, 120),
          instructions: netInstr.trim().slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'paymentNetworks', id), {
          id,
          name: netName.trim().slice(0, 80),
          phoneNumber: netPhone.trim().slice(0, 40),
          accountHolder: netHolder.trim().slice(0, 120),
          instructions: netInstr.trim().slice(0, 300),
          isActive: true,
          sortOrder: networks.length + 1,
          updatedAt: serverTimestamp(),
        });
      }
      setEditingNetId(null);
      setNetName('');
      setNetPhone('');
      setNetHolder('');
      setNetInstr('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentNetworks/${id}`);
    }
  };

  const handleToggleNetwork = async (n: PaymentNetwork) => {
    try {
      await updateDoc(doc(db, 'paymentNetworks', n.id), {
        isActive: !n.isActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `paymentNetworks/${n.id}`);
    }
  };

  const handleDeleteNetwork = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'paymentNetworks', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `paymentNetworks/${id}`);
    }
  };

  // Comms: Create Announcement
  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    const id = `ann_${Date.now()}`;
    try {
      await setDoc(doc(db, 'announcements', id), {
        id,
        title: annTitle.trim().slice(0, 160),
        body: annBody.trim().slice(0, 4000),
        targetType: annTargetType,
        targetValue: annTargetType === 'all' ? '' : annTargetValue.trim(),
        authorId: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAnnTitle('');
      setAnnBody('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
    }
  };

  // Comms: Send private message to user
  const handleSendAdminMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThreadUid || !adminMsgText.trim()) return;
    const userObj = allUsers.find((u) => u.uid === selectedThreadUid);
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const clean = adminMsgText.trim().slice(0, 1950);

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'privateThreads', selectedThreadUid),
        {
          userId: selectedThreadUid,
          userName: userObj?.displayName || 'Élève YAKO',
          lastMessage: clean.slice(0, 480),
          unreadForAdmin: false,
          unreadForUser: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(db, 'privateThreads', selectedThreadUid, 'messages', msgId), {
        id: msgId,
        threadUserId: selectedThreadUid,
        senderId: adminUid,
        senderRole: 'admin',
        text: clean,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setAdminMsgText('');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `privateThreads/${selectedThreadUid}/messages/${msgId}`
      );
    }
  };

  const allClasses = [
    ...CLASSES_BY_LEVEL.Primaire,
    ...CLASSES_BY_LEVEL.Secondaire,
    ...CLASSES_BY_LEVEL.Supérieur,
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F2EB] dark:bg-[#161615] text-[#1A1917] dark:text-[#F1EFEA]">
      {/* Clean Admin Top Bar (never shows admin email) */}
      <header className="sticky top-0 z-30 border-b border-black/10 dark:border-white/10 bg-[#FAF8F4]/90 dark:bg-[#181817]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={BRAND_IMAGES.logo}
              alt="Logo YAKO"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover border border-black/10 dark:border-white/15"
            />
            <span className="font-display font-bold text-lg whitespace-nowrap">
              YAKO · Espace Pilotage
            </span>
          </div>

          <nav className="hidden xl:flex items-center gap-1 overflow-x-auto">
            {[
              {
                id: 'todo',
                label: 'À traiter',
                icon: Inbox,
                badge: pendingRequests.length + pendingGroupAlerts.length,
              },
              {
                id: 'catalog',
                label: 'Catalogue & Pubs',
                icon: ShoppingBag,
              },
              {
                id: 'sponsor_flux',
                label: 'Flux des sponsors',
                icon: Radio,
                badge: pendingCampaigns.length,
              },
              {
                id: 'sponsor_box',
                label: 'Boîte Sponsors',
                icon: Briefcase,
                badge: newInquiries.length,
              },
              { id: 'groups', label: 'Groupes', icon: Users },
              { id: 'dashboard', label: 'Tableau de bord', icon: BarChart3 },
              { id: 'usage', label: 'Utilisation', icon: Activity },
              { id: 'trial', label: 'Essai gratuit', icon: Gift },
              { id: 'settings', label: 'Réglages', icon: Settings },
              { id: 'comms', label: 'Communication', icon: Megaphone },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as AdminTab)}
                  className={`min-h-[38px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#E86F2C] text-white'
                      : 'text-[#5E5B55] dark:text-[#A8A49E] hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                        active ? 'bg-white text-[#E86F2C]' : 'bg-[#E86F2C] text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {onSwitchToPreview && (
              <button
                onClick={onSwitchToPreview}
                className="min-h-[38px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#E86F2C]" />
                <span className="hidden sm:inline">Vue élève</span>
              </button>
            )}
            <button
              onClick={onToggleTheme}
              aria-label="Changer de thème"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4 text-[#E86F2C]" /> : <Moon className="w-4 h-4 text-[#E86F2C]" />}
            </button>
            <button
              onClick={onSignOut}
              aria-label="Se déconnecter"
              className="min-h-[38px] px-3 rounded-xl border border-red-500/25 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quitter</span>
            </button>
          </div>
        </div>

        {/* Sub-nav for mobile / tablet / small laptops */}
        <div className="xl:hidden flex items-center gap-1 px-4 pb-2.5 overflow-x-auto">
          {[
            { id: 'todo', label: 'À traiter', badge: pendingRequests.length + pendingGroupAlerts.length },
            { id: 'catalog', label: 'Catalogue' },
            { id: 'sponsor_flux', label: 'Flux sponsors', badge: pendingCampaigns.length },
            { id: 'sponsor_box', label: 'Boîte Sponsors', badge: newInquiries.length },
            { id: 'groups', label: 'Groupes' },
            { id: 'dashboard', label: 'Tableau de bord' },
            { id: 'usage', label: 'Utilisation' },
            { id: 'trial', label: 'Essai gratuit' },
            { id: 'settings', label: 'Réglages' },
            { id: 'comms', label: 'Communication' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as AdminTab)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                tab === item.id
                  ? 'bg-[#E86F2C] text-white'
                  : 'bg-black/5 dark:bg-white/5 text-[#5E5B55] dark:text-[#A8A49E]'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-white/20 font-mono font-bold tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* TAB 1: À TRAITER + ACTIVATION MANUELLE */}
        {tab === 'todo' && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold">Demandes à traiter</h1>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Valide ou refuse les captures Mobile Money. La capture est supprimée automatiquement après ta décision.
                </p>
              </div>
              {offers.length === 0 && (
                <button
                  onClick={() => void seedDefaults(false)}
                  className="min-h-[42px] px-4 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold cursor-pointer"
                >
                  Initialiser les 7 offres &amp; 4 réseaux
                </button>
              )}
            </div>

            {decisionError && (
              <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
                {decisionError}
              </div>
            )}

            {pendingRequests.length === 0 ? (
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-8 text-center text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                Aucune demande de paiement en attente pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-display font-bold text-base">
                          {req.userName} · <span className="text-[#E86F2C] tabular-nums">{req.amountFcfa} F</span>
                        </p>
                        <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                          {req.offerTitle} · {req.networkName} · Profil : {req.userRole === 'student' ? 'Élève' : 'Sponsor'}
                        </p>
                      </div>
                      <span className="font-mono text-xs bg-black/5 dark:bg-white/10 px-2.5 py-1 rounded-lg">
                        {req.reference}
                      </span>
                    </div>

                    <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-3 text-xs text-[#3F3D39] dark:text-[#D0CCC4] space-y-1">
                      <p>
                        Nom &amp; expéditeur : <strong>{req.senderName}</strong>
                      </p>
                      <p>
                        Téléphone : <span className="font-mono">{req.senderPhone}</span>
                      </p>
                      {req.senderCoordinates && (
                        <p>
                          Coordonnées complètes : <strong>{req.senderCoordinates}</strong>
                        </p>
                      )}
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedThreadUid(req.userId);
                            setTab('comms');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E86F2C] hover:underline cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Contacter cet utilisateur</span>
                        </button>
                      </div>
                    </div>

                    {req.screenshotBase64 && (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(req.screenshotBase64)}
                        className="w-full rounded-2xl overflow-hidden border border-black/10 dark:border-white/10 bg-black/5 cursor-pointer"
                      >
                        <img
                          src={req.screenshotBase64}
                          alt={`Reçu ${req.reference}`}
                          className="w-full max-h-56 object-contain"
                        />
                        <span className="block py-1 text-[11px] font-medium text-[#5E5B55] dark:text-[#A8A49E]">
                          Cliquer pour agrandir la capture du dépôt
                        </span>
                      </button>
                    )}

                    {rejectingId === req.id ? (
                      <div className="space-y-2.5 pt-2 border-t border-black/10 dark:border-white/10">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Motif du refus visible par l'utilisateur (ex : capture floue, montant incorrect)..."
                          className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={decidingId === req.id}
                            onClick={() => handleReject(req)}
                            className="flex-1 min-h-[42px] rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirmer le refus
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(null);
                              setRejectReason('');
                            }}
                            className="min-h-[42px] px-4 rounded-xl border border-black/15 dark:border-white/15 text-xs font-medium cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={decidingId === req.id}
                          onClick={() => handleApprove(req)}
                          className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{decidingId === req.id ? 'Traitement...' : 'VALIDER & ACTIVER'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === req.id}
                          onClick={() => setRejectingId(req.id)}
                          className="flex-1 min-h-[44px] rounded-xl border border-red-500/35 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>REFUSER</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Manual Subscription Activation */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-[#E86F2C]" />
                <h2 className="font-display text-lg font-bold">Activer un abonnement manuellement</h2>
              </div>
              <form onSubmit={handleManualActivate} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium mb-1.5">Utilisateur</label>
                  <select
                    value={manualUserId}
                    onChange={(e) => setManualUserId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="">-- Choisir un élève --</option>
                    {allUsers
                      .filter((u) => u.role === 'student')
                      .map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({u.className})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5">Pass à activer</label>
                  <select
                    value={manualOfferId}
                    onChange={(e) => setManualOfferId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="">-- Choisir une offre --</option>
                    {offers.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.title} ({o.durationDays} j)
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={manualActivating}
                  className="min-h-[44px] px-5 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {manualActivating ? 'Activation...' : 'Activer maintenant'}
                </button>
              </form>
              {manualMsg && <p className="text-sm text-[#E86F2C] font-medium">{manualMsg}</p>}
            </section>

            {/* PART 3: GROUP MODERATION ALERTS (3 distinct student reports -> manual admin choice) */}
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-red-500" />
                <h2 className="font-display text-lg font-bold">
                  Alertes groupes sécurisés (3+ signalements)
                </h2>
              </div>
              {pendingGroupAlerts.length === 0 ? (
                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Aucune alerte de modération en attente.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {pendingGroupAlerts.map((al) => (
                    <div
                      key={al.id}
                      className="rounded-3xl border border-red-500/30 bg-white dark:bg-[#1E1E1C] p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                            Groupe : {al.groupName} · {al.reporterIds.length} signalements distincts
                          </p>
                          <p className="font-display font-bold text-base mt-0.5">
                            Élève signalé : {al.targetUserName}
                          </p>
                        </div>
                        <Flag className="w-4 h-4 text-red-500 shrink-0" />
                      </div>

                      <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-1 text-xs">
                        <p className="font-semibold text-[#5E5B55] dark:text-[#A8A49E]">
                          Extraits signalés (masqués en attente de ta décision) :
                        </p>
                        {al.sampleMessages.slice(0, 3).map((txt, idx) => (
                          <p key={idx} className="italic">
                            « {txt} »
                          </p>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={async () => {
                            const batch = writeBatch(db);
                            const mId = `${al.groupId}_${al.targetUserId}`;
                            const mSnap = await getDoc(doc(db, 'groupMembers', mId));
                            if (mSnap.exists()) {
                              batch.update(doc(db, 'groupMembers', mId), {
                                status: 'removed',
                                updatedAt: serverTimestamp(),
                              });
                            }
                            batch.update(doc(db, 'groupAlerts', al.id), {
                              status: 'resolved',
                              actionTaken: 'removed',
                              updatedAt: serverTimestamp(),
                            });
                            await batch.commit();
                          }}
                          className="min-h-[40px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Retirer du groupe
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const batch = writeBatch(db);
                            const banRef = doc(db, 'groupBans', al.targetUserId);
                            const existingBan = await getDoc(banRef);
                            if (existingBan.exists()) {
                              batch.update(banRef, {
                                userName: al.targetUserName,
                                reason: `Retiré suite à ${al.reporterIds.length} signalements dans ${al.groupName}`,
                                bannedBy: adminUid,
                              });
                            } else {
                              batch.set(banRef, {
                                userId: al.targetUserId,
                                userName: al.targetUserName,
                                reason: `Retiré suite à ${al.reporterIds.length} signalements dans ${al.groupName}`,
                                bannedBy: adminUid,
                                createdAt: serverTimestamp(),
                              });
                            }
                            const mId = `${al.groupId}_${al.targetUserId}`;
                            const mSnap = await getDoc(doc(db, 'groupMembers', mId));
                            if (mSnap.exists()) {
                              batch.update(doc(db, 'groupMembers', mId), {
                                status: 'removed',
                                updatedAt: serverTimestamp(),
                              });
                            }
                            batch.update(doc(db, 'groupAlerts', al.id), {
                              status: 'resolved',
                              actionTaken: 'banned',
                              updatedAt: serverTimestamp(),
                            });
                            await batch.commit();
                          }}
                          className="min-h-[40px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Bannir de tous les groupes
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'groupAlerts', al.id), {
                              status: 'resolved',
                              actionTaken: 'ignored',
                              updatedAt: serverTimestamp(),
                            });
                          }}
                          className="min-h-[40px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold cursor-pointer"
                        >
                          Ignorer
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ADMIN CATALOGUE & PUBS (PRODUITS, VIDÉOS, LIENS TIKTOK/WHATSAPP/FB, WHATSAPP PRIVÉ PAR RESPONSABLE) */}
        {tab === 'catalog' && (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-2xl font-bold">Catalogue YAKO &amp; Publicités Admin</h1>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                Publie tes produits, vidéos de quelques secondes, photos, liens TikTok / WhatsApp / YouTube / partenaires avec un numéro WhatsApp privé par responsable et un ciblage libre (n&apos;importe quelle catégorie ou groupe).
              </p>
            </div>

            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-lg font-bold">
                {editingCatId ? 'Modifier cet élément du catalogue' : 'Ajouter au catalogue / Publier une pub'}
              </h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!catTitle.trim()) return;
                  setCatSaving(true);
                  setCatMsg(null);
                  const id = editingCatId || `cat_${Date.now()}`;
                  const resolvedGroupName =
                    catTargetType === 'group'
                      ? groups.find((g) => g.id === catTargetValue)?.name || catTargetValue
                      : '';
                  try {
                    const basePayload = {
                      title: catTitle.trim().slice(0, 160),
                      category: catCategory,
                      description: catDesc.trim().slice(0, 1200),
                      priceLabel: catPriceLabel.trim().slice(0, 80),
                      imageBase64: catImage,
                      videoBase64: catVideo,
                      videoUrl: catVideoUrl.trim().slice(0, 300),
                      externalUrl: catExternalUrl.trim().slice(0, 300),
                      whatsappNumber: catWhatsapp.trim().slice(0, 40),
                      responsibleName: catResponsible.trim().slice(0, 120),
                      targetType: catTargetType,
                      targetValue: catTargetType === 'all' || catTargetType === 'students' || catTargetType === 'sponsors' ? '' : catTargetValue.trim().slice(0, 128),
                      targetGroupName: resolvedGroupName.slice(0, 120),
                      isActive: true,
                      updatedAt: serverTimestamp(),
                    };
                    if (editingCatId) {
                      await updateDoc(doc(db, 'adminCatalog', id), basePayload);
                    } else {
                      await setDoc(doc(db, 'adminCatalog', id), {
                        id,
                        ...basePayload,
                        createdBy: adminUid,
                        createdAt: serverTimestamp(),
                      });
                    }
                    setEditingCatId(null);
                    setCatTitle('');
                    setCatDesc('');
                    setCatPriceLabel('');
                    setCatImage('');
                    setCatVideo('');
                    setCatVideoUrl('');
                    setCatExternalUrl('');
                    setCatWhatsapp('');
                    setCatResponsible('');
                    setCatTargetType('all');
                    setCatTargetValue('');
                    setCatMsg({ type: 'success', text: 'Élément enregistré et diffusé dans le catalogue !' });
                  } catch (err) {
                    setCatMsg({
                      type: 'error',
                      text: err instanceof Error ? err.message : 'Erreur d\'enregistrement du catalogue.',
                    });
                  } finally {
                    setCatSaving(false);
                  }
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Titre du produit, vidéo ou partenaire *"
                    value={catTitle}
                    onChange={(e) => setCatTitle(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <select
                    value={catCategory}
                    onChange={(e) => setCatCategory(e.target.value as AdminCatalogItem['category'])}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="produit">Produit</option>
                    <option value="publicite">Publicité Admin</option>
                    <option value="partenaire">Partenaire</option>
                    <option value="video">Vidéo</option>
                    <option value="promo">Promo / Offre spéciale</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Prix ou badge (ex : 5 000 F, Promo -20%)"
                    value={catPriceLabel}
                    onChange={(e) => setCatPriceLabel(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>

                <textarea
                  rows={3}
                  maxLength={1150}
                  placeholder="Description, avantages, détails du produit ou du partenaire..."
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="w-full p-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="url"
                    placeholder="Lien vidéo TikTok / WhatsApp / YouTube / FB"
                    value={catVideoUrl}
                    onChange={(e) => setCatVideoUrl(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <input
                    type="url"
                    placeholder="Lien site / boutique / info (optionnel)"
                    value={catExternalUrl}
                    onChange={(e) => setCatExternalUrl(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="WhatsApp privé du responsable (+225 ...)"
                    value={catWhatsapp}
                    onChange={(e) => setCatWhatsapp(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Nom du responsable (pour se renseigner)"
                    value={catResponsible}
                    onChange={(e) => setCatResponsible(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>

                {/* Ciblage libre Admin : toute catégorie ou n'importe quel groupe */}
                <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#161615] p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-[#E86F2C]">
                    Ciblage libre (toute catégorie ou n&apos;importe quel groupe)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={catTargetType}
                      onChange={(e) => {
                        const next = e.target.value as CampaignTargetType;
                        setCatTargetType(next);
                        if (next === 'level') setCatTargetValue('Secondaire');
                        else if (next === 'class') setCatTargetValue(allClasses[0] || '3e');
                        else if (next === 'group') setCatTargetValue(groups[0]?.id || '');
                        else setCatTargetValue('');
                      }}
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                    >
                      <option value="all">Tout le monde (élèves + sponsors)</option>
                      <option value="students">Tous les élèves</option>
                      <option value="sponsors">Tous les sponsors &amp; partenaires</option>
                      <option value="level">Une catégorie / niveau (Primaire, Secondaire, Supérieur)</option>
                      <option value="class">Une classe ou Examens BEPC/BAC</option>
                      <option value="group">Un groupe sécurisé précis</option>
                    </select>

                    {catTargetType === 'level' && (
                      <select
                        value={catTargetValue}
                        onChange={(e) => setCatTargetValue(e.target.value)}
                        className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                      >
                        <option value="Primaire">Primaire</option>
                        <option value="Secondaire">Secondaire</option>
                        <option value="Supérieur">Supérieur</option>
                      </select>
                    )}

                    {catTargetType === 'class' && (
                      <select
                        value={catTargetValue}
                        onChange={(e) => setCatTargetValue(e.target.value)}
                        className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                      >
                        <option value="BEPC_BAC">Examens BEPC (3e) &amp; BAC (Terminales)</option>
                        {allClasses.map((cl) => (
                          <option key={cl} value={cl}>{cl}</option>
                        ))}
                      </select>
                    )}

                    {catTargetType === 'group' && (
                      <select
                        value={catTargetValue}
                        onChange={(e) => setCatTargetValue(e.target.value)}
                        className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                      >
                        {groups.length === 0 ? (
                          <option value="">Aucun groupe créé</option>
                        ) : (
                          groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.space})
                            </option>
                          ))
                        )}
                      </select>
                    )}
                  </div>
                </div>

                {/* Upload Photo + Upload Vidéo courte (quelques secondes) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-dashed border-black/20 dark:border-white/20 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold flex items-center gap-1.5">
                        <ImagePlus className="w-4 h-4 text-[#E86F2C]" /> Photo compressée
                      </span>
                      {catImage && (
                        <button
                          type="button"
                          onClick={() => setCatImage('')}
                          className="text-red-600 font-semibold cursor-pointer"
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={catMediaBusy}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setCatMediaBusy(true);
                        setCatMsg(null);
                        try {
                          const res = await compressSponsorImage(file);
                          setCatImage(res.dataUrl);
                        } catch (err) {
                          setCatMsg({ type: 'error', text: err instanceof Error ? err.message : 'Erreur photo.' });
                        } finally {
                          setCatMediaBusy(false);
                        }
                      }}
                      className="text-xs w-full"
                    />
                    {catImage && (
                      <img src={catImage} alt="Aperçu" className="w-full max-h-36 object-cover rounded-xl" />
                    )}
                  </div>

                  <div className="rounded-2xl border border-dashed border-black/20 dark:border-white/20 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold flex items-center gap-1.5">
                        <Video className="w-4 h-4 text-[#E86F2C]" /> Vidéo courte (quelques secondes, 15s max)
                      </span>
                      {catVideo && (
                        <button
                          type="button"
                          onClick={() => setCatVideo('')}
                          className="text-red-600 font-semibold cursor-pointer"
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                    <input
                      type="file"
                      accept="video/*"
                      disabled={catMediaBusy}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setCatMediaBusy(true);
                        setCatMsg(null);
                        try {
                          const res = await processShortVideo(file);
                          setCatVideo(res.dataUrl);
                        } catch (err) {
                          setCatMsg({ type: 'error', text: err instanceof Error ? err.message : 'Erreur vidéo.' });
                        } finally {
                          setCatMediaBusy(false);
                        }
                      }}
                      className="text-xs w-full"
                    />
                    {catVideo && (
                      <video src={catVideo} controls playsInline className="w-full max-h-36 rounded-xl bg-black" />
                    )}
                  </div>
                </div>

                {catMsg && (
                  <p className={`text-xs font-medium ${catMsg.type === 'error' ? 'text-red-600' : 'text-emerald-600'}`}>
                    {catMsg.text}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={catSaving || catMediaBusy}
                    className="min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {catSaving ? 'Enregistrement...' : editingCatId ? 'Enregistrer les modifications' : 'Publier dans le Catalogue'}
                  </button>
                  {editingCatId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(null);
                        setCatTitle('');
                        setCatDesc('');
                        setCatPriceLabel('');
                        setCatImage('');
                        setCatVideo('');
                        setCatVideoUrl('');
                        setCatExternalUrl('');
                        setCatWhatsapp('');
                        setCatResponsible('');
                      }}
                      className="min-h-[42px] px-4 rounded-xl border border-black/15 text-xs font-semibold cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              </form>
            </section>

            {/* Liste des éléments du Catalogue */}
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold">Éléments du Catalogue ({adminCatalog.length})</h2>
              {adminCatalog.length === 0 ? (
                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Aucun produit ou vidéo publié dans le catalogue pour le moment.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {adminCatalog.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-semibold uppercase text-[#E86F2C]">
                            {item.category} {item.priceLabel ? `· ${item.priceLabel}` : ''}
                          </span>
                          <h3 className="font-display font-bold text-base">{item.title}</h3>
                        </div>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg ${item.isActive ? 'bg-emerald-500/15 text-emerald-600' : 'bg-red-500/15 text-red-600'}`}>
                          {item.isActive ? 'Visible' : 'Masqué'}
                        </span>
                      </div>

                      {item.imageBase64 && (
                        <img src={item.imageBase64} alt={item.title} className="w-full max-h-44 object-cover rounded-2xl border border-black/10 dark:border-white/10" />
                      )}
                      {item.videoBase64 && (
                        <video src={item.videoBase64} controls playsInline className="w-full max-h-48 rounded-2xl bg-black" />
                      )}
                      {item.description && (
                        <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] whitespace-pre-wrap">{item.description}</p>
                      )}

                      <div className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex flex-wrap gap-x-3 gap-y-1">
                        <span>
                          Cible :{' '}
                          {item.targetType === 'all'
                            ? 'Tous'
                            : item.targetType === 'students'
                            ? 'Tous les élèves'
                            : item.targetType === 'sponsors'
                            ? 'Tous les sponsors'
                            : item.targetType === 'group'
                            ? `Groupe : ${item.targetGroupName || item.targetValue}`
                            : `${item.targetType} (${item.targetValue})`}
                        </span>
                        {item.whatsappNumber && (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            WhatsApp privé : {item.responsibleName ? `${item.responsibleName} · ` : ''}{item.whatsappNumber}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-2 border-t border-black/8 dark:border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatId(item.id);
                            setCatTitle(item.title);
                            setCatCategory(item.category);
                            setCatDesc(item.description);
                            setCatPriceLabel(item.priceLabel);
                            setCatImage(item.imageBase64);
                            setCatVideo(item.videoBase64);
                            setCatVideoUrl(item.videoUrl);
                            setCatExternalUrl(item.externalUrl);
                            setCatWhatsapp(item.whatsappNumber);
                            setCatResponsible(item.responsibleName);
                            setCatTargetType(item.targetType);
                            setCatTargetValue(item.targetValue);
                          }}
                          className="min-h-[34px] px-3 rounded-xl border border-black/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Modifier
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDoc(doc(db, 'adminCatalog', item.id), {
                              isActive: !item.isActive,
                              updatedAt: serverTimestamp(),
                            })
                          }
                          className="min-h-[34px] px-3 rounded-xl border border-black/15 text-xs font-medium cursor-pointer"
                        >
                          {item.isActive ? 'Masquer' : 'Afficher'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteDoc(doc(db, 'adminCatalog', item.id))}
                          className="min-h-[34px] px-3 rounded-xl border border-red-500/25 text-red-600 text-xs font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* PART 3 TAB: FLUX DES SPONSORS (VALIDATION OBLIGATOIRE + PUB ADMIN LIBRE + LAISSER / SUPPRIMER) */}
        {tab === 'sponsor_flux' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold">Flux des sponsors &amp; Publicités</h1>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Chaque publicité sponsor ou partenaire (avec photo ou vidéo courte) doit recevoir ta validation (« VALIDER &amp; PUBLIER ») avant d&apos;apparaître sur la plateforme. Tu peux aussi publier tes propres publicités dans n&apos;importe quelle catégorie ou groupe.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminAdForm((v) => !v)}
                className="min-h-[42px] px-4 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Plus className="w-4 h-4" />
                <span>{showAdminAdForm ? 'Fermer le formulaire Pub Admin' : 'Publier une publicité Admin'}</span>
              </button>
            </div>

            {showAdminAdForm && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!admAdTitle.trim()) return;
                  setAdmAdMsg(null);
                  const cid = `camp_adm_${Date.now()}`;
                  const resolvedTargetVal =
                    admAdTargetType === 'all' || admAdTargetType === 'students' || admAdTargetType === 'sponsors'
                      ? ''
                      : admAdTargetValue.trim().slice(0, 128);
                  try {
                    await setDoc(doc(db, 'sponsorCampaigns', cid), {
                      id: cid,
                      sponsorId: adminUid,
                      sponsorName: admAdResponsible.trim().slice(0, 120) || 'YAKO Officiel',
                      offerId: 'admin_unlimited',
                      offerTitle: 'Publicité Administrateur',
                      campaignType: admAdType,
                      title: admAdTitle.trim().slice(0, 160),
                      shortText: admAdText.trim().slice(0, 1000),
                      imageBase64: admAdImage,
                      videoBase64: admAdVideo,
                      videoUrl: admAdVideoUrl.trim().slice(0, 300),
                      ctaUrl: admAdCtaUrl.trim().slice(0, 300),
                      whatsappNumber: admAdWhatsapp.trim().slice(0, 40),
                      responsibleName: admAdResponsible.trim().slice(0, 120),
                      targetType: admAdTargetType,
                      targetValue: resolvedTargetVal,
                      quizTitle: '',
                      quizQuestions: [],
                      status: 'published',
                      removalReason: '',
                      viewsCount: 0,
                      clicksCount: 0,
                      expiresAtIso: '',
                      createdAt: serverTimestamp(),
                      updatedAt: serverTimestamp(),
                    });
                    setAdmAdTitle('');
                    setAdmAdText('');
                    setAdmAdImage('');
                    setAdmAdVideo('');
                    setAdmAdVideoUrl('');
                    setAdmAdCtaUrl('');
                    setAdmAdWhatsapp('');
                    setAdmAdResponsible('');
                    setAdmAdMsg('Publicité Admin publiée immédiatement !');
                  } catch (err) {
                    setAdmAdMsg(err instanceof Error ? err.message : 'Erreur publication Admin.');
                  }
                }}
                className="rounded-3xl border border-[#E86F2C]/40 bg-white dark:bg-[#1E1E1C] p-5 space-y-4"
              >
                <h2 className="font-display text-base font-bold text-[#E86F2C]">
                  Nouvelle publicité Admin (toute catégorie ou groupe)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={admAdType}
                    onChange={(e) => setAdmAdType(e.target.value as 'ad' | 'banner' | 'mot')}
                    className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="ad">Annonce complète</option>
                    <option value="banner">Bannière rotative en haut</option>
                    <option value="mot">Mot du grand frère</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Titre de la publicité *"
                    value={admAdTitle}
                    onChange={(e) => setAdmAdTitle(e.target.value)}
                    className="sm:col-span-2 min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="Texte de la publicité..."
                  value={admAdText}
                  onChange={(e) => setAdmAdText(e.target.value)}
                  className="w-full p-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="url"
                    placeholder="Lien TikTok / WhatsApp / YouTube / FB"
                    value={admAdVideoUrl}
                    onChange={(e) => setAdmAdVideoUrl(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <input
                    type="url"
                    placeholder="Lien externe / site"
                    value={admAdCtaUrl}
                    onChange={(e) => setAdmAdCtaUrl(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="WhatsApp privé responsable"
                    value={admAdWhatsapp}
                    onChange={(e) => setAdmAdWhatsapp(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Nom du responsable"
                    value={admAdResponsible}
                    onChange={(e) => setAdmAdResponsible(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={admAdTargetType}
                    onChange={(e) => {
                      const next = e.target.value as CampaignTargetType;
                      setAdmAdTargetType(next);
                      if (next === 'level') setAdmAdTargetValue('Secondaire');
                      else if (next === 'class') setAdmAdTargetValue('BEPC_BAC');
                      else if (next === 'group') setAdmAdTargetValue(groups[0]?.id || '');
                      else setAdmAdTargetValue('');
                    }}
                    className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="all">Cible : Tout le monde</option>
                    <option value="students">Cible : Tous les élèves</option>
                    <option value="sponsors">Cible : Tous les sponsors</option>
                    <option value="level">Cible : Niveau (Primaire/Secondaire/Supérieur)</option>
                    <option value="class">Cible : Classe / BEPC-BAC</option>
                    <option value="group">Cible : Un groupe précis</option>
                  </select>
                  {admAdTargetType === 'level' && (
                    <select
                      value={admAdTargetValue}
                      onChange={(e) => setAdmAdTargetValue(e.target.value)}
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                    >
                      <option value="Primaire">Primaire</option>
                      <option value="Secondaire">Secondaire</option>
                      <option value="Supérieur">Supérieur</option>
                    </select>
                  )}
                  {admAdTargetType === 'class' && (
                    <select
                      value={admAdTargetValue}
                      onChange={(e) => setAdmAdTargetValue(e.target.value)}
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                    >
                      <option value="BEPC_BAC">BEPC / BAC</option>
                      {allClasses.map((cl) => (
                        <option key={cl} value={cl}>{cl}</option>
                      ))}
                    </select>
                  )}
                  {admAdTargetType === 'group' && (
                    <select
                      value={admAdTargetValue}
                      onChange={(e) => setAdmAdTargetValue(e.target.value)}
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                    >
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>{g.name} ({g.space})</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs space-y-1">
                    <span className="font-semibold block">Photo (optionnel)</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={admAdMediaBusy}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setAdmAdMediaBusy(true);
                        try {
                          const r = await compressSponsorImage(f);
                          setAdmAdImage(r.dataUrl);
                        } catch (err) {
                          setAdmAdMsg(err instanceof Error ? err.message : 'Erreur photo.');
                        } finally {
                          setAdmAdMediaBusy(false);
                        }
                      }}
                    />
                  </label>
                  <label className="text-xs space-y-1">
                    <span className="font-semibold block">Vidéo courte (quelques secondes, 15s max)</span>
                    <input
                      type="file"
                      accept="video/*"
                      disabled={admAdMediaBusy}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setAdmAdMediaBusy(true);
                        try {
                          const r = await processShortVideo(f);
                          setAdmAdVideo(r.dataUrl);
                        } catch (err) {
                          setAdmAdMsg(err instanceof Error ? err.message : 'Erreur vidéo.');
                        } finally {
                          setAdmAdMediaBusy(false);
                        }
                      }}
                    />
                  </label>
                </div>
                {admAdMsg && <p className="text-xs font-medium text-[#E86F2C]">{admAdMsg}</p>}
                <button
                  type="submit"
                  disabled={admAdMediaBusy}
                  className="min-h-[40px] px-5 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold cursor-pointer"
                >
                  Publier immédiatement (Admin)
                </button>
              </form>
            )}

            {sponsorCampaigns.length === 0 ? (
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-8 text-center text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                Aucune campagne sponsor publiée pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {sponsorCampaigns.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-3xl border p-5 space-y-3 bg-white dark:bg-[#1E1E1C] ${
                      c.status === 'pending_admin'
                        ? 'border-[#E86F2C]'
                        : 'border-black/10 dark:border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#E86F2C]">
                          {c.sponsorName} · {c.offerTitle} ({c.campaignType})
                        </p>
                        <h3 className="font-display font-bold text-base mt-0.5">{c.title}</h3>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg ${
                          c.status === 'pending_admin'
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : c.status === 'published'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-red-500/15 text-red-600 dark:text-red-400'
                        }`}
                      >
                        {c.status === 'pending_admin'
                          ? 'À valider par l\'Admin'
                          : c.status === 'published'
                          ? 'Publiée'
                          : 'Supprimée'}
                      </span>
                    </div>

                    {c.shortText && (
                      <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4]">{c.shortText}</p>
                    )}

                    {c.imageBase64 && (
                      <img
                        src={c.imageBase64}
                        alt={c.title}
                        className="w-full max-h-48 object-cover rounded-2xl border border-black/10 dark:border-white/10"
                      />
                    )}

                    {c.videoBase64 && (
                      <video
                        src={c.videoBase64}
                        controls
                        playsInline
                        className="w-full max-h-52 rounded-2xl bg-black border border-black/10 dark:border-white/10"
                      />
                    )}

                    <div className="text-xs text-[#5E5B55] dark:text-[#A8A49E] flex flex-wrap gap-x-4 gap-y-1">
                      <span>{c.viewsCount} vues · {c.clicksCount} clics</span>
                      {c.videoUrl && (
                        <a
                          href={c.videoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#E86F2C] underline"
                        >
                          Lien vidéo
                        </a>
                      )}
                      {c.whatsappNumber && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          WhatsApp : {c.responsibleName ? `${c.responsibleName} · ` : ''}{c.whatsappNumber}
                        </span>
                      )}
                      {c.targetType !== 'all' && (
                        <span>
                          Cible : {c.targetType} ({c.targetValue || '—'})
                        </span>
                      )}
                    </div>

                    {c.status === 'removed' && c.removalReason && (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        Motif affiché au sponsor : {c.removalReason}
                      </p>
                    )}

                    {removingCampaignId === c.id ? (
                      <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
                        <input
                          type="text"
                          value={removalReasonText}
                          onChange={(e) => setRemovalReasonText(e.target.value)}
                          placeholder="Motif visible par le sponsor (ex : contenu non conforme)..."
                          className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDoc(doc(db, 'sponsorCampaigns', c.id), {
                                status: 'removed',
                                removalReason:
                                  removalReasonText.trim().slice(0, 390) ||
                                  'Contenu retiré par l\'administrateur.',
                                updatedAt: serverTimestamp(),
                              });
                              setRemovingCampaignId(null);
                              setRemovalReasonText('');
                            }}
                            className="flex-1 min-h-[40px] rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirmer SUPPRIMER
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRemovingCampaignId(null);
                              setRemovalReasonText('');
                            }}
                            className="min-h-[40px] px-4 rounded-xl border border-black/15 dark:border-white/15 text-xs cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2 pt-2">
                        {c.status !== 'published' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDoc(doc(db, 'sponsorCampaigns', c.id), {
                                status: 'published',
                                removalReason: '',
                                updatedAt: serverTimestamp(),
                              });
                            }}
                            className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            VALIDER &amp; PUBLIER
                          </button>
                        )}
                        {c.status !== 'removed' && (
                          <button
                            type="button"
                            onClick={() => {
                              setRemovingCampaignId(c.id);
                              setRemovalReasonText('');
                            }}
                            className="flex-1 min-h-[42px] rounded-xl border border-red-500/35 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
                          >
                            SUPPRIMER
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PART 3 TAB: BOÎTE SPONSORS (PRÉSENT/ABSENT + CRÉER UN PARTENAIRE + DEMANDES + WHATSAPP) */}
        {tab === 'sponsor_box' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold">Boîte Sponsors &amp; Partenaires</h1>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Gère ta disponibilité face aux partenaires, réponds aux fiches de l&apos;agent d&apos;accueil et crée des accès partenaires sur mesure.
                </p>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => {
                  const next = !adminPresent;
                  setAdminPresent(next);
                  void persistAppConfig({ adminPresent: next });
                }}
                className={`min-h-[44px] px-5 rounded-2xl text-sm font-semibold cursor-pointer transition-colors shrink-0 ${
                  adminPresent
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-[#1E1E1C] border border-black/15 dark:border-white/15'
                }`}
              >
                {adminPresent ? 'Statut Admin : PRÉSENT (message direct)' : 'Statut Admin : ABSENT (agent d\'accueil)'}
              </button>
            </div>

            {/* Créer un partenaire */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-lg font-bold">Créer un partenaire (offre 12 ou 13)</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPartnerMsg(null);
                  const targetUid = partnerUserId || allUsers.find((u) => u.role === 'sponsor')?.uid;
                  if (!targetUid) {
                    setPartnerMsg('Sélectionne un compte sponsor.');
                    return;
                  }
                  setCreatingPartner(true);
                  try {
                    const token = await auth.currentUser?.getIdToken();
                    const resp = await fetch('/api/payments/calculate-dates', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({ durationDays: Math.max(1, partnerDurationDays) }),
                    });
                    const dates = await resp.json();
                    if (!resp.ok) throw new Error(dates.error || 'Calcul serveur impossible.');

                    const subSnap = await getDoc(doc(db, 'sponsorSubscriptions', targetUid));
                    const existingPub = subSnap.exists()
                      ? Boolean((subSnap.data() as SponsorSubscription).hasPublishedOnce)
                      : false;

                    await setDoc(doc(db, 'sponsorSubscriptions', targetUid), {
                      userId: targetUid,
                      offerId: partnerFreeExchange ? 'sponsor_offer_13' : 'sponsor_offer_12',
                      offerTitle: partnerTitle.trim().slice(0, 120) || 'Partenaire officiel',
                      isPartner: true,
                      isFreeExchange: partnerFreeExchange,
                      priceFcfa: partnerFreeExchange ? 0 : Math.max(0, Number(partnerPriceFcfa) || 0),
                      blocks: partnerBlocks.length > 0 ? partnerBlocks : ['ad'],
                      maxCampaignsPerSub: 20,
                      limitsSummary: 'Quota partenaire (20 campagnes actives max) · Côte d\'Ivoire',
                      whatsappContact: partnerWhatsapp.trim().slice(0, 40),
                      startIso: dates.startIso,
                      endIso: dates.endIso,
                      status: 'active',
                      hasPublishedOnce: existingPub,
                      updatedAt: serverTimestamp(),
                    });
                    setPartnerMsg('Accès partenaire / accord négocié activé !');
                  } catch (err) {
                    setPartnerMsg(err instanceof Error ? err.message : 'Erreur création partenaire.');
                  } finally {
                    setCreatingPartner(false);
                  }
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <select
                    value={partnerUserId}
                    onChange={(e) => setPartnerUserId(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="">-- Choisir un sponsor --</option>
                    {allUsers.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName} ({u.role === 'sponsor' ? 'Sponsor' : u.className})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Libellé du partenariat / accord"
                    value={partnerTitle}
                    onChange={(e) => setPartnerTitle(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    placeholder="Durée (jours)"
                    value={partnerDurationDays}
                    onChange={(e) => setPartnerDurationDays(Number(e.target.value))}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                  <input
                    type="number"
                    min={0}
                    disabled={partnerFreeExchange}
                    placeholder="Prix négocié FCFA"
                    value={partnerFreeExchange ? 0 : partnerPriceFcfa}
                    onChange={(e) => setPartnerPriceFcfa(Number(e.target.value))}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono disabled:opacity-50"
                  />
                  <input
                    type="tel"
                    placeholder="WhatsApp privé partenaire"
                    value={partnerWhatsapp}
                    onChange={(e) => setPartnerWhatsapp(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={partnerFreeExchange}
                      onChange={(e) => setPartnerFreeExchange(e.target.checked)}
                    />
                    <span>Échange sans argent (0 F)</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs font-semibold">Blocs activés :</span>
                    {(['ad', 'stats', 'targeting', 'quiz'] as SponsorBlock[]).map((blk) => (
                      <label key={blk} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={partnerBlocks.includes(blk)}
                          onChange={(e) => {
                            setPartnerBlocks((prev) =>
                              e.target.checked ? [...prev, blk] : prev.filter((b) => b !== blk)
                            );
                          }}
                        />
                        <span>{SPONSOR_BLOCK_LABELS[blk]}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creatingPartner}
                  className="min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {creatingPartner ? 'Activation...' : 'Valider l\'accord / Créer le partenaire'}
                </button>
                {partnerMsg && <p className="text-sm text-[#E86F2C] font-medium">{partnerMsg}</p>}
              </form>
            </section>

            {/* Demandes reçues (Boîte Sponsors & Négociations) */}
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold">Fiches, négociations &amp; demandes reçues</h2>
              {sponsorInquiries.length === 0 ? (
                <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Aucune demande partenaire reçue pour l&apos;instant.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {sponsorInquiries.map((inq) => {
                    const waDigits = (inq.whatsapp || '').replace(/\D/g, '');
                    return (
                      <div
                        key={inq.id}
                        className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-display font-bold text-base">
                              {inq.contactName} {inq.company ? `· ${inq.company}` : ''}
                            </p>
                            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                              Commune : {inq.commune || '—'} · Budget/Offre : {inq.budget || '—'} · Durée : {inq.duration || '—'}
                            </p>
                          </div>
                          <select
                            value={inq.status}
                            onChange={async (e) => {
                              await updateDoc(doc(db, 'sponsorInquiries', inq.id), {
                                status: e.target.value,
                                updatedAt: serverTimestamp(),
                              });
                            }}
                            className="min-h-[34px] px-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-xs font-medium"
                          >
                            <option value="new">Nouvelle</option>
                            <option value="contacted">En discussion</option>
                            <option value="converted">Accord validé</option>
                            <option value="archived">Archivée</option>
                          </select>
                        </div>

                        <p className="text-sm text-[#3F3D39] dark:text-[#D0CCC4] bg-black/[0.03] dark:bg-white/[0.04] rounded-2xl p-3">
                          {inq.summary || inq.promotionGoal}
                        </p>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const numericBudget = Number((inq.budget || '').replace(/\D/g, '')) || 0;
                              setPartnerUserId(inq.userId);
                              setPartnerTitle(inq.company ? `Accord ${inq.company}` : `Accord ${inq.contactName}`);
                              if (numericBudget > 0) {
                                setPartnerPriceFcfa(numericBudget);
                                setPartnerFreeExchange(false);
                              }
                              setPartnerWhatsapp(inq.whatsapp || '');
                              setPartnerMsg('Formulaire pré-rempli ci-dessus : ajuste le prix ou la durée et valide l\'accord.');
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Handshake className="w-3.5 h-3.5" />
                            <span>Décider / Accord négocié</span>
                          </button>
                          {waDigits.length >= 8 && (
                            <a
                              href={`https://wa.me/${waDigits}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>WhatsApp ({inq.whatsapp})</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedThreadUid(inq.userId);
                              setTab('comms');
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#E86F2C]" />
                            <span>Messagerie YAKO</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* PART 3 TAB: GROUPES SÉCURISÉS (CRÉER, INVITER, MODÉRER, BANNIS) */}
        {tab === 'groups' && (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-2xl font-bold">Groupes sécurisés (Admin uniquement)</h1>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                Seul l&apos;admin crée des groupes (Secondaire OU Supérieur séparés, jamais Primaire) et invite les membres avec un motif.
              </p>
            </div>

            {/* Create Group Form */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-lg font-bold">Créer un nouveau groupe</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!groupName.trim()) return;
                  const gid = `grp_${Date.now()}`;
                  await setDoc(doc(db, 'groups', gid), {
                    id: gid,
                    name: groupName.trim().slice(0, 100),
                    description: groupDesc.trim().slice(0, 400),
                    category: groupCategory,
                    space: groupSpace,
                    status: 'open',
                    createdBy: adminUid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                  setGroupName('');
                  setGroupDesc('');
                  setSelectedGroupId(gid);
                }}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
              >
                <input
                  type="text"
                  required
                  placeholder="Nom du groupe (ex : Maths Terminale C)"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <select
                  value={groupSpace}
                  onChange={(e) => setGroupSpace(e.target.value as 'Secondaire' | 'Supérieur')}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                >
                  <option value="Secondaire">Espace Secondaire (6e - Tle)</option>
                  <option value="Supérieur">Espace Supérieur (Université/Formation)</option>
                </select>
                <select
                  value={groupCategory}
                  onChange={(e) =>
                    setGroupCategory(e.target.value as 'etude' | 'echange' | 'discussion')
                  }
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                >
                  <option value="etude">Catégorie : Étude</option>
                  <option value="echange">Catégorie : Échange</option>
                  <option value="discussion">Catégorie : Discussion</option>
                </select>
                <input
                  type="text"
                  placeholder="Description courte..."
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 lg:col-span-4 min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold justify-self-start cursor-pointer"
                >
                  Créer ce groupe sécurisé
                </button>
              </form>
            </section>

            {/* Manage Existing Groups */}
            {groups.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="space-y-2">
                  <h3 className="font-display text-sm font-bold text-[#5E5B55] dark:text-[#A8A49E]">
                    Tous les groupes ({groups.length})
                  </h3>
                  {groups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGroupId(g.id)}
                      className={`w-full text-left rounded-2xl p-4 border cursor-pointer ${
                        selectedGroupId === g.id
                          ? 'border-[#E86F2C] bg-[#E86F2C]/10'
                          : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C]'
                      }`}
                    >
                      <p className="font-semibold text-sm">{g.name}</p>
                      <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                        {g.space} · {g.category} · {g.status === 'open' ? 'Ouvert' : 'Fermé'}
                      </p>
                    </button>
                  ))}
                </div>

                <div className="lg:col-span-2 space-y-5">
                  {(() => {
                    const activeGrp = groups.find((g) => g.id === selectedGroupId) || groups[0];
                    if (!activeGrp) return null;
                    const bannedUids = new Set(groupBans.map((b) => b.userId));
                    const eligibleStudents = allUsers.filter(
                      (u) =>
                        u.role === 'student' &&
                        u.level === activeGrp.space &&
                        !bannedUids.has(u.uid)
                    );
                    const members = groupMembers.filter((m) => m.groupId === activeGrp.id);

                    return (
                      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="font-display font-bold text-lg">{activeGrp.name}</h3>
                            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                              Espace {activeGrp.space} · {activeGrp.description || activeGrp.category}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDoc(doc(db, 'groups', activeGrp.id), {
                                status: activeGrp.status === 'open' ? 'closed' : 'open',
                                updatedAt: serverTimestamp(),
                              });
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            {activeGrp.status === 'open' ? (
                              <>
                                <Lock className="w-3.5 h-3.5 text-amber-500" />
                                <span>Fermer le groupe</span>
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                                <span>Réouvrir le groupe</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Invite Eligible Student */}
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const target = eligibleStudents.find((s) => s.uid === inviteUserId);
                            if (!target) return;
                            const memberId = `${activeGrp.id}_${target.uid}`;
                            const memberRef = doc(db, 'groupMembers', memberId);
                            const existingMember = await getDoc(memberRef);
                            const cleanInviteReason =
                              inviteReason.trim().slice(0, 290) ||
                              'Invitation à rejoindre ce groupe d\'étude encadré.';
                            if (existingMember.exists()) {
                              await updateDoc(memberRef, {
                                userName: target.displayName.slice(0, 120),
                                userClassName: target.className.slice(0, 80),
                                space: activeGrp.space,
                                inviteReason: cleanInviteReason,
                                status: 'invited',
                                mutedUntilIso: '',
                                updatedAt: serverTimestamp(),
                              });
                            } else {
                              await setDoc(memberRef, {
                                id: memberId,
                                groupId: activeGrp.id,
                                userId: target.uid,
                                userName: target.displayName.slice(0, 120),
                                userClassName: target.className.slice(0, 80),
                                space: activeGrp.space,
                                inviteReason: cleanInviteReason,
                                status: 'invited',
                                mutedUntilIso: '',
                                createdAt: serverTimestamp(),
                                updatedAt: serverTimestamp(),
                              });
                            }
                            setInviteUserId('');
                            setInviteReason('');
                          }}
                          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                        >
                          <select
                            required
                            value={inviteUserId}
                            onChange={(e) => setInviteUserId(e.target.value)}
                            className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-xs sm:text-sm"
                          >
                            <option value="">
                              -- Inviter un élève ({activeGrp.space}) --
                            </option>
                            {eligibleStudents.map((s) => (
                              <option key={s.uid} value={s.uid}>
                                {s.displayName} ({s.className})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Explication de l'invitation..."
                            value={inviteReason}
                            onChange={(e) => setInviteReason(e.target.value)}
                            className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-xs sm:text-sm"
                          />
                          <button
                            type="submit"
                            className="min-h-[40px] px-4 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold cursor-pointer"
                          >
                            Envoyer l&apos;invitation
                          </button>
                        </form>

                        {/* Members List */}
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-[#5E5B55] dark:text-[#A8A49E]">
                            Membres &amp; invitations ({members.length})
                          </p>
                          <div className="divide-y divide-black/8 dark:divide-white/8">
                            {members.map((m) => (
                              <div
                                key={m.id}
                                className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <span>
                                  <strong>{m.userName}</strong> ({m.userClassName}) —{' '}
                                  <span className="text-[#E86F2C]">{m.status}</span>
                                </span>
                                <div className="flex gap-1.5">
                                  {m.status !== 'removed' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateDoc(doc(db, 'groupMembers', m.id), {
                                          status: 'removed',
                                          updatedAt: serverTimestamp(),
                                        })
                                      }
                                      className="px-2.5 py-1 rounded-lg border border-black/15 dark:border-white/15 cursor-pointer"
                                    >
                                      Retirer
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const banRef = doc(db, 'groupBans', m.userId);
                                      const existingBan = await getDoc(banRef);
                                      if (existingBan.exists()) {
                                        await updateDoc(banRef, {
                                          userName: m.userName,
                                          reason: `Banni par l'admin depuis ${activeGrp.name}`,
                                          bannedBy: adminUid,
                                        });
                                      } else {
                                        await setDoc(banRef, {
                                          userId: m.userId,
                                          userName: m.userName,
                                          reason: `Banni par l'admin depuis ${activeGrp.name}`,
                                          bannedBy: adminUid,
                                          createdAt: serverTimestamp(),
                                        });
                                      }
                                      await updateDoc(doc(db, 'groupMembers', m.id), {
                                        status: 'removed',
                                        updatedAt: serverTimestamp(),
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-red-600 border border-red-500/25 cursor-pointer"
                                  >
                                    Bannir
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Group Messages (Admin views all + writes with Admin badge + deletes any) */}
                        <div className="space-y-2.5 pt-2 border-t border-black/10 dark:border-white/10">
                          <p className="text-xs font-semibold text-[#5E5B55] dark:text-[#A8A49E]">
                            Messages du groupe (50 derniers)
                          </p>
                          <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-3 max-h-64 overflow-y-auto space-y-2">
                            {adminGroupMessages.length === 0 ? (
                              <p className="text-xs text-[#5E5B55] text-center py-6">
                                Aucun message dans ce groupe.
                              </p>
                            ) : (
                              adminGroupMessages.map((msg) => (
                                <div
                                  key={msg.id}
                                  className="rounded-xl bg-white dark:bg-[#1E1E1C] border border-black/8 dark:border-white/10 p-2.5 flex items-start justify-between gap-2 text-xs"
                                >
                                  <div>
                                    <p className="font-semibold">
                                      {msg.senderName}{' '}
                                      {msg.senderRole === 'admin' && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#E86F2C] text-white text-[10px]">
                                          Admin
                                        </span>
                                      )}
                                    </p>
                                    <p className="mt-0.5">{msg.text}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      deleteDoc(
                                        doc(db, 'groups', activeGrp.id, 'messages', msg.id)
                                      )
                                    }
                                    className="text-red-500 p-1 rounded hover:bg-red-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))
                            )}
                          </div>

                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (!adminGroupText.trim()) return;
                              const msgId = `gmsg_${Date.now()}_${Math.random()
                                .toString(36)
                                .slice(2, 6)}`;
                              await setDoc(doc(db, 'groups', activeGrp.id, 'messages', msgId), {
                                id: msgId,
                                groupId: activeGrp.id,
                                senderId: adminUid,
                                senderName: 'Équipe YAKO',
                                senderRole: 'admin',
                                text: adminGroupText.trim().slice(0, 1000),
                                hiddenByReports: false,
                                createdAt: serverTimestamp(),
                              });
                              setAdminGroupText('');
                            }}
                            className="flex gap-2"
                          >
                            <input
                              type="text"
                              value={adminGroupText}
                              onChange={(e) => setAdminGroupText(e.target.value)}
                              placeholder="Écrire un message dans ce groupe (badge Admin)..."
                              className="flex-1 min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                            />
                            <button
                              type="submit"
                              disabled={!adminGroupText.trim()}
                              className="min-h-[40px] px-4 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Envoyer (Admin)
                            </button>
                          </form>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Banned Users List ("Bannis" + "Rétablir") */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Ban className="w-5 h-5 text-red-500" />
                <h2 className="font-display text-lg font-bold">Liste des Bannis ({groupBans.length})</h2>
              </div>
              {groupBans.length === 0 ? (
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Aucun utilisateur banni des groupes.
                </p>
              ) : (
                <div className="divide-y divide-black/10 dark:divide-white/10">
                  {groupBans.map((b) => (
                    <div
                      key={b.userId}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-semibold text-sm">{b.userName}</p>
                        <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                          {b.reason || 'Banni par l\'administrateur'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteDoc(doc(db, 'groupBans', b.userId))}
                        className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Rétablir
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: TABLEAU DE BORD (STRICTLY REAL DATA, "0 F" IF EMPTY) */}
        {tab === 'dashboard' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold">Tableau de bord financier</h1>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Données réelles Firestore en temps réel (0 F par défaut si aucune vente validée).
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06] border border-black/8 dark:border-white/10">
                {[
                  { id: 'today', label: 'Aujourd\'hui' },
                  { id: '7d', label: '7 jours' },
                  { id: '30d', label: '30 jours' },
                  { id: 'year', label: 'Année' },
                ].map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setPeriod(p.id as DashboardPeriod)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      period === p.id
                        ? 'bg-white dark:bg-[#262624] text-[#1A1917] dark:text-[#F1EFEA] shadow-sm'
                        : 'text-[#5E5B55] dark:text-[#A8A49E]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="rounded-3xl border border-[#E86F2C]/35 bg-[#E86F2C]/10 p-5">
                <p className="text-xs font-medium text-[#C85517] dark:text-[#F48A4E]">
                  CA période sélectionnée
                </p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {selectedPeriodRevenue} F
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Abonnés actifs</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {dashboardStats.activeSubscribers}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Élèves inscrits</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {dashboardStats.studentsCount}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Sponsors inscrits</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {dashboardStats.sponsorsCount}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Demandes en attente</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#E86F2C]">
                  {dashboardStats.pendingCount}
                </p>
              </div>
            </div>

            {/* Period Summary Strip + Student vs Sponsor Revenues */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
              <div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Aujourd&apos;hui</p>
                <p className="font-mono text-lg font-bold tabular-nums">{dashboardStats.revToday} F</p>
              </div>
              <div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">7 derniers jours</p>
                <p className="font-mono text-lg font-bold tabular-nums">{dashboardStats.rev7d} F</p>
              </div>
              <div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">30 derniers jours</p>
                <p className="font-mono text-lg font-bold tabular-nums">{dashboardStats.rev30d} F</p>
              </div>
              <div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Année en cours</p>
                <p className="font-mono text-lg font-bold tabular-nums">{dashboardStats.revYear} F</p>
              </div>
              <div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Revenus Élèves</p>
                <p className="font-mono text-lg font-bold tabular-nums">{dashboardStats.revStudentsTotal} F</p>
              </div>
              <div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Revenus Sponsors</p>
                <p className="font-mono text-lg font-bold tabular-nums text-[#E86F2C]">
                  {dashboardStats.revSponsorsTotal} F
                </p>
              </div>
            </div>

            {/* Monthly Revenue Bar Chart */}
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6">
              <h2 className="font-display text-lg font-bold mb-5">
                Chiffre d&apos;affaires par mois ({new Date().getFullYear()})
              </h2>
              <div className="grid grid-cols-12 gap-2 items-end h-52 pt-4">
                {dashboardStats.monthly.map((val, idx) => {
                  const pct = val > 0 ? Math.max(8, Math.round((val / maxMonthlyVal) * 100)) : 2;
                  return (
                    <div key={idx} className="flex flex-col items-center justify-end h-full gap-1.5">
                      <span className="font-mono text-[10px] text-[#5E5B55] dark:text-[#A8A49E] tabular-nums">
                        {val > 0 ? `${val} F` : '0'}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-lg transition-all ${
                            val > 0 ? 'bg-[#E86F2C]' : 'bg-black/10 dark:bg-white/10'
                          }`}
                        />
                      </div>
                      <span className="text-[11px] font-medium text-[#5E5B55] dark:text-[#A8A49E]">
                        {MONTH_LABELS[idx]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: RÉGLAGES (OFFRES & RÉSEAUX DE PAIEMENT) */}
        {tab === 'settings' && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h1 className="font-display text-2xl font-bold">Réglages des offres et paiements</h1>
              <button
                type="button"
                onClick={() => void seedDefaults(true)}
                className="min-h-[40px] px-4 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold cursor-pointer"
              >
                Restaurer les 7 offres &amp; réseaux par défaut
              </button>
            </div>

            {/* Admin Contact Coordinates for Users & Sponsors */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Coordonnées de contact Administrateur (pour changements d&apos;offres &amp; assistance)
                </h2>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                  Permet aux élèves et sponsors de te contacter directement s&apos;ils souhaitent modifier leur abonnement ou vérifier un paiement.
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void persistAppConfig({
                    adminContactPhone,
                    adminWhatsapp,
                    adminContactNote,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  type="tel"
                  placeholder="Téléphone Admin (ex : +225 07 ...)"
                  value={adminContactPhone}
                  onChange={(e) => setAdminContactPhone(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="tel"
                  placeholder="WhatsApp Admin (ex : +225 07 ...)"
                  value={adminWhatsapp}
                  onChange={(e) => setAdminWhatsapp(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="text"
                  placeholder="Message court (ex : Disponible 8h-20h pour changements)"
                  value={adminContactNote}
                  onChange={(e) => setAdminContactNote(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="sm:col-span-3 justify-self-start min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingConfig ? 'Enregistrement...' : 'Enregistrer les coordonnées Admin'}
                </button>
              </form>
              {configMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{configMsg}</p>}
            </section>

            {/* Offers Manager */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
              <h2 className="font-display text-lg font-bold">Offres élèves (effet immédiat)</h2>

              <form onSubmit={handleSaveOffer} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Nom de l'offre"
                  value={offerTitle}
                  onChange={(e) => setOfferTitle(e.target.value)}
                  className="sm:col-span-2 min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <input
                  type="number"
                  required
                  placeholder="Prix FCFA"
                  value={offerPrice}
                  onChange={(e) => setOfferPrice(Number(e.target.value))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="number"
                  required
                  placeholder="Durée (jours)"
                  value={offerDays}
                  onChange={(e) => setOfferDays(Number(e.target.value))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="number"
                  required
                  placeholder="Minutes/jour"
                  value={offerMinutes}
                  onChange={(e) => setOfferMinutes(Number(e.target.value))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="number"
                  required
                  placeholder="Photos/jour"
                  value={offerPhotos}
                  onChange={(e) => setOfferPhotos(Number(e.target.value))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="number"
                  required
                  placeholder="Recherche Web/j"
                  value={offerWeb}
                  onChange={(e) => setOfferWeb(Number(e.target.value))}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <label className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={offerVoice}
                    onChange={(e) => setOfferVoice(e.target.checked)}
                  />
                  <span>Vocal inclus</span>
                </label>
                <input
                  type="text"
                  placeholder="Avantages & description courte des fonctions..."
                  value={offerSummary}
                  onChange={(e) => setOfferSummary(e.target.value)}
                  className="sm:col-span-4 min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <div className="sm:col-span-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <label className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={offerNegotiable}
                      onChange={(e) => setOfferNegotiable(e.target.checked)}
                    />
                    <span>Tarif ouvert à la discussion / négociation</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Note de discussion / avantage bonus..."
                    value={offerNegNote}
                    onChange={(e) => setOfferNegNote(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="WhatsApp privé pour cette offre (optionnel)"
                    value={offerWhatsapp}
                    onChange={(e) => setOfferWhatsapp(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-4 rounded-2xl border border-black/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#161615] p-3 space-y-2">
                  <p className="text-xs font-semibold">
                    Moyens de paiement affichés sur cet abonnement (laisser tout décoché = tous les réseaux actifs) :
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {networks.map((net) => (
                      <label key={net.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={offerAllowedNetworks.includes(net.id)}
                          onChange={(e) => {
                            setOfferAllowedNetworks((prev) =>
                              e.target.checked ? [...prev, net.id] : prev.filter((id) => id !== net.id)
                            );
                          }}
                        />
                        <span>{net.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-4 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    className="min-h-[42px] px-4 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{editingOfferId ? 'Mettre à jour' : 'Ajouter l\'offre'}</span>
                  </button>
                  {editingOfferId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOfferId(null);
                        setOfferTitle('');
                        setOfferSummary('');
                        setOfferAllowedNetworks([]);
                        setOfferNegotiable(false);
                        setOfferNegNote('');
                        setOfferWhatsapp('');
                      }}
                      className="min-h-[42px] px-4 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              </form>

              <div className="divide-y divide-black/10 dark:divide-white/10">
                {offers.map((o) => {
                  const allowedNames =
                    o.allowedNetworkIds && o.allowedNetworkIds.length > 0
                      ? networks
                          .filter((n) => o.allowedNetworkIds?.includes(n.id))
                          .map((n) => n.name)
                          .join(', ')
                      : 'Tous les réseaux actifs';
                  return (
                    <div key={o.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm">
                          {o.title} · <span className="font-mono text-[#E86F2C]">{o.priceFcfa} F</span>{' '}
                          {o.negotiable && (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              (Négociable)
                            </span>
                          )}{' '}
                          {!o.isActive && <span className="text-xs text-red-500">(Désactivée)</span>}
                        </p>
                        <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] tabular-nums">
                          {o.durationDays} j · {o.dailyMinutes} min/j · {o.photoLimit} photos ·{' '}
                          {o.voiceEnabled ? 'Vocal' : 'Sans vocal'} · Web {o.webSearchPerDay}/j
                        </p>
                        <p className="text-[11px] text-[#E86F2C] mt-0.5">
                          Moyens de paiement affichés : {allowedNames}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingOfferId(o.id);
                            setOfferTitle(o.title);
                            setOfferPrice(o.priceFcfa);
                            setOfferDays(o.durationDays);
                            setOfferMinutes(o.dailyMinutes);
                            setOfferPhotos(o.photoLimit);
                            setOfferVoice(o.voiceEnabled);
                            setOfferWeb(o.webSearchPerDay);
                            setOfferSummary(o.featuresSummary);
                            setOfferAllowedNetworks(o.allowedNetworkIds || []);
                            setOfferNegotiable(Boolean(o.negotiable));
                            setOfferNegNote(o.negotiationNote || '');
                            setOfferWhatsapp(o.whatsappContact || '');
                          }}
                          className="min-h-[36px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Modifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleOffer(o)}
                          className="min-h-[36px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{o.isActive ? 'Désactiver' : 'Activer'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOffer(o.id)}
                          className="min-h-[36px] px-3 rounded-xl border border-red-500/25 text-red-600 text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Payment Networks Manager */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Numéros de dépôt Mobile Money à copier (Wave, Orange, MTN, Moov...)
                </h2>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] mt-0.5">
                  Indique le réseau sur lequel effectuer le transfert et ajoute le numéro que les utilisateurs copieront.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#5E5B55] dark:text-[#A8A49E]">
                  Sélection rapide du réseau :
                </span>
                {['Wave Côte d\'Ivoire', 'Orange Money CI', 'MTN MoMo CI', 'Moov Money CI', 'Djamo / TresorPay'].map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNetName(preset)}
                      className={`min-h-[32px] px-3 rounded-xl text-xs font-medium border cursor-pointer ${
                        netName === preset
                          ? 'bg-[#E86F2C] text-white border-[#E86F2C]'
                          : 'border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      {preset}
                    </button>
                  )
                )}
              </div>

              <form onSubmit={handleSaveNetwork} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Réseau indiqué (ex : Wave CI)"
                  value={netName}
                  onChange={(e) => setNetName(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Numéro de dépôt à copier (ex : +225 07 ...)"
                  value={netPhone}
                  onChange={(e) => setNetPhone(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                />
                <input
                  type="text"
                  required
                  placeholder="Titulaire du compte"
                  value={netHolder}
                  onChange={(e) => setNetHolder(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <input
                  type="text"
                  placeholder="Instructions courtes..."
                  value={netInstr}
                  onChange={(e) => setNetInstr(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    className="min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{editingNetId ? 'Enregistrer le numéro' : 'Ajouter ce numéro de dépôt'}</span>
                  </button>
                  {editingNetId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNetId(null);
                        setNetName('');
                        setNetPhone('');
                        setNetHolder('');
                        setNetInstr('');
                      }}
                      className="min-h-[42px] px-4 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              </form>

              <div className="divide-y divide-black/10 dark:divide-white/10">
                {networks.map((n) => (
                  <div key={n.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-sm">
                        {n.name} · <span className="font-mono text-[#E86F2C]">{n.phoneNumber}</span>{' '}
                        {!n.isActive && <span className="text-xs text-red-500">(Masqué)</span>}
                      </p>
                      <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                        Titulaire : {n.accountHolder}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(n.phoneNumber);
                            setCopiedNetId(n.id);
                            setTimeout(() => setCopiedNetId(null), 2000);
                          } catch {
                            // Ignore clipboard denial
                          }
                        }}
                        className="min-h-[36px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        {copiedNetId === n.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedNetId === n.id ? 'Copié' : 'Copier'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNetId(n.id);
                          setNetName(n.name);
                          setNetPhone(n.phoneNumber);
                          setNetHolder(n.accountHolder);
                          setNetInstr(n.instructions);
                        }}
                        className="min-h-[36px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Modifier</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleNetwork(n)}
                        className="min-h-[36px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{n.isActive ? 'Masquer' : 'Afficher'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNetwork(n.id)}
                        className="min-h-[36px] px-3 rounded-xl border border-red-500/25 text-red-600 text-xs font-medium cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Sponsor Offers Manager (Créer de nouvelles offres + Augmenter/Modifier prix + Négociation + Blocs + CI) */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold">
                    Offres Sponsors &amp; Partenaires en Côte d&apos;Ivoire
                  </h2>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                    Augmente ou ajuste librement les prix, crée de nouveaux packs sponsors, active les discussions/négociations et configure les avantages &amp; moyens de paiement.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingSpOffer(true);
                      setEditingSpOfferId(null);
                      setSpTitle('');
                      setSpPrice(15000);
                      setSpPriceLabel('15 000 F');
                      setSpDays(14);
                      setSpMaxCampaigns(3);
                      setSpLimitsSummary('Jusqu\'à 3 publications actives · Côte d\'Ivoire');
                      setSpAdv('Visibilité renforcée auprès des élèves et partenaires.');
                      setSpBlocks(['ad', 'stats']);
                      setSpAllowedNetworks([]);
                      setSpNegotiable(true);
                      setSpNegNote('Tarif et avantages négociables selon la durée.');
                      setSpWhatsapp(adminWhatsapp || '');
                      setSpPartnerOnly(false);
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nouvelle offre sponsor</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void seedSponsorDefaults(true)}
                    className="min-h-[38px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold cursor-pointer"
                  >
                    Restaurer les 13 offres
                  </button>
                </div>
              </div>

              {(editingSpOfferId || creatingSpOffer) && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const list = sponsorOffers.length > 0 ? sponsorOffers : DEFAULT_SPONSOR_OFFERS;
                    const nextNum =
                      list.reduce((mx, item) => Math.max(mx, item.number || 0), 0) + 1;
                    const targetId = editingSpOfferId || `sponsor_offer_${Date.now()}`;
                    const payload: Record<string, unknown> = {
                      id: targetId,
                      title: spTitle.trim().slice(0, 120),
                      priceFcfa: Math.max(0, Number(spPrice) || 0),
                      priceLabel: spPriceLabel.trim().slice(0, 80) || `${spPrice} F`,
                      durationDays: Math.max(1, Number(spDays) || 1),
                      maxCampaignsPerSub: Math.max(1, Number(spMaxCampaigns) || 1),
                      limitsSummary: spLimitsSummary.trim().slice(0, 240),
                      advantages: spAdv.trim().slice(0, 400),
                      blocks: spBlocks.length > 0 ? spBlocks : ['ad'],
                      allowedNetworkIds: spAllowedNetworks,
                      negotiable: Boolean(spNegotiable),
                      negotiationNote: spNegNote.trim().slice(0, 240),
                      whatsappContact: spWhatsapp.trim().slice(0, 40),
                      isPartnerContactOnly: Boolean(spPartnerOnly),
                      updatedAt: serverTimestamp(),
                    };
                    if (!editingSpOfferId) {
                      payload.number = nextNum;
                      payload.sortOrder = nextNum;
                      payload.isActive = true;
                    }
                    await setDoc(doc(db, 'sponsorOffers', targetId), payload, { merge: true });
                    setEditingSpOfferId(null);
                    setCreatingSpOffer(false);
                  }}
                  className="rounded-2xl border border-[#E86F2C]/40 bg-[#FAF8F4] dark:bg-[#161615] p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-[#E86F2C]">
                    {creatingSpOffer
                      ? 'Créer une nouvelle offre sponsor'
                      : 'Modifier l\'offre sponsor (Prix libre, Durée, Limite, Avantages & Négociation)'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                    <input
                      type="text"
                      required
                      value={spTitle}
                      onChange={(e) => setSpTitle(e.target.value)}
                      placeholder="Nom"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      max={50000000}
                      value={spPrice}
                      onChange={(e) => setSpPrice(Number(e.target.value))}
                      placeholder="Prix FCFA"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm font-mono"
                    />
                    <input
                      type="text"
                      required
                      value={spPriceLabel}
                      onChange={(e) => setSpPriceLabel(e.target.value)}
                      placeholder="Texte prix (ex : 35 000 F)"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                    />
                    <input
                      type="number"
                      required
                      min={1}
                      value={spDays}
                      onChange={(e) => setSpDays(Number(e.target.value))}
                      placeholder="Durée (jours)"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm font-mono"
                    />
                    <input
                      type="number"
                      required
                      min={1}
                      max={500}
                      value={spMaxCampaigns}
                      onChange={(e) => setSpMaxCampaigns(Number(e.target.value))}
                      placeholder="Limite max publications"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm font-mono"
                    />
                  </div>
                  <input
                    type="text"
                    value={spLimitsSummary}
                    onChange={(e) => setSpLimitsSummary(e.target.value)}
                    placeholder="Résumé limite Côte d'Ivoire (ex : 2 publications actives · 1 photo · CI)"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                  />
                  <input
                    type="text"
                    value={spAdv}
                    onChange={(e) => setSpAdv(e.target.value)}
                    placeholder="Avantages affichés..."
                    className="w-full min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                    <label className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spNegotiable}
                        onChange={(e) => setSpNegotiable(e.target.checked)}
                      />
                      <span>Ouvert à négociation / discussion</span>
                    </label>
                    <input
                      type="text"
                      value={spNegNote}
                      onChange={(e) => setSpNegNote(e.target.value)}
                      placeholder="Note discussion (ex : Remise possible dès 2 mois)"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm"
                    />
                    <input
                      type="tel"
                      value={spWhatsapp}
                      onChange={(e) => setSpWhatsapp(e.target.value)}
                      placeholder="WhatsApp privé responsable (+225...)"
                      className="min-h-[40px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#1E1E1C] text-sm font-mono"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spPartnerOnly}
                        onChange={(e) => setSpPartnerOnly(e.target.checked)}
                      />
                      <span>Sur devis / contact Admin uniquement (sans paiement direct)</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-xs font-semibold">Fonctionnalités (Blocs) :</span>
                      {(['ad', 'stats', 'targeting', 'quiz'] as SponsorBlock[]).map((blk) => (
                        <label key={blk} className="flex items-center gap-1.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={spBlocks.includes(blk)}
                            onChange={(e) => {
                              setSpBlocks((prev) =>
                                e.target.checked ? [...prev, blk] : prev.filter((b) => b !== blk)
                              );
                            }}
                          />
                          <span>{SPONSOR_BLOCK_LABELS[blk]}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs font-semibold">Moyens de paiement affichés :</span>
                    {networks.map((net) => (
                      <label key={net.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spAllowedNetworks.includes(net.id)}
                          onChange={(e) => {
                            setSpAllowedNetworks((prev) =>
                              e.target.checked ? [...prev, net.id] : prev.filter((id) => id !== net.id)
                            );
                          }}
                        />
                        <span>{net.name}</span>
                      </label>
                    ))}
                    <span className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E]">
                      (Aucun coché = tous les réseaux actifs)
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="min-h-[38px] px-4 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold cursor-pointer"
                    >
                      {creatingSpOffer ? 'Créer cette offre' : 'Enregistrer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSpOfferId(null);
                        setCreatingSpOffer(false);
                      }}
                      className="min-h-[38px] px-4 rounded-xl border border-black/15 text-xs cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-black/10 dark:divide-white/10">
                {(sponsorOffers.length > 0
                  ? sponsorOffers
                  : DEFAULT_SPONSOR_OFFERS.map((s) => ({ ...s }))
                )
                  .slice()
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((so) => {
                    const spNetNames =
                      so.allowedNetworkIds && so.allowedNetworkIds.length > 0
                        ? networks
                            .filter((n) => so.allowedNetworkIds?.includes(n.id))
                            .map((n) => n.name)
                            .join(', ')
                        : 'Tous les réseaux actifs';
                    return (
                      <div
                        key={so.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-sm">
                            {so.number}. {so.title} ·{' '}
                            <span className="font-mono text-[#E86F2C]">{so.priceLabel}</span>{' '}
                            {so.negotiable && (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                (Négociable)
                              </span>
                            )}{' '}
                            {!so.isActive ? (
                              <span className="text-xs text-red-500">(Désactivée CI)</span>
                            ) : (
                              <span className="text-xs text-emerald-600 dark:text-emerald-400">
                                (Active CI)
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                            Durée : {so.durationDays} j · Limite : {so.maxCampaignsPerSub ?? 4} pub(s) · Fonctionnalités :{' '}
                            {so.blocks.map((b) => SPONSOR_BLOCK_LABELS[b]).join(', ')}
                          </p>
                          <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E]">
                            Avantages : {so.advantages}
                          </p>
                          {!so.isPartnerContactOnly && (
                            <p className="text-[11px] text-[#E86F2C]">
                              Moyens de paiement : {spNetNames}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setCreatingSpOffer(false);
                              setEditingSpOfferId(so.id);
                              setSpTitle(so.title);
                              setSpPrice(so.priceFcfa);
                              setSpPriceLabel(so.priceLabel);
                              setSpDays(so.durationDays);
                              setSpMaxCampaigns(so.maxCampaignsPerSub ?? 4);
                              setSpLimitsSummary(so.limitsSummary || '');
                              setSpAdv(so.advantages);
                              setSpBlocks(so.blocks);
                              setSpAllowedNetworks(so.allowedNetworkIds || []);
                              setSpNegotiable(Boolean(so.negotiable));
                              setSpNegNote(so.negotiationNote || '');
                              setSpWhatsapp(so.whatsappContact || '');
                              setSpPartnerOnly(Boolean(so.isPartnerContactOnly));
                            }}
                            className="min-h-[34px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Modifier / Prix</span>
                          </button>
                          {sponsorOffers.some((x) => x.id === so.id) && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDoc(doc(db, 'sponsorOffers', so.id), {
                                  isActive: !so.isActive,
                                  updatedAt: serverTimestamp(),
                                })
                              }
                              className="min-h-[34px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium cursor-pointer"
                            >
                              {so.isActive ? 'Désactiver' : 'Activer'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: COMMUNICATION (ANNONCES CIBLÉES & MESSAGES PRIVÉS) */}
        {tab === 'comms' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Public Announcements */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5">
              <h2 className="font-display text-lg font-bold">Publier une annonce publique</h2>
              <form onSubmit={handleCreateAnnouncement} className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Titre de l'annonce"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={annTargetType}
                    onChange={(e) => {
                      const next = e.target.value as 'all' | 'level' | 'class';
                      setAnnTargetType(next);
                      if (next === 'level') setAnnTargetValue('Secondaire');
                      else if (next === 'class') setAnnTargetValue(allClasses[0]);
                      else setAnnTargetValue('');
                    }}
                    className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                  >
                    <option value="all">À tous les utilisateurs</option>
                    <option value="level">Par niveau scolaire</option>
                    <option value="class">Par classe précise</option>
                  </select>

                  {annTargetType === 'level' && (
                    <select
                      value={annTargetValue}
                      onChange={(e) => setAnnTargetValue(e.target.value)}
                      className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                    >
                      <option value="Primaire">Primaire</option>
                      <option value="Secondaire">Secondaire</option>
                      <option value="Supérieur">Supérieur</option>
                    </select>
                  )}

                  {annTargetType === 'class' && (
                    <select
                      value={annTargetValue}
                      onChange={(e) => setAnnTargetValue(e.target.value)}
                      className="min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                    >
                      {allClasses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <textarea
                  rows={3}
                  required
                  placeholder="Contenu de l'annonce..."
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  className="w-full p-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />

                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold cursor-pointer"
                >
                  Publier l&apos;annonce
                </button>
              </form>

              <div className="divide-y divide-black/10 dark:divide-white/10 pt-2">
                {announcements.map((a) => (
                  <div key={a.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#E86F2C] font-medium">
                        {a.targetType === 'all' ? 'Tous' : `${a.targetType} : ${a.targetValue}`}
                      </p>
                      <p className="font-semibold text-sm">{a.title}</p>
                      <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] line-clamp-2">{a.body}</p>
                    </div>
                    <button
                      onClick={() => deleteDoc(doc(db, 'announcements', a.id))}
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Private 1-on-1 Messaging */}
            <section className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#E86F2C]" />
                <h2 className="font-display text-lg font-bold">Messages privés aux utilisateurs</h2>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">Choisir un utilisateur</label>
                <select
                  value={selectedThreadUid}
                  onChange={(e) => setSelectedThreadUid(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                >
                  <option value="">-- Sélectionner un élève ou sponsor --</option>
                  {allUsers.map((u) => {
                    const t = threads.find((th) => th.userId === u.uid);
                    return (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName} ({u.role === 'student' ? u.className : 'Sponsor'})
                        {t?.unreadForAdmin ? ' — [Nouveau message]' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#161615] border border-black/8 dark:border-white/10 p-4 h-64 overflow-y-auto space-y-2.5">
                {!selectedThreadUid ? (
                  <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] text-center py-12">
                    Sélectionne un utilisateur pour démarrer ou lire une conversation privée.
                  </p>
                ) : threadMessages.length === 0 ? (
                  <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] text-center py-12">
                    Aucun message échangé avec cet utilisateur.
                  </p>
                ) : (
                  threadMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.senderRole === 'admin' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm ${
                          m.senderRole === 'admin'
                            ? 'bg-[#E86F2C] text-white'
                            : 'bg-white dark:bg-[#242422] border border-black/10 dark:border-white/10'
                        }`}
                      >
                        <p className="text-[10px] opacity-75">
                          {m.senderRole === 'admin' ? 'Admin' : 'Utilisateur'}
                        </p>
                        <p className="whitespace-pre-wrap">{m.text}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendAdminMessage} className="flex gap-2">
                <input
                  type="text"
                  disabled={!selectedThreadUid}
                  value={adminMsgText}
                  onChange={(e) => setAdminMsgText(e.target.value)}
                  placeholder="Écrire un message privé..."
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                />
                <button
                  type="submit"
                  disabled={!selectedThreadUid || !adminMsgText.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Envoyer</span>
                </button>
              </form>
            </section>
          </div>
        )}

        {/* TAB 5: UTILISATION & MODE ÉCONOMIE */}
        {tab === 'usage' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold">Utilisation IA &amp; Mode économie</h1>
                <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">
                  Suivi en temps réel de l&apos;activité du jour ({usageStats?.dateKey || 'Abidjan'}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchUsageStats()}
                disabled={loadingUsage}
                className="min-h-[40px] px-4 rounded-xl border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingUsage ? 'animate-spin' : ''}`} />
                <span>Actualiser</span>
              </button>
            </div>

            {/* Mode Économie Switch */}
            <section className="rounded-3xl border border-[#E86F2C]/35 bg-[#E86F2C]/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Zap className="w-6 h-6 text-[#E86F2C] shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold">Mode économie</h2>
                  <p className="text-sm text-[#5E5B55] dark:text-[#C4BFB6]">
                    Réponses plus courtes (130 mots max) et recherche web coupée immédiatement pour préserver les quotas Gemini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => {
                  const next = !economyMode;
                  setEconomyMode(next);
                  void persistAppConfig({ economyMode: next });
                }}
                className={`min-h-[46px] px-6 rounded-2xl text-sm font-semibold cursor-pointer transition-colors shrink-0 ${
                  economyMode
                    ? 'bg-[#E86F2C] text-white'
                    : 'bg-white dark:bg-[#1E1E1C] border border-black/15 dark:border-white/15'
                }`}
              >
                {economyMode ? 'Mode économie : ACTIVÉ' : 'Mode économie : DÉSACTIVÉ'}
              </button>
            </section>

            {configMsg && <p className="text-sm text-[#E86F2C] font-medium">{configMsg}</p>}

            {/* Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Questions du jour</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {usageStats?.questionsToday ?? 0}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Erreurs de quota (429)</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#E86F2C]">
                  {usageStats?.quotaErrorsToday ?? 0}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Quiz générés (total / auj.)</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {usageStats?.quizzesGeneratedTotal ?? 0}{' '}
                  <span className="text-sm font-normal text-[#5E5B55] dark:text-[#A8A49E]">
                    ({usageStats?.quizzesGeneratedToday ?? 0} auj.)
                  </span>
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Quiz réutilisés (économisés)</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-emerald-600 dark:text-emerald-400">
                  {usageStats?.quizzesReusedTotal ?? 0}{' '}
                  <span className="text-sm font-normal text-[#5E5B55] dark:text-[#A8A49E]">
                    ({usageStats?.quizzesReusedToday ?? 0} auj.)
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Essais commencés</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {usageStats?.trialsStartedTotal ?? 0}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Essais terminés</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums">
                  {usageStats?.trialsFinishedTotal ?? 0}
                </p>
              </div>
              <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5">
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">Élèves abonnés après l&apos;essai</p>
                <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#E86F2C]">
                  {usageStats?.convertedAfterTrialCount ?? 0}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: ESSAI GRATUIT */}
        {tab === 'trial' && (
          <div className="max-w-2xl space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold">Configuration de l&apos;essai gratuit</h1>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mt-1">
                Réservé uniquement aux premiers élèves inscrits (jamais aux sponsors). 1 seul essai par compte, décompte géré par le serveur.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void persistAppConfig();
              }}
              className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5"
            >
              <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-black/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#161615] cursor-pointer">
                <div>
                  <p className="font-semibold text-sm">Activer l&apos;essai gratuit</p>
                  <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                    Accorde automatiquement un accès complet (chat + quiz + 3 recherches web/j) aux premiers élèves.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={trialEnabled}
                  onChange={(e) => setTrialEnabled(e.target.checked)}
                  className="w-5 h-5 accent-[#E86F2C]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="trial-max" className="block text-xs font-medium mb-1.5">
                    Nombre des premiers élèves bénéficiaires
                  </label>
                  <input
                    id="trial-max"
                    type="number"
                    min={0}
                    max={1000000}
                    value={trialMaxUsers}
                    onChange={(e) => setTrialMaxUsers(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                  <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E] mt-1 tabular-nums">
                    Places déjà utilisées : {usageStats?.trialSeatsClaimed ?? 0} / {trialMaxUsers}
                  </p>
                </div>

                <div>
                  <label htmlFor="trial-duration" className="block text-xs font-medium mb-1.5">
                    Durée de l&apos;essai (en minutes · 120 = 2 h)
                  </label>
                  <input
                    id="trial-duration"
                    type="number"
                    min={5}
                    max={1440}
                    value={trialDurationMinutes}
                    onChange={(e) => setTrialDurationMinutes(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm font-mono"
                  />
                </div>
              </div>

              {configMsg && <p className="text-sm text-[#E86F2C] font-medium">{configMsg}</p>}

              <button
                type="submit"
                disabled={savingConfig}
                className="min-h-[46px] px-6 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingConfig ? 'Enregistrement...' : 'Enregistrer les réglages de l\'essai'}
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Fullscreen Screenshot Preview Modal */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 cursor-pointer"
        >
          <img
            src={previewImg}
            alt="Capture plein écran"
            className="max-w-full max-h-[90vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
