import React, { useState, useEffect } from 'react';
import { showToast } from '../utils/toast';
import {
  LayoutDashboard,
  Users,
  AlertTriangle,
  HeartHandshake,
  PlusCircle,
  UserCircle,
  LogOut,
  X,
  Settings,
  Calendar,
  Database,
  ClipboardList,
  Mail,
  Check,
  Home,
  UserPlus,
  Trash2,
  Plus,
  User,
  Award,
  FileCheck,
  Gavel,
  FileBarChart,
  ChevronDown,
  ChevronRight,
  BarChart3,
  ShieldAlert,
  Sliders,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Phone,
  Lock,
  BookOpen,
  Building2,
  FileText,
  Inbox
} from 'lucide-react';
import SchoolLogo from './SchoolLogo';
import UserManualModal from './UserManualModal';
import PanduanBskap2022Modal from './PanduanBskap2022Modal';
import { Counselor, ActiveRoleMode } from '../types';
import { getSchoolConfig } from '../utils/schoolConfig';
import { isAdministrator, getRoleDisplayLabel } from '../utils/accessControl';
import { isSuperAdmin, getSafeUserDisplayName } from '../utils/superAdminConfig';
import { listenToAccountRequests, listenToSchoolRequests } from '../utils/firestoreSync';
import { isRealNonDummyViolation } from '../utils/purgeDummyData';
import { getRujukanItemStatus, isRujukanBaruPiket } from '../utils/rujukanHelper';

interface SidebarProps {
  currentView: string;
  onNavigate: (view: string) => void;
  activeCounselor: Counselor;
  allCounselors: Counselor[];
  onChangeCounselor?: (counselor: Counselor) => void;
  onUpdateCounselor?: (counselor: Counselor) => void;
  onCreateCounselor?: (counselor: Counselor) => void;
  onDeleteCounselor?: (id: string) => void;
  onLogout: () => void;
  isOpen?: boolean;
  onClose?: () => void;
  students?: any[];
  violations?: any[];
  services?: any[];
  homeVisits?: any[];
  activeRole?: ActiveRoleMode;
}

export default function Sidebar({
  currentView,
  onNavigate,
  activeCounselor,
  allCounselors,
  onChangeCounselor,
  onUpdateCounselor,
  onCreateCounselor,
  onDeleteCounselor,
  onLogout,
  isOpen = false,
  onClose,
  students = [],
  violations = [],
  services = [],
  homeVisits = [],
  activeRole,
}: SidebarProps) {
  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin ? (activeRole || 'guru_bk') : 'guru_bk';
  const isSuperAdminGlobalView = isUserSuperAdmin && effectiveActiveRole === 'super_admin';
  const isUserAdmin = isAdministrator(activeCounselor, effectiveActiveRole);
  const roleDisplayLabel = getRoleDisplayLabel(activeCounselor, effectiveActiveRole);

  const safeDisplayName = getSafeUserDisplayName(activeCounselor);
  const activeRoleShort = isSuperAdminGlobalView
    ? 'Super Admin'
    : (isUserSuperAdmin ? effectiveActiveRole === 'admin_sekolah' : isUserAdmin)
    ? 'Admin Sekolah'
    : 'Guru BK';

  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [isBskapModalOpen, setIsBskapModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [name, setName] = useState(safeDisplayName);
  const [nip, setNip] = useState(activeCounselor.nip);
  const [role, setRole] = useState(activeCounselor.role);
  const [avatar, setAvatar] = useState(activeCounselor.avatar);
  const [email, setEmail] = useState(activeCounselor.email || '');
  const [phone, setPhone] = useState(activeCounselor.phone || '');
  const [password, setPassword] = useState(activeCounselor.password || '');
  const [showPassword, setShowPassword] = useState(false);
  const [allowedClassesStr, setAllowedClassesStr] = useState(activeCounselor.allowedClasses.join(', '));
  const resolveSchoolName = () => {
    if (isSuperAdminGlobalView) return 'Super Admin - Global';
    const rawCounselorSchool = String(activeCounselor?.schoolName || '').trim();
    const safeCounselorSchool =
      rawCounselorSchool && !rawCounselorSchool.toLowerCase().includes('global') ? rawCounselorSchool : '';
    const config = getSchoolConfig(activeCounselor?.schoolId);
    const rawCfgSchool = String(config.schoolName || '').trim();
    const safeCfgSchool =
      rawCfgSchool && !rawCfgSchool.toLowerCase().includes('global') ? rawCfgSchool : '';
    return safeCounselorSchool || safeCfgSchool || 'SMP N 2 Susukan';
  };

  const [schoolName, setSchoolName] = useState<string>(resolveSchoolName);

  // Dynamic Counter Calculations
  const [cloudPendingRequests, setCloudPendingRequests] = useState<Counselor[]>([]);
  const [pendingSchoolReqCount, setPendingSchoolReqCount] = useState(0);

  useEffect(() => {
    if (!isUserAdmin) return;
    const unsub = listenToAccountRequests((reqs) => {
      setCloudPendingRequests(reqs.filter((r) => r.approvalStatus === 'pending'));
    });
    return () => unsub();
  }, [isUserAdmin]);

  useEffect(() => {
    if (!isUserSuperAdmin) {
      setPendingSchoolReqCount(0);
      return;
    }
    const unsub = listenToSchoolRequests((reqs) => {
      setPendingSchoolReqCount(reqs.filter((r) => r.status === 'pending_school').length);
    });
    return () => unsub();
  }, [isUserSuperAdmin]);

  const totalStudentsCount = students.length;
  const newRujukanCount = (violations || []).filter(
    (v) =>
      v &&
      v.isDeleted !== true &&
      isRealNonDummyViolation(v) &&
      isRujukanBaruPiket(v) &&
      !v.archivedFromRujukan &&
      getRujukanItemStatus(v) === 'Baru'
  ).length;
  const unhandledViolationsCount = violations.filter(v => !v.handledBy || v.handledBy === 'Belum Ditangani').length;
  const highRiskStudentsCount = students.filter(s => (s.violationPoints || 0) >= 30).length;
  const scheduledServicesCount = services.filter(s => s.status === 'Terjadwal').length;
  const pendingAccountsCount = isUserAdmin
    ? Math.max(
        (allCounselors || []).filter((c) => c.approvalStatus === 'pending').length,
        cloudPendingRequests.length
      )
    : 0;

  // Collapsible Groups State
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    dashboard: true,
    dataUtama: true,
    layanan: true,
    pengaturan: true,
  });

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    setSchoolName(resolveSchoolName());
  }, [activeCounselor, isSuperAdminGlobalView]);

  useEffect(() => {
    const handleConfigUpdate = () => {
      setSchoolName(resolveSchoolName());
    };
    window.addEventListener('bk_school_config_updated', handleConfigUpdate);
    window.addEventListener('bk_school_changed', handleConfigUpdate);
    window.addEventListener('storage', handleConfigUpdate);
    return () => {
      window.removeEventListener('bk_school_config_updated', handleConfigUpdate);
      window.removeEventListener('bk_school_changed', handleConfigUpdate);
      window.removeEventListener('storage', handleConfigUpdate);
    };
  }, [activeCounselor, isSuperAdminGlobalView]);

  useEffect(() => {
    setName(getSafeUserDisplayName(activeCounselor));
    setNip(activeCounselor.nip);
    setRole(activeCounselor.role);
    setAvatar(activeCounselor.avatar);
    setEmail(activeCounselor.email || '');
    setPhone(activeCounselor.phone || '');
    setPassword(activeCounselor.password || '');
    setAllowedClassesStr(activeCounselor.allowedClasses.join(', '));
  }, [activeCounselor]);

  // Auto-expand group if active view belongs to it
  useEffect(() => {
    if (['dashboard', 'jurnal-harian'].includes(currentView)) {
      setOpenGroups((prev) => ({ ...prev, dashboard: true }));
    } else if (['data-siswa', 'absensi', 'kelola-guru-piket'].includes(currentView)) {
      setOpenGroups((prev) => ({ ...prev, dataUtama: true }));
    } else if (['rujukan-piket', 'rujukan', 'catat', 'catat-pelanggaran', 'catat-kasus', 'pelanggaran', 'pembinaan-pendisiplinan', 'apresiasi', 'layanan-bk', 'tambah-layanan', 'home-visit', 'panggilan-ortu', 'asesmen-bk'].includes(currentView)) {
      setOpenGroups((prev) => ({ ...prev, layanan: true }));
    } else if (['laporan-rekap', 'laporan', 'studio-pdf', 'pdf-maker', 'google-sync', 'pengaturan', 'persetujuan-sekolah'].includes(currentView)) {
      setOpenGroups((prev) => ({ ...prev, pengaturan: true }));
    }
  }, [currentView]);

  const handleSaveProfile = () => {
    if (!name.trim()) {
      showToast('Nama tidak boleh kosong.', 'warning');
      return;
    }
    
    // All counselors can freely manage their own class assignments (kelas binaan)
    const parsedClasses = allowedClassesStr
      .split(',')
      .map(c => c.trim().toUpperCase())
      .filter(c => c.length > 0);

    if (onUpdateCounselor) {
      onUpdateCounselor({
        ...activeCounselor,
        name: name.trim(),
        nip: nip.trim(),
        role: role.trim() || activeCounselor.role,
        avatar: avatar,
        email: email.trim(),
        phone: phone.trim(),
        password: password.trim() || activeCounselor.password,
        allowedClasses: parsedClasses
      });
      setIsProfileModalOpen(false);
      showToast('Profil dan kelas binaan Anda berhasil diperbarui!', 'success');
    }
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/40 z-40 backdrop-blur-xs transition-opacity duration-300"
          onClick={onClose}
        />
      )}

      <aside
        className={`w-72 sm:w-80 lg:w-64 max-w-[85vw] fixed left-0 top-0 h-screen overflow-y-auto bg-[#FAF9F5] border-r-2 border-[#141418] flex flex-col p-3.5 gap-2 z-50 transition-transform duration-300 custom-scrollbar shadow-2xl lg:shadow-none ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="mb-3 px-1 pt-1 flex justify-between items-center">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <SchoolLogo size={38} className="flex-shrink-0" schoolId={activeCounselor?.schoolId} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-black text-[#141418] tracking-wider uppercase leading-tight">
                  ELING BK
                </span>
                <span className="text-[8px] font-extrabold bg-[#FFC224] text-[#141418] border border-[#141418] px-1.5 py-0.2 rounded shrink-0">
                  v2.6
                </span>
              </div>
              <p className="text-[10px] sm:text-[10.5px] text-[#52525B] font-bold leading-tight line-clamp-2 break-words" title={schoolName}>
                {schoolName}
              </p>
            </div>
          </div>
          {/* Close button for mobile drawer */}
          <button
            onClick={onClose}
            className="lg:hidden p-1.5 text-[#141418] hover:bg-[#FFF4CC] rounded-xl cursor-pointer transition-colors ml-1 shrink-0 bg-[#FFFDF6] border-[1.5px] border-[#141418]"
            title="Tutup Menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Counselor Class Permissions Display */}
        <div className="px-1 mb-2">
          <div className="p-2.5 bg-[#FFFDF6] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-xl flex items-center justify-between">
            <div className="min-w-0 flex-1 mr-2">
              <span className="text-[9px] font-extrabold text-[#52525B] uppercase tracking-wider block">
                {isSuperAdminGlobalView ? 'Cakupan Akses Global' : 'Hak Akses Bimbingan'}
              </span>
              <p className="text-[11px] font-extrabold text-[#141418] truncate" title={isSuperAdminGlobalView ? 'Semua Sekolah' : activeCounselor.allowedClasses.join(', ')}>
                {isSuperAdminGlobalView
                  ? 'Semua Sekolah (Global)'
                  : activeCounselor.allowedClasses.length === 0
                  ? `Seluruh Rombel (${activeRoleShort})`
                  : activeCounselor.allowedClasses.length > 5
                  ? `Semua Rombel (${activeCounselor.allowedClasses[0]} - ${activeCounselor.allowedClasses[activeCounselor.allowedClasses.length - 1]})`
                  : `Kelas: ${activeCounselor.allowedClasses.join(', ')}`}
              </p>
            </div>
            <span className="text-[9px] font-extrabold bg-[#FFC224] text-[#141418] border border-[#141418] px-2 py-0.5 rounded-full shrink-0">
              {isSuperAdminGlobalView ? 'Global' : activeCounselor.allowedClasses.length === 0 ? 'Full' : `${activeCounselor.allowedClasses.length} Kelas`}
            </span>
          </div>
        </div>

        {/* Collapsible Grouped Navigation */}
        <nav className="flex-1 flex flex-col gap-3 px-1">
          {isSuperAdminGlobalView ? (
            <div className="space-y-1.5">
              <button
                onClick={() => onNavigate('persetujuan-sekolah')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                  currentView === 'persetujuan-sekolah' || currentView === 'dashboard'
                    ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                    : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Building2 className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs font-bold block leading-tight">Dashboard Super Admin</span>
                    <span className={`text-[10px] block leading-tight truncate ${currentView === 'persetujuan-sekolah' || currentView === 'dashboard' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                      Sekolah, Admin &amp; Persetujuan
                    </span>
                  </div>
                </div>
                {pendingSchoolReqCount > 0 && (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white border border-[#141418] shrink-0 ml-1">
                    {pendingSchoolReqCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => onNavigate('pengaturan')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                  currentView === 'pengaturan'
                    ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                    : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <User className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs font-bold block leading-tight">Profil Saya</span>
                    <span className={`text-[10px] block leading-tight truncate ${currentView === 'pengaturan' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                      Data &amp; Kata Sandi Super Admin
                    </span>
                  </div>
                </div>
              </button>
            </div>
          ) : (
            <>
          {/* GROUP 1: Beranda & Jurnal Harian */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup('dashboard')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#141418]/70 hover:text-[#141418] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[#141418]" />
                <span>Beranda & Jurnal</span>
              </div>
              {openGroups.dashboard ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#52525B]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#52525B]" />
              )}
            </button>

            {openGroups.dashboard && (
              <div className="pl-1.5 space-y-1 border-l-2 border-[#141418]/15 ml-2.5">
                {/* 1.1 Dashboard Utama */}
                <button
                  onClick={() => onNavigate('dashboard')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'dashboard'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <LayoutDashboard className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Dashboard</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'dashboard' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Ikhtisar & Kasus Perlu Tindakan
                      </span>
                    </div>
                  </div>
                </button>

                {/* 1.2 Jurnal Harian */}
                <button
                  onClick={() => onNavigate('jurnal-harian')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'jurnal-harian'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ClipboardList className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Jurnal Harian</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'jurnal-harian' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Catatan Aktivitas Hari Ini
                      </span>
                    </div>
                  </div>
                  <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ml-1 border ${currentView === 'jurnal-harian' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#ECEAE2] text-[#141418] border-[#141418]/20'}`}>
                    Hari Ini
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* GROUP 2: Siswa & Presensi */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup('dataUtama')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#141418]/70 hover:text-[#141418] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#141418]" />
                <span>Siswa & Presensi</span>
              </div>
              {openGroups.dataUtama ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#52525B]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#52525B]" />
              )}
            </button>

            {openGroups.dataUtama && (
              <div className="pl-1.5 space-y-1 border-l-2 border-[#141418]/15 ml-2.5">
                {/* 2.1 Data Siswa */}
                <button
                  onClick={() => onNavigate('data-siswa')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'data-siswa'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Users className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Data Siswa</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'data-siswa' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Profil, Poin & Dossier
                      </span>
                    </div>
                  </div>
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ml-1 tabular-nums border ${currentView === 'data-siswa' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#ECEAE2] text-[#141418] border-[#141418]/20'}`}>
                    {totalStudentsCount}
                  </span>
                </button>

                {/* 2.2 Kelola Guru Piket */}
                <button
                  onClick={() => onNavigate('kelola-guru-piket')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'kelola-guru-piket'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Kelola Guru Pencatat</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'kelola-guru-piket' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Upload CSV &amp; Daftar Guru
                      </span>
                    </div>
                  </div>
                </button>

                {/* 2.3 Absensi Kelas */}
                <button
                  onClick={() => onNavigate('absensi')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'absensi'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Calendar className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Absensi Kelas</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'absensi' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Presensi Harian Rombel
                      </span>
                    </div>
                  </div>
                  <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ml-1 border ${currentView === 'absensi' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#ECEAE2] text-[#3F3F46] border-[#141418]/15'}`}>
                    Harian
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* GROUP 3: Layanan & Kedisiplinan */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup('layanan')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#141418]/70 hover:text-[#141418] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5">
                <HeartHandshake className="w-3.5 h-3.5 text-[#141418]" />
                <span>Layanan & Bimbingan</span>
              </div>
              {openGroups.layanan ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#52525B]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#52525B]" />
              )}
            </button>

            {openGroups.layanan && (
              <div className="pl-1.5 space-y-1 border-l-2 border-[#141418]/15 ml-2.5">
                {/* 3.0 Rujukan (Direct Access with Live Badge) */}
                <button
                  onClick={() => onNavigate('rujukan-piket')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    ['rujukan-piket', 'rujukan', 'catat', 'catat-pelanggaran', 'catat-kasus'].includes(currentView)
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Inbox className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Rujukan</span>
                      <span className={`text-[10px] block leading-tight truncate ${['rujukan-piket', 'rujukan', 'catat', 'catat-pelanggaran', 'catat-kasus'].includes(currentView) ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Laporan Masuk &amp; Tindak Lanjut
                      </span>
                    </div>
                  </div>
                  {newRujukanCount > 0 ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white border border-[#141418] shrink-0 ml-1 tabular-nums">
                      {newRujukanCount} Baru
                    </span>
                  ) : (
                    <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ml-1 border ${['rujukan-piket', 'rujukan', 'catat', 'catat-pelanggaran', 'catat-kasus'].includes(currentView) ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#E7FBF0] text-[#05603A] border-[#05603A]/30'}`}>
                      Aman
                    </span>
                  )}
                </button>

                {/* 3.1 Layanan Konseling */}
                <button
                  onClick={() => onNavigate('layanan-bk')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'layanan-bk' || currentView === 'tambah-layanan' || currentView === 'home-visit' || currentView === 'panggilan-ortu'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <HeartHandshake className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Layanan Konseling</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'layanan-bk' || currentView === 'tambah-layanan' || currentView === 'home-visit' || currentView === 'panggilan-ortu' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Sesi BK, Home Visit & Ortu
                      </span>
                    </div>
                  </div>
                  {scheduledServicesCount > 0 ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#141418] text-white shrink-0 ml-1 tabular-nums">
                      {scheduledServicesCount} Jadwal
                    </span>
                  ) : (
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ml-1 tabular-nums border ${currentView === 'layanan-bk' || currentView === 'tambah-layanan' || currentView === 'home-visit' || currentView === 'panggilan-ortu' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#ECEAE2] text-[#3F3F46] border-[#141418]/15'}`}>
                      {services.length}
                    </span>
                  )}
                </button>

                {/* 3.2 Kedisiplinan & Restitusi Terpadu */}
                <button
                  onClick={() => onNavigate('pembinaan-pendisiplinan')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'pembinaan-pendisiplinan' || currentView === 'pelanggaran'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Gavel className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Kedisiplinan & Restitusi</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'pembinaan-pendisiplinan' || currentView === 'pelanggaran' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Tata Tertib & Kontrak Siswa
                      </span>
                    </div>
                  </div>
                  {highRiskStudentsCount > 0 ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#B42318] text-white border border-[#141418] shrink-0 ml-1 tabular-nums">
                      {highRiskStudentsCount} Siaga
                    </span>
                  ) : unhandledViolationsCount > 0 ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white border border-[#141418] shrink-0 ml-1 tabular-nums">
                      {unhandledViolationsCount} Kasus
                    </span>
                  ) : (
                    <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ml-1 border ${currentView === 'pembinaan-pendisiplinan' || currentView === 'pelanggaran' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#E7FBF0] text-[#05603A] border-[#05603A]/30'}`}>
                      Tertib
                    </span>
                  )}
                </button>

                {/* 3.3 Apresiasi & Prestasi */}
                <button
                  onClick={() => onNavigate('apresiasi')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'apresiasi'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Award className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Apresiasi & Prestasi</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'apresiasi' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Penghargaan Karakter Baik
                      </span>
                    </div>
                  </div>
                </button>

                {/* 3.4 Asesmen & AKD */}
                <button
                  onClick={() => onNavigate('asesmen-bk')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'asesmen-bk'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileCheck className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Asesmen & AKD</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'asesmen-bk' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Kebutuhan Siswa & Gaya Belajar
                      </span>
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* GROUP 4: Laporan & Pengaturan */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup('pengaturan')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#141418]/70 hover:text-[#141418] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#141418]" />
                <span>Laporan & Pengaturan</span>
              </div>
              {openGroups.pengaturan ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#52525B]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#52525B]" />
              )}
            </button>

            {openGroups.pengaturan && (
              <div className="pl-1.5 space-y-1 border-l-2 border-[#141418]/15 ml-2.5">
                {/* 4.1 Rekap Laporan */}
                <button
                  onClick={() => onNavigate('laporan-rekap')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'laporan-rekap'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileBarChart className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Rekap Laporan</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'laporan-rekap' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Laporan Berkala &amp; Ringkasan
                      </span>
                    </div>
                  </div>
                  <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ml-1 border ${currentView === 'laporan-rekap' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#FFF3CC] text-[#7A5300] border-[#7A5300]/30'}`}>
                    Dinas
                  </span>
                </button>

                {/* 4.1a Dokumen BK */}
                <button
                  onClick={() => onNavigate('pusat-berkas')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'dokumen-bk' || currentView === 'pusat-berkas' || currentView === 'studio-pdf'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Dokumen BK</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'dokumen-bk' || currentView === 'pusat-berkas' || currentView === 'studio-pdf' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Buat dan cetak rekap, laporan, dan surat
                      </span>
                    </div>
                  </div>
                </button>

                {/* 4.1b Evaluasi Program BK */}
                <button
                  onClick={() => onNavigate('evaluasi-bk')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'evaluasi-bk' || currentView === 'evaluasi-program' || currentView === 'evaluasi'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileCheck className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Evaluasi BK</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'evaluasi-bk' || currentView === 'evaluasi-program' || currentView === 'evaluasi' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Evaluasi Layanan &amp; Program
                      </span>
                    </div>
                  </div>
                </button>

                {/* 4.2 Integrasi Google */}
                <button
                  onClick={() => onNavigate('google-sync')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'google-sync'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Database className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">Integrasi Cloud</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'google-sync' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        Sinkronisasi Google & Firestore
                      </span>
                    </div>
                  </div>
                </button>

                {/* 4.2b Persetujuan Sekolah Baru (Hanya SUPER_ADMIN) */}
                {isUserSuperAdmin && (
                  <button
                    onClick={() => onNavigate('persetujuan-sekolah')}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                      currentView === 'persetujuan-sekolah'
                        ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                        : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Building2 className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-xs font-bold block leading-tight">Persetujuan Sekolah Baru</span>
                        <span className={`text-[10px] block leading-tight truncate ${currentView === 'persetujuan-sekolah' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                          Verifikasi &amp; Kelola Sekolah
                        </span>
                      </div>
                    </div>
                    {pendingSchoolReqCount > 0 ? (
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white border border-[#141418] shrink-0 ml-1">
                        {pendingSchoolReqCount}
                      </span>
                    ) : (
                      <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase shrink-0 ml-1 border ${
                        currentView === 'persetujuan-sekolah' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#FFF3CC] text-[#7A5300] border-[#7A5300]/30'
                      }`}>
                        Super
                      </span>
                    )}
                  </button>
                )}

                {/* 4.3 Pengaturan Akun & Profil */}
                <button
                  onClick={() => onNavigate('pengaturan')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                    currentView === 'pengaturan'
                      ? 'bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold'
                      : 'text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Settings className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold block leading-tight">{isUserAdmin ? 'Sistem & Hak Akses' : 'Pengaturan Profil'}</span>
                      <span className={`text-[10px] block leading-tight truncate ${currentView === 'pengaturan' ? 'text-[#3F3F46] font-semibold' : 'text-[#71717A]'}`}>
                        {isUserAdmin ? (pendingAccountsCount > 0 ? 'Persetujuan Guru & Hak Akses' : 'Kelola Akun & Rombel') : 'Data & Kata Sandi Akun'}
                      </span>
                    </div>
                  </div>
                  {pendingAccountsCount > 0 ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white border border-[#141418] shrink-0 ml-1">
                      {pendingAccountsCount} ACC
                    </span>
                  ) : isUserAdmin ? (
                    <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase shrink-0 ml-1 border ${
                      currentView === 'pengaturan' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#E8F0FF] text-[#141418] border-[#141418]/20'
                    }`}>
                      {roleDisplayLabel}
                    </span>
                  ) : (
                    <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase shrink-0 ml-1 border ${
                      currentView === 'pengaturan' ? 'bg-white text-[#141418] border-[#141418]' : 'bg-[#ECEAE2] text-[#141418] border-[#141418]/20'
                    }`}>
                      {roleDisplayLabel}
                    </span>
                  )}
                </button>

                {/* 4.4 Panduan Buku & Regulasi */}
                <button
                  onClick={() => setIsBskapModalOpen(true)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all text-[#141418] bg-[#FFFDF6] hover:bg-[#FFF4CC] cursor-pointer border-[1.4px] border-[#141418]/25"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BookOpen className="w-4 h-4 shrink-0 text-[#141418]" />
                    <div className="min-w-0 text-left">
                      <span className="text-xs font-bold block leading-tight">Panduan BK & PPKSP</span>
                      <span className="text-[10px] text-[#52525B] block leading-tight">Regulasi Kemendikbudristek</span>
                    </div>
                  </div>
                  <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-[#141418] text-white shrink-0 ml-1">
                    Terbaru
                  </span>
                </button>

                <button
                  onClick={() => setIsManualModalOpen(true)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all text-[#3F3F46] hover:bg-[#FFF4CC]/60 hover:text-[#141418] cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BookOpen className="w-4 h-4 shrink-0 text-[#141418]" />
                    <div className="min-w-0 text-left">
                      <span className="text-xs font-bold block leading-tight">Buku Panduan Aplikasi</span>
                      <span className="text-[10px] text-[#71717A] block leading-tight">Petunjuk Langkah Praktis</span>
                    </div>
                  </div>
                  <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-[#ECEAE2] text-[#141418] border border-[#141418]/20 shrink-0 ml-1">
                    PDF
                  </span>
                </button>
              </div>
            )}
          </div>
            </>
          )}
        </nav>

        {/* Action Area & Profiles */}
        <div className="border-t-2 border-[#141418]/15 pt-3.5 flex flex-col gap-1.5 px-1 mt-auto">
          {!isSuperAdminGlobalView && (
            <>
              <button
                onClick={() => setIsManualModalOpen(true)}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] border-[1.6px] border-[#141418] rounded-xl text-xs font-extrabold transition-all cursor-pointer active:scale-98"
                title="Buka panduan lengkap dan unduh PDF dokumentasi fitur"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Panduan Aplikasi (PDF)</span>
              </button>

              <button
                onClick={() => onNavigate('tambah-layanan')}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-[#141418] hover:bg-[#27272A] text-white border-[1.6px] border-[#141418] rounded-xl text-xs font-black transition-all shadow-[2px_2px_0px_#FFC224] cursor-pointer active:scale-98"
              >
                <PlusCircle className="w-4 h-4" />
                <span>+ Tambah Sesi Konseling</span>
              </button>
            </>
          )}

          {/* Selected Counselor display */}
          <button
            onClick={() => setIsProfileModalOpen(true)}
            className="flex items-center gap-2.5 py-2 px-2.5 bg-[#FFFDF6] hover:bg-[#FFF4CC]/60 rounded-xl border-[1.6px] border-[#141418] cursor-pointer transition-all text-left w-full active:scale-98"
            title="Klik untuk melihat dan mengubah profil akun Anda"
          >
            <div className="w-8 h-8 rounded-full overflow-hidden bg-[#FFC224] border-[1.5px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0 font-extrabold text-xs">
              {avatar ? (
                <img 
                  referrerPolicy="no-referrer" 
                  src={avatar} 
                  alt={activeCounselor.name} 
                  className="w-full h-full object-cover" 
                  onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                />
              ) : null}
              <span className="font-extrabold text-xs text-[#141418]">
                {safeDisplayName ? safeDisplayName.split(' ').slice(0, 2).map(n => n[0]).join('') : 'BK'}
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[11px] font-extrabold text-[#141418] truncate">
                {safeDisplayName}
              </p>
              {(activeCounselor.email || activeCounselor.username) && (
                <p className="text-[9px] text-[#52525B] truncate">
                  {activeCounselor.email || activeCounselor.username}
                </p>
              )}
              <span className={`inline-flex items-center text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border ${
                isSuperAdminGlobalView
                  ? 'bg-[#EEF3FF] text-[#141418] border-[#141418]/25'
                  : (isUserSuperAdmin ? effectiveActiveRole === 'admin_sekolah' : isUserAdmin)
                  ? 'bg-[#E8F0FF] text-[#143B9E] border-[#143B9E]/30'
                  : 'bg-[#FFF3CC] text-[#7A5300] border-[#7A5300]/30'
              }`}>
                Sedang aktif sebagai: {activeRoleShort}
              </span>
            </div>
          </button>

          <button
            onClick={onLogout}
            className="flex items-center gap-2 px-3 py-2 text-xs font-bold text-[#B42318] hover:bg-[#FFE5E0] rounded-xl transition-all cursor-pointer text-left w-full border border-transparent hover:border-[#B42318]/40"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Keluar / Logout</span>
          </button>
        </div>
      </aside>

      {/* Profil Saya Modal */}
      {isProfileModalOpen && (
        <div className="fixed inset-0 bg-[#141418]/60 z-[9999] backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200" id="profile-modal-overlay">
          <div className="bg-[#FAF9F5] rounded-3xl w-full max-w-md shadow-[4px_4px_0px_#141418] border-2 border-[#141418] overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]" id="profile-modal-container">
            {/* Modal Header with Dark Ink + Yellow Accent */}
            <div className="bg-[#141418] p-6 text-white relative shrink-0 border-b-2 border-[#141418]">
              <button 
                onClick={() => setIsProfileModalOpen(false)}
                className="absolute top-4 right-4 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-4">
                <div className="relative">
                  <div className="w-16 h-16 rounded-full bg-[#FFC224]/20 border-2 border-[#FFC224] flex items-center justify-center shadow-md overflow-hidden">
                    {avatar ? (
                      <img referrerPolicy="no-referrer" src={avatar} alt={name} className="w-full h-full object-cover" />
                    ) : (
                      <User className="w-8 h-8 font-bold text-white" />
                    )}
                  </div>
                  <div className="absolute -bottom-1 -right-1 bg-[#FFC224] text-[#141418] px-1.5 py-0.5 rounded-full text-[8px] border border-[#141418] font-extrabold uppercase">
                    {activeRoleShort}
                  </div>
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold tracking-tight truncate max-w-[240px]">{name || safeDisplayName}</h3>
                  <p className="text-[11px] text-white/75 mt-0.5 truncate max-w-[240px]">{activeCounselor.email || activeCounselor.username}</p>
                  <p className="text-[10px] text-[#FFC224] font-extrabold mt-1 truncate max-w-[240px]">Sedang aktif sebagai: {activeRoleShort}</p>
                </div>
              </div>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* STATUS & HAK AKSES BANNER */}
              <div className="p-3.5 bg-[#FFFDF6] border-[1.6px] border-[#141418] rounded-2xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#52525B]">
                    Tipe Akun Pengguna
                  </span>
                  {isUserSuperAdmin ? (
                    <span className="inline-flex items-center gap-1 text-[9px] font-black bg-[#FFF3CC] text-[#7A5300] px-2 py-0.5 rounded-full uppercase border border-[#141418]">
                      <ShieldCheck className="w-3 h-3" />
                      <span>SUPER ADMIN</span>
                    </span>
                  ) : isUserAdmin ? (
                    <span className="inline-flex items-center gap-1 text-[9px] font-black bg-[#E8F0FF] text-[#141418] px-2 py-0.5 rounded-full uppercase border border-[#141418]">
                      <ShieldCheck className="w-3 h-3" />
                      <span>ADMIN SEKOLAH</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[9px] font-black bg-[#FFC224] text-[#141418] px-2 py-0.5 rounded-full uppercase border border-[#141418]">
                      <ShieldAlert className="w-3 h-3" />
                      <span>GURU BK</span>
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-[#141418]">
                  {isUserSuperAdmin
                    ? 'Akses Global Pengelolaan Sekolah & Admin Sekolah (Tanpa Data Konseling Siswa)'
                    : isUserAdmin
                      ? 'Akses Penuh Seluruh Kelas di Sekolah Aktif'
                      : activeCounselor.allowedClasses.length > 0
                        ? `Kelas Bimbingan: ${activeCounselor.allowedClasses.join(', ')}`
                        : 'Seluruh Kelas'}
                </p>
                {!isUserAdmin && !isUserSuperAdmin && (
                  <p className="text-[10px] text-[#52525B] font-medium">
                    Hak akses kelas bimbingan diatur secara aman oleh Admin Sekolah.
                  </p>
                )}
              </div>

              {/* Profile Fields */}
              <div className="space-y-3.5">
                {/* Nama Lengkap */}
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#141418] mb-1">
                    Nama Lengkap & Gelar
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF6] border-[1.5px] border-[#141418]/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFC224]/50 focus:border-[#141418] transition-all font-sans text-[#141418]"
                    placeholder="Masukkan nama lengkap"
                  />
                </div>

                {/* NIP */}
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#141418] mb-1">
                    Nomor Induk Pegawai (NIP)
                  </label>
                  <input
                    type="text"
                    value={nip}
                    onChange={(e) => setNip(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF6] border-[1.5px] border-[#141418]/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFC224]/50 focus:border-[#141418] transition-all font-sans text-[#141418]"
                    placeholder="Contoh: NIP. 1993..."
                  />
                </div>

                {/* Email & No. HP */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-[#141418] mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF6] border-[1.5px] border-[#141418]/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFC224]/50 focus:border-[#141418] transition-all font-sans text-[#141418]"
                      placeholder="email@sekolah.sch.id"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-[#141418] mb-1">
                      No. WhatsApp
                    </label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF6] border-[1.5px] border-[#141418]/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFC224]/50 focus:border-[#141418] transition-all font-sans text-[#141418]"
                      placeholder="08123456789"
                    />
                  </div>
                </div>

                {/* Password / Kata Sandi */}
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#141418] mb-1">
                    Kata Sandi Akun
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 pr-10 py-2 text-xs font-semibold bg-[#FFFDF6] border-[1.5px] border-[#141418]/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFC224]/50 focus:border-[#141418] transition-all font-sans font-mono text-[#141418]"
                      placeholder="Ubah kata sandi baru"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#52525B] hover:text-[#141418] transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Class Configuration (Kelas Bimbingan / Binaan) - disembunyikan untuk SUPER_ADMIN */}
                {!isUserSuperAdmin && (
                <div className="pt-3 border-t border-[#141418]/15">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-black uppercase tracking-wider text-[#141418]">
                      Kelas Bimbingan / Binaan
                    </label>
                    <span className="text-[10px] text-[#7A5300] font-bold">Bebas Dikelola</span>
                  </div>
                  <input
                    type="text"
                    value={allowedClassesStr}
                    onChange={(e) => setAllowedClassesStr(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF6] border-[1.5px] border-[#141418]/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFC224]/50 focus:border-[#141418] transition-all font-sans text-[#141418]"
                    placeholder="Contoh: 7A, 7B, 7C atau 8A, 8B (Kosongkan jika semua kelas)"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <button
                      type="button"
                      onClick={() => setAllowedClassesStr('7A, 7B, 7C, 7D, 7E, 7F')}
                      className="px-2 py-0.5 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] rounded text-[10px] font-bold transition-colors cursor-pointer border border-[#141418]/30"
                    >
                      + Kelas 7
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllowedClassesStr('8A, 8B, 8C, 8D, 8E, 8F, 8G')}
                      className="px-2 py-0.5 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] rounded text-[10px] font-bold transition-colors cursor-pointer border border-[#141418]/30"
                    >
                      + Kelas 8
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllowedClassesStr('9A, 9B, 9C, 9D, 9E, 9F, 9G')}
                      className="px-2 py-0.5 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] rounded text-[10px] font-bold transition-colors cursor-pointer border border-[#141418]/30"
                    >
                      + Kelas 9
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllowedClassesStr('')}
                      className="px-2 py-0.5 bg-[#E7FBF0] hover:bg-[#CCF5DE] text-[#05603A] rounded text-[10px] font-bold transition-colors cursor-pointer border border-[#05603A]/35"
                    >
                      Semua Kelas (Akses Penuh)
                    </button>
                  </div>
                  <p className="text-[10px] text-[#52525B] mt-1">
                    Hanya siswa dari kelas binaan ini yang ditampilkan di layanan bimbingan & rekap Anda. Kosongkan untuk akses semua kelas.
                  </p>
                </div>
                )}
              </div>

              {/* Super Admin / School Admin Panel Quick Link */}
              {isUserSuperAdmin ? (
                <div className="pt-2 border-t border-[#141418]/15">
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileModalOpen(false);
                      onNavigate('persetujuan-sekolah');
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-[#FFF3CC] hover:bg-[#FFE9A3] border-[1.5px] border-[#141418] text-[#141418] rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                  >
                    <Building2 className="w-4 h-4 text-[#7A5300]" />
                    <span>Buka Dashboard Super Admin</span>
                  </button>
                </div>
              ) : isUserAdmin ? (
                <div className="pt-2 border-t border-[#141418]/15">
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileModalOpen(false);
                      onNavigate('pengaturan');
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-[#E8F0FF] hover:bg-[#DCE7FF] border-[1.5px] border-[#141418] text-[#141418] rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#143B9E]" />
                    <span>Buka Panel Manajemen Hak Akses Pengguna</span>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Action Footer */}
            <div className="p-6 border-t-2 border-[#141418]/15 flex items-center gap-2.5 shrink-0 bg-[#FFFDF6]">
              <button
                onClick={() => setIsProfileModalOpen(false)}
                type="button"
                className="flex-1 py-2 px-4 rounded-xl border-[1.6px] border-[#141418] hover:bg-[#ECEAE2] text-xs font-bold text-[#141418] bg-white transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={handleSaveProfile}
                type="button"
                className="flex-1 py-2 px-4 rounded-xl bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] text-xs font-extrabold transition-colors cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Manual & Features Documentation Modal */}
      <UserManualModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
      />

      {/* Panduan Juknis BSKAP 2022 Modal */}
      <PanduanBskap2022Modal
        isOpen={isBskapModalOpen}
        onClose={() => setIsBskapModalOpen(false)}
      />
    </>
  );
}

