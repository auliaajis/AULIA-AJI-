import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { Counselor } from '../types';
import {
  ELING_AVATAR_OPTIONS,
  ELING_VISIBILITY_OPTIONS,
  ElingAvatarChoice,
  ElingPreferences,
  ElingVisibility,
  loadElingPrefs,
  saveElingPrefs,
} from '../utils/elingConfig';
import { showToast } from '../utils/toast';

interface ElingProfileSettingsCardProps {
  activeCounselor?: Counselor | null;
}

export const ElingProfileSettingsCard: React.FC<ElingProfileSettingsCardProps> = ({
  activeCounselor,
}) => {
  const [prefs, setPrefs] = useState<ElingPreferences>(() => loadElingPrefs(activeCounselor));

  useEffect(() => {
    setPrefs(loadElingPrefs(activeCounselor));
  }, [activeCounselor?.uid, activeCounselor?.id, activeCounselor?.email]);

  const handleSelectAvatar = (avatar: ElingAvatarChoice) => {
    const next = saveElingPrefs(activeCounselor, { avatar });
    setPrefs(next);
    const label = ELING_AVATAR_OPTIONS.find((o) => o.id === avatar)?.label || avatar;
    showToast(`Karakter Eling diubah ke ${label}.`, 'success');
  };

  const handleSelectVisibility = (visibility: ElingVisibility) => {
    const next = saveElingPrefs(activeCounselor, { visibility });
    setPrefs(next);
    const label = ELING_VISIBILITY_OPTIONS.find((o) => o.id === visibility)?.label || visibility;
    showToast(`Tampilan Eling diatur: ${label}.`, 'info');
  };

  return (
    <div className="neo-card p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#141418]/10">
        <div className="min-w-0">
          <h3
            className="text-[14.5px] font-extrabold text-[#141418] leading-tight"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            Eling — Karakter Pengingat
          </h3>
          <p className="text-[11px] font-medium text-[#52525B] mt-0.5">
            Seragam batik Korpri biru lambang emas · diingat per akun
          </p>
        </div>
      </div>

      {/* 2 pilihan wajah karakter Eling Korpri */}
      <div className="space-y-1.5">
        <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
          Pilih Wajah Eling
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          {ELING_AVATAR_OPTIONS.map((opt) => {
            const selected = prefs.avatar === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectAvatar(opt.id)}
                className={`relative p-2 rounded-[14px] border flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                  selected
                    ? 'bg-[#FFF6D6] border-[#FFC224] ring-2 ring-[#FFC224]/35'
                    : 'bg-[#FAF9F5] border-[#141418]/12 hover:bg-white'
                }`}
              >
                <span className="relative w-full h-24 flex flex-col items-center justify-end overflow-visible">
                  <img
                    src={opt.image}
                    alt={opt.label}
                    className="h-[92px] w-auto object-contain drop-shadow-[0_4px_8px_rgba(20,20,24,0.16)] relative z-10"
                  />
                  <span
                    aria-hidden="true"
                    className="w-10 h-1.5 rounded-full bg-[#141418]/16 blur-[2px] -mt-1"
                  />
                </span>
                <span className="text-[10.5px] font-bold text-[#141418] text-center leading-tight">
                  {opt.label}
                </span>
                {selected && (
                  <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FFC224] text-[#141418] border border-white flex items-center justify-center shadow-xs">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pengaturan tampilan */}
      <div className="space-y-1.5 pt-1">
        <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
          Tampilan Eling
        </p>
        <div className="grid grid-cols-3 gap-1.5 bg-[#FAF9F5] p-1 rounded-[12px] border border-[#141418]/10">
          {ELING_VISIBILITY_OPTIONS.map((opt) => {
            const selected = prefs.visibility === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectVisibility(opt.id)}
                className={`py-2 px-1.5 rounded-[9px] text-[10.5px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  selected
                    ? 'bg-[#FFC224] text-[#141418] shadow-xs'
                    : 'text-[#52525B] hover:text-[#141418]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ElingProfileSettingsCard;
