export type UserRole = 'student' | 'sponsor';
export type SchoolLevel = '' | 'Primaire' | 'Secondaire' | 'Supérieur';
export type AppTab =
  | 'chat'
  | 'quiz'
  | 'groups'
  | 'sponsor'
  | 'subscription'
  | 'announcements'
  | 'help'
  | 'profile'
  | 'admin';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  level: SchoolLevel;
  className: string;
  hasSeenOnboardingGuide: boolean;
  subscriptionStatus: 'none' | 'active' | 'expired';
  activeOfferId: string;
  activeOfferTitle: string;
  subscriptionStart: string;
  subscriptionEnd: string;
  dailyMinutesLimit: number;
  photoLimitPerDay: number;
  voiceEnabled: boolean;
  webSearchLimitPerDay: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Offer {
  id: string;
  title: string;
  priceFcfa: number;
  durationDays: number;
  dailyMinutes: number;
  photoLimit: number;
  voiceEnabled: boolean;
  webSearchPerDay: number;
  featuresSummary: string;
  allowedNetworkIds?: string[];
  negotiable?: boolean;
  negotiationNote?: string;
  whatsappContact?: string;
  isActive: boolean;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentNetwork {
  id: string;
  name: string;
  phoneNumber: string;
  accountHolder: string;
  instructions: string;
  isActive: boolean;
  sortOrder: number;
  updatedAt?: unknown;
}

export interface PaymentRequest {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  offerId: string;
  offerTitle: string;
  amountFcfa: number;
  networkId: string;
  networkName: string;
  senderName: string;
  senderPhone: string;
  senderCoordinates?: string;
  reference: string;
  referenceKey: string;
  screenshotBase64: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string;
  decidedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  targetType: 'all' | 'level' | 'class';
  targetValue: string;
  authorId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateThread {
  userId: string;
  userName: string;
  lastMessage: string;
  unreadForAdmin: boolean;
  unreadForUser: boolean;
  updatedAt?: unknown;
}

export interface PrivateMessage {
  id: string;
  threadUserId: string;
  senderId: string;
  senderRole: 'admin' | 'user';
  text: string;
  createdAt?: unknown;
}

export interface QuizAttempt {
  id: string;
  userId: string;
  subject: string;
  level: string;
  className: string;
  score: number;
  totalQuestions: number;
  summary: string;
  createdAt?: unknown;
}

export interface StudyNote {
  id: string;
  userId: string;
  title: string;
  category: 'doc' | 'research' | 'chat' | 'translation';
  content: string;
  createdAt?: unknown;
}

export type AiPersona = 'prof' | 'frere';

export interface AppConfig {
  id: string;
  freeTrialEnabled: boolean;
  freeTrialMaxUsers: number;
  freeTrialDurationMinutes: number;
  economyMode: boolean;
  adminPresent?: boolean;
  adminContactPhone?: string;
  adminWhatsapp?: string;
  adminContactNote?: string;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  persona: AiPersona;
  lastMessagePreview: string;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'model';
  text: string;
  persona: AiPersona;
  attachmentNames: string[];
  sources: Array<{ title: string; uri: string }>;
  createdAt?: unknown;
}

export interface QuizQuestionItem {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface SharedQuiz {
  quizKey: string;
  className: string;
  subject: string;
  topic: string;
  persona: AiPersona;
  title: string;
  questions: QuizQuestionItem[];
  createdBy: string;
  reuseCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AccessSnapshot {
  hasAccess: boolean;
  mode: 'subscription' | 'trial' | 'admin' | 'locked';
  reason: string;
  abidjanDateKey: string;
  dailyLimitSeconds: number;
  dailySecondsUsed: number;
  remainingSecondsToday: number;
  trialAvailable: boolean;
  trialClaimed: boolean;
  trialActive: boolean;
  trialFinished: boolean;
  trialSecondsRemaining: number;
  trialTotalSeconds: number;
  show15MinWarning: boolean;
  show3DayRenewalWarning: boolean;
  daysLeft: number;
  photoLimitPerDay: number;
  photosUsedToday: number;
  voiceEnabled: boolean;
  webSearchLimitPerDay: number;
  webSearchUsedToday: number;
  economyMode: boolean;
  lockedDeviceConflict: boolean;
  activeDeviceId: string;
}

export interface AdminUsageStats {
  dateKey: string;
  questionsToday: number;
  quotaErrorsToday: number;
  quizzesGeneratedToday: number;
  quizzesReusedToday: number;
  quizzesGeneratedTotal: number;
  quizzesReusedTotal: number;
  trialsStartedTotal: number;
  trialsFinishedTotal: number;
  convertedAfterTrialCount: number;
  trialSeatsClaimed: number;
  activeConcurrentGemini: number;
}

export interface LessonQuizRequest {
  subject: string;
  topic: string;
  persona: AiPersona;
  nonce: number;
}

export const DEFAULT_APP_CONFIG: Omit<AppConfig, 'updatedAt'> = {
  id: 'global',
  freeTrialEnabled: true,
  freeTrialMaxUsers: 100,
  freeTrialDurationMinutes: 120,
  economyMode: false,
  adminPresent: false,
  adminContactPhone: '',
  adminWhatsapp: '',
  adminContactNote: '',
};

export const CLASSES_BY_LEVEL: Record<Exclude<SchoolLevel, ''>, string[]> = {
  Primaire: ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'],
  Secondaire: [
    '6e',
    '5e',
    '4e',
    '3e',
    '2nde A',
    '2nde C',
    '1ère A',
    '1ère C',
    '1ère D',
    'Terminale A',
    'Terminale C',
    'Terminale D',
  ],
  Supérieur: [
    'Université (Licence 1)',
    'Université (Licence 2)',
    'Université (Licence 3)',
    'Université (Master / Doctorat)',
    'BTS / Grande École',
    'Stage professionnel',
    'Formation certifiante',
  ],
};

export const DEFAULT_OFFERS: Array<Omit<Offer, 'createdAt' | 'updatedAt'>> = [
  {
    id: 'offer_100',
    title: 'Pass Découverte 100 F',
    priceFcfa: 100,
    durationDays: 1,
    dailyMinutes: 60,
    photoLimit: 3,
    voiceEnabled: false,
    webSearchPerDay: 0,
    featuresSummary: 'Texte + 3 photos de devoirs par jour',
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'offer_200',
    title: 'Pass Devoirs 200 F',
    priceFcfa: 200,
    durationDays: 3,
    dailyMinutes: 90,
    photoLimit: 5,
    voiceEnabled: false,
    webSearchPerDay: 0,
    featuresSummary: 'Texte + 5 photos de devoirs par jour',
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'offer_300',
    title: 'Pass Semaine 300 F',
    priceFcfa: 300,
    durationDays: 7,
    dailyMinutes: 120,
    photoLimit: 5,
    voiceEnabled: true,
    webSearchPerDay: 0,
    featuresSummary: 'Texte + photos + mode vocal & dictée',
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'offer_400',
    title: 'Pass Quinzaine 400 F',
    priceFcfa: 400,
    durationDays: 15,
    dailyMinutes: 120,
    photoLimit: 5,
    voiceEnabled: true,
    webSearchPerDay: 0,
    featuresSummary: 'Texte + photos + mode vocal & dictée',
    isActive: true,
    sortOrder: 4,
  },
  {
    id: 'offer_500',
    title: 'Pass Mois Essentiel 500 F',
    priceFcfa: 500,
    durationDays: 30,
    dailyMinutes: 120,
    photoLimit: 8,
    voiceEnabled: true,
    webSearchPerDay: 0,
    featuresSummary: 'Texte + photos + vocal pendant 30 jours',
    isActive: true,
    sortOrder: 5,
  },
  {
    id: 'offer_800',
    title: 'Pass Mois Plus 800 F',
    priceFcfa: 800,
    durationDays: 30,
    dailyMinutes: 240,
    photoLimit: 12,
    voiceEnabled: true,
    webSearchPerDay: 2,
    featuresSummary: 'Texte + photos + vocal + recherche web 2/jour',
    isActive: true,
    sortOrder: 6,
  },
  {
    id: 'offer_1000',
    title: 'Pass Excellence 1000 F',
    priceFcfa: 1000,
    durationDays: 30,
    dailyMinutes: 300,
    photoLimit: 20,
    voiceEnabled: true,
    webSearchPerDay: 3,
    featuresSummary: 'Tout illimité (docs, quiz, vocal) + recherche web 3/jour',
    isActive: true,
    sortOrder: 7,
  },
];

export const DEFAULT_NETWORKS: Array<Omit<PaymentNetwork, 'updatedAt'>> = [
  {
    id: 'net_wave',
    name: 'Wave Côte d\'Ivoire',
    phoneNumber: '+225 07 00 00 00 01',
    accountHolder: 'YAKO Éducation CI',
    instructions: 'Ouvre Wave, envoie le montant exact puis fais une capture du reçu avec l\'ID de transaction.',
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'net_orange',
    name: 'Orange Money CI',
    phoneNumber: '+225 07 00 00 00 02',
    accountHolder: 'YAKO Éducation CI',
    instructions: 'Compose #144# ou utilise Max it, valide le transfert et capture le SMS de confirmation.',
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'net_mtn',
    name: 'MTN MoMo CI',
    phoneNumber: '+225 05 00 00 00 03',
    accountHolder: 'YAKO Éducation CI',
    instructions: 'Compose *133# ou utilise MoMo App, puis prends en capture le message contenant la référence.',
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'net_moov',
    name: 'Moov Money CI',
    phoneNumber: '+225 01 00 00 00 04',
    accountHolder: 'YAKO Éducation CI',
    instructions: 'Compose *155# ou utilise Moov Money, envoie le montant exact et garde la capture.',
    isActive: true,
    sortOrder: 4,
  },
];

export const ONBOARDING_BUBBLES = [
  {
    id: 1,
    title: 'Ce qu\'est YAKO',
    body: 'YAKO est ton grand frère IA pensé pour les élèves et étudiants de Côte d\'Ivoire (du CP1 jusqu\'à l\'Université). Il t\'aide à comprendre tes devoirs, préparer tes quiz, analyser tes cours PDF et traduire tes leçons, sans jamais tricher à ta place.',
  },
  {
    id: 2,
    title: 'Durée et temps par jour',
    body: 'Chaque pass a une durée précise (1, 3, 7, 15 ou 30 jours) et un temps d\'accompagnement quotidien (de 1 h à 5 h par jour), ainsi qu\'un quota de photos, de vocal et de recherche web selon la formule choisie.',
  },
  {
    id: 3,
    title: 'Comment payer',
    body: 'Choisis ton pass, copie le numéro Mobile Money affiché (Wave, Orange Money, MTN ou Moov), effectue le dépôt exact, puis envoie le formulaire « J\'ai payé » avec la référence unique et la capture d\'écran du reçu.',
  },
  {
    id: 4,
    title: 'Après validation',
    body: 'Ta demande passe en statut « En attente ». Dès que l\'équipe valide ton reçu, ton abonnement démarre immédiatement avec sa date de fin calculée automatiquement, et ta capture est supprimée par sécurité.',
  },
  {
    id: 5,
    title: 'Renouvellement',
    body: 'À la fin de ton pass ou si tu veux plus d\'heures par jour, reviens simplement sur la page Abonnement pour prendre un nouveau pass. Tu peux revoir ce guide à tout moment via le bouton « Revoir ».',
  },
];

export const BRAND_IMAGES = {
  logo: '/src/assets/images/yako_street_logo_1796241785944.jpg',
  hero: '/src/assets/images/yako_youth_hero_1796241786397.jpg',
  grandFrere: '/src/assets/images/yako_grand_frere_1796241786241.jpg',
};

// ---------- PART 3: SPONSORS, PARTENAIRES & GROUPES SÉCURISÉS ----------

export type SponsorBlock = 'ad' | 'stats' | 'targeting' | 'quiz';

export type CampaignTargetType = 'all' | 'students' | 'sponsors' | 'level' | 'class' | 'group';

export interface SponsorOffer {
  id: string;
  number: number;
  title: string;
  priceFcfa: number;
  priceLabel: string;
  durationDays: number;
  maxCampaignsPerSub?: number;
  limitsSummary?: string;
  advantages: string;
  blocks: SponsorBlock[];
  allowedNetworkIds?: string[];
  negotiable?: boolean;
  negotiationNote?: string;
  whatsappContact?: string;
  isPartnerContactOnly: boolean;
  isActive: boolean;
  sortOrder: number;
  updatedAt?: unknown;
}

export interface SponsorSubscription {
  userId: string;
  offerId: string;
  offerTitle: string;
  isPartner: boolean;
  isFreeExchange: boolean;
  priceFcfa: number;
  blocks: SponsorBlock[];
  maxCampaignsPerSub?: number;
  limitsSummary?: string;
  whatsappContact?: string;
  startIso: string;
  endIso: string;
  status: 'active' | 'expired';
  hasPublishedOnce: boolean;
  updatedAt?: unknown;
}

export interface SponsorCampaign {
  id: string;
  sponsorId: string;
  sponsorName: string;
  offerId: string;
  offerTitle: string;
  campaignType: 'ad' | 'banner' | 'mot' | 'quiz';
  title: string;
  shortText: string;
  imageBase64: string;
  videoBase64?: string;
  videoUrl: string;
  ctaUrl: string;
  whatsappNumber?: string;
  responsibleName?: string;
  targetType: CampaignTargetType;
  targetValue: string;
  quizTitle: string;
  quizQuestions: QuizQuestionItem[];
  status: 'pending_admin' | 'published' | 'removed';
  removalReason: string;
  viewsCount: number;
  clicksCount: number;
  expiresAtIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminCatalogItem {
  id: string;
  title: string;
  category: 'produit' | 'publicite' | 'partenaire' | 'video' | 'promo';
  description: string;
  priceLabel: string;
  imageBase64: string;
  videoBase64: string;
  videoUrl: string;
  externalUrl: string;
  whatsappNumber: string;
  responsibleName: string;
  targetType: CampaignTargetType;
  targetValue: string;
  targetGroupName: string;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SponsorInquiry {
  id: string;
  userId: string;
  contactName: string;
  company: string;
  commune: string;
  promotionGoal: string;
  budget: string;
  duration: string;
  whatsapp: string;
  summary: string;
  status: 'new' | 'contacted' | 'converted' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  category: 'etude' | 'echange' | 'discussion';
  space: 'Secondaire' | 'Supérieur';
  status: 'open' | 'closed';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userClassName: string;
  space: 'Secondaire' | 'Supérieur';
  inviteReason: string;
  status: 'invited' | 'accepted' | 'declined' | 'removed';
  mutedUntilIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderRole: 'admin' | 'student';
  text: string;
  hiddenByReports: boolean;
  createdAt?: unknown;
}

export interface GroupReport {
  id: string;
  groupId: string;
  messageId: string;
  messageText: string;
  targetUserId: string;
  targetUserName: string;
  reporterId: string;
  reason: string;
  abidjanDateKey: string;
  createdAt?: unknown;
}

export interface GroupAlert {
  id: string;
  groupId: string;
  groupName: string;
  targetUserId: string;
  targetUserName: string;
  reporterIds: string[];
  sampleMessages: string[];
  status: 'watching' | 'pending' | 'resolved';
  actionTaken: '' | 'removed' | 'banned' | 'ignored';
  updatedAt?: unknown;
}

export interface GroupBan {
  userId: string;
  userName: string;
  reason: string;
  bannedBy: string;
  createdAt?: unknown;
}

export const SPONSOR_BLOCK_LABELS: Record<SponsorBlock, string> = {
  ad: 'Mon annonce',
  stats: 'Statistiques',
  targeting: 'Ciblage',
  quiz: 'Quiz de la marque',
};

export const DEFAULT_SPONSOR_OFFERS: Array<Omit<SponsorOffer, 'updatedAt'>> = [
  {
    id: 'sponsor_offer_1',
    number: 1,
    title: 'Flash 24 h',
    priceFcfa: 2000,
    priceLabel: '2 000 F',
    durationDays: 1,
    maxCampaignsPerSub: 1,
    limitsSummary: '1 publication active · 1 photo compressée · Côte d\'Ivoire',
    advantages: 'Diffusion rapide pendant 24 heures dans l\'onglet Annonces (texte, photo, lien vidéo).',
    blocks: ['ad'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'sponsor_offer_2',
    number: 2,
    title: 'Semaine',
    priceFcfa: 5000,
    priceLabel: '5 000 F',
    durationDays: 7,
    maxCampaignsPerSub: 2,
    limitsSummary: 'Jusqu\'à 2 publications actives · Statistiques vues/clics · CI',
    advantages: 'Présence continue pendant 7 jours dans l\'onglet Annonces + suivi des vues et clics réels.',
    blocks: ['ad', 'stats'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'sponsor_offer_3',
    number: 3,
    title: 'Mois',
    priceFcfa: 15000,
    priceLabel: '15 000 F',
    durationDays: 30,
    maxCampaignsPerSub: 4,
    limitsSummary: 'Jusqu\'à 4 publications actives · Statistiques complètes · CI',
    advantages: 'Visibilité 30 jours dans l\'onglet Annonces + statistiques complètes de vues et clics.',
    blocks: ['ad', 'stats'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'sponsor_offer_4',
    number: 4,
    title: 'Bannière 7 jours',
    priceFcfa: 8000,
    priceLabel: '8 000 F',
    durationDays: 7,
    maxCampaignsPerSub: 2,
    limitsSummary: 'Jusqu\'à 2 bannières/annonces actives · Rotation en haut · CI',
    advantages: 'Bannière rotative en haut de l\'espace élève pendant 7 jours + statistiques réelles.',
    blocks: ['ad', 'stats'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 4,
  },
  {
    id: 'sponsor_offer_5',
    number: 5,
    title: 'Bannière 30 jours',
    priceFcfa: 25000,
    priceLabel: '25 000 F',
    durationDays: 30,
    maxCampaignsPerSub: 5,
    limitsSummary: 'Jusqu\'à 5 bannières/annonces actives · Priorité 30 j · CI',
    advantages: 'Bannière rotative prioritaire pendant 30 jours + statistiques détaillées.',
    blocks: ['ad', 'stats'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 5,
  },
  {
    id: 'sponsor_offer_6',
    number: 6,
    title: 'Cible classe',
    priceFcfa: 10000,
    priceLabel: '10 000 F/semaine',
    durationDays: 7,
    maxCampaignsPerSub: 3,
    limitsSummary: 'Jusqu\'à 3 publications ciblées par classe/niveau · CI',
    advantages: 'Ciblage précis par classe ou niveau scolaire pendant 7 jours + annonce + statistiques.',
    blocks: ['ad', 'stats', 'targeting'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 6,
  },
  {
    id: 'sponsor_offer_7',
    number: 7,
    title: 'Cible examens (BEPC/BAC)',
    priceFcfa: 20000,
    priceLabel: '20 000 F',
    durationDays: 30,
    maxCampaignsPerSub: 4,
    limitsSummary: 'Jusqu\'à 4 publications ciblées 3e BEPC & Terminales BAC · CI',
    advantages: 'Ciblage spécial classes d\'examen (3e BEPC et Terminales BAC) + annonce + statistiques.',
    blocks: ['ad', 'stats', 'targeting'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 7,
  },
  {
    id: 'sponsor_offer_8',
    number: 8,
    title: 'Mot du grand frère',
    priceFcfa: 10000,
    priceLabel: '10 000 F/semaine',
    durationDays: 7,
    maxCampaignsPerSub: 2,
    limitsSummary: 'Jusqu\'à 2 messages « Mot du grand frère » actifs · CI',
    advantages: 'Message recommandé sous forme de « Mot du grand frère » pendant 7 jours + statistiques.',
    blocks: ['ad', 'stats'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 8,
  },
  {
    id: 'sponsor_offer_9',
    number: 9,
    title: 'Quiz de la marque',
    priceFcfa: 20000,
    priceLabel: '20 000 F',
    durationDays: 30,
    maxCampaignsPerSub: 3,
    limitsSummary: 'Jusqu\'à 3 quiz de marque actifs · Photo + 4 questions · CI',
    advantages: 'Quiz interactif éducatif aux couleurs de ta marque diffusé aux élèves pendant 30 jours.',
    blocks: ['quiz'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 9,
  },
  {
    id: 'sponsor_offer_10',
    number: 10,
    title: 'Pack Lancement',
    priceFcfa: 40000,
    priceLabel: '40 000 F',
    durationDays: 30,
    maxCampaignsPerSub: 6,
    limitsSummary: 'Jusqu\'à 6 campagnes (bannières + annonces) · 30 jours · CI',
    advantages: 'Bannière rotative + Annonce mise en avant pendant 30 jours + statistiques complètes.',
    blocks: ['ad', 'stats'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 10,
  },
  {
    id: 'sponsor_offer_11',
    number: 11,
    title: 'Pack Examens',
    priceFcfa: 60000,
    priceLabel: '60 000 F',
    durationDays: 30,
    maxCampaignsPerSub: 10,
    limitsSummary: 'Jusqu\'à 10 campagnes complètes (Annonce + Ciblage + Quiz) · CI',
    advantages: 'Formule complète : Annonce + Bannière + Ciblage classes/examens + Statistiques + Quiz de la marque.',
    blocks: ['ad', 'stats', 'targeting', 'quiz'],
    isPartnerContactOnly: false,
    isActive: true,
    sortOrder: 11,
  },
  {
    id: 'sponsor_offer_12',
    number: 12,
    title: 'Partenaire officiel',
    priceFcfa: 100000,
    priceLabel: 'À partir de 100 000 F/mois',
    durationDays: 30,
    maxCampaignsPerSub: 20,
    limitsSummary: 'Jusqu\'à 20 campagnes multi-espaces · Accompagnement Admin · CI',
    advantages: 'Statut Partenaire officiel YAKO, visibilité multi-espaces et accompagnement dédié. Sur validation de l\'administrateur.',
    blocks: ['ad', 'stats', 'targeting', 'quiz'],
    isPartnerContactOnly: true,
    isActive: true,
    sortOrder: 12,
  },
  {
    id: 'sponsor_offer_13',
    number: 13,
    title: 'Sur mesure',
    priceFcfa: 0,
    priceLabel: 'Sur mesure (échange ou devis)',
    durationDays: 30,
    maxCampaignsPerSub: 20,
    limitsSummary: 'Quota et durée personnalisés avec l\'administrateur · CI',
    advantages: 'Partenariat personnalisé ou échange sans argent selon vos besoins et votre projet éducatif.',
    blocks: ['ad', 'stats', 'targeting', 'quiz'],
    isPartnerContactOnly: true,
    isActive: true,
    sortOrder: 13,
  },
];

