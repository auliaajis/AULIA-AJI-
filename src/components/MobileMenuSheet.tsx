import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Settings, LogOut, ChevronRight } from 'lucide-react';
import { ActiveRoleMode, Counselor } from '../types';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';
import { isSuperAdmin } from '../utils/superAdminConfig';
import {
  MOBILE_MENU_GROUPS,
  isNavItemActive,
} from '../utils/navigationConfig';

interface MobileMenuSheetProps {
  isOpen: boolean;
  currentView: string;
  activeCounselor: Counselor;
  activeRole?: ActiveRoleMode;
  rujukanBaruCount?: number;
  onClose: () => void;
  onNavigate: (view: string) => void;
  onSwitchActiveRole?: (role: ActiveRoleMode) => void;
  onLogout?: () => void;
}

const ROLE_OPTIONS: { id: ActiveRoleMode; label: string }[] = [
  { id: 'guru_bk', label: 'Guru' },
  { id: 'admin_sekolah', label: 'Admin' },
  { id: 'super_admin', label: 'Super' },
];

export const MobileMenuSheet: React.FC<MobileMenuSheetProps> = ({
  isOpen,
  currentView,
  activeCounselor,
  activeRole,
  rujukanBaruCount = 0,
  onClose,
  onNavigate,
  onSwitchActiveRole,
  onLogout,
}) => {
  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin
    ? activeRole || 'guru_bk'
    : 'guru_bk';
  const schoolCfg = getSchoolConfig(activeCounselor?.schoolId || getActiveSchoolId());
  const avatarInitials = (activeCounselor?.name || 'BK')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleGo = (view: string) => {
    onNavigate(view);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="mobile-menu-overlay"
          data-no-sheet="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="md:hidden fixed inset-0 z-[75] bg-[#141418]/22 flex items-end justify-center p-2.5 pb-[max(12px,env(safe-area-inset-bottom))]"
        >
          <motion.div
            key="mobile-menu-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu ELING BK"
            data-glass="true"
            initial={{ y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.9 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-menu-panel w-full max-w-[440px] max-h-[82dvh] flex flex-col rounded-[22px] text-[#141418] overflow-hidden"
          >
            {/* Header sekolah & profil guru */}
            <div className="px-3.5 pt-2.5 pb-2.5 bg-white/45 border-b border-white/70 shrink-0">
              <div className="w-8 h-1 rounded-full bg-[#141418]/15 mx-auto mb-2.5" />
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {activeCounselor?.avatar &&
                  /^(https?:|data:image\/|\/)/i.test(activeCounselor.avatar) ? (
                    <img
                      src={activeCounselor.avatar}
                      alt={activeCounselor.name}
                      className="w-9 h-9 rounded-[11px] object-cover border border-[#141418]/15 shrink-0"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-[11px] bg-[#FFC224] text-[#141418] border border-[#141418]/15 text-[12px] font-extrabold flex items-center justify-center shrink-0">
                      {avatarInitials || 'BK'}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-extrabold text-[#141418] truncate leading-tight">
                      {schoolCfg.schoolName || 'Sekolah'}
                    </p>
                    <p className="font-mono text-[10px] font-bold text-[#52525B] truncate mt-0.5">
                      NPSN {schoolCfg.npsn || '-'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup menu"
                  className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.2]" />
                </button>
              </div>

              {/* Ganti Peran (khusus Super Admin) — persis gaya tombol kuning mustard */}
              {isUserSuperAdmin && onSwitchActiveRole && (
                <div className="mt-2.5 pt-2 border-t border-[#141418]/8 space-y-1.5">
                  <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
                    Ganti Peran
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ROLE_OPTIONS.map((r) => {
                      const selected = effectiveActiveRole === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            onSwitchActiveRole(r.id);
                            onClose();
                          }}
                          className={`py-1.5 px-2 rounded-[9px] text-[11px] font-bold border cursor-pointer transition-colors ${
                            selected
                              ? 'bg-[#FFC224] text-[#141418] border-[#141418]/25 shadow-xs'
                              : 'bg-white/65 text-[#3F3F46] border-[#141418]/12 hover:bg-white'
                          }`}
                        >
                          {r.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Daftar menu berkelompok (Layanan, Data, Laporan) dengan ikon warna-warni asli */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-2.5 space-y-3 custom-scrollbar">
              {MOBILE_MENU_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1">
                  <p className="px-2 font-mono text-[9.5px] font-bold uppercase tracking-[0.08em] text-[#52525B]">
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const IconComp = item.icon;
                      const active = isNavItemActive(item, currentView);
                      const badgeCount = item.badgeSource === 'rujukan' ? rujukanBaruCount : 0;

                      return (
                        <motion.button
                          key={item.key}
                          type="button"
                          whileTap={{ scale: 0.985 }}
                          onClick={() => handleGo(item.key)}
                          className={`w-full px-2.5 py-2 rounded-[12px] flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#FFC224] text-[#141418]'
                              : 'bg-white/40 hover:bg-white/80 text-[#141418]'
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-[8px] border border-[#141418]/15 flex items-center justify-center shrink-0 ${item.iconBoxClass}`}
                          >
                            <IconComp className="w-3.5 h-3.5 stroke-[2.3]" />
                          </span>
                          <span className="flex-1 text-[12.5px] font-bold whitespace-nowrap">
                            {item.label}
                          </span>
                          {badgeCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white text-[9.5px] font-extrabold tabular-nums">
                              {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                          <ChevronRight className="w-3.5 h-3.5 text-[#52525B]/60 shrink-0" />
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Footer: Pengaturan & Keluar */}
            <div className="px-3 py-2.5 border-t border-white/70 bg-white/45 grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleGo('pengaturan')}
                className={`min-h-[38px] px-3 rounded-[10px] border flex items-center justify-center gap-1.5 text-[11.5px] font-bold cursor-pointer transition-colors ${
                  currentView === 'pengaturan'
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418]/25'
                    : 'bg-white/75 text-[#141418] border-[#141418]/12 hover:bg-white'
                }`}
              >
                <Settings className="w-3.5 h-3.5 stroke-[2.1]" />
                <span>Pengaturan</span>
              </button>
              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogout();
                  }}
                  className="min-h-[38px] px-3 rounded-[10px] bg-white/75 hover:bg-[#FFF0EC] border border-[#141418]/12 text-[#B42318] flex items-center justify-center gap-1.5 text-[11.5px] font-bold cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5 stroke-[2.1]" />
                  <span>Keluar</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default MobileMenuSheet;
