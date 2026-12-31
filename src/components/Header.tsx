import { useState, useRef, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  RefreshCw,
  Share2,
  Search,
  Plus,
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
  onOpenQuickInput?: (anchor: 'header') => void;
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
  onOpenQuickInput,
  activeRole,
}: HeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [todayLabel, setTodayLabel] = useState(() => formatShortIndoDate(new Date()));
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
      if (searchOpen && searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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
  }, [searchOpen]);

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

  return (
    <>
      <header className="neo-sticky-header sticky top-0 z-30 bg-[#FAF9F5]/95 backdrop-blur-sm border-b border-[#141418]/10 px-4 md:px-6 lg:px-8 h-[52px] md:h-[56px] flex items-center justify-between gap-2">
        {/* Left: ELING BK. wordmark on mobile + school name on tablet/laptop + role pill */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onNavigateToTab?.(isSuperAdminViewActive ? 'persetujuan-sekolah' : 'dashboard')}
            className="md:hidden flex items-baseline gap-0 font-extrabold text-[17px] leading-none tracking-[-0.04em] text-[#141418] cursor-pointer whitespace-nowrap shrink-0"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            <span>ELING BK</span>
            <span className="text-[#FF5C35]">.</span>
          </button>

          <span className="hidden md:inline text-[13.5px] font-extrabold text-[#141418] truncate max-w-[340px]">
            {schoolCfg.schoolName || 'Sekolah'}
          </span>

          <span
            className={`px-2 py-0.5 rounded-[7px] font-mono text-[9.5px] font-bold uppercase tracking-wider leading-none whitespace-nowrap shrink-0 ${roleBadgeBg}`}
          >
            {roleBadgeLabel}
          </span>
        </div>

        {/* Right: Quick search, date, sync, share, and compact mustard + button on tablet/laptop */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="relative" ref={searchRef}>
            <AnimatePresence mode="wait" initial={false}>
              {!searchOpen ? (
                <motion.button
                  key="header-search-btn"
                  type="button"
                  layoutId="header-search-morph"
                  onClick={() => setSearchOpen(true)}
                  transition={SHAPE_MORPH_SPRING}
                  aria-label="Cari siswa atau layanan"
                  title="Cari cepat"
                  className="w-8 h-8 rounded-[9px] bg-white border border-[#141418]/12 shadow-[0_1px_4px_rgba(20,20,24,0.06)] flex items-center justify-center text-[#141418] hover:bg-[#FAF9F5] cursor-pointer transition-colors"
                >
                  <Search className="w-3.5 h-3.5 stroke-[2.2]" />
                </motion.button>
              ) : (
                <motion.div
                  key="header-search-box"
                  layoutId="header-search-morph"
                  transition={SHAPE_MORPH_SPRING}
                  className="flex items-center gap-1.5 h-8 w-[164px] sm:w-[220px] md:w-[240px] px-2.5 bg-white border border-[#141418]/18 shadow-[0_2px_8px_rgba(20,20,24,0.08)] rounded-full"
                >
                  <Search className="w-3.5 h-3.5 text-[#52525B] shrink-0" strokeWidth={2.2} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Cari siswa / layanan..."
                    className="w-full min-w-0 bg-transparent border-0 text-[11.5px] font-medium text-[#141418] placeholder-[#52525B]/60 focus:outline-none"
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
                    <X className="w-3 h-3 stroke-[2.3]" />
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
                  transition={{ duration: 0.16, ease: SHAPE_MORPH_EASE }}
                  style={{ transformOrigin: 'top right' }}
                  className="absolute right-0 mt-2 w-[268px] sm:w-[300px] bg-white border border-[#141418]/12 rounded-[14px] shadow-[0_10px_28px_rgba(20,20,24,0.12)] p-2 z-50 space-y-1.5 max-h-[60dvh] overflow-y-auto custom-scrollbar"
                >
                  {matchedStudents.length === 0 && matchedServices.length === 0 ? (
                    <p className="text-[11px] font-semibold text-[#52525B] px-2 py-2.5 text-center">
                      Tidak ditemukan untuk &ldquo;{searchQuery.trim()}&rdquo;
                    </p>
                  ) : (
                    <>
                      {matchedStudents.length > 0 && (
                        <div className="space-y-0.5">
                          <p className="px-2 font-mono text-[9px] font-bold uppercase tracking-wider text-[#52525B]">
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
                              className="w-full px-2 py-1.5 rounded-[9px] hover:bg-[#FFF4CC] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <span className="text-[12px] font-bold text-[#141418] truncate">
                                {st.name}
                              </span>
                              <span className="font-mono text-[9.5px] font-bold text-[#52525B] bg-[#FAF9F5] px-1.5 py-0.5 rounded shrink-0">
                                {st.class}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {matchedServices.length > 0 && (
                        <div className="space-y-0.5 pt-1 border-t border-[#141418]/8">
                          <p className="px-2 font-mono text-[9px] font-bold uppercase tracking-wider text-[#52525B]">
                            Data Layanan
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
                                  onNavigateToTab?.('layanan-bk');
                                }
                              }}
                              className="w-full px-2 py-1.5 rounded-[9px] hover:bg-[#FFF4CC] text-left cursor-pointer transition-colors"
                            >
                              <p className="text-[11.5px] font-bold text-[#141418] truncate">
                                {srv.serviceType}
                              </p>
                              <p className="text-[10px] font-medium text-[#52525B] truncate">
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

          <span className="hidden lg:inline-flex px-2.5 py-1 rounded-[9px] bg-white border border-[#141418]/12 shadow-[0_1px_4px_rgba(20,20,24,0.05)] font-mono text-[10px] font-bold text-[#141418] leading-none whitespace-nowrap">
            {todayLabel}
          </span>

          <button
            type="button"
            onClick={handleSync}
            disabled={isSyncing}
            aria-label="Sinkronisasi data"
            title="Sinkronisasi data terbaru"
            className="w-8 h-8 rounded-[9px] bg-white border border-[#141418]/12 shadow-[0_1px_4px_rgba(20,20,24,0.06)] flex items-center justify-center text-[#141418] hover:bg-[#FAF9F5] cursor-pointer disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 stroke-[2.1] ${isSyncing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            aria-label="Bagikan aplikasi"
            title="Bagikan aplikasi"
            className="hidden sm:flex w-8 h-8 rounded-[9px] bg-white border border-[#141418]/12 shadow-[0_1px_4px_rgba(20,20,24,0.06)] items-center justify-center text-[#141418] hover:bg-[#FAF9F5] cursor-pointer transition-colors"
          >
            <Share2 className="w-3.5 h-3.5 stroke-[2.1]" />
          </button>

          {/* Tombol Plus (+) Input Cepat kanan atas (Tablet & Laptop) — Kuning Mustard */}
          {!isSuperAdminViewActive && onOpenQuickInput && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => onOpenQuickInput('header')}
              aria-label="Input baru"
              title="Input baru"
              className="hidden md:inline-flex items-center gap-1 h-8 px-3 rounded-[9px] bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 shadow-[0_2px_8px_rgba(255,194,36,0.28)] text-[11.5px] font-extrabold cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.6]" />
              <span>Input</span>
            </motion.button>
          )}
        </div>
      </header>

      <ShareAppModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
      />
    </>
  );
}
