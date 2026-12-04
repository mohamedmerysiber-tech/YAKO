import React, { useState } from 'react';
import { GraduationCap, HeartHandshake, ArrowRight, Sun, Moon } from 'lucide-react';
import { BRAND_IMAGES, CLASSES_BY_LEVEL, SchoolLevel, UserRole } from '../types';
import { PWABanner } from './PWABanner';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  loading: boolean;
  error: string | null;
  darkMode: boolean;
  onToggleTheme: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onGoogleLogin,
  loading,
  error,
  darkMode,
  onToggleTheme,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#F5F2EB] dark:bg-[#161615] text-[#1A1917] dark:text-[#F1EFEA]">
      <PWABanner />

      <header className="w-full max-w-6xl mx-auto px-5 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img
            src={BRAND_IMAGES.logo}
            alt="Logo YAKO"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover border border-black/10 dark:border-white/15"
          />
          <span className="font-display text-xl font-bold tracking-tight">YAKO</span>
        </div>

        <button
          onClick={onToggleTheme}
          aria-label="Changer de thème"
          className="min-h-[42px] px-3.5 rounded-xl border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-2 text-xs font-medium cursor-pointer"
        >
          {darkMode ? <Sun className="w-4 h-4 text-[#E86F2C]" /> : <Moon className="w-4 h-4 text-[#E86F2C]" />}
          <span>{darkMode ? 'Mode clair' : 'Mode sombre'}</span>
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-sm font-medium text-[#C85517] dark:text-[#F48A4E]">
            Côte d&apos;Ivoire · CP1 au Supérieur
          </p>

          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.12]">
            Ton grand frère IA pour réussir à l&apos;école et à la fac.
          </h1>

          <p className="text-base sm:text-lg text-[#5E5B55] dark:text-[#B4B0A9] leading-relaxed max-w-xl">
            Pose tes questions, envoie les photos de tes devoirs, analyse tes cours PDF, entraîne-toi avec des quiz et révise à ton rythme, dès 100 F.
          </p>

          {error && (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              onClick={onGoogleLogin}
              disabled={loading}
              className="min-h-[50px] px-6 py-3 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-3 shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{loading ? 'Connexion en cours...' : 'Continuer avec Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#6B6760] dark:text-[#9D9890]">
            <span>Devoirs &amp; Photos</span>
            <span aria-hidden="true">·</span>
            <span>Quiz intelligents</span>
            <span aria-hidden="true">·</span>
            <span>Audio &amp; Traduction Live</span>
            <span aria-hidden="true">·</span>
            <span>Mobile Money CI</span>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative rounded-3xl overflow-hidden border border-black/10 dark:border-white/10 bg-[#1C1C1A] shadow-lg">
            <img
              src={BRAND_IMAGES.hero}
              alt="Jeunes élèves de Côte d'Ivoire avec leurs téléphones portables"
              referrerPolicy="no-referrer"
              className="w-full aspect-[16/10] object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex flex-col justify-end p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <img
                  src={BRAND_IMAGES.logo}
                  alt="Plaque YAKO Côte d'Ivoire"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-2xl object-cover border-2 border-[#E86F2C]"
                />
                <div>
                  <p className="text-white font-display font-semibold text-base">
                    YAKO — Abidjan &amp; toute la Côte d&apos;Ivoire
                  </p>
                  <p className="text-white/80 text-xs">
                    Un soutien scolaire pensé pour les réalités des jeunes d&apos;ici.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

interface OnboardingRoleScreenProps {
  displayName: string;
  onSubmit: (role: UserRole, level: SchoolLevel, className: string) => Promise<void>;
  saving: boolean;
}

export const OnboardingRoleScreen: React.FC<OnboardingRoleScreenProps> = ({
  displayName,
  onSubmit,
  saving,
}) => {
  const [role, setRole] = useState<UserRole>('student');
  const [level, setLevel] = useState<Exclude<SchoolLevel, ''>>('Secondaire');
  const [className, setClassName] = useState<string>('3e');
  const [err, setErr] = useState<string | null>(null);

  const handleLevelChange = (newLevel: Exclude<SchoolLevel, ''>) => {
    setLevel(newLevel);
    setClassName(CLASSES_BY_LEVEL[newLevel][0]);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (role === 'student' && (!level || !className)) {
      setErr('Veuillez choisir votre niveau et votre classe.');
      return;
    }
    try {
      await onSubmit(
        role,
        role === 'student' ? level : '',
        role === 'student' ? className : 'Sponsor'
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Erreur lors de la sauvegarde.');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-[#F5F2EB] dark:bg-[#161615] text-[#1A1917] dark:text-[#F1EFEA]">
      <form
        onSubmit={handleConfirm}
        className="w-full max-w-xl rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-6 sm:p-8 shadow-sm space-y-6"
      >
        <div className="flex items-center gap-3.5">
          <img
            src={BRAND_IMAGES.logo}
            alt="Logo YAKO"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-2xl object-cover border border-black/10 dark:border-white/15"
          />
          <div>
            <p className="text-xs font-medium text-[#E86F2C]">Bienvenue sur YAKO</p>
            <h1 className="font-display text-xl sm:text-2xl font-bold">
              Salut {displayName.split(' ')[0] || 'champion'}, qui es-tu ?
            </h1>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setRole('student')}
            className={`min-h-[88px] p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              role === 'student'
                ? 'border-[#E86F2C] bg-[#E86F2C]/10'
                : 'border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]'
            }`}
          >
            <div className="flex items-center gap-2.5 mb-1.5">
              <GraduationCap className={`w-5 h-5 ${role === 'student' ? 'text-[#E86F2C]' : ''}`} />
              <span className="font-semibold">Élève / Étudiant</span>
            </div>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
              Du CP1 à l&apos;Université, je veux réviser avec mon grand frère IA.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setRole('sponsor')}
            className={`min-h-[88px] p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              role === 'sponsor'
                ? 'border-[#E86F2C] bg-[#E86F2C]/10'
                : 'border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]'
            }`}
          >
            <div className="flex items-center gap-2.5 mb-1.5">
              <HeartHandshake className={`w-5 h-5 ${role === 'sponsor' ? 'text-[#E86F2C]' : ''}`} />
              <span className="font-semibold">Sponsor / Parent</span>
            </div>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
              Je souhaite accompagner ou financer les études d&apos;élèves en Côte d&apos;Ivoire.
            </p>
          </button>
        </div>

        {role === 'student' && (
          <div className="space-y-4 pt-2 border-t border-black/10 dark:border-white/10">
            <div>
              <label className="block text-sm font-medium mb-2">Ton niveau scolaire</label>
              <div className="grid grid-cols-3 gap-2">
                {(['Primaire', 'Secondaire', 'Supérieur'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => handleLevelChange(lvl)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-colors cursor-pointer ${
                      level === lvl
                        ? 'bg-[#E86F2C] text-white border-[#E86F2C]'
                        : 'border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="class-select" className="block text-sm font-medium mb-2">
                Ta classe ou filière ({level})
              </label>
              <select
                id="class-select"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm focus:outline-none focus:ring-2 focus:ring-[#E86F2C]"
              >
                {CLASSES_BY_LEVEL[level].map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {err && (
          <p className="text-sm text-red-600 dark:text-red-400">{err}</p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[48px] rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <span>{saving ? 'Enregistrement...' : 'Entrer dans YAKO'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
