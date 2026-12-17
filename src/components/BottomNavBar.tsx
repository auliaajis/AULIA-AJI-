import React from 'react';
import {
  Home,
  Users,
  HeartHandshake,
  Inbox,
  Grid,
  Building2,
  User,
  LogOut,
  UserCheck,
  BookOpen,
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
  studentCount = 0,
  isLoadingStudentCount = false,
  rujukanBaruCount = 0,
  isSuperAdmin = false,
  activeRole,
  onLogout,
}) => {
  if (isSuperAdmin || activeRole === 'super_admin') {
    const superAdminItems = [
      {
        key: 'persetujuan-sekolah',
        label: 'Dashboard Super Admin',
        icon: Building2,
        active: currentView === 'persetujuan-sekolah' || currentView === 'dashboard',
        onClick: () => onNavigate('persetujuan-sekolah'),
      },
      {
        key: 'pengaturan',
        label: 'Profil Saya',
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
        aria-label="Navigasi Super Admin"
        className="fixed bottom-2.5 inset-x-3 z-40 pointer-events-none"
      >
        <div className="max-w-xl mx-auto grid grid-cols-3 items-center h-16 px-2 rounded-[26px] liquid-glass-dock pointer-events-auto">
          {superAdminItems.map((item) => {
            const IconComponent = item.icon;
            const isLogout = item.key === 'logout';
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`flex flex-col items-center justify-center py-1 transition-all cursor-pointer select-none active:scale-95 min-w-0 ${
                  isLogout
                    ? 'text-rose-600 hover:text-rose-700'
                    : item.active
                    ? 'text-[#00685f]'
                    : 'text-[#3d4947] hover:text-[#0b1c30]'
                }`}
              >
                <div
                  className={`px-3 py-1 rounded-2xl transition-all ${
                    item.active
                      ? 'bg-[#00685f]/15 text-[#00685f] border border-[#00685f]/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]'
                      : 'hover:bg-white/40'
                  }`}
                >
                  <IconComponent className={`w-5 h-5 ${item.active ? 'stroke-[2.5]' : ''}`} />
                </div>
                <span
                  className={`text-[10px] sm:text-xs mt-0.5 truncate max-w-full px-1 ${
                    item.active ? 'font-extrabold text-[#00685f]' : 'font-semibold'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  const isNavActive = (key: string) => {
    if (key === 'dashboard') return currentView === 'dashboard';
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
      return currentView === 'absensi';
    }
    if (key === 'rujukan-piket') {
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
      ].includes(currentView);
    }
    if (key === 'jurnal-harian') {
      return ['jurnal-harian', 'jurnal'].includes(currentView);
    }
    if (key === 'data-siswa') {
      return [
        'data-siswa',
        'kelola-guru-piket',
        'guru-piket',
        'profil-siswa',
        'profil',
      ].includes(currentView);
    }
    if (key === 'lainnya') {
      return [
        'lainnya',
        'menu-lainnya',
        'evaluasi-bk',
        'evaluasi-program',
        'evaluasi',
        'peringatan',
        'google-sync',
        'backup-restore',
        'laporan-rekap',
        'laporan',
        'studio-pdf',
        'pdf-maker',
        'pilar-bk',
        'asesmen-bk',
        'asesmen',
        'rpl',
        'prota',
        'apresiasi',
        'catat-apresiasi',
        'si-becik',
        'diagnosa-data',
        'pengaturan',
      ].includes(currentView);
    }
    return false;
  };

  const navItems = [
    {
      key: 'dashboard',
      target: 'dashboard',
      label: 'Beranda',
      icon: Home,
      badge: 0,
      badgeColor: '',
    },
    {
      key: 'layanan',
      target: 'layanan-bk',
      label: 'Layanan BK',
      icon: HeartHandshake,
      badge: 0,
      badgeColor: '',
    },
    {
      key: 'absensi',
      target: 'absensi',
      label: 'Absensi',
      icon: UserCheck,
      badge: 0,
      badgeColor: '',
    },
    {
      key: 'rujukan-piket',
      target: 'rujukan-piket',
      label: 'Kedisiplinan',
      icon: Inbox,
      badge: rujukanBaruCount,
      badgeColor: 'bg-rose-600',
    },
    {
      key: 'jurnal-harian',
      target: 'jurnal-harian',
      label: 'Jurnal',
      icon: BookOpen,
      badge: 0,
      badgeColor: '',
    },
    {
      key: 'data-siswa',
      target: 'data-siswa',
      label: 'Siswa',
      icon: Users,
      badge: studentCount,
      badgeColor: 'bg-[#00685f]',
    },
    {
      key: 'lainnya',
      target: 'lainnya',
      label: 'Lainnya',
      icon: Grid,
      badge: 0,
      badgeColor: '',
    },
  ];

  return (
    <nav
      aria-label="Navigasi Utama BK"
      className="fixed bottom-2.5 inset-x-2 sm:inset-x-4 z-40 pointer-events-none"
    >
      <div className="max-w-4xl mx-auto grid grid-cols-7 items-center h-16 sm:h-[68px] px-0.5 sm:px-2 rounded-[26px] liquid-glass-dock pointer-events-auto">
        {navItems.map((item) => {
          const active = isNavActive(item.key);
          const IconComponent = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.target)}
              className={`flex flex-col items-center justify-center py-1 transition-all cursor-pointer select-none active:scale-95 min-w-0 ${
                active ? 'text-[#00685f]' : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <div
                className={`p-1.5 rounded-2xl transition-all relative ${
                  active
                    ? 'bg-[#00685f]/15 text-[#00685f] border border-[#00685f]/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                    : 'hover:bg-white/45'
                }`}
              >
                <IconComponent className={`w-4.5 h-4.5 sm:w-5 sm:h-5 ${active ? 'stroke-[2.5]' : ''}`} />
                {(item.badge > 0 || (item.key === 'data-siswa' && isLoadingStudentCount && item.badge === 0)) && (
                  <span
                    className={`absolute -top-1 -right-2 px-1 text-[9px] font-black ${item.badgeColor} text-white rounded-full min-w-[16px] h-4 flex items-center justify-center border-2 border-white/90 shadow-2xs tabular-nums`}
                  >
                    {item.key === 'data-siswa' && isLoadingStudentCount && item.badge === 0
                      ? '...'
                      : item.badge > 999
                        ? '999+'
                        : item.badge}
                  </span>
                )}
              </div>
              <span
                className={`text-[9px] sm:text-[11px] mt-0.5 truncate max-w-full px-0.5 ${
                  active ? 'font-extrabold text-[#00685f]' : 'font-semibold'
                }`}
              >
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
