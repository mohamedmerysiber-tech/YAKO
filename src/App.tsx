import React, { useCallback, useEffect, useState } from 'react';
import {
  Menu,
  X,
  MessageSquare,
  Brain,
  CreditCard,
  Megaphone,
  HelpCircle,
  User,
  Sun,
  Moon,
  Shield,
  Smartphone,
  Users,
  Briefcase,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  AccessSnapshot,
  AdminCatalogItem,
  Announcement,
  AppConfig,
  AppTab,
  BRAND_IMAGES,
  LessonQuizRequest,
  Offer,
  PaymentNetwork,
  PaymentRequest,
  PrivateMessage,
  QuizAttempt,
  SchoolLevel,
  SponsorCampaign,
  SponsorOffer,
  SponsorSubscription,
  StudyNote,
  UserProfile,
  UserRole,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen, OnboardingRoleScreen } from './components/AuthOnboarding';
import { PWABanner } from './components/PWABanner';
import { OnboardingGuideModal } from './components/OnboardingGuideModal';
import { YakoChatWorkspace } from './components/YakoChatWorkspace';
import { QuizPage } from './components/QuizPage';
import { SubscriptionPage } from './components/SubscriptionPage';
import { AnnouncementsPage } from './components/AnnouncementsPage';
import { HelpMessagesPage } from './components/HelpMessagesPage';
import { ProfilePage } from './components/ProfilePage';
import { AdminWorkspace } from './components/AdminWorkspace';
import { SponsorWorkspace } from './components/SponsorWorkspace';
import { GroupsPage } from './components/GroupsPage';
import { SponsorBanner } from './components/SponsorBanner';

function YakoRoot() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('yako_theme');
    return saved ? saved === 'dark' : true;
  });

  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminPreviewMode, setAdminPreviewMode] = useState(false);

  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [savingOnboarding, setSavingOnboarding] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('chat');
  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  // Shared Firestore live data
  const [offers, setOffers] = useState<Offer[]>([]);
  const [networks, setNetworks] = useState<PaymentNetwork[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [userRequests, setUserRequests] = useState<PaymentRequest[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [privateMessages, setPrivateMessages] = useState<PrivateMessage[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [studyNotes, setStudyNotes] = useState<StudyNote[]>([]);
  const [appConfig, setAppConfig] = useState<AppConfig | null>(null);
  const [sponsorOffers, setSponsorOffers] = useState<SponsorOffer[]>([]);
  const [sponsorCampaigns, setSponsorCampaigns] = useState<SponsorCampaign[]>([]);
  const [adminCatalog, setAdminCatalog] = useState<AdminCatalogItem[]>([]);
  const [myGroupIds, setMyGroupIds] = useState<string[]>([]);
  const [sponsorSubscription, setSponsorSubscription] = useState<SponsorSubscription | null>(null);

  // Part 2: Single active device, server access snapshot, and Quiz-from-chat launcher
  const [deviceId] = useState<string>(() => {
    const saved = localStorage.getItem('yako_device_id');
    if (saved && /^[a-zA-Z0-9_-]{8,64}$/.test(saved)) return saved;
    const generated = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('yako_device_id', generated);
    return generated;
  });
  const [deviceConflict, setDeviceConflict] = useState(false);
  const [accessState, setAccessState] = useState<AccessSnapshot | null>(null);
  const [lessonQuizReq, setLessonQuizReq] = useState<LessonQuizRequest | null>(null);

  // Apply Tailwind v4 dark class
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('yako_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('yako_theme', 'light');
    }
  }, [darkMode]);

  // Listen to Firebase Auth state & verify admin role server-side (never exposes admin email)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      if (user) {
        try {
          const token = await user.getIdToken();
          const resp = await fetch('/api/auth/role', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (resp.ok) {
            const data = (await resp.json()) as { isAdmin?: boolean };
            setIsAdmin(Boolean(data.isAdmin));
          } else {
            setIsAdmin(false);
          }
        } catch {
          setIsAdmin(false);
        }
      } else {
        setIsAdmin(false);
        setProfile(null);
        setAdminPreviewMode(false);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Listen to user's own profile & Firestore collections once authenticated
  useEffect(() => {
    if (!authReady || !fbUser) return;
    setProfileLoading(true);

    const unsubProfile = onSnapshot(
      doc(db, 'users', fbUser.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
      }
    );

    const unsubOffers = onSnapshot(
      query(collection(db, 'offers'), where('isActive', 'in', [true, false])),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Offer)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setOffers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'offers')
    );

    const unsubSponsorOffers = onSnapshot(
      query(collection(db, 'sponsorOffers'), where('isActive', 'in', [true, false])),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SponsorOffer)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setSponsorOffers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'sponsorOffers')
    );

    const unsubNets = onSnapshot(
      query(collection(db, 'paymentNetworks'), where('isActive', 'in', [true, false])),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as PaymentNetwork)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setNetworks(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'paymentNetworks')
    );

    const unsubAnns = onSnapshot(
      query(collection(db, 'announcements'), where('targetType', 'in', ['all', 'level', 'class'])),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Announcement)
          .sort((a, b) => {
            const ta =
              a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
                ? (a.createdAt as { toMillis: () => number }).toMillis()
                : 0;
            const tb =
              b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
                ? (b.createdAt as { toMillis: () => number }).toMillis()
                : 0;
            return tb - ta;
          });
        setAnnouncements(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
    );

    const unsubMyReqs = onSnapshot(
      query(
        collection(db, 'paymentRequests'),
        where('userId', '==', fbUser.uid),
        orderBy('createdAt', 'desc')
      ),
      (snap) => setUserRequests(snap.docs.map((d) => d.data() as PaymentRequest)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'paymentRequests')
    );

    const unsubMeta = onSnapshot(
      doc(db, 'userPaymentMeta', fbUser.uid),
      (snap) => {
        if (snap.exists()) {
          setPendingCount(Number((snap.data() as { pendingCount?: number }).pendingCount || 0));
        } else {
          setPendingCount(0);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `userPaymentMeta/${fbUser.uid}`)
    );

    const unsubMsgs = onSnapshot(
      query(
        collection(db, 'privateThreads', fbUser.uid, 'messages'),
        where('threadUserId', '==', fbUser.uid),
        orderBy('createdAt', 'asc')
      ),
      (snap) => setPrivateMessages(snap.docs.map((d) => d.data() as PrivateMessage)),
      (err) =>
        handleFirestoreError(
          err,
          OperationType.LIST,
          `privateThreads/${fbUser.uid}/messages`
        )
    );

    const unsubQuizzes = onSnapshot(
      query(
        collection(db, 'quizzes'),
        where('userId', '==', fbUser.uid),
        orderBy('createdAt', 'desc')
      ),
      (snap) => setQuizAttempts(snap.docs.map((d) => d.data() as QuizAttempt)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'quizzes')
    );

    const unsubNotes = onSnapshot(
      query(
        collection(db, 'studyNotes'),
        where('userId', '==', fbUser.uid),
        orderBy('createdAt', 'desc')
      ),
      (snap) => setStudyNotes(snap.docs.map((d) => d.data() as StudyNote)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'studyNotes')
    );

    const unsubConfig = onSnapshot(
      doc(db, 'appConfig', 'global'),
      (snap) => {
        if (snap.exists()) {
          setAppConfig(snap.data() as AppConfig);
        } else {
          setAppConfig(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'appConfig/global')
    );

    // Single active device registration & listener (students/sponsors)
    let activeSessionUnsub: (() => void) | null = null;
    const sessionRef = doc(db, 'deviceSessions', fbUser.uid);
    void getDoc(sessionRef)
      .then(async (snap) => {
        if (!snap.exists()) {
          await setDoc(sessionRef, {
            userId: fbUser.uid,
            activeDeviceId: deviceId,
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingDev = (snap.data() as { activeDeviceId?: string }).activeDeviceId;
          // Auto-claim if empty, otherwise user must confirm takeover if different
          if (!existingDev) {
            await setDoc(sessionRef, {
              userId: fbUser.uid,
              activeDeviceId: deviceId,
              updatedAt: serverTimestamp(),
            });
          }
        }
      })
      .catch(() => {
        // Handled by snapshot listener if needed
      });

    activeSessionUnsub = onSnapshot(
      sessionRef,
      (snap) => {
        if (!snap.exists()) {
          setDeviceConflict(false);
          return;
        }
        const activeDev = (snap.data() as { activeDeviceId?: string }).activeDeviceId || '';
        setDeviceConflict(!isAdmin && Boolean(activeDev) && activeDev !== deviceId);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `deviceSessions/${fbUser.uid}`)
    );

    return () => {
      unsubProfile();
      unsubOffers();
      unsubSponsorOffers();
      unsubNets();
      unsubAnns();
      unsubMyReqs();
      unsubMeta();
      unsubMsgs();
      unsubQuizzes();
      unsubNotes();
      unsubConfig();
      activeSessionUnsub?.();
    };
  }, [authReady, fbUser, deviceId, isAdmin]);

  // Listen to sponsorCampaigns in strict compliance with Firestore rules
  useEffect(() => {
    if (!authReady || !fbUser) {
      setSponsorCampaigns([]);
      return;
    }

    const sortCampaigns = (items: SponsorCampaign[]) =>
      [...items].sort((a, b) => {
        const ta =
          a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
            ? (a.createdAt as { toMillis: () => number }).toMillis()
            : 0;
        const tb =
          b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
            ? (b.createdAt as { toMillis: () => number }).toMillis()
            : 0;
        return tb - ta;
      });

    if (isAdmin) {
      const unsub = onSnapshot(
        query(collection(db, 'sponsorCampaigns'), orderBy('createdAt', 'desc')),
        (snap) => setSponsorCampaigns(snap.docs.map((d) => d.data() as SponsorCampaign)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'sponsorCampaigns')
      );
      return () => unsub();
    }

    let publishedList: SponsorCampaign[] = [];
    let ownList: SponsorCampaign[] = [];

    const mergeAndSet = () => {
      const map = new Map<string, SponsorCampaign>();
      for (const c of publishedList) map.set(c.id, c);
      for (const c of ownList) map.set(c.id, c);
      setSponsorCampaigns(sortCampaigns(Array.from(map.values())));
    };

    const unsubPub = onSnapshot(
      query(collection(db, 'sponsorCampaigns'), where('status', '==', 'published')),
      (snap) => {
        publishedList = snap.docs.map((d) => d.data() as SponsorCampaign);
        mergeAndSet();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'sponsorCampaigns(published)')
    );

    let unsubOwn: (() => void) | null = null;
    if (isAdmin || profile?.role === 'sponsor') {
      unsubOwn = onSnapshot(
        query(collection(db, 'sponsorCampaigns'), where('sponsorId', '==', fbUser.uid)),
        (snap) => {
          ownList = snap.docs.map((d) => d.data() as SponsorCampaign);
          mergeAndSet();
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'sponsorCampaigns(own)')
      );
    }

    return () => {
      unsubPub();
      unsubOwn?.();
    };
  }, [authReady, fbUser, isAdmin, profile?.role]);

  // Listen to adminCatalog (Admin sees all; regular users only active items) & accepted user groups
  useEffect(() => {
    if (!authReady || !fbUser) {
      setAdminCatalog([]);
      setMyGroupIds([]);
      return;
    }

    const catQuery = isAdmin
      ? query(collection(db, 'adminCatalog'), orderBy('createdAt', 'desc'))
      : query(collection(db, 'adminCatalog'), where('isActive', '==', true));

    const unsubCat = onSnapshot(
      catQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AdminCatalogItem)
          .sort((a, b) => {
            const ta =
              a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
                ? (a.createdAt as { toMillis: () => number }).toMillis()
                : 0;
            const tb =
              b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
                ? (b.createdAt as { toMillis: () => number }).toMillis()
                : 0;
            return tb - ta;
          });
        setAdminCatalog(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'adminCatalog')
    );

    const unsubGroups = onSnapshot(
      query(collection(db, 'groupMembers'), where('userId', '==', fbUser.uid)),
      (snap) => {
        const ids = snap.docs
          .map((d) => d.data() as { groupId?: string; status?: string })
          .filter((m) => m.status === 'accepted' && Boolean(m.groupId))
          .map((m) => m.groupId as string);
        setMyGroupIds(ids);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupMembers')
    );

    return () => {
      unsubCat();
      unsubGroups();
    };
  }, [authReady, fbUser, isAdmin]);

  // Listen to sponsor's active subscription when user is a sponsor (or admin)
  useEffect(() => {
    if (!authReady || !fbUser || (!isAdmin && profile?.role !== 'sponsor')) {
      setSponsorSubscription(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'sponsorSubscriptions', fbUser.uid),
      (snap) => {
        setSponsorSubscription(snap.exists() ? (snap.data() as SponsorSubscription) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `sponsorSubscriptions/${fbUser.uid}`)
    );
    return () => unsub();
  }, [authReady, fbUser, isAdmin, profile?.role]);

  // Keep activeTab aligned with role and school level (Admin bypasses all restrictions)
  useEffect(() => {
    if (!profile || isAdmin) return;
    if (profile.role === 'sponsor') {
      if (activeTab === 'chat' || activeTab === 'quiz' || activeTab === 'groups') {
        setActiveTab('sponsor');
      }
    } else {
      if (activeTab === 'sponsor') {
        setActiveTab('chat');
      } else if (activeTab === 'groups' && profile.level === 'Primaire') {
        setActiveTab('chat');
      }
    }
  }, [profile, activeTab, isAdmin]);

  const syncServerAccess = useCallback(
    async (incrementActiveSeconds = 0) => {
      if (!fbUser || (!profile && !isAdmin)) return;
      try {
        const token = await fbUser.getIdToken();
        const endpoint = incrementActiveSeconds > 0 ? '/api/access/heartbeat' : '/api/access/sync';
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'x-device-id': deviceId,
          },
          body: JSON.stringify({ deviceId, activeSeconds: incrementActiveSeconds }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { access?: AccessSnapshot };
          if (data.access) {
            setAccessState(data.access);
          }
        }
      } catch {
        // Silent retry on next cycle
      }
    },
    [fbUser, profile, isAdmin, deviceId]
  );

  // Sync access immediately on profile/appConfig/deviceId change (students + admin)
  useEffect(() => {
    if (fbUser && (isAdmin || (profile && profile.role === 'student')) && !deviceConflict) {
      void syncServerAccess(0);
    }
  }, [fbUser, profile, isAdmin, appConfig, deviceConflict, syncServerAccess]);

  // Real active usage heartbeat every 20s while actively on Chat or Quiz (students only)
  useEffect(() => {
    if (!fbUser || !profile || profile.role !== 'student' || deviceConflict) return;
    if (activeTab !== 'chat' && activeTab !== 'quiz') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncServerAccess(20);
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [fbUser, profile, deviceConflict, activeTab, syncServerAccess]);

  const handleClaimThisDevice = async () => {
    if (!fbUser) return;
    try {
      await setDoc(doc(db, 'deviceSessions', fbUser.uid), {
        userId: fbUser.uid,
        activeDeviceId: deviceId,
        updatedAt: serverTimestamp(),
      });
      setDeviceConflict(false);
      await syncServerAccess(0);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `deviceSessions/${fbUser.uid}`);
    }
  };

  const handleGoogleLogin = async () => {
    setLoginError(null);
    setLoginLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Échec de la connexion Google.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleCompleteOnboarding = async (
    role: UserRole,
    level: SchoolLevel,
    className: string
  ) => {
    if (!fbUser) return;
    setSavingOnboarding(true);
    try {
      await setDoc(doc(db, 'users', fbUser.uid), {
        uid: fbUser.uid,
        displayName: (fbUser.displayName || 'Élève YAKO').slice(0, 120),
        photoURL: (fbUser.photoURL || '').slice(0, 500),
        role,
        level,
        className: className.slice(0, 80),
        hasSeenOnboardingGuide: false,
        subscriptionStatus: 'none',
        activeOfferId: '',
        activeOfferTitle: '',
        subscriptionStart: '',
        subscriptionEnd: '',
        dailyMinutesLimit: 0,
        photoLimitPerDay: 0,
        voiceEnabled: false,
        webSearchLimitPerDay: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'users_private', fbUser.uid), {
        uid: fbUser.uid,
        email: (fbUser.email || '').slice(0, 200),
        phone: '',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
    } finally {
      setSavingOnboarding(false);
    }
  };

  const handleMarkGuideSeen = useCallback(async () => {
    if (!profile || profile.hasSeenOnboardingGuide) return;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        hasSeenOnboardingGuide: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    }
  }, [profile]);

  const handleSignOut = async () => {
    await signOut(auth);
  };

  if (!authReady || (fbUser && profileLoading && !isAdmin)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F2EB] dark:bg-[#161615] text-[#1A1917] dark:text-[#F1EFEA]">
        <div className="flex flex-col items-center gap-3">
          <img
            src={BRAND_IMAGES.logo}
            alt="YAKO"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover animate-pulse"
          />
          <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E]">Chargement de YAKO...</p>
        </div>
      </div>
    );
  }

  if (!fbUser) {
    return (
      <LoginScreen
        onGoogleLogin={handleGoogleLogin}
        loading={loginLoading}
        error={loginError}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
      />
    );
  }

  // Hidden Admin Workspace: admin arrives directly here
  if (isAdmin && !adminPreviewMode) {
    return (
      <AdminWorkspace
        adminUid={fbUser.uid}
        offers={offers}
        sponsorOffers={sponsorOffers}
        sponsorCampaigns={sponsorCampaigns}
        adminCatalog={adminCatalog}
        networks={networks}
        announcements={announcements}
        appConfig={appConfig}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onSignOut={handleSignOut}
        onSwitchToPreview={() => setAdminPreviewMode(true)}
      />
    );
  }

  // First-time onboarding (non-admin users only; Admin gets an unlimited profile automatically)
  if (!profile && !isAdmin) {
    return (
      <OnboardingRoleScreen
        displayName={fbUser.displayName || 'Nouveau membre'}
        onSubmit={handleCompleteOnboarding}
        saving={savingOnboarding}
      />
    );
  }

  const effectiveProfile: UserProfile = profile || {
    uid: fbUser.uid,
    displayName: fbUser.displayName || 'Administrateur YAKO',
    photoURL: fbUser.photoURL || '',
    role: 'student',
    level: 'Secondaire',
    className: 'Terminale C',
    hasSeenOnboardingGuide: true,
    subscriptionStatus: 'active',
    activeOfferId: 'admin_unlimited',
    activeOfferTitle: 'Accès Administrateur Illimité',
    subscriptionStart: '',
    subscriptionEnd: '',
    dailyMinutesLimit: 999999,
    photoLimitPerDay: 999999,
    voiceEnabled: true,
    webSearchLimitPerDay: 999999,
  };

  const navItems: Array<{ id: AppTab; label: string; icon: React.FC<{ className?: string }> }> =
    isAdmin
      ? [
          { id: 'chat', label: 'Grand Frère IA', icon: MessageSquare },
          { id: 'quiz', label: 'Quiz', icon: Brain },
          { id: 'groups', label: 'Groupes', icon: Users },
          { id: 'sponsor', label: 'Espace Sponsor', icon: Briefcase },
          { id: 'subscription', label: 'Abonnement & Offres', icon: CreditCard },
          { id: 'announcements', label: 'Annonces', icon: Megaphone },
          { id: 'help', label: 'Aide', icon: HelpCircle },
          { id: 'profile', label: 'Profil', icon: User },
        ]
      : effectiveProfile.role === 'sponsor'
      ? [
          { id: 'sponsor', label: 'Espace Sponsor', icon: Briefcase },
          { id: 'subscription', label: 'Offres & Paiement', icon: CreditCard },
          { id: 'announcements', label: 'Annonces', icon: Megaphone },
          { id: 'help', label: 'Aide', icon: HelpCircle },
          { id: 'profile', label: 'Profil', icon: User },
        ]
      : [
          { id: 'chat', label: 'Grand Frère IA', icon: MessageSquare },
          { id: 'quiz', label: 'Quiz', icon: Brain },
          ...(effectiveProfile.level === 'Secondaire' || effectiveProfile.level === 'Supérieur'
            ? [{ id: 'groups' as AppTab, label: 'Groupes', icon: Users }]
            : []),
          { id: 'subscription', label: 'Abonnement', icon: CreditCard },
          { id: 'announcements', label: 'Annonces', icon: Megaphone },
          { id: 'help', label: 'Aide', icon: HelpCircle },
          { id: 'profile', label: 'Profil', icon: User },
        ];

  return (
    <div className="h-screen flex flex-col bg-[#F5F2EB] dark:bg-[#161615] text-[#1A1917] dark:text-[#F1EFEA] overflow-hidden">
      <PWABanner />

      {/* Top Header with Top-Left Menu Button */}
      <header className="shrink-0 h-14 border-b border-black/10 dark:border-white/10 bg-[#FAF8F4]/90 dark:bg-[#181817]/90 backdrop-blur-md px-3 sm:px-5 flex items-center justify-between gap-4 z-30">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Ouvrir le menu"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(effectiveProfile.role === 'sponsor' && !isAdmin ? 'sponsor' : 'chat')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <img
              src={BRAND_IMAGES.logo}
              alt="Logo YAKO"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-black/10 dark:border-white/15"
            />
            <span className="font-display font-bold text-base tracking-tight">YAKO</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && adminPreviewMode && (
            <button
              type="button"
              onClick={() => setAdminPreviewMode(false)}
              className="min-h-[38px] px-3 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Retour Pilotage</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Changer de thème"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
          >
            {darkMode ? (
              <Sun className="w-4 h-4 text-[#E86F2C]" />
            ) : (
              <Moon className="w-4 h-4 text-[#E86F2C]" />
            )}
          </button>
        </div>
      </header>

      {/* Top-Left Slide-out Drawer Menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            onClick={() => setMenuOpen(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-[#FAF8F4] dark:bg-[#1A1A19] border-r border-black/10 dark:border-white/10 p-4 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2.5">
                  <img
                    src={BRAND_IMAGES.logo}
                    alt="Logo YAKO"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                  <span className="font-display font-bold text-lg">YAKO</span>
                </div>
                <button
                  onClick={() => setMenuOpen(false)}
                  aria-label="Fermer le menu"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveTab(item.id);
                        setMenuOpen(false);
                      }}
                      className={`w-full min-h-[46px] px-3.5 rounded-2xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E86F2C] text-white'
                          : 'text-[#2C2A27] dark:text-[#E7E4DE] hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-black/10 dark:border-white/10 space-y-2">
              <div className="px-2">
                <p className="text-sm font-semibold truncate">{effectiveProfile.displayName}</p>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E] truncate">
                  {isAdmin
                    ? 'Administrateur · Accès Illimité'
                    : effectiveProfile.role === 'student'
                    ? `${effectiveProfile.level} · ${effectiveProfile.className}`
                    : 'Sponsor'}
                </p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        {deviceConflict && !isAdmin ? (
          <div className="flex-1 flex items-center justify-center p-4">
            <div className="max-w-md w-full rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 sm:p-8 text-center space-y-4 shadow-md">
              <div className="w-14 h-14 rounded-2xl bg-[#E86F2C]/15 text-[#E86F2C] flex items-center justify-center mx-auto">
                <Smartphone className="w-7 h-7" />
              </div>
              <h2 className="font-display text-xl font-bold">Un autre appareil est actif</h2>
              <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] leading-relaxed">
                Pour protéger ton abonnement et ton temps quotidien, un seul appareil peut utiliser ton compte YAKO à la fois.
              </p>
              <button
                type="button"
                onClick={handleClaimThisDevice}
                className="w-full min-h-[48px] rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold cursor-pointer"
              >
                Reprendre sur cet appareil
              </button>
            </div>
          </div>
        ) : (
          <>
            <SponsorBanner
              profile={effectiveProfile}
              campaigns={sponsorCampaigns}
              myGroupIds={myGroupIds}
              isAdmin={isAdmin}
              onOpenAnnouncements={() => setActiveTab('announcements')}
            />
            {activeTab === 'chat' && (isAdmin || effectiveProfile.role === 'student') && (
              <YakoChatWorkspace
                profile={effectiveProfile}
                offers={offers}
                access={accessState}
                deviceId={deviceId}
                isAdmin={isAdmin}
                onAccessUpdate={setAccessState}
                onNavigateToSubscriptions={() => setActiveTab('subscription')}
                onLaunchLessonQuiz={(req) => {
                  setLessonQuizReq(req);
                  setActiveTab('quiz');
                }}
              />
            )}
            {activeTab === 'quiz' && (isAdmin || effectiveProfile.role === 'student') && (
              <QuizPage
                profile={effectiveProfile}
                attempts={quizAttempts}
                access={accessState}
                deviceId={deviceId}
                isAdmin={isAdmin}
                initialLesson={lessonQuizReq}
                onNavigateToSubscriptions={() => setActiveTab('subscription')}
              />
            )}
            {activeTab === 'groups' && (isAdmin || effectiveProfile.role === 'student') && (
              <GroupsPage profile={effectiveProfile} isAdmin={isAdmin} />
            )}
            {activeTab === 'sponsor' && (isAdmin || effectiveProfile.role === 'sponsor') && (
              <SponsorWorkspace
                profile={effectiveProfile}
                sponsorSubscription={sponsorSubscription}
                campaigns={sponsorCampaigns}
                sponsorOffers={sponsorOffers}
                appConfig={appConfig}
                isAdmin={isAdmin}
                onNavigateToOffers={() => setActiveTab('subscription')}
              />
            )}
            {activeTab === 'subscription' && (
              <SubscriptionPage
                profile={effectiveProfile}
                offers={offers}
                sponsorOffers={sponsorOffers}
                sponsorSubscription={sponsorSubscription}
                networks={networks}
                userRequests={userRequests}
                pendingCount={pendingCount}
                appConfig={appConfig}
                isAdmin={isAdmin}
                onOpenGuide={() => setGuideOpen(true)}
                onGoToSponsorSpace={() => setActiveTab('sponsor')}
                onContactAdmin={() => setActiveTab('help')}
              />
            )}
            {activeTab === 'announcements' && (
              <AnnouncementsPage
                profile={effectiveProfile}
                announcements={announcements}
                sponsorCampaigns={sponsorCampaigns}
                adminCatalog={adminCatalog}
                myGroupIds={myGroupIds}
                isAdmin={isAdmin}
                studyNotes={studyNotes}
                onContactAdmin={() => setActiveTab('help')}
              />
            )}
            {activeTab === 'help' && (
              <HelpMessagesPage
                profile={effectiveProfile}
                messages={privateMessages}
                onOpenGuide={() => setGuideOpen(true)}
              />
            )}
            {activeTab === 'profile' && (
              <ProfilePage
                profile={effectiveProfile}
                darkMode={darkMode}
                onToggleTheme={() => setDarkMode((d) => !d)}
                onOpenGuide={() => setGuideOpen(true)}
                onSignOut={handleSignOut}
              />
            )}
          </>
        )}
      </main>

      {/* 5-bubble Onboarding Guide Modal */}
      <OnboardingGuideModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        onComplete={handleMarkGuideSeen}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <YakoRoot />
    </ErrorBoundary>
  );
}
