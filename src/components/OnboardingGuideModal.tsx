import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { BRAND_IMAGES, ONBOARDING_BUBBLES } from '../types';

interface OnboardingGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: () => void;
}

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  isOpen,
  onClose,
  onComplete,
}) => {
  const [stepIndex, setStepIndex] = useState(0);

  if (!isOpen) return null;

  const bubble = ONBOARDING_BUBBLES[stepIndex];
  const isLast = stepIndex === ONBOARDING_BUBBLES.length - 1;

  const handleSkip = () => {
    setStepIndex(0);
    onComplete();
    onClose();
  };

  const handleNext = () => {
    if (isLast) {
      setStepIndex(0);
      onComplete();
      onClose();
    } else {
      setStepIndex((i) => i + 1);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-3xl bg-[#FAF8F4] dark:bg-[#1E1E1C] border border-black/10 dark:border-white/10 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <img
              src={BRAND_IMAGES.grandFrere}
              alt="Grand Frère YAKO"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-2xl object-cover border border-[#E86F2C]/30"
            />
            <div>
              <p className="text-xs font-medium text-[#E86F2C]">
                Guide YAKO · Bulle {stepIndex + 1} sur {ONBOARDING_BUBBLES.length}
              </p>
              <h3 className="text-base sm:text-lg font-semibold">{bubble.title}</h3>
            </div>
          </div>
          <button
            onClick={handleSkip}
            className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-[#5E5B55] dark:text-[#A8A49E] hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <span>Passer</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5-bubble step progress */}
        <div className="grid grid-cols-5 gap-1.5 mb-5">
          {ONBOARDING_BUBBLES.map((b, idx) => (
            <button
              key={b.id}
              onClick={() => setStepIndex(idx)}
              aria-label={`Aller à la bulle ${idx + 1}`}
              className={`h-2 rounded-full transition-colors cursor-pointer ${
                idx === stepIndex
                  ? 'bg-[#E86F2C]'
                  : idx < stepIndex
                  ? 'bg-[#E86F2C]/45'
                  : 'bg-black/10 dark:bg-white/10'
              }`}
            />
          ))}
        </div>

        <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/5 dark:border-white/10 p-5 mb-6">
          <p className="text-[15px] leading-relaxed text-[#2C2A27] dark:text-[#E7E4DE]">
            {bubble.body}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            disabled={stepIndex === 0}
            className="min-h-[44px] px-4 rounded-xl border border-black/10 dark:border-white/15 text-sm font-medium disabled:opacity-40 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Précédent</span>
          </button>

          <button
            onClick={handleNext}
            className="min-h-[44px] px-5 rounded-xl bg-[#E86F2C] text-white text-sm font-semibold hover:bg-[#D45F20] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span>{isLast ? 'C\'est compris, voir les pass' : 'Suivant'}</span>
            {!isLast && <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
