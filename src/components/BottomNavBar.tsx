import React from 'react';
import {
  LayoutGrid,
  Calendar,
  Bell,
  User,
  Building2,
  LogOut,
} from 'lucide-react';
import { ActiveRoleMode } from '../types';

interface BottomNavBarProps {
  currentView: string;
  onNavigate: (view: string) => void;
  studentCount?: number;
  isLoadingStudentCount?: boolean;
  rujukanBaruCount?: number;
  isSuperAdmin?: boolean;
  activeRole?: ActiveRoleMode;
  onLogout?: () => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  currentView,
  onNavigate,
  rujukanBaruCount = 0,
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
        className="neo-bottom-nav bottom-nav-bar fixed bottom-0 left-0 right-0 z-40 bg-white border-t-[1.8px] border-[#141418] px-3 py-2"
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
                className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-[14px] px-2 py-1.5 transition-all cursor-pointer select-none ${
                  item.active
                    ? 'bg-[#FFC224] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418]'
                    : isLogout
                      ? 'text-[#FF5C35] border-[1.8px] border-transparent hover:bg-[#FFF0EC]'
                      : 'text-[#52525B] border-[1.8px] border-transparent hover:text-[#141418]'
                }`}
              >
                <IconComponent className={`w-5 h-5 ${item.active ? 'stroke-[2.4]' : 'stroke-[2]'}`} />
                <span className="text-[11px] font-bold leading-none">{item.label}</span>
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
        'absensi',
        'jurnal-harian',
        'jurnal',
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
        'laporan-rekap',
        'laporan',
        'studio-pdf',
        'pdf-maker',
        'lainnya',
        'menu-lainnya',
      ].includes(currentView);
    }
    if (key === 'jadwal') {
      return ['jadwal', 'jadwal-mengajar'].includes(currentView);
    }
    if (key === 'aktivitas') {
      return [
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
        'home-visit',
        'homevisit',
        'panggilan-ortu',
        'panggilan-orang-tua',
        'panggilan',
        'surat-panggilan',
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
        'evaluasi-bk',
        'evaluasi-program',
        'evaluasi',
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
      hasDot: false,
    },
    {
      key: 'jadwal',
      target: 'jadwal',
      label: 'Jadwal',
      icon: Calendar,
      hasDot: false,
    },
    {
      key: 'aktivitas',
      target: 'rujukan-piket',
      label: 'Aktivitas',
      icon: Bell,
      hasDot: rujukanBaruCount > 0,
    },
    {
      key: 'profil',
      target: 'pengaturan',
      label: 'Profil',
      icon: User,
      hasDot: false,
    },
  ];

  return (
    <nav
      data-component="bottom-nav"
      aria-label="Navigasi Utama SIMAGU"
      className="neo-bottom-nav bottom-nav-bar fixed bottom-0 left-0 right-0 z-40 bg-white border-t-[1.8px] border-[#141418] px-3 pt-2 pb-2.5"
    >
      <div className="grid grid-cols-4 gap-1.5 items-center">
        {navItems.map((item) => {
          const active = isNavActive(item.key);
          const IconComponent = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.target)}
              className={`min-h-[54px] relative flex flex-col items-center justify-center gap-1 rounded-[14px] px-1.5 py-1.5 transition-all cursor-pointer select-none active:translate-y-[2px] active:shadow-none ${
                active
                  ? 'bg-[#FFC224] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418]'
                  : 'bg-transparent text-[#52525B] border-[1.8px] border-transparent hover:text-[#141418]'
              }`}
            >
              <div className="relative">
                <IconComponent className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                {item.hasDot && (
                  <span
                    aria-label={`${rujukanBaruCount} aktivitas baru`}
                    className="absolute -top-0.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-[#FF5C35] border-[1.5px] border-white"
                  />
                )}
              </div>
              <span className={`text-[11px] leading-none whitespace-nowrap ${active ? 'font-extrabold text-[#141418]' : 'font-semibold'}`}>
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
