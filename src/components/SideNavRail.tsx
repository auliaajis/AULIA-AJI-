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
  PanelLeftClose,
  PanelLeftOpen,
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
  pendingRemindersCount?: number;
  isSuperAdminView?: boolean;
  onLogout?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export default function SideNavRail({
  currentView,
  onNavigate,
  activeCounselor,
  activeRole,
  rujukanBaruCount = 0,
  pendingRemindersCount = 0,
  isSuperAdminView = false,
  onLogout,
  collapsed = false,
  onToggleCollapse,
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
      ]
    : [
        {
          key: 'dashboard',
          target: 'dashboard',
          label: 'Beranda',
          icon: LayoutGrid,
          badgeCount: pendingRemindersCount,
          badgeTone: 'bg-[#141418] text-[#FFC224]',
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
          key: 'jurnal',
          target: 'jurnal-harian',
          label: 'Jurnal',
          icon: BookOpen,
          badgeCount: 0,
          badgeTone: 'bg-[#FF5C35] text-white',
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
          key: 'pusat-berkas',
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
    <aside
      data-component="side-nav"
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label="Navigasi Utama ELING BK"
      className={`hidden md:flex fixed inset-y-0 left-0 z-40 w-[88px] ${
        collapsed ? 'lg:w-[88px]' : 'lg:w-[244px]'
      } flex-col justify-between bg-white border-r-[1.8px] border-[#141418] select-none transition-[width] duration-200 ease-out`}
    >
      {/* Top: Brand Mark */}
      <div className="flex flex-col min-h-0 flex-1">
        <button
          type="button"
          onClick={() => onNavigate(showSuperAdminNav ? 'persetujuan-sekolah' : 'dashboard')}
          title="ELING BK"
          aria-label="ELING BK - Beranda"
          className={`px-2 ${
            collapsed ? 'lg:px-2 lg:justify-center' : 'lg:px-4 lg:justify-start'
          } h-[64px] border-b-[1.8px] border-[#141418]/12 flex items-center justify-center gap-2.5 cursor-pointer shrink-0 hover:bg-[#FAF9F5] transition-colors`}
        >
          <span className="w-9 h-9 rounded-[10px] bg-white border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center p-0.5 shrink-0">
            <img
              src={elingLogoMark}
              alt="Logo ELING BK"
              className="w-full h-full object-contain"
            />
          </span>
          {!collapsed && (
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
          )}
        </button>

        {/* School summary (laptop expanded only) */}
        {!collapsed && (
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
        )}

        {/* Navigation Items */}
        <nav
          className={`flex-1 overflow-y-auto custom-scrollbar px-1.5 ${
            collapsed ? 'lg:px-1.5' : 'lg:px-3'
          } py-3 space-y-1.5`}
        >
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
                className={`relative w-full min-h-[54px] ${
                  collapsed
                    ? 'lg:min-h-[54px] lg:flex-col lg:justify-center lg:gap-1 lg:px-1.5 lg:py-2'
                    : 'lg:min-h-[46px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0'
                } flex flex-col items-center justify-center gap-1 px-1.5 py-2 rounded-[12px] transition-colors cursor-pointer active:translate-y-[1.5px] ${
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
                  {item.badgeCount > 0 && (
                    <span
                      aria-label={`${item.badgeCount} perlu perhatian`}
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full ${item.badgeTone} border border-[#141418] font-mono text-[8.5px] font-bold leading-none flex items-center justify-center tabular-nums ${
                        collapsed ? '' : 'lg:hidden'
                      }`}
                    >
                      {item.badgeCount > 99 ? '99+' : item.badgeCount}
                    </span>
                  )}
                </span>
                <span
                  className={`relative z-10 text-[10px] leading-[1.15] text-center max-w-full ${
                    collapsed
                      ? 'line-clamp-2'
                      : 'line-clamp-2 lg:line-clamp-none lg:text-[13px] lg:leading-none lg:text-left lg:truncate'
                  }`}
                >
                  {item.label}
                </span>
                {item.badgeCount > 0 && !collapsed && (
                  <span
                    className={`relative z-10 hidden lg:inline-flex ml-auto px-1.5 py-0.5 rounded-full ${item.badgeTone} border border-[#141418] font-mono text-[9.5px] font-bold leading-none tabular-nums`}
                  >
                    {item.badgeCount > 99 ? '99+' : item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Collapse toggle (laptop only) + Logout */}
      <div
        className={`p-1.5 ${
          collapsed ? 'lg:p-1.5' : 'lg:p-3'
        } border-t-[1.8px] border-[#141418]/12 shrink-0 space-y-1.5`}
      >
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Luaskan menu' : 'Lipat menu'}
            aria-label={collapsed ? 'Luaskan menu' : 'Lipat menu'}
            aria-expanded={!collapsed}
            className={`hidden lg:flex w-full ${
              collapsed
                ? 'min-h-[44px] flex-col items-center justify-center gap-0.5 px-1.5 py-1.5'
                : 'min-h-[40px] flex-row items-center justify-start gap-2.5 px-3'
            } rounded-[12px] bg-[#FAF9F5] hover:bg-[#ECEAE2] text-[#141418] border-[1.6px] border-[#141418] text-[12px] font-extrabold cursor-pointer transition-colors active:translate-y-[1px]`}
          >
            {collapsed ? (
              <>
                <PanelLeftOpen className="w-4 h-4 shrink-0 stroke-[2.2]" />
                <span className="text-[9.5px] leading-tight">Luaskan</span>
              </>
            ) : (
              <>
                <PanelLeftClose className="w-4 h-4 shrink-0 stroke-[2.2]" />
                <span className="truncate">Lipat Menu</span>
              </>
            )}
          </button>
        )}

        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            title="Keluar"
            aria-label="Keluar"
            className={`w-full ${
              collapsed
                ? 'min-h-[48px] flex-col justify-center gap-0.5 px-1.5 py-1.5'
                : 'min-h-[48px] flex-col justify-center gap-0.5 px-1.5 py-1.5 lg:min-h-[44px] lg:flex-row lg:justify-start lg:gap-2.5 lg:px-3 lg:py-0'
            } flex items-center rounded-[12px] bg-[#FFF0EC] hover:bg-[#FFE0D7] text-[#B42318] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12.5px] font-extrabold cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-colors`}
          >
            <LogOut className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
            <span
              className={
                collapsed
                  ? 'text-[9.5px] leading-tight'
                  : 'text-[9.5px] leading-tight lg:text-[12.5px] lg:truncate'
              }
            >
              Keluar
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}
