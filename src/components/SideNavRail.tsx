import React from 'react';
import {
  LayoutGrid,
  UserCheck,
  BookOpen,
  HeartHandshake,
  FileText,
  User,
  Building2,
  LogOut,
} from 'lucide-react';
import { motion } from 'motion/react';
import { ActiveRoleMode, Counselor } from '../types';
import { SHAPE_MORPH_SPRING } from '../utils/shapeMorph';
import { isAdministrator } from '../utils/accessControl';
import { isSuperAdmin } from '../utils/superAdminConfig';
import { getSchoolConfig, getActiveSchoolId } from '../utils/schoolConfig';
import elingLogoMark from '../assets/images/eling_bk_mark.png';

interface SideNavRailProps {
  currentView: string;
  onNavigate: (view: string) => void;
  activeCounselor: Counselor;
  activeRole?: ActiveRoleMode;
  rujukanBaruCount?: number;
  isSuperAdminView?: boolean;
  onLogout?: () => void;
}

export default function SideNavRail({
  currentView,
  onNavigate,
  activeCounselor,
  activeRole,
  rujukanBaruCount = 0,
  isSuperAdminView = false,
  onLogout,
}: SideNavRailProps) {
  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin
    ? activeRole || 'guru_bk'
    : 'guru_bk';
  const showSuperAdminNav = isSuperAdminView || effectiveActiveRole === 'super_admin';
  const isAdmin = !showSuperAdminNav && (
    isUserSuperAdmin
      ? effectiveActiveRole === 'admin_sekolah'
      : isAdministrator(activeCounselor, effectiveActiveRole)
  );
  const schoolCfg = getSchoolConfig(activeCounselor?.schoolId || getActiveSchoolId());

  const roleBadgeLabel = showSuperAdminNav
    ? 'SUPER ADMIN'
    : isAdmin
      ? 'ADMIN SEKOLAH'
      : 'GURU BK';

  const roleBadgeClass = showSuperAdminNav
    ? 'bg-[#FF3B9A] text-white'
    : isAdmin
      ? 'bg-[#141418] text-white'
      : 'bg-[#2D6BFF] text-white';

  const isNavActive = (key: string) => {
    if (showSuperAdminNav) {
      if (key === 'persetujuan-sekolah') {
        return currentView === 'persetujuan-sekolah' || currentView === 'dashboard';
      }
      if (key === 'profil') {
        return currentView === 'pengaturan';
      }
      return false;
    }

    if (key === 'dashboard') {
      return [
        'dashboard',
        'data-siswa',
        'profil-siswa',
        'profil',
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
        'apresiasi',
        'catat-apresiasi',
        'lainnya',
        'menu-lainnya',
      ].includes(currentView);
    }
    if (key === 'absensi') {
      return ['absensi'].includes(currentView);
    }
    if (key === 'jurnal') {
      return ['jurnal-harian', 'jurnal'].includes(currentView);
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
    if (key === 'pusat-berkas') {
      return [
        'dokumen-bk',
        'pusat-berkas',
        'studio-pdf',
        'pdf-maker',
        'studio-pdf-maker',
        'laporan-rekap',
        'laporan',
        'evaluasi-bk',
        'evaluasi-program',
        'evaluasi',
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

  const navItems = showSuperAdminNav
    ? [
        {
          key: 'persetujuan-sekolah',
          target: 'persetujuan-sekolah',
          label: 'Sekolah',
          icon: Building2,
          hasDot: false,
        },
        {
          key: 'profil',
          target: 'pengaturan',
          label: 'Profil',
          icon: User,
          hasDot: false,
        },
      ]
    : [
        {
          key: 'dashboard',
          target: 'dashboard',
          label: 'Beranda',
          icon: LayoutGrid,
          hasDot: false,
        },
        {
          key: 'absensi',
          target: 'absensi',
          label: 'Absensi',
          icon: UserCheck,
          hasDot: false,
        },
        {
          key: 'jurnal',
          target: 'jurnal-harian',
          label: 'Jurnal',
          icon: BookOpen,
          hasDot: false,
        },
        {
          key: 'layanan',
          target: 'layanan-bk',
          label: 'Layanan',
          icon: HeartHandshake,
          hasDot: rujukanBaruCount > 0,
        },
        {
          key: 'pusat-berkas',
          target: 'pusat-berkas',
          label: 'Dokumen BK',
          icon: FileText,
          hasDot: false,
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
    <aside
      data-component="side-nav"
      aria-label="Navigasi Utama ELING BK"
      className="hidden md:flex fixed inset-y-0 left-0 z-40 w-[72px] lg:w-[236px] flex-col justify-between bg-white border-r-[1.8px] border-[#141418] select-none transition-[width] duration-200 ease-out"
    >
      {/* Top: Brand Mark */}
      <div className="flex flex-col min-h-0 flex-1">
        <button
          type="button"
          onClick={() => onNavigate(showSuperAdminNav ? 'persetujuan-sekolah' : 'dashboard')}
          title="ELING BK"
          aria-label="ELING BK - Beranda"
          className="px-3 lg:px-4 h-[64px] border-b-[1.8px] border-[#141418]/12 flex items-center justify-center lg:justify-start gap-2.5 cursor-pointer shrink-0 hover:bg-[#FAF9F5] transition-colors"
        >
          <span className="w-9 h-9 rounded-[10px] bg-white border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center p-0.5 shrink-0">
            <img
              src={elingLogoMark}
              alt="Logo ELING BK"
              className="w-full h-full object-contain"
            />
          </span>
          <div className="hidden lg:flex flex-col items-start min-w-0">
            <span
              className="text-[18px] font-extrabold text-[#141418] tracking-[-0.04em] leading-none whitespace-nowrap"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              ELING BK<span className="text-[#FF5C35]">.</span>
            </span>
            <span
              className={`mt-1 px-1.5 py-0.5 rounded-[5px] border border-[#141418] font-mono text-[8.5px] font-bold uppercase tracking-wider leading-none ${roleBadgeClass}`}
            >
              {roleBadgeLabel}
            </span>
          </div>
        </button>

        {/* School summary (laptop only) */}
        <div className="hidden lg:block px-4 py-2.5 border-b border-[#141418]/10 bg-[#FAF9F5]/70">
          <p className="text-[11px] font-extrabold text-[#141418] truncate leading-tight">
            {schoolCfg.schoolName || 'SMP N 2 Susukan'}
          </p>
          {schoolCfg.npsn && (
            <p className="font-mono text-[9.5px] font-bold text-[#52525B] truncate mt-0.5">
              NPSN {schoolCfg.npsn}
            </p>
          )}
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 overflow-y-auto custom-scrollbar px-2 lg:px-3 py-3 space-y-1.5">
          {navItems.map((item) => {
            const active = isNavActive(item.key);
            const IconComponent = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.target)}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full min-h-[46px] flex items-center justify-center lg:justify-start gap-3 px-2 lg:px-3 rounded-[12px] transition-colors cursor-pointer active:translate-y-[1.5px] ${
                  active
                    ? 'text-[#141418] font-extrabold'
                    : 'bg-transparent text-[#52525B] hover:bg-[#FAF9F5] hover:text-[#141418] font-bold'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="side-nav-morph-pill"
                    transition={SHAPE_MORPH_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[12px] bg-[#FFC224] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418]"
                  />
                )}
                <span className="relative z-10 shrink-0">
                  <IconComponent className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[2]'}`} />
                  {item.hasDot && (
                    <span
                      aria-label={`${rujukanBaruCount} rujukan baru`}
                      className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-[#FF5C35] border-[1.5px] border-white"
                    />
                  )}
                </span>
                <span className="relative z-10 hidden lg:inline text-[13px] leading-none truncate">
                  {item.label}
                </span>
                {item.hasDot && rujukanBaruCount > 0 && (
                  <span className="relative z-10 hidden lg:inline-flex ml-auto px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white border border-[#141418] font-mono text-[9.5px] font-bold leading-none tabular-nums">
                    {rujukanBaruCount > 99 ? '99+' : rujukanBaruCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Logout */}
      {onLogout && (
        <div className="p-2 lg:p-3 border-t-[1.8px] border-[#141418]/12 shrink-0">
          <button
            type="button"
            onClick={onLogout}
            title="Keluar"
            aria-label="Keluar"
            className="w-full min-h-[44px] flex items-center justify-center lg:justify-start gap-2.5 px-2 lg:px-3 rounded-[12px] bg-[#FFF0EC] hover:bg-[#FFE0D7] text-[#B42318] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12.5px] font-extrabold cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-colors"
          >
            <LogOut className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
            <span className="hidden lg:inline truncate">Keluar</span>
          </button>
        </div>
      )}
    </aside>
  );
}
