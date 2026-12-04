import React, { useState } from 'react';
import { LogOut, Moon, Sun, Save, BookOpenCheck, Check } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { CLASSES_BY_LEVEL, SchoolLevel, UserProfile, UserRole } from '../types';
import { PWABanner } from './PWABanner';

interface ProfilePageProps {
  profile: UserProfile;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenGuide: () => void;
  onSignOut: () => Promise<void>;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  profile,
  darkMode,
  onToggleTheme,
  onOpenGuide,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [role, setRole] = useState<UserRole>(profile.role);
  const [level, setLevel] = useState<Exclude<SchoolLevel, ''>>(
    (profile.level as Exclude<SchoolLevel, ''>) || 'Secondaire'
  );
  const [className, setClassName] = useState(profile.className || '3e');
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedOk(false);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: displayName.trim().slice(0, 120) || 'Élève YAKO',
        role,
        level: role === 'student' ? level : '',
        className: role === 'student' ? className : 'Sponsor',
        updatedAt: serverTimestamp(),
      });
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <h1 className="font-display text-2xl sm:text-3xl font-bold">Mon Profil</h1>

      <form
        onSubmit={handleSave}
        className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center gap-4">
          {profile.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover border border-black/10 dark:border-white/15"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-[#E86F2C] text-white font-display font-bold text-xl flex items-center justify-center">
              {(profile.displayName || 'Y')[0].toUpperCase()}
            </div>
          )}
          <div>
            <p className="font-semibold text-base">{profile.displayName}</p>
            <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
              {profile.role === 'student'
                ? `Élève · ${profile.level} ${profile.className}`
                : 'Sponsor YAKO'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium mb-1.5">
              Nom affiché
            </label>
            <input
              id="prof-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
            />
          </div>

          <div>
            <label htmlFor="prof-role" className="block text-xs font-medium mb-1.5">
              Statut
            </label>
            <select
              id="prof-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
            >
              <option value="student">Élève / Étudiant</option>
              <option value="sponsor">Sponsor</option>
            </select>
          </div>

          {role === 'student' && (
            <>
              <div>
                <label htmlFor="prof-level" className="block text-xs font-medium mb-1.5">
                  Niveau scolaire
                </label>
                <select
                  id="prof-level"
                  value={level}
                  onChange={(e) => {
                    const next = e.target.value as Exclude<SchoolLevel, ''>;
                    setLevel(next);
                    setClassName(CLASSES_BY_LEVEL[next][0]);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                >
                  <option value="Primaire">Primaire</option>
                  <option value="Secondaire">Secondaire</option>
                  <option value="Supérieur">Supérieur</option>
                </select>
              </div>

              <div>
                <label htmlFor="prof-class" className="block text-xs font-medium mb-1.5">
                  Classe / Filière
                </label>
                <select
                  id="prof-class"
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-black/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-[#161615] text-sm"
                >
                  {CLASSES_BY_LEVEL[level].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="min-h-[44px] px-5 rounded-2xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {savedOk ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'Enregistrement...' : savedOk ? 'Enregistré' : 'Enregistrer les modifications'}</span>
        </button>
      </form>

      {/* Preferences & Actions */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1E1E1C] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[42px] px-4 rounded-xl border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-sm font-medium flex items-center gap-2 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 text-[#E86F2C]" /> : <Moon className="w-4 h-4 text-[#E86F2C]" />}
            <span>{darkMode ? 'Thème clair (Crème)' : 'Thème sombre (Gris foncé)'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenGuide}
            className="min-h-[42px] px-4 rounded-xl border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5 text-sm font-medium flex items-center gap-2 cursor-pointer"
          >
            <BookOpenCheck className="w-4 h-4 text-[#E86F2C]" />
            <span>Revoir le guide</span>
          </button>

          <PWABanner compact />
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="min-h-[42px] px-4 rounded-xl border border-red-500/25 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-sm font-semibold flex items-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Se déconnecter</span>
        </button>
      </div>
    </div>
  );
};
