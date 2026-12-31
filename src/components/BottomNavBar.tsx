import React from 'react';
import { motion } from 'motion/react';
import {
  Home,
  Users,
  Plus,
  HeartHandshake,
  Menu,
  Building2,
  User,
  LogOut,
} from 'lucide-react';
import { ActiveRoleMode } from '../types';
import {
  isBottomCapsuleTabActive,
  isMobileMenuActive,
} from '../utils/navigationConfig';

interface BottomNavBarProps {
  currentView: string;
  onNavigate: (view: string) => void;
  studentCount?: number;
  isLoadingStudentCount?: boolean;
  rujukanBaruCount?: number;
  pendingRemindersCount?: number;
  isSuperAdmin?: boolean;
  activeRole?: ActiveRoleMode;
  isMenuOpen?: boolean;
  onToggleMenu: () => void;
  onOpenQuickInput: (anchor: 'mobile') => void;
  onLogout?: () => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  currentView,
  onNavigate,
  rujukanBaruCount = 0,
  pendingRemindersCount = 0,
  isSuperAdmin = false,
  activeRole,
  isMenuOpen = false,
  onToggleMenu,
  onOpenQuickInput,
  onLogout,
}) => {
  if (isSuperAdmin || activeRole === 'super_admin') {
    const superItems = [
      {
        key: 'persetujuan-sekolah',
        label: 'Sekolah',
        icon: Building2,
        active: currentView === 'persetujuan-sekolah' || currentView === 'dashboard',
        onClick: () => onNavigate('persetujuan-sekolah'),
      },
      {
        key: 'pengaturan',
        label: 'Profil',
        icon: User,
        active: currentView === 'pengaturan',
        onClick: () => onNavigate('pengaturan'),
      },
      {
        key: 'logout',
        label: 'Keluar',
        icon: LogOut,
        active: false,
        onClick: () => onLogout?.(),
      },
    ];

    return (
      <nav
        data-component="bottom-nav"
        aria-label="Navigasi Super Admin"
        className="neo-bottom-nav bottom-nav-bar md:hidden fixed left-3 right-3 bottom-[max(10px,env(safe-area-inset-bottom))] z-40 pointer-events-none"
      >
        <div className="pointer-events-auto glass-capsule mx-auto max-w-[380px] h-[54px] rounded-full px-2 flex items-center justify-around">
          {superItems.map((item) => {
            const IconComp = item.icon;
            return (
              <motion.button
                key={item.key}
                type="button"
                whileTap={{ scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                onClick={item.onClick}
                className="relative flex flex-col items-center justify-center w-[78px] h-full cursor-pointer select-none"
              >
                {item.active ? (
                  <motion.div
                    layoutId="mobile-capsule-mustard-bubble"
                    transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                    className="-translate-y-1 flex flex-col items-center justify-center px-3 py-1 rounded-[16px] bg-[#FFC224] text-[#141418] border border-[#141418]/15 shadow-[0_3px_10px_rgba(255,194,36,0.38)]"
                  >
                    <IconComp className="w-[17px] h-[17px] stroke-[2.3]" />
                    <span className="mt-0.5 text-[9px] font-extrabold leading-none whitespace-nowrap">
                      {item.label}
                    </span>
                  </motion.div>
                ) : (
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center ${
                      item.key === 'logout' ? 'text-[#B42318]' : 'text-[#27272A]'
                    }`}
                  >
                    <IconComp className="w-[18px] h-[18px] stroke-[2]" />
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>
      </nav>
    );
  }

  const berandaActive = !isMenuOpen && isBottomCapsuleTabActive('dashboard', currentView);
  const siswaActive = !isMenuOpen && isBottomCapsuleTabActive('data-siswa', currentView);
  const layananActive = !isMenuOpen && isBottomCapsuleTabActive('layanan-bk', currentView);
  const menuActive = isMenuOpen || isMobileMenuActive(currentView);

  const items: Array<{
    key: 'dashboard' | 'data-siswa' | 'plus' | 'layanan-bk' | 'menu';
    label: string;
    icon: typeof Home;
    active: boolean;
    badge?: number;
    badgeTone?: 'coral' | 'dark';
    onClick: () => void;
  }> = [
    {
      key: 'dashboard',
      label: 'Beranda',
      icon: Home,
      active: berandaActive,
      badge: pendingRemindersCount,
      badgeTone: 'dark',
      onClick: () => onNavigate('dashboard'),
    },
    {
      key: 'data-siswa',
      label: 'Siswa',
      icon: Users,
      active: siswaActive,
      onClick: () => onNavigate('data-siswa'),
    },
    {
      key: 'plus',
      label: 'Tambah',
      icon: Plus,
      active: false,
      onClick: () => onOpenQuickInput('mobile'),
    },
    {
      key: 'layanan-bk',
      label: 'Data Layanan',
      icon: HeartHandshake,
      active: layananActive,
      onClick: () => onNavigate('layanan-bk'),
    },
    {
      key: 'menu',
      label: 'Menu',
      icon: Menu,
      active: menuActive,
      badge: rujukanBaruCount,
      badgeTone: 'coral',
      onClick: onToggleMenu,
    },
  ];

  return (
    <nav
      data-component="bottom-nav"
      aria-label="Navigasi Utama HP"
      className="neo-bottom-nav bottom-nav-bar md:hidden fixed left-3 right-3 bottom-[max(10px,env(safe-area-inset-bottom))] z-40 pointer-events-none"
    >
      <div className="pointer-events-auto glass-capsule mx-auto max-w-[400px] h-[54px] rounded-full px-1.5 grid grid-cols-5 items-center overflow-visible">
        {items.map((item) => {
          const IconComp = item.icon;

          if (item.key === 'plus') {
            return (
              <div key={item.key} className="flex items-center justify-center">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 560, damping: 22 }}
                  onClick={item.onClick}
                  aria-label="Input baru"
                  title="Input baru"
                  className="-translate-y-1 w-[42px] h-[42px] rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/18 ring-[3px] ring-white/80 shadow-[0_4px_14px_rgba(20,20,24,0.16)] flex items-center justify-center cursor-pointer select-none"
                >
                  <Plus className="w-5 h-5 stroke-[2.6]" />
                </motion.button>
              </div>
            );
          }

          return (
            <motion.button
              key={item.key}
              type="button"
              whileTap={{ scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 520, damping: 24 }}
              onClick={item.onClick}
              aria-label={item.label}
              aria-current={item.active ? 'page' : undefined}
              className="relative flex flex-col items-center justify-center h-full cursor-pointer select-none"
            >
              {item.active ? (
                <motion.div
                  layoutId="mobile-capsule-mustard-bubble"
                  transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                  className="-translate-y-1 flex flex-col items-center justify-center min-w-[50px] px-2 py-1 rounded-[16px] bg-[#FFC224] text-[#141418] border border-[#141418]/15 shadow-[0_3px_10px_rgba(255,194,36,0.38)]"
                >
                  <span className="relative">
                    <IconComp className="w-[17px] h-[17px] stroke-[2.3]" />
                    {item.badge && item.badge > 0 ? (
                      <span
                        className={`absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full text-[8.5px] font-extrabold flex items-center justify-center leading-none tabular-nums ${
                          item.badgeTone === 'coral'
                            ? 'bg-[#FF5C35] text-white'
                            : 'bg-[#141418] text-white'
                        }`}
                      >
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 text-[8.5px] font-extrabold leading-none whitespace-nowrap">
                    {item.label === 'Data Layanan' ? 'Layanan' : item.label}
                  </span>
                </motion.div>
              ) : (
                <span className="relative w-9 h-9 rounded-full text-[#27272A] hover:text-[#141418] flex items-center justify-center transition-colors">
                  <IconComp className="w-[18px] h-[18px] stroke-[2]" />
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`absolute top-1 right-0.5 min-w-[14px] h-[14px] px-1 rounded-full text-[8.5px] font-extrabold flex items-center justify-center leading-none tabular-nums ${
                        item.badgeTone === 'coral'
                          ? 'bg-[#FF5C35] text-white'
                          : 'bg-[#141418] text-white'
                      }`}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </span>
              )}
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNavBar;
