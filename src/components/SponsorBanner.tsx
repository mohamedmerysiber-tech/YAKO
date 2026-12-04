import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Megaphone } from 'lucide-react';
import { doc, increment, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { SponsorCampaign, UserProfile } from '../types';

interface SponsorBannerProps {
  profile: UserProfile;
  campaigns: SponsorCampaign[];
  myGroupIds?: string[];
  isAdmin?: boolean;
  onOpenAnnouncements?: () => void;
}

export function doesCampaignMatchProfile(
  c: SponsorCampaign,
  profile: UserProfile,
  myGroupIds: string[] = [],
  isAdmin = false
): boolean {
  if (c.status !== 'published') return false;
  if (c.expiresAtIso) {
    const exp = new Date(c.expiresAtIso).getTime();
    if (Number.isFinite(exp) && exp <= Date.now()) return false;
  }
  if (isAdmin) return true;
  if (c.targetType === 'all') return true;
  if (c.targetType === 'sponsors') return profile.role === 'sponsor';
  if (c.targetType === 'students') return profile.role === 'student';
  if (c.targetType === 'group') {
    return Boolean(c.targetValue && myGroupIds.includes(c.targetValue));
  }
  if (profile.role !== 'student') return false;
  if (!c.targetValue) return true;
  if (c.targetType === 'level') return c.targetValue === profile.level;
  if (c.targetType === 'class') {
    if (c.targetValue === 'BEPC_BAC') {
      return profile.className === '3e' || profile.className.startsWith('Terminale');
    }
    return c.targetValue === profile.className;
  }
  return true;
}

export const SponsorBanner: React.FC<SponsorBannerProps> = ({
  profile,
  campaigns,
  myGroupIds = [],
  isAdmin = false,
  onOpenAnnouncements,
}) => {
  const bannerCampaigns = useMemo(() => {
    return campaigns.filter(
      (c) =>
        doesCampaignMatchProfile(c, profile, myGroupIds, isAdmin) &&
        (c.campaignType === 'banner' || c.campaignType === 'ad' || c.campaignType === 'mot')
    );
  }, [campaigns, profile, myGroupIds, isAdmin]);

  const [index, setIndex] = useState(0);
  const viewedSessionRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (bannerCampaigns.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % bannerCampaigns.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [bannerCampaigns.length]);

  const active = bannerCampaigns[index % Math.max(1, bannerCampaigns.length)];

  // Track 1 real view per campaign per session
  useEffect(() => {
    if (!active) return;
    if (viewedSessionRef.current.has(active.id)) return;
    viewedSessionRef.current.add(active.id);
    void updateDoc(doc(db, 'sponsorCampaigns', active.id), {
      viewsCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Non-blocking stats increment
    });
  }, [active]);

  if (!active) return null;

  const handleTrackClick = () => {
    void updateDoc(doc(db, 'sponsorCampaigns', active.id), {
      clicksCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  const whatsappDigits = (active.whatsappNumber || '').replace(/\D/g, '');
  const targetHref =
    active.ctaUrl ||
    active.videoUrl ||
    (whatsappDigits ? `https://wa.me/${whatsappDigits}` : '');

  return (
    <div className="shrink-0 bg-[#FAF8F4] dark:bg-[#1B1B19] border-b border-black/8 dark:border-white/8 px-3 sm:px-5 py-2">
      <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {active.imageBase64 ? (
            <img
              src={active.imageBase64}
              alt={active.title}
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-black/10 dark:border-white/10"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-[#E86F2C]/15 text-[#E86F2C] flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">
              <span className="text-[#E86F2C] mr-1.5">
                {active.campaignType === 'mot' ? 'Mot du grand frère ·' : 'Partenaire ·'}
              </span>
              {active.title}
            </p>
            <p className="text-[11px] text-[#5E5B55] dark:text-[#A8A49E] truncate">
              {active.shortText}
            </p>
          </div>
        </div>

        {targetHref ? (
          <a
            href={targetHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleTrackClick}
            className="min-h-[32px] px-3 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            <span>Découvrir</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => {
              handleTrackClick();
              onOpenAnnouncements?.();
            }}
            className="min-h-[32px] px-3 rounded-xl bg-[#E86F2C] hover:bg-[#D45F20] text-white text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <span>Voir</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};
