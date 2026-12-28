import { useState, useRef, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Menu,
  X,
  RefreshCw,
  LogOut,
  Award,
  Grid,
  Settings,
  Building2,
  Users,
  BookOpen,
  UserCheck,
  HeartHandshake,
  Inbox,
  ClipboardCheck,
  FileSpreadsheet,
  Share2,
  Search,
} from 'lucide-react';
import { Counselor, CounselingService, ViolationRecord, Student, ActiveRoleMode } from '../types';
import { triggerManualCloudRefresh } from '../utils/firestoreSync';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';
import { isAdministrator } from '../utils/accessControl';
import { isSuperAdmin } from '../utils/superAdminConfig';
import { showToast } from '../utils/toast';
import { MENU_POP_MORPH_VARIANTS, SHAPE_MORPH_EASE, SHAPE_MORPH_SPRING } from '../utils/shapeMorph';
import ShareAppModal from './ShareAppModal';

interface HeaderProps {
  activeCounselor: Counselor;
  allCounselors?: Counselor[];
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onNavigateToStudent: () => void;
  onToggleSidebar?: () => void;
  services?: CounselingService[];
  violations?: ViolationRecord[];
  homeVisits?: any[];
  students?: Student[];
  onNavigateToTab?: (tab: string, query?: string) => void;
  onNavigateToForm?: (form: string, selectStudentId?: string) => void;
  onEditService?: (service: CounselingService) => void;
  onAddServiceOnDate?: (dateStr: string) => void;
  onLogout?: () => void;
  activeRole?: ActiveRoleMode;
  onSwitchActiveRole?: (role: ActiveRoleMode) => void;
}

const formatShortIndoDate = (d: Date): string => {
  try {
    const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]}`;
  } catch {
    return d.toISOString().slice(0, 10);
  }
};

export default function Header({
  activeCounselor,
  searchQuery,
  onSearchChange,
  onNavigateToStudent,
  services = [],
  students = [],
  onNavigateToTab,
  onEditService,
  onLogout,
  activeRole,
  onSwitchActiveRole,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [todayLabel, setTodayLabel] = useState(() => formatShortIndoDate(new Date()));
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setTodayLabel(formatShortIndoDate(new Date())), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [searchOpen]);

  useEffect(() => {
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (searchOpen && searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen, searchOpen]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const matchedStudents = useMemo(() => {
    if (!trimmedQuery) return [];
    return (students || [])
      .filter((s) => !s.isDeleted)
      .filter((s) => `${s.name || ''} ${s.class || ''} ${s.nisn || ''}`.toLowerCase().includes(trimmedQuery))
      .slice(0, 5);
  }, [students, trimmedQuery]);

  const matchedServices = useMemo(() => {
    if (!trimmedQuery) return [];
    return (services || [])
      .filter((srv) => {
        const hay = `${srv.serviceType || ''} ${srv.problem || ''} ${(srv.students || []).map((st) => st.name).join(' ')}`.toLowerCase();
        return hay.includes(trimmedQuery);
      })
      .slice(0, 4);
  }, [services, trimmedQuery]);

  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin ? (activeRole || 'guru_bk') : 'guru_bk';
  const isSuperAdminViewActive = isUserSuperAdmin && effectiveActiveRole === 'super_admin';
  const isAdmin = !isUserSuperAdmin && isAdministrator(activeCounselor, effectiveActiveRole);
  const schoolCfg = getSchoolConfig(activeCounselor?.schoolId || getActiveSchoolId());

  const roleBadgeLabel = isSuperAdminViewActive
    ? 'SUPER'
    : (isUserSuperAdmin ? effectiveActiveRole === 'admin_sekolah' : isAdmin)
      ? 'ADMIN'
      : 'GURU';

  const roleBadgeBg = isSuperAdminViewActive
    ? 'bg-[#FF3B9A] text-white'
    : (isUserSuperAdmin ? effectiveActiveRole === 'admin_sekolah' : isAdmin)
      ? 'bg-[#141418] text-white'
      : 'bg-[#2D6BFF] text-white';

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await triggerManualCloudRefresh();
      showToast('Data terbaru berhasil disinkronkan!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal sinkronisasi data.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const navigateAndClose = (tab: string) => {
    setMenuOpen(false);
    if (onNavigateToTab) onNavigateToTab(tab);
  };

  return (
    <>
      <header className="neo-sticky-header sticky top-0 z-30 bg-[#FAF9F5]/95 backdrop-blur-xs border-b-[1.8px] border-[#141418]/12 px-4 md:px-6 lg:px-8 h-[60px] md:h-[64px] flex items-center justify-between gap-2">
        {/* Left: ELING BK. wordmark (hidden on lg where SideNavRail shows brand) + school/role pill */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigateAndClose(isSuperAdminViewActive ? 'persetujuan-sekolah' : 'dashboard')}
            className="lg:hidden flex items-baseline gap-0 font-extrabold text-[19px] leading-none tracking-[-0.04em] text-[#141418] cursor-pointer whitespace-nowrap shrink-0"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            <span>ELING BK</span>
            <span className="text-[#FF5C35]">.</span>
          </button>

          <span className="hidden lg:inline text-[14px] font-extrabold text-[#141418] truncate max-w-[360px]">
            {schoolCfg.schoolName || 'SMP N 2 Susukan'}
          </span>

          <span
            className={`px-2.5 py-1 rounded-[8px] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-mono text-[10px] font-bold uppercase tracking-wider leading-none whitespace-nowrap shrink-0 ${roleBadgeBg}`}
          >
            {roleBadgeLabel}
          </span>
        </div>

        {/* Right: Morphing quick search + Date pill + compact drawer menu */}
        <div className="flex items-center gap-2 shrink-0" ref={menuRef}>
          <div className="relative" ref={searchRef}>
            <AnimatePresence mode="wait" initial={false}>
              {!searchOpen ? (
                <motion.button
                  key="header-search-btn"
                  type="button"
                  layoutId="header-search-morph"
                  onClick={() => {
                    setMenuOpen(false);
                    setSearchOpen(true);
                  }}
                  transition={SHAPE_MORPH_SPRING}
                  aria-label="Cari siswa atau layanan"
                  title="Cari cepat"
                  className="w-9 h-9 rounded-[10px] bg-white border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center text-[#141418] cursor-pointer active:translate-y-[1.5px] active:shadow-none"
                >
                  <Search className="w-4 h-4 stroke-[2.4]" />
                </motion.button>
              ) : (
                <motion.div
                  key="header-search-box"
                  layoutId="header-search-morph"
                  transition={SHAPE_MORPH_SPRING}
                  className="flex items-center gap-1.5 h-9 w-[180px] sm:w-[240px] md:w-[260px] px-2.5 bg-white border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-full"
                >
                  <Search className="w-3.5 h-3.5 text-[#52525B] shrink-0" strokeWidth={2.4} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Cari siswa / layanan..."
                    className="w-full min-w-0 bg-transparent border-0 text-[12px] font-semibold text-[#141418] placeholder-[#52525B]/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (searchQuery) {
                        onSearchChange('');
                        searchInputRef.current?.focus();
                      } else {
                        setSearchOpen(false);
                      }
                    }}
                    aria-label={searchQuery ? 'Hapus pencarian' : 'Tutup pencarian'}
                    className="p-0.5 rounded-full hover:bg-[#ECEAE2] text-[#141418] cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5 stroke-[2.4]" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {searchOpen && trimmedQuery.length > 0 && (
                <motion.div
                  variants={MENU_POP_MORPH_VARIANTS}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  transition={{ duration: 0.18, ease: SHAPE_MORPH_EASE }}
                  style={{ transformOrigin: 'top right' }}
                  className="absolute right-0 mt-2 w-[280px] sm:w-[320px] bg-white border-[1.8px] border-[#141418] rounded-[16px] shadow-[4px_4px_0px_#141418] p-2.5 z-50 space-y-2 max-h-[65dvh] overflow-y-auto custom-scrollbar"
                >
                  {matchedStudents.length === 0 && matchedServices.length === 0 ? (
                    <p className="text-[11.5px] font-semibold text-[#52525B] px-2 py-3 text-center">
                      Tidak ditemukan untuk &ldquo;{searchQuery.trim()}&rdquo;
                    </p>
                  ) : (
                    <>
                      {matchedStudents.length > 0 && (
                        <div className="space-y-1">
                          <p className="px-2 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
                            Siswa
                          </p>
                          {matchedStudents.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                onSearchChange(st.name);
                                onNavigateToStudent();
                              }}
                              className="w-full px-2.5 py-2 rounded-[10px] hover:bg-[#FFF4CC] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <span className="text-[12.5px] font-extrabold text-[#141418] truncate">
                                {st.name}
                              </span>
                              <span className="font-mono text-[10px] font-bold text-[#52525B] bg-[#FAF9F5] border border-[#141418]/25 px-1.5 py-0.5 rounded shrink-0">
                                {st.class}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {matchedServices.length > 0 && (
                        <div className="space-y-1 pt-1 border-t border-[#141418]/10">
                          <p className="px-2 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
                            Layanan
                          </p>
                          {matchedServices.map((srv) => (
                            <button
                              key={srv.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                if (onEditService) {
                                  onEditService(srv);
                                } else {
                                  onNavigateToTab?.('riwayat-layanan');
                                }
                              }}
                              className="w-full px-2.5 py-2 rounded-[10px] hover:bg-[#FFF4CC] text-left cursor-pointer transition-colors"
                            >
                              <p className="text-[12px] font-extrabold text-[#141418] truncate">
                                {srv.serviceType}
                              </p>
                              <p className="text-[10.5px] font-medium text-[#52525B] truncate">
                                {srv.problem || srv.date}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <span className="hidden sm:inline-flex px-2.5 py-1.5 rounded-[10px] bg-white border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-mono text-[10.5px] font-bold text-[#141418] leading-none whitespace-nowrap">
            {todayLabel}
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Buka Menu ELING BK"
              className={`w-9 h-9 bg-white border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center text-[#141418] cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all duration-200 ${
                menuOpen ? 'rounded-full bg-[#FFC224]' : 'rounded-[10px]'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                {menuOpen ? (
                  <motion.span
                    key="menu-close"
                    initial={{ rotate: -90, scale: 0.5, opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={{ rotate: 90, scale: 0.5, opacity: 0 }}
                    transition={{ duration: 0.16, ease: SHAPE_MORPH_EASE }}
                    className="flex items-center justify-center"
                  >
                    <X className="w-4.5 h-4.5 stroke-[2.4]" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="menu-open"
                    initial={{ rotate: 90, scale: 0.5, opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={{ rotate: -90, scale: 0.5, opacity: 0 }}
                    transition={{ duration: 0.16, ease: SHAPE_MORPH_EASE }}
                    className="flex items-center justify-center"
                  >
                    <Menu className="w-4.5 h-4.5 stroke-[2.4]" />
                  </motion.span>
                )}
              </AnimatePresence>
            </button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  variants={MENU_POP_MORPH_VARIANTS}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  transition={{ duration: 0.22, ease: SHAPE_MORPH_EASE }}
                  style={{ transformOrigin: 'top right' }}
                  className="absolute right-0 mt-2.5 w-[272px] bg-white border-[1.8px] border-[#141418] rounded-[16px] shadow-[4px_4px_0px_#141418] p-3 z-50 space-y-2 max-h-[75dvh] overflow-y-auto custom-scrollbar"
                >
                  <div className="px-2 pb-2 border-b-[1.5px] border-[#141418]/15">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#52525B]">
                      {schoolCfg.schoolName || 'SMP N 2 Susukan'}
                    </p>
                    <p className="font-mono text-[10px] font-bold text-[#141418] mt-0.5">
                      NPSN {schoolCfg.npsn || '20320262'}
                    </p>
                  </div>

                  {isUserSuperAdmin && onSwitchActiveRole && (
                    <div className="space-y-1 pb-2 border-b-[1.5px] border-[#141418]/15">
                      <p className="px-2 font-mono text-[9.5px] font-bold uppercase text-[#52525B]">Ganti Peran</p>
                      <div className="grid grid-cols-3 gap-1">
                        {([
                          { id: 'guru_bk', label: 'Guru' },
                          { id: 'admin_sekolah', label: 'Admin' },
                          { id: 'super_admin', label: 'Super' },
                        ] as const).map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onSwitchActiveRole(r.id);
                            }}
                            className={`py-1.5 rounded-[8px] text-[10.5px] font-bold border-[1.5px] border-[#141418] cursor-pointer ${
                              effectiveActiveRole === r.id
                                ? 'bg-[#FFC224] text-[#141418] shadow-[1px_1px_0px_#141418]'
                                : 'bg-[#FAF9F5] text-[#52525B]'
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1">
                    {([
                      { id: 'data-siswa', label: 'Daftar Siswa (7A-9G)', icon: Users, color: 'bg-[#00B4D8]' },
                      { id: 'absensi', label: 'Absensi Harian', icon: UserCheck, color: 'bg-[#00C875]' },
                      { id: 'jurnal-harian', label: 'Jurnal Harian', icon: BookOpen, color: 'bg-[#FFC224]' },
                      { id: 'layanan-bk', label: 'Layanan BK', icon: HeartHandshake, color: 'bg-[#2D6BFF]' },
                      { id: 'rujukan-piket', label: 'Kedisiplinan & Rujukan', icon: Inbox, color: 'bg-[#FF5C35]' },
                      { id: 'evaluasi-program', label: 'Evaluasi Program', icon: ClipboardCheck, color: 'bg-[#FF3B9A]' },
                      { id: 'laporan-rekap', label: 'Rekap & Cetak PDF', icon: FileSpreadsheet, color: 'bg-[#FF5C35]' },
                      { id: 'apresiasi', label: 'Apresiasi & Kredit Positif', icon: Award, color: 'bg-[#00C875]' },
                      { id: 'lainnya', label: 'Semua Menu Lainnya', icon: Grid, color: 'bg-[#ECEAE2]' },
                      { id: 'pengaturan', label: 'Profil & Pengaturan', icon: Settings, color: 'bg-[#ECEAE2]' },
                    ] as const).map((item) => {
                      const IconComp = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigateAndClose(item.id)}
                          className="w-full flex items-center gap-2.5 px-2 py-2 rounded-[10px] hover:bg-[#FAF9F5] text-left text-[13px] font-bold text-[#141418] cursor-pointer transition-colors"
                        >
                          <span className={`w-7 h-7 rounded-[8px] border-[1.5px] border-[#141418] flex items-center justify-center shrink-0 ${item.color} ${item.color === 'bg-[#2D6BFF]' || item.color === 'bg-[#FF3B9A]' || item.color === 'bg-[#FF5C35]' ? 'text-white' : 'text-[#141418]'}`}>
                            <IconComp className="w-3.5 h-3.5 stroke-[2.3]" />
                          </span>
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t-[1.5px] border-[#141418]/15 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleSync}
                      disabled={isSyncing}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-[10px] bg-[#E7FBF0] border-[1.5px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[11px] font-bold text-[#141418] cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      <span>{isSyncing ? 'Sinkron' : 'Sinkron'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowShareModal(true);
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-[10px] bg-[#FAF9F5] border-[1.5px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[11px] font-bold text-[#141418] cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Bagikan</span>
                    </button>
                  </div>

                  {onLogout && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-[10px] bg-[#FFE5E0] border-[1.5px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12px] font-extrabold text-[#141418] cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Ganti Sekolah / Keluar</span>
                    </button>
                  )}

                  {isUserSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => navigateAndClose('persetujuan-sekolah')}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-[10px] bg-white border-[1.5px] border-[#141418] text-[11px] font-bold text-[#141418] cursor-pointer"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Kelola Sekolah</span>
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      <ShareAppModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
      />
    </>
  );
}
