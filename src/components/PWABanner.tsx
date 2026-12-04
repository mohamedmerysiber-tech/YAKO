import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, WifiOff, Smartphone } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { BRAND_IMAGES } from '../types';

export const PWABanner: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [dismissed, setDismissed] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) setShowGuideModal(true);
    } else {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      {!isOnline && (
        <div className="w-full bg-amber-600/15 border-b border-amber-500/30 px-4 py-1.5 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Mode hors ligne — certaines actions IA nécessitent une connexion internet.</span>
        </div>
      )}

      {!isInstalled && !dismissed && (
        <div
          className={
            compact
              ? 'flex items-center gap-2'
              : 'w-full border-b border-black/10 dark:border-white/10 bg-[#EDE8DD] dark:bg-[#1E1E1C] px-4 py-2'
          }
        >
          {compact ? (
            <button
              onClick={handleInstallClick}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#E86F2C]/12 text-[#C85517] dark:text-[#F48A4E] border border-[#E86F2C]/25 text-xs font-semibold flex items-center gap-1.5 hover:bg-[#E86F2C]/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Installer YAKO</span>
            </button>
          ) : (
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={BRAND_IMAGES.logo}
                  alt="Logo YAKO"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-lg object-cover shrink-0 border border-black/10 dark:border-white/15"
                />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold truncate">
                    Installer YAKO sur l&apos;écran d&apos;accueil
                  </p>
                  <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E] truncate">
                    {isIOS
                      ? 'Compatible iPhone / iPad via Safari (Partager → Sur l\'écran d\'accueil)'
                      : 'Accès rapide comme une vraie application mobile'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleInstallClick}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#E86F2C] text-white text-xs font-semibold hover:bg-[#D45F20] transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Installer</span>
                </button>
                <button
                  onClick={() => setDismissed(true)}
                  aria-label="Fermer la bannière d'installation"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#5E5B55] dark:text-[#A8A49E] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#FAF8F4] dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10 p-6 shadow-xl">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-[#E86F2C]" />
                <h3 className="text-lg font-semibold">Installer YAKO sur ton téléphone</h3>
              </div>
              <button
                onClick={() => setShowGuideModal(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-3 text-sm text-[#3F3D39] dark:text-[#D0CCC4]">
                <p className="font-medium text-[#1A1917] dark:text-[#F1EFEA]">
                  Sur iPhone / iPad (Safari) :
                </p>
                <div className="flex items-start gap-3 p-3 rounded-2xl bg-black/5 dark:bg-white/5">
                  <Share className="w-5 h-5 text-[#E86F2C] shrink-0 mt-0.5" />
                  <p>
                    1. Appuie sur le bouton <strong>Partager</strong> (carré avec une flèche vers le haut) en bas ou en haut de Safari.
                  </p>
                </div>
                <div className="flex items-start gap-3 p-3 rounded-2xl bg-black/5 dark:bg-white/5">
                  <PlusSquare className="w-5 h-5 text-[#E86F2C] shrink-0 mt-0.5" />
                  <p>
                    2. Fais défiler la liste puis appuie sur <strong>Sur l&apos;écran d&apos;accueil</strong> et valide <strong>Ajouter</strong>.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-sm text-[#3F3D39] dark:text-[#D0CCC4]">
                <p className="font-medium text-[#1A1917] dark:text-[#F1EFEA]">
                  Sur Android (Chrome) ou ordinateur :
                </p>
                <div className="p-3 rounded-2xl bg-black/5 dark:bg-white/5">
                  <p>
                    1. Ouvre le menu <strong>⋮</strong> (trois points) en haut à droite de ton navigateur Chrome.
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-black/5 dark:bg-white/5">
                  <p>
                    2. Appuie sur <strong>Installer l&apos;application</strong> ou <strong>Ajouter à l&apos;écran d&apos;accueil</strong>.
                  </p>
                </div>
                <p className="text-xs text-[#5E5B55] dark:text-[#A8A49E]">
                  Astuce iPhone : utilise Safari, appuie sur Partager puis « Sur l&apos;écran d&apos;accueil ».
                </p>
              </div>
            )}

            <button
              onClick={() => setShowGuideModal(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-[#E86F2C] text-white text-sm font-semibold hover:bg-[#D45F20] transition-colors cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
};
