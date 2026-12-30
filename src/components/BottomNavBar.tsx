import React from 'react';
import {
  LayoutGrid,
  HeartHandshake,
  UserCheck,
  User,
  Building2,
  FileText,
  LogOut,
} from 'lucide-react';
import { motion } from 'motion/react';
import { ActiveRoleMode } from '../types';
import { SHAPE_MORPH_SPRING } from '../utils/shapeMorph';

interface BottomNavBarProps {
  currentView: string;
  onNavigate: (view: string) => void;
  studentCount?: number;
  isLoadingStudentCount?: boolean;
  rujukanBaruCount?: number;
  pendingRemindersCount?: number;
  isSuperAdmin?: boolean;
  activeRole?: ActiveRoleMode;
  onLogout?: () => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  currentView,
  onNavigate,
  rujukanBaruCount = 0,
  pendingRemindersCount = 0,
  isSuperAdmin = false,
  activeRole,
  onLogout,
}) => {
  if (isSuperAdmin || activeRole === 'super_admin') {
    const superAdminItems = [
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
        onClick: () => onLogout && onLogout(),
      },
    ];

    return (
      <nav
        data-component="bottom-nav"
        aria-label="Navigasi Super Admin"
        className="neo-bottom-nav bottom-nav-bar md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t-[1.8px] border-[#141418] px-3 py-2"
      >
        <div className="grid grid-cols-3 gap-2 items-center">
          {superAdminItems.map((item) => {
            const IconComponent = item.icon;
            const isLogout = item.key === 'logout';
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`relative min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-[14px] px-2 py-1.5 transition-colors cursor-pointer select-none ${
                  item.active
                    ? 'text-[#141418]'
                    : isLogout
                      ? 'text-[#FF5C35] hover:bg-[#FFF0EC]'
                      : 'text-[#52525B] hover:text-[#141418]'
                }`}
              >
                {item.active && (
                  <motion.span
                    layoutId="bottom-nav-super-morph-pill"
                    transition={SHAPE_MORPH_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[14px] bg-[#FFC224] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418]"
                  />
                )}
                <IconComponent className={`relative z-10 w-5 h-5 ${item.active ? 'stroke-[2.4]' : 'stroke-[2]'}`} />
                <span className="relative z-10 text-[11px] font-bold leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  const isNavActive = (key: string) => {
    if (key === 'dashboard') {
      return [
        'dashboard',
        'data-siswa',
        'profil-siswa',
        'profil',
        'jurnal-harian',
        'jurnal',
        'laporan-rekap',
        'laporan',
        'studio-pdf',
        'pdf-maker',
        'evaluasi-bk',
        'evaluasi-program',
        'evaluasi',
        'rujukan-piket',
        'rujukan',
        'catat',
        'catat-pelanggaran',
        'catat-kasus',
        'arsip-pembinaan',
        'arsip-pelanggaran',
        'arsip-restitusi',
        'pelanggaran',
        'pembinaan-pendisiplinan',
        'pembinaan',
        'pendisiplinan',
        'peringatan',
        'lainnya',
        'menu-lainnya',
      ].includes(currentView);
    }
    if (key === 'layanan') {
      return [
        'layanan-bk',
        'layanan',
        'tambah-layanan',
        'input-konseling',
        'layanan-konseling',
        'konseling',
        'form-layanan',
        'riwayat-layanan',
        'riwayat',
        'riwayat-konseling',
        'home-visit',
        'homevisit',
        'panggilan-ortu',
        'panggilan-orang-tua',
        'panggilan',
        'surat-panggilan',
      ].includes(currentView);
    }
    if (key === 'absensi') {
      return ['absensi'].includes(currentView);
    }
    if (key === 'dokumen-bk') {
      return [
        'dokumen-bk',
        'pusat-berkas',
        'studio-pdf',
        'pdf-maker',
        'studio-pdf-maker',
      ].includes(currentView);
    }
    if (key === 'profil') {
      return [
        'pengaturan',
        'diagnosa-data',
        'kelola-guru-piket',
        'guru-piket',
        'backup-restore',
        'google-sync',
        'asesmen-bk',
        'asesmen',
      ].includes(currentView);
    }
    return false;
  };

  const navItems = [
    {
      key: 'dashboard',
      target: 'dashboard',
      label: 'Beranda',
      icon: LayoutGrid,
      badgeCount: pendingRemindersCount,
      badgeTone: 'bg-[#141418] text-[#FFC224]',
    },
    {
      key: 'layanan',
      target: 'layanan-bk',
      label: 'Layanan',
      icon: HeartHandshake,
      badgeCount: rujukanBaruCount,
      badgeTone: 'bg-[#FF5C35] text-white',
    },
    {
      key: 'absensi',
      target: 'absensi',
      label: 'Absensi',
      icon: UserCheck,
      badgeCount: 0,
      badgeTone: 'bg-[#FF5C35] text-white',
    },
    {
      key: 'dokumen-bk',
      target: 'pusat-berkas',
      label: 'Dokumen BK',
      icon: FileText,
      badgeCount: 0,
      badgeTone: 'bg-[#FF5C35] text-white',
    },
    {
      key: 'profil',
      target: 'pengaturan',
      label: 'Profil',
      icon: User,
      badgeCount: 0,
      badgeTone: 'bg-[#FF5C35] text-white',
    },
  ];

  return (
    <nav
      data-component="bottom-nav"
      aria-label="Navigasi Utama ELING BK"
      className="neo-bottom-nav bottom-nav-bar md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t-[1.8px] border-[#141418] px-2 pt-2 pb-2.5"
    >
      <div className="grid grid-cols-5 gap-1 items-center">
        {navItems.map((item) => {
          const active = isNavActive(item.key);
          const IconComponent = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.target)}
              className={`min-h-[54px] relative flex flex-col items-center justify-center gap-1 rounded-[14px] px-1.5 py-1.5 transition-colors cursor-pointer select-none active:translate-y-[1.5px] ${
                active
                  ? 'text-[#141418]'
                  : 'bg-transparent text-[#52525B] hover:text-[#141418]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="bottom-nav-morph-pill"
                  transition={SHAPE_MORPH_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[14px] bg-[#FFC224] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418]"
                />
              )}
              <div className="relative z-10">
                <IconComponent className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                {item.badgeCount > 0 && (
                  <span
                    aria-label={`${item.badgeCount} perlu perhatian`}
                    className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full ${item.badgeTone} border border-[#141418] font-mono text-[8.5px] font-bold leading-none flex items-center justify-center tabular-nums`}
                  >
                    {item.badgeCount > 99 ? '99+' : item.badgeCount}
                  </span>
                )}
              </div>
              <span className={`relative z-10 text-[11px] leading-none whitespace-nowrap ${active ? 'font-extrabold text-[#141418]' : 'font-semibold'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNavBar;
