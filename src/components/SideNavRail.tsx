import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus,
  Pin,
  PinOff,
  Settings,
  LogOut,
  Repeat,
} from 'lucide-react';
import { ActiveRoleMode, Counselor } from '../types';
import { getSchoolConfig, getActiveSchoolId } from '../utils/schoolConfig';
import { isSuperAdmin } from '../utils/superAdminConfig';
import {
  NAV_GROUPS,
  SUPER_ADMIN_NAV_GROUPS,
  isNavItemActive,
} from '../utils/navigationConfig';
import elingLogoMark from '../assets/images/eling_bk_mark.png';

interface SideNavRailProps {
  currentView: string;
  onNavigate: (view: string) => void;
  activeCounselor: Counselor;
  activeRole?: ActiveRoleMode;
  rujukanBaruCount?: number;
  pendingRemindersCount?: number;
  isSuperAdminView?: boolean;
  isPinned: boolean;
  onTogglePin: () => void;
  onOpenQuickInput: (anchor: 'sidebar') => void;
  onSwitchActiveRole?: (role: ActiveRoleMode) => void;
  onLogout?: () => void;
}

const ROLE_OPTIONS: { id: ActiveRoleMode; label: string }[] = [
  { id: 'guru_bk', label: 'Guru' },
  { id: 'admin_sekolah', label: 'Admin' },
  { id: 'super_admin', label: 'Super' },
];

export default function SideNavRail({
  currentView,
  onNavigate,
  activeCounselor,
  activeRole,
  rujukanBaruCount = 0,
  pendingRemindersCount = 0,
  isSuperAdminView = false,
  isPinned,
  onTogglePin,
  onOpenQuickInput,
  onSwitchActiveRole,
  onLogout,
}: SideNavRailProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [isTapExpanded, setIsTapExpanded] = useState(false);
  const [showRoleMenu, setShowRoleMenu] = useState(false);
  const asideRef = useRef<HTMLElement>(null);

  const isExpanded = isPinned || isHovered || isTapExpanded;

  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin
    ? activeRole || 'guru_bk'
    : 'guru_bk';
  const showSuperAdminNav = isSuperAdminView || effectiveActiveRole === 'super_admin';
  const schoolCfg = getSchoolConfig(activeCounselor?.schoolId || getActiveSchoolId());

  const navGroups = showSuperAdminNav ? SUPER_ADMIN_NAV_GROUPS : NAV_GROUPS;

  const avatarInitials = (activeCounselor?.name || 'BK')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();

  useEffect(() => {
    if (!isTapExpanded && !showRoleMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (asideRef.current && !asideRef.current.contains(e.target as Node)) {
        setIsTapExpanded(false);
        setShowRoleMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isTapExpanded, showRoleMenu]);

  useEffect(() => {
    if (!isExpanded && showRoleMenu) {
      setShowRoleMenu(false);
    }
  }, [isExpanded, showRoleMenu]);

  const handlePanelClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, select')) return;
    if (!isPinned) {
      setIsTapExpanded((prev) => !prev);
    }
  };

  return (
    <aside
      ref={asideRef}
      data-component="side-nav"
      aria-label="Navigasi Utama ELING BK"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        setShowRoleMenu(false);
      }}
      onClick={handlePanelClick}
      className={`glass-sidebar hidden md:flex fixed top-3 left-3 bottom-3 z-50 flex-col rounded-[22px] text-[#141418] transition-[width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] select-none overflow-hidden ${
        isExpanded ? 'w-[232px]' : 'w-[64px]'
      }`}
    >
      {/* Top: Logo ELING BK + Tombol Semat (Pin) */}
      <div className="px-2.5 pt-3 pb-2 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onNavigate(showSuperAdminNav ? 'persetujuan-sekolah' : 'dashboard')}
          title="ELING BK - Beranda"
          className="flex items-center gap-2 min-w-0 cursor-pointer"
        >
          <span className="w-[38px] h-[38px] rounded-[12px] bg-[#FAF9F5] border border-[#141418]/10 flex items-center justify-center shrink-0 overflow-hidden p-1 ml-[2px]">
            <img
              src={elingLogoMark}
              alt="Logo ELING BK"
              className="w-full h-full object-contain"
            />
          </span>
          <span
            className={`min-w-0 overflow-hidden transition-all duration-200 ${
              isExpanded ? 'opacity-100 w-auto' : 'opacity-0 w-0 pointer-events-none'
            }`}
          >
            <span
              className="block text-[16px] font-extrabold tracking-[-0.03em] text-[#141418] leading-none whitespace-nowrap"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              ELING BK<span className="text-[#FF5C35]">.</span>
            </span>
            <span className="block text-[9.5px] font-semibold text-[#52525B] mt-0.5 whitespace-nowrap">
              Bimbingan Konseling
            </span>
          </span>
        </button>

        {isExpanded && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin();
              if (isPinned) setIsTapExpanded(false);
            }}
            aria-label={isPinned ? 'Lepas sematan sidebar' : 'Sematkan sidebar agar tetap lebar'}
            title={isPinned ? 'Lepas sematan' : 'Sematkan sidebar'}
            className={`w-7 h-7 rounded-[9px] border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              isPinned
                ? 'bg-[#FFC224] text-[#141418] border-[#141418]/25'
                : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/10 hover:text-[#141418]'
            }`}
          >
            {isPinned ? <Pin className="w-3.5 h-3.5 stroke-[2.2]" /> : <PinOff className="w-3.5 h-3.5 stroke-[2]" />}
          </motion.button>
        )}
      </div>

      {/* Tombol Plus (+) Input Cepat */}
      {!showSuperAdminNav && (
        <div className="px-2.5 pb-2 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={() => onOpenQuickInput('sidebar')}
            title="Input Baru"
            aria-label="Buka menu input baru"
            className={`w-full h-[38px] rounded-[12px] bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 shadow-[0_2px_8px_rgba(255,194,36,0.28)] flex items-center cursor-pointer transition-colors overflow-hidden ${
              isExpanded ? 'px-3 justify-start gap-2' : 'justify-center'
            }`}
          >
            <Plus className="w-4 h-4 stroke-[2.6] shrink-0" />
            {isExpanded && (
              <span className="text-[12px] font-extrabold whitespace-nowrap">
                Input Baru
              </span>
            )}
          </motion.button>
        </div>
      )}

      {/* Navigation Groups */}
      <nav className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-2.5 py-1 space-y-2.5 custom-scrollbar">
        {navGroups.map((group, groupIdx) => (
          <div key={group.id} className="space-y-0.5">
            {isExpanded ? (
              <p className="px-2 pt-1 pb-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.09em] text-[#52525B] whitespace-nowrap">
                {group.label}
              </p>
            ) : (
              groupIdx > 0 && (
                <div className="my-1.5 mx-auto w-6 border-t border-[#141418]/10" aria-hidden="true" />
              )
            )}

            {group.items.map((item) => {
              const IconComp = item.icon;
              const active = isNavItemActive(item, currentView);
              const badgeCount =
                item.badgeSource === 'rujukan'
                  ? rujukanBaruCount
                  : item.badgeSource === 'pending'
                    ? pendingRemindersCount
                    : 0;

              return (
                <motion.button
                  key={item.key}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onNavigate(item.key)}
                  title={!isExpanded ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`relative w-full h-[38px] rounded-[11px] flex items-center cursor-pointer transition-colors ${
                    isExpanded ? 'px-2 gap-2.5 justify-start' : 'justify-center'
                  } ${
                    active
                      ? 'text-[#141418]'
                      : 'text-[#141418] hover:bg-white/65'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="side-nav-mustard-bubble"
                      transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                      className="absolute inset-0 rounded-[11px] bg-[#FFC224] border border-[#141418]/15 shadow-[0_2px_8px_rgba(255,194,36,0.3)]"
                    />
                  )}

                  <span className="relative z-10 flex items-center justify-center shrink-0">
                    <span
                      className={`w-[26px] h-[26px] rounded-[8px] flex items-center justify-center border border-[#141418]/15 ${
                        active ? 'bg-white/75 text-[#141418]' : item.iconBoxClass
                      }`}
                    >
                      <IconComp className="w-[14px] h-[14px] stroke-[2.3]" />
                    </span>
                    {!isExpanded && badgeCount > 0 && (
                      <span
                        className={`absolute -top-1.5 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full text-[8.5px] font-extrabold flex items-center justify-center leading-none tabular-nums shadow-xs ${
                          item.badgeSource === 'rujukan'
                            ? 'bg-[#FF5C35] text-white'
                            : 'bg-[#141418] text-white'
                        }`}
                      >
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </span>

                  {isExpanded && (
                    <span className="relative z-10 flex-1 text-left text-[12px] font-bold whitespace-nowrap overflow-hidden">
                      {item.label}
                    </span>
                  )}

                  {isExpanded && badgeCount > 0 && (
                    <span
                      className={`relative z-10 px-1.5 py-0.5 min-w-[18px] rounded-full text-[9px] font-extrabold text-center leading-none tabular-nums shrink-0 ${
                        item.badgeSource === 'rujukan'
                          ? 'bg-[#FF5C35] text-white'
                          : 'bg-[#141418] text-white'
                      }`}
                    >
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Profile Section */}
      <div className="px-2.5 pt-2 pb-2.5 border-t border-white/70 bg-white/40 shrink-0 space-y-1.5">
        <div
          className={`flex items-center gap-2 min-w-0 ${
            isExpanded ? 'px-0.5' : 'justify-center'
          }`}
        >
          {activeCounselor?.avatar &&
          /^(https?:|data:image\/|\/)/i.test(activeCounselor.avatar) ? (
            <img
              src={activeCounselor.avatar}
              alt={activeCounselor.name || 'Guru BK'}
              title={!isExpanded ? activeCounselor.name : undefined}
              className="w-8 h-8 rounded-[10px] object-cover border border-[#141418]/15 shrink-0"
            />
          ) : (
            <span
              title={!isExpanded ? activeCounselor?.name : undefined}
              className="w-8 h-8 rounded-[10px] bg-[#FFC224] text-[#141418] border border-[#141418]/15 text-[11px] font-extrabold flex items-center justify-center shrink-0"
            >
              {avatarInitials || 'BK'}
            </span>
          )}

          {isExpanded && (
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-extrabold text-[#141418] leading-tight truncate">
                {activeCounselor?.name || 'Guru BK'}
              </p>
              <p className="text-[10px] font-medium text-[#52525B] leading-tight truncate mt-0.5">
                {schoolCfg.schoolName || 'Sekolah'}
              </p>
            </div>
          )}
        </div>

        {/* Role Switcher (khusus Super Admin, tampil saat melebar) */}
        <AnimatePresence>
          {isExpanded && isUserSuperAdmin && onSwitchActiveRole && showRoleMenu && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.15 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                {ROLE_OPTIONS.map((r) => {
                  const selected = effectiveActiveRole === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        onSwitchActiveRole(r.id);
                        setShowRoleMenu(false);
                      }}
                      className={`py-1 rounded-[8px] text-[10px] font-bold border cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#FFC224] text-[#141418] border-[#141418]/25'
                          : 'bg-white text-[#52525B] border-[#141418]/12 hover:text-[#141418]'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Action row: Ganti Peran, Pengaturan, Keluar */}
        <div
          className={`flex items-center gap-1 ${
            isExpanded ? 'flex-row' : 'flex-col'
          }`}
        >
          {isExpanded && isUserSuperAdmin && onSwitchActiveRole && (
            <button
              type="button"
              onClick={() => setShowRoleMenu((v) => !v)}
              title="Ganti peran akun"
              className={`h-8 flex-1 px-2 rounded-[9px] border flex items-center justify-center gap-1 text-[10.5px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                showRoleMenu
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418]/25'
                  : 'bg-white text-[#141418] border-[#141418]/12 hover:bg-[#ECEAE2]/60'
              }`}
            >
              <Repeat className="w-3 h-3 shrink-0" />
              <span>Peran</span>
            </button>
          )}

          {!showSuperAdminNav && (
            <button
              type="button"
              onClick={() => onNavigate('pengaturan')}
              title="Pengaturan"
              aria-label="Pengaturan"
              className={`h-8 rounded-[9px] border flex items-center justify-center cursor-pointer transition-colors ${
                isExpanded ? 'w-8 shrink-0' : 'w-9'
              } ${
                currentView === 'pengaturan'
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418]/25'
                  : 'bg-white text-[#52525B] border-[#141418]/12 hover:text-[#141418]'
              }`}
            >
              <Settings className="w-3.5 h-3.5 stroke-[2.1]" />
            </button>
          )}

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Keluar"
              aria-label="Keluar"
              className={`h-8 rounded-[9px] bg-white hover:bg-[#FFF0EC] border border-[#141418]/12 text-[#B42318] flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                isExpanded ? 'px-2 shrink-0' : 'w-9'
              }`}
            >
              <LogOut className="w-3.5 h-3.5 stroke-[2.1] shrink-0" />
              {isExpanded && !isUserSuperAdmin && (
                <span className="text-[10.5px] font-bold whitespace-nowrap">Keluar</span>
              )}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
