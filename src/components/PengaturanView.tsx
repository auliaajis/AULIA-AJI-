import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { Counselor, Student, ActiveRoleMode } from '../types';
import { 
  getSchoolConfig, 
  saveSchoolConfig,
  deriveSchoolCode,
  normalizeSchoolCode,
  resetSchoolConfigToDefault, 
  getActiveSchoolId,
  setActiveSchoolId,
  sanitizeSchoolId,
  generateSchoolIdFromConfig,
  markManualSchoolIdentitySaved,
  getKopSuratSchoolName,
  SchoolConfig,
  PRESET_LOGOS
} from '../utils/schoolConfig';
import { initialViolations, initialServices, initialLogs, initialHomeVisits } from '../data/mockData';
import SchoolLogo from './SchoolLogo';
import KabupatenLogo from './KabupatenLogo';
import { getAutoJournalSettings, saveAutoJournalSettings, AutoJournalSettings } from '../utils/journalAutoLink';
import { purgeDummyData } from '../utils/purgeDummyData';
import { restoreOriginalUserData } from '../utils/multiSchoolMigration';
import { isAdministrator, getRoleDisplayLabel, isSchoolAdmin, getAssignedRombelList, getClassStudentCountMap, normalizeRombelCode } from '../utils/accessControl';
import { isSuperAdmin, getSafeUserDisplayName } from '../utils/superAdminConfig';
import { normalizeCanonicalClassName, compareClassNames, getNormalizedClassKey } from '../utils/classNormalizer';
import {
  buildSchoolClassGroups,
  useSchoolCustomClasses,
  addSchoolCustomClasses,
  renameSchoolClassAndStudents,
  deleteEmptySchoolCustomClass,
} from '../utils/schoolClasses';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../firebase';
import {
  exportArchiveViolationsAndServicesExcel,
  exportArchiveViolationsAndServicesCSV,
  readJsonFileAsync,
  parseBackupFilePreview,
  restoreBackupData,
  BackupPreviewResult,
  RestoreProgressInfo,
} from '../utils/backupRestore';
import { 
  updateAccountRequestInCloud, 
  listenToAccountRequests, 
  fetchAllPendingAccountRequestsFromCloud,
  saveBulkToFirestore,
  listenToPendingUsersQuery,
  listenToSchoolUsers,
  approveUserViaCloudFunction,
  rejectUserInFirestore,
  deleteUserInFirestore,
  updateUserDocInFirestore,
  registerUsernameAccountInFirestore,
  updateUserPasswordHashInFirestore,
  checkGlobalUsernameEmailConflict,
  formatTanggalPengajuan,
  syncSettingsToPengaturan,
  broadcastRealtimeChange,
  getCloudCollectionData,
  setCloudCollectionData,
  subscribeCloudCollection,
  checkSchoolExistsByNpsn,
  switchOrJoinSchoolSafely,
  UserAccountDoc
} from '../utils/firestoreSync';
import { normalizeUsername } from '../utils/passwordAuth';
import { 
  Save, 
  RotateCcw, 
  Building, 
  MapPin, 
  User, 
  ShieldAlert, 
  Upload, 
  Download,
  Trash2, 
  Image as ImageIcon, 
  Lightbulb,
  CheckCircle2,
  Mail,
  Plus,
  Search,
  Users,
  Settings,
  Check,
  X,
  Filter,
  CheckSquare,
  Info,
  Pencil,
  Database,
  Lock,
  Laptop,
  Layers,
  AlertTriangle,
  RefreshCw,
  UserCheck,
  UserX,
  Key,
  ShieldCheck,
  Phone,
  CheckCheck,
  Building2,
  ArrowRight,
  BookOpen,
  Gavel,
  FileSpreadsheet,
  ArrowLeft,
  Grid,
  LogOut,
  ChevronRight,
  FileText,
  Camera,
} from 'lucide-react';
import { generateUserManualPDF } from '../utils/userManualPdfGenerator';
import PengaturanTataTertibPelanggaran from './PengaturanTataTertibPelanggaran';
import ElingProfileSettingsCard from './ElingProfileSettingsCard';
import { applyLatestBkGuideConfig } from '../utils/violationRulesConfig';
import { PPKSP_2023_SOP } from '../data/juknisBskap2022';
import { showToast } from '../utils/toast';
import { isValidDeleteId, safeGuardMassDrop, generateUniqueId } from '../utils/safeDelete';

export interface WaliKelasConfig {
  class: string;
  name: string;
  email: string;
  phone?: string;
}

interface PengaturanViewProps {
  activeCounselor?: Counselor;
  allCounselors?: Counselor[];
  students?: Student[];
  onUpdateCounselor?: (counselor: Counselor) => void;
  onChangeCounselor?: (counselor: Counselor) => void;
  onCreateCounselor?: (counselor: Counselor) => void;
  onDeleteCounselor?: (id: string) => void;
  onResetToFreshSchool?: () => void;
  activeRole?: ActiveRoleMode;
  onSwitchActiveRole?: (role: ActiveRoleMode) => void;
  onNavigate?: (view: string) => void;
  onWorkspaceSwitched?: (info: { schoolId: string; npsn: string; schoolName: string }) => void;
  onLogout?: () => void;
}

export default function PengaturanView({
  activeCounselor,
  allCounselors = [],
  students = [],
  onUpdateCounselor,
  onChangeCounselor,
  onCreateCounselor,
  onDeleteCounselor,
  onResetToFreshSchool,
  activeRole,
  onSwitchActiveRole,
  onNavigate,
  onWorkspaceSwitched,
  onLogout
}: PengaturanViewProps) {
  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin ? (activeRole || 'guru_bk') : 'guru_bk';
  const isSuperAdminViewActive = isUserSuperAdmin && effectiveActiveRole === 'super_admin';
  const isUserAdmin = isAdministrator(activeCounselor, effectiveActiveRole);
  const activeRoleLabel = getRoleDisplayLabel(activeCounselor, effectiveActiveRole);

  const safeDisplayName = getSafeUserDisplayName(activeCounselor);
  const [config, setConfig] = useState<SchoolConfig>(() => getSchoolConfig());
  const rawCounselorSchool = String(activeCounselor?.schoolName || '').trim();
  const safeCounselorSchool =
    rawCounselorSchool && !rawCounselorSchool.toLowerCase().includes('global')
      ? rawCounselorSchool
      : '';
  const rawConfigSchool = String(config?.schoolName || '').trim();
  const safeConfigSchool =
    rawConfigSchool && !rawConfigSchool.toLowerCase().includes('global')
      ? rawConfigSchool
      : '';
  const activeSchoolIdResolved = activeCounselor?.schoolId || getActiveSchoolId();
  const { customClasses, isLoadingClasses, refreshClasses } = useSchoolCustomClasses(activeSchoolIdResolved);
  const schoolClassGroups = React.useMemo(
    () => buildSchoolClassGroups(students || [], customClasses, activeSchoolIdResolved),
    [students, customClasses, activeSchoolIdResolved]
  );

  // State khusus tab Pengaturan Kelas
  const [newCustomClassInput, setNewCustomClassInput] = useState('');
  const [quickRangeGrade, setQuickRangeGrade] = useState<'7' | '8' | '9'>('7');
  const [quickRangeStart, setQuickRangeStart] = useState('A');
  const [quickRangeEnd, setQuickRangeEnd] = useState('D');
  const [isSavingClassTab, setIsSavingClassTab] = useState(false);
  const [renamingClassLabel, setRenamingClassLabel] = useState<string | null>(null);
  const [renameClassValue, setRenameClassValue] = useState('');
  const [confirmDeleteClassLabel, setConfirmDeleteClassLabel] = useState<string | null>(null);

  const userSchoolLabel = safeCounselorSchool || safeConfigSchool || 'Sekolah Aktif';
  const activeRoleButtonText = isSuperAdminViewActive
    ? 'Super Admin - Global'
    : (isUserSuperAdmin ? effectiveActiveRole === 'admin_sekolah' : isUserAdmin)
    ? `Admin Sekolah - ${userSchoolLabel}`
    : `Guru BK - ${userSchoolLabel}`;

  const [activeTab, setActiveTab] = useState<'identitas' | 'kelas' | 'walikelas' | 'tata-tertib' | 'database' | 'akses' | 'otomatisasi' | 'profil' | 'database-personal' | 'panduan'>(() => {
    if (isSuperAdminViewActive) return 'profil';
    try {
      const stored = sessionStorage.getItem('bk_settings_subtab');
      if (stored) {
        sessionStorage.removeItem('bk_settings_subtab');
        return stored as any;
      }
    } catch (e) {}
    return 'profil';
  });

  useEffect(() => {
    const handleSwitchTab = (e: any) => {
      if (isSuperAdminViewActive) {
        setActiveTab('profil');
        return;
      }
      if (e?.detail?.tab) {
        setActiveTab(e.detail.tab);
      }
    };
    window.addEventListener('bk_switch_settings_tab', handleSwitchTab);
    return () => window.removeEventListener('bk_switch_settings_tab', handleSwitchTab);
  }, [isSuperAdminViewActive]);

  useEffect(() => {
    if (isSuperAdminViewActive && activeTab !== 'profil') {
      setActiveTab('profil');
    }
  }, [isSuperAdminViewActive]);

  const [pendingDeleteCounselor, setPendingDeleteCounselor] = useState<Counselor | null>(null);
  const [pendingRejectUser, setPendingRejectUser] = useState<any | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('Data pendaftaran belum lengkap / belum diverifikasi');
  const [pendingPermanentDeleteUser, setPendingPermanentDeleteUser] = useState<any | null>(null);
  const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);
  const [pendingPengaturanConfirm, setPendingPengaturanConfirm] = useState<{
    kind: 'approve-all' | 'db-mode' | 'purge-dummy' | 'reload-demo' | 'fresh-school' | 'delete-walikelas' | 'reset-walikelas' | 'clear-logo' | 'reset-school';
    title: string;
    message: string;
    confirmLabel: string;
    payload?: any;
  } | null>(null);

  // Personal Profile Edit Form states
  const [profileName, setProfileName] = useState(activeCounselor?.name || '');
  const [profileNip, setProfileNip] = useState(activeCounselor?.nip || '');
  const [profileRole, setProfileRole] = useState(activeCounselor?.jabatan || activeCounselor?.role || '');
  const [profileEmail, setProfileEmail] = useState(activeCounselor?.email || '');
  const [profilePhone, setProfilePhone] = useState(activeCounselor?.phone || '');
  
  // Class selection and filter mode states
  const [classFilterMode, setClassFilterMode] = useState<'all' | 'custom'>(() => {
    const assigned = getAssignedRombelList(activeCounselor);
    return assigned.length > 0 ? 'custom' : 'all';
  });

  const [selectedClassesList, setSelectedClassesList] = useState<string[]>(() => {
    return getAssignedRombelList(activeCounselor);
  });

  const [customClassInput, setCustomClassInput] = useState('');
  const [profileAllowedClasses, setProfileAllowedClasses] = useState<string>(() => {
    return getAssignedRombelList(activeCounselor).join(', ');
  });
  const [profileSaved, setProfileSaved] = useState(false);
  const [showEmptyRombelConfirm, setShowEmptyRombelConfirm] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  // State Modal Terkunci Ubah NPSN / Pindah Sekolah
  const [showNpsnSwitchModal, setShowNpsnSwitchModal] = useState(false);
  const [newNpsnInput, setNewNpsnInput] = useState('');
  const [isCheckingNpsn, setIsCheckingNpsn] = useState(false);
  const [npsnCheckResult, setNpsnCheckResult] = useState<{
    checkedNpsn: string;
    exists: boolean;
    schoolId: string;
    schoolName?: string;
  } | null>(null);
  const [npsnSwitchMode, setNpsnSwitchMode] = useState<'join' | 'create'>('join');
  const [newSchoolNameModalInput, setNewSchoolNameModalInput] = useState('');
  const [pindahConfirmText, setPindahConfirmText] = useState('');
  const [isSwitchingNpsn, setIsSwitchingNpsn] = useState(false);
  const [npsnModalError, setNpsnModalError] = useState<string | null>(null);

  const openNpsnSwitchModal = () => {
    setNewNpsnInput('');
    setNpsnCheckResult(null);
    setNpsnSwitchMode('join');
    setNewSchoolNameModalInput('');
    setPindahConfirmText('');
    setNpsnModalError(null);
    setShowNpsnSwitchModal(true);
  };

  const handleCheckNpsnInCloud = async () => {
    const clean = newNpsnInput.replace(/[^0-9a-zA-Z]/g, '').trim();
    if (clean.length < 4) {
      setNpsnModalError('Masukkan NPSN minimal 4 karakter terlebih dahulu.');
      return;
    }
    setNpsnModalError(null);
    setIsCheckingNpsn(true);
    try {
      const res = await checkSchoolExistsByNpsn(clean);
      setNpsnCheckResult({
        checkedNpsn: clean,
        exists: res.exists,
        schoolId: res.schoolId,
        schoolName: res.school?.schoolName
      });
      if (res.exists) {
        setNpsnSwitchMode('join');
      } else {
        setNpsnSwitchMode('create');
      }
    } catch (err: any) {
      setNpsnModalError(err?.message || 'Gagal memeriksa NPSN di Cloud Firestore.');
    } finally {
      setIsCheckingNpsn(false);
    }
  };

  const handleConfirmSwitchNpsn = async (e: React.FormEvent) => {
    e.preventDefault();
    setNpsnModalError(null);
    const clean = newNpsnInput.replace(/[^0-9a-zA-Z]/g, '').trim();
    if (clean.length < 4) {
      setNpsnModalError('NPSN baru minimal 4 karakter.');
      return;
    }
    if (pindahConfirmText.trim().toUpperCase() !== 'PINDAH SEKOLAH') {
      setNpsnModalError('Ketik tepat "PINDAH SEKOLAH" pada kolom konfirmasi untuk melanjutkan.');
      return;
    }
    if (npsnSwitchMode === 'join' && !npsnCheckResult?.exists) {
      setNpsnModalError('NPSN belum ditemukan di Cloud. Silakan cek NPSN terlebih dahulu atau pilih "Buat Sekolah Baru".');
      return;
    }
    if (npsnSwitchMode === 'create' && !newSchoolNameModalInput.trim()) {
      setNpsnModalError('Nama Sekolah Baru wajib diisi jika membuat sekolah baru.');
      return;
    }

    setIsSwitchingNpsn(true);
    try {
      const result = await switchOrJoinSchoolSafely({
        npsn: clean,
        schoolName: npsnSwitchMode === 'create' ? newSchoolNameModalInput.trim() : undefined,
        mode: npsnSwitchMode,
        activeCounselor
      });
      setConfig(result.config);
      if (activeCounselor && onUpdateCounselor) {
        onUpdateCounselor({
          ...activeCounselor,
          schoolId: result.schoolId,
          schoolNpsn: result.npsn,
          schoolName: result.schoolName
        });
      }
      onWorkspaceSwitched?.({
        schoolId: result.schoolId,
        npsn: result.npsn,
        schoolName: result.schoolName
      });
      setShowNpsnSwitchModal(false);
      showToast(
        `Berhasil pindah ke ${result.schoolName} (NPSN: ${result.npsn}). Data sekolah lama tetap aman dan bisa dipulihkan di menu Diagnosa Data.`,
        'success'
      );
    } catch (err: any) {
      setNpsnModalError(err?.message || 'Gagal berpindah sekolah.');
    } finally {
      setIsSwitchingNpsn(false);
    }
  };

  const classStudentCounts = React.useMemo(() => getClassStudentCountMap(students || []), [students]);

  // Modals for Username + Password account management
  const [passwordTargetUser, setPasswordTargetUser] = useState<{ uid: string; name: string; username?: string } | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [isSavingNewPassword, setIsSavingNewPassword] = useState(false);

  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [addUserName, setAddUserName] = useState('');
  const [addUserUsername, setAddUserUsername] = useState('');
  const [addUserPassword, setAddUserPassword] = useState('');
  const [addUserRole, setAddUserRole] = useState<'GURU_BK' | 'ADMIN_SEKOLAH'>('GURU_BK');
  const [addUserJabatan, setAddUserJabatan] = useState('Guru Pembimbing BK');
  const [addUserNip, setAddUserNip] = useState('');
  const [addUserClasses, setAddUserClasses] = useState('');
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  // Distinct classes strictly owned by this school (students + admin-created classes)
  const detectedClasses = schoolClassGroups.allLabels;

  const handleToggleClassSelect = (cls: string) => {
    const cleanCls = cls.trim().toUpperCase();
    setSelectedClassesList(prev => {
      const exists = prev.includes(cleanCls);
      const updated = exists ? prev.filter(c => c !== cleanCls) : [...prev, cleanCls];
      setProfileAllowedClasses(updated.join(', '));
      return updated;
    });
  };

  const handleSelectAllGrade = (gradePrefix: string) => {
    const matched = detectedClasses.filter(c => c.startsWith(gradePrefix));
    setSelectedClassesList(prev => {
      const combined = Array.from(new Set([...prev, ...matched]));
      setProfileAllowedClasses(combined.join(', '));
      return combined;
    });
  };

  const handleSelectAllClasses = () => {
    setSelectedClassesList(detectedClasses);
    setProfileAllowedClasses(detectedClasses.join(', '));
  };

  const handleClearSelectedClasses = () => {
    setSelectedClassesList([]);
    setProfileAllowedClasses('');
  };

  const handleAddCustomClass = () => {
    if (!customClassInput.trim()) return;
    const clean = customClassInput.trim().toUpperCase().replace(/kelas\s*/i, '');
    if (!selectedClassesList.includes(clean)) {
      const updated = [...selectedClassesList, clean];
      setSelectedClassesList(updated);
      setProfileAllowedClasses(updated.join(', '));
    }
    setCustomClassInput('');
  };

  const handleApplyPresetLogo = (key: 'bk_custom_kabupaten_logo' | 'bk_custom_school_logo', dataUrl: string, name: string) => {
    localStorage.setItem(key, dataUrl);
    if (key === 'bk_custom_kabupaten_logo') {
      setConfig(prev => ({ ...prev, customKabupatenLogo: dataUrl }));
      setHasCustomKabupatenLogo(true);
    } else {
      setConfig(prev => ({ ...prev, customSchoolLogo: dataUrl }));
      setHasCustomSchoolLogo(true);
    }
    saveSchoolConfig({
      ...config,
      [key === 'bk_custom_kabupaten_logo' ? 'customKabupatenLogo' : 'customSchoolLogo']: dataUrl
    });
    window.dispatchEvent(new Event('logo-update'));
    window.dispatchEvent(new Event('storage'));
    setUploadFeedback(`Berhasil menerapkan ${name} sebagai logo resmi.`);
    setTimeout(() => setUploadFeedback(null), 3000);
  };

  useEffect(() => {
    if (activeCounselor) {
      setProfileName(activeCounselor.name);
      setProfileNip(activeCounselor.nip);
      setProfileRole(activeCounselor.jabatan || activeCounselor.role);
      setProfileEmail(activeCounselor.email || '');
      setProfilePhone(activeCounselor.phone || '');
      
      const assigned = getAssignedRombelList(activeCounselor);
      setProfileAllowedClasses(assigned.join(', '));
      setShowEmptyRombelConfirm(false);

      if (assigned.length === 0) {
        setClassFilterMode('all');
        setSelectedClassesList([]);
      } else {
        setClassFilterMode('custom');
        setSelectedClassesList(assigned);
      }
    }
  }, [activeCounselor]);

  // 3 Tab state for account management: [Menunggu (X)] [Aktif] [Ditolak] - Default buka di [Menunggu]
  const [userAccountTab, setUserAccountTab] = useState<'pending' | 'active' | 'rejected'>('pending');

  const [realtimeSchoolUsers, setRealtimeSchoolUsers] = useState<{
    pending: UserAccountDoc[];
    active: UserAccountDoc[];
    rejected: UserAccountDoc[];
    all: UserAccountDoc[];
  }>({
    pending: [],
    active: [],
    rejected: [],
    all: []
  });

  // Real-time Firestore onSnapshot listener for users collection (School Admin / Dual Role Sekolah mode)
  useEffect(() => {
    if (!isUserAdmin || isSuperAdminViewActive) {
      setRealtimeSchoolUsers({ pending: [], active: [], rejected: [], all: [] });
      return;
    }

    const schoolIdAdmin = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();

    const unsubPending = listenToPendingUsersQuery(schoolIdAdmin, (pendingUsers) => {
      setRealtimeSchoolUsers(prev => ({
        ...prev,
        pending: pendingUsers
      }));
    });

    const unsubAll = listenToSchoolUsers(schoolIdAdmin, (res) => {
      setRealtimeSchoolUsers(res);
    });

    return () => {
      unsubPending();
      unsubAll();
    };
  }, [config.schoolId, isUserAdmin, isSuperAdminViewActive]);

  const [isRefreshingPendingCloud, setIsRefreshingPendingCloud] = useState(false);
  const handleRefreshCloudPending = async () => {
    setIsRefreshingPendingCloud(true);
    try {
      const fresh = await fetchAllPendingAccountRequestsFromCloud();
      // Also update local cache
    } catch (e) {
      console.warn('Failed to refresh pending accounts from cloud:', e);
    } finally {
      setTimeout(() => setIsRefreshingPendingCloud(false), 500);
    }
  };

  const allPendingCounselors = React.useMemo(() => {
    const map = new Map<string, Counselor>();
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const curNpsn = (config.npsn || '').replace(/[^0-9a-zA-Z]/g, '');

    const isForThisSchool = (c: any) => {
      if (!c) return false;
      const cSchoolId = c.schoolId ? sanitizeSchoolId(c.schoolId) : '';
      const cNpsn = c.schoolNpsn ? String(c.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
      if (cSchoolId === curSchoolId || (cNpsn && curNpsn && cNpsn === curNpsn)) return true;
      if (!cSchoolId && !cNpsn && curSchoolId === 'sch_20320262') return true;
      return false;
    };

    try {
      const cached = localStorage.getItem('bk_all_account_requests');
      if (cached) {
        const parsed: Counselor[] = JSON.parse(cached);
        parsed
          .filter(c => c.approvalStatus === 'pending' && isForThisSchool(c))
          .forEach(c => map.set(c.id, c));
      }
    } catch (e) {}
    (allCounselors || []).filter(c => c.approvalStatus === 'pending' && isForThisSchool(c)).forEach(c => map.set(c.id, c));
    (realtimeSchoolUsers.pending || []).forEach(u => {
      const cObj: Counselor = {
        id: u.uid || u.id || '',
        name: u.name || u.displayName || 'Guru BK',
        nip: u.nip || '-',
        role: u.role || 'Guru Pembimbing BK',
        email: u.email || '',
        username: u.username || '',
        avatar: u.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=120',
        allowedClasses: Array.isArray(u.allowedClasses) ? u.allowedClasses : [],
        approvalStatus: 'pending'
      };
      map.set(cObj.id, cObj);
    });
    return Array.from(map.values());
  }, [allCounselors, realtimeSchoolUsers.pending, config.schoolId, config.npsn]);

  const counselorsInCurrentSchoolTable = React.useMemo(() => {
    const map = new Map<string, Counselor>();
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const curNpsn = (config.npsn || '').replace(/[^0-9a-zA-Z]/g, '');

    (allCounselors || []).forEach(c => {
      if (!c) return;
      const cSchoolId = c.schoolId ? sanitizeSchoolId(c.schoolId) : '';
      const cNpsn = c.schoolNpsn ? String(c.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
      if (cSchoolId !== curSchoolId && !(cNpsn && curNpsn && cNpsn === curNpsn)) {
        if (!(!cSchoolId && !cNpsn && curSchoolId === 'sch_20320262')) return;
      }
      map.set(c.uid || c.id, c);
    });

    (realtimeSchoolUsers.all || []).forEach(u => {
      const uid = u.uid || u.id || '';
      if (!uid) return;
      map.set(uid, {
        id: uid,
        uid,
        name: u.name || u.displayName || 'Guru BK',
        nip: u.nip || '-',
        role: u.role || 'guru',
        jabatan: u.jabatan || (u.role === 'admin' ? 'Koordinator BK & Administrator Sekolah' : 'Guru Pembimbing BK'),
        email: u.email || '',
        phone: u.phone || '',
        username: u.username || (u.email ? u.email.split('@')[0] : ''),
        avatar: u.avatar || '',
        allowedClasses: Array.isArray(u.allowedClasses) ? u.allowedClasses : [],
        isApproved: u.isApproved === true,
        status: u.status || (u.isApproved ? 'active' : 'pending'),
        approvalStatus: u.approvalStatus || (u.status === 'rejected' ? 'rejected' : u.isApproved ? 'approved' : 'pending'),
        isBlocked: u.isBlocked === true,
        schoolId: u.schoolId || curSchoolId,
        schoolName: u.schoolName || config.schoolName || '',
        schoolNpsn: u.schoolNpsn || curNpsn
      });
    });

    return Array.from(map.values());
  }, [allCounselors, realtimeSchoolUsers.all, config.schoolId, config.npsn, config.schoolName]);

  const commitProfileSave = (parsedClasses: string[]) => {
    const cleanList = Array.from(
      new Set(parsedClasses.map(c => normalizeRombelCode(c)).filter(Boolean))
    );
    if (activeCounselor && onUpdateCounselor) {
      onUpdateCounselor({
        ...activeCounselor,
        name: profileName.trim(),
        nip: profileNip.trim(),
        jabatan: profileRole.trim() || activeCounselor.jabatan || 'Guru Pembimbing BK',
        email: profileEmail.trim(),
        phone: profilePhone.trim(),
        allowedClasses: cleanList,
        assignedClassIds: cleanList,
        assignedRombel: cleanList
      });
      if (cleanList.length > 0) {
        localStorage.setItem('bk_filter_scope_pref', 'assigned');
      } else {
        localStorage.setItem('bk_filter_scope_pref', 'all');
      }
      window.dispatchEvent(new Event('storage'));
      setShowEmptyRombelConfirm(false);
      setProfileSaved(true);
      showToast('Profil akun & rombel ampu berhasil disimpan ke Firestore.', 'success');
      setTimeout(() => setProfileSaved(false), 3000);
    }
  };

  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);

  const handleProfilePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeCounselor || !onUpdateCounselor) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file gambar (JPG, PNG, atau WebP).', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('Ukuran foto maksimal 10 MB.', 'error');
      return;
    }

    setIsProcessingPhoto(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Canvas tidak tersedia');
          }
          const srcMin = Math.min(img.width, img.height);
          const sx = (img.width - srcMin) / 2;
          const sy = (img.height - srcMin) / 2;
          ctx.drawImage(img, sx, sy, srcMin, srcMin, 0, 0, size, size);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
          onUpdateCounselor({
            ...activeCounselor,
            avatar: dataUrl,
          });
          showToast('Foto profil berhasil diperbarui.', 'success');
        } catch {
          showToast('Gagal memproses foto profil.', 'error');
        } finally {
          setIsProcessingPhoto(false);
        }
      };
      img.onerror = () => {
        setIsProcessingPhoto(false);
        showToast('Gambar tidak dapat dibaca.', 'error');
      };
      img.src = String(reader.result || '');
    };
    reader.onerror = () => {
      setIsProcessingPhoto(false);
      showToast('Gagal membaca file foto.', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveProfilePhoto = () => {
    if (!activeCounselor || !onUpdateCounselor) return;
    onUpdateCounselor({
      ...activeCounselor,
      avatar: '',
    });
    showToast('Foto profil dihapus. Inisial ditampilkan kembali.', 'info');
  };

  const handleSavePersonalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) {
      showToast('Nama tidak boleh kosong.', 'error');
      return;
    }
    const cleanNextEmail = profileEmail.trim().toLowerCase();
    const currentEmail = String(activeCounselor?.email || '').trim().toLowerCase();
    if (cleanNextEmail && cleanNextEmail !== currentEmail) {
      const dup = await checkGlobalUsernameEmailConflict({
        email: cleanNextEmail,
        excludeUid: activeCounselor?.uid || activeCounselor?.id
      });
      if (dup.emailTaken) {
        showToast('Email ini sudah dipakai akun lain di ELING BK. Gunakan email lain.', 'error');
        return;
      }
    }
    let parsedClasses: string[] = [];
    if (classFilterMode === 'all') {
      parsedClasses = [];
    } else {
      parsedClasses = selectedClassesList.length > 0
        ? selectedClassesList
        : profileAllowedClasses
            .split(/[,;\s]+/)
            .map(c => normalizeRombelCode(c))
            .filter(Boolean);
    }

    if (
      parsedClasses.length === 0 &&
      (effectiveActiveRole === 'guru_bk' || classFilterMode === 'custom') &&
      !showEmptyRombelConfirm
    ) {
      setShowEmptyRombelConfirm(true);
      return;
    }

    commitProfileSave(parsedClasses);
  };

  const handleSendMyPasswordReset = async () => {
    const targetEmail = (profileEmail || activeCounselor?.email || auth.currentUser?.email || '').trim();
    if (!targetEmail) {
      showToast('Email akun belum diisi.', 'error');
      return;
    }
    setIsSendingResetEmail(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      showToast(`Tautan ubah kata sandi telah dikirim ke ${targetEmail}.`, 'success');
    } catch (err: any) {
      showToast('Gagal mengirim email reset kata sandi: ' + (err?.message || err), 'error');
    } finally {
      setIsSendingResetEmail(false);
    }
  };
  const [autoJournalSettings, setAutoJournalSettings] = useState<AutoJournalSettings>(() => {
    return getAutoJournalSettings();
  });

  const handleToggleAutoJournal = (key: keyof AutoJournalSettings, val: boolean) => {
    const updated = { ...autoJournalSettings, [key]: val };
    setAutoJournalSettings(updated);
    saveAutoJournalSettings(updated);
  };
  const [dbMode, setDbMode] = useState<'shared' | 'isolated'>(() => {
    return (localStorage.getItem('bk_database_mode') as 'shared' | 'isolated') || 'shared';
  });
  const [threshold, setThreshold] = useState<number>(() => {
    const saved = localStorage.getItem('bk_email_threshold');
    return saved ? parseInt(saved) || 20 : 20;
  });

  const [importingData, setImportingData] = useState<any | null>(null);
  const [importPreview, setImportPreview] = useState<BackupPreviewResult | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [isReadingImportFile, setIsReadingImportFile] = useState(false);
  const [isRestoringImport, setIsRestoringImport] = useState(false);
  const [importProgress, setImportProgress] = useState<RestoreProgressInfo | null>(null);
  const [importStatusBanner, setImportStatusBanner] = useState<{
    type: 'loading' | 'success' | 'warning' | 'error';
    text: string;
    details?: string[];
  } | null>(null);

  // Counselor Account Manager states (Firestore users/{uid})
  const [editingCounselorId, setEditingCounselorId] = useState<string | null>(null);
  const [editCName, setEditCName] = useState('');
  const [editCNip, setEditCNip] = useState('');
  const [editCRole, setEditCRole] = useState<'GURU_BK' | 'ADMIN_SEKOLAH'>('GURU_BK');
  const [editCJabatan, setEditCJabatan] = useState('');
  const [editCEmail, setEditCEmail] = useState('');
  const [editCClasses, setEditCClasses] = useState('');

  const handleSaveCounselorEdit = async () => {
    if (!editCName.trim()) {
      showToast('Nama lengkap tidak boleh kosong.', 'error');
      return;
    }
    if (!isUserAdmin && editingCounselorId !== activeCounselor?.id) {
      showToast('Akses Ditolak: Hanya Admin Sekolah yang berhak mengedit akun lain.', 'error');
      return;
    }

    const parsedClasses = editCClasses
      .split(',')
      .map(cl => cl.trim().toUpperCase())
      .filter(cl => cl.length > 0);

    const target = counselorsInCurrentSchoolTable.find(c => (c.uid || c.id) === editingCounselorId);
    if (target) {
      const uid = target.uid || target.id;
      const nextRole = isUserAdmin ? editCRole : (target.role || 'GURU_BK');
      const isNextSchoolAdmin = nextRole === 'ADMIN_SEKOLAH';
      try {
        await updateUserDocInFirestore(uid, {
          name: editCName.trim(),
          nip: editCNip.trim() || '-',
          role: nextRole,
          jabatan: editCJabatan.trim() || (isNextSchoolAdmin ? 'Admin Sekolah / Koordinator BK' : 'Guru Pembimbing BK'),
          email: editCEmail.trim() || target.email,
          allowedClasses: parsedClasses
        });
        if (onUpdateCounselor) {
          onUpdateCounselor({
            ...target,
            name: editCName.trim(),
            nip: editCNip.trim() || '-',
            role: nextRole,
            jabatan: editCJabatan.trim() || (isNextSchoolAdmin ? 'Admin Sekolah / Koordinator BK' : 'Guru Pembimbing BK'),
            email: editCEmail.trim() || target.email,
            allowedClasses: parsedClasses
          });
        }
        setEditingCounselorId(null);
        showToast('Data akun guru BK berhasil diperbarui di Firestore.', 'success');
      } catch (err: any) {
        showToast('Gagal memperbarui akun: ' + (err?.message || err), 'error');
      }
    }
  };

  const handleToggleUserRole = async (c: Counselor) => {
    if (!isUserAdmin) {
      showToast('Akses Ditolak: Hanya Admin Sekolah yang dapat mengubah role.', 'error');
      return;
    }
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const targetSchoolId = c.schoolId ? sanitizeSchoolId(c.schoolId) : '';
    if (!isSuperAdmin(activeCounselor) && targetSchoolId && targetSchoolId !== curSchoolId) {
      showToast('Akses Ditolak: Anda hanya dapat mengelola guru dari sekolah Anda sendiri.', 'error');
      return;
    }
    const uid = c.uid || c.id;
    if (uid === activeCounselor?.id) {
      showToast('Anda tidak dapat menurunkan role akun Anda sendiri.', 'error');
      return;
    }
    const nextRole = isSchoolAdmin(c) ? 'GURU_BK' : 'ADMIN_SEKOLAH';
    try {
      await updateUserDocInFirestore(uid, {
        role: nextRole,
        jabatan: nextRole === 'ADMIN_SEKOLAH' ? 'Admin Sekolah / Koordinator BK' : 'Guru Pembimbing BK'
      });
      if (onUpdateCounselor) {
        onUpdateCounselor({ ...c, role: nextRole });
      }
      showToast(`Role "${c.name}" diubah menjadi ${nextRole === 'ADMIN_SEKOLAH' ? 'ADMIN SEKOLAH' : 'GURU BK'}.`, 'success');
    } catch (err: any) {
      showToast('Gagal mengubah role: ' + (err?.message || err), 'error');
    }
  };

  const handleToggleBlockUser = async (c: Counselor) => {
    if (!isUserAdmin) {
      showToast('Akses Ditolak: Hanya Administrator BK yang dapat menonaktifkan akun.', 'error');
      return;
    }
    const uid = c.uid || c.id;
    if (uid === activeCounselor?.id) {
      showToast('Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.', 'error');
      return;
    }
    const isBlocked = !c.isBlocked;
    try {
      await updateUserDocInFirestore(uid, { isBlocked });
      if (onUpdateCounselor) {
        onUpdateCounselor({ ...c, isBlocked });
      }
      showToast(`Akun "${c.name}" berhasil ${isBlocked ? 'dinonaktifkan' : 'diaktifkan kembali'}.`, 'success');
    } catch (err: any) {
      showToast('Gagal mengubah status akun: ' + (err?.message || err), 'error');
    }
  };

  const handleDeleteUser = (c: Counselor) => {
    if (!isUserAdmin) {
      showToast('Akses Ditolak: Hanya Administrator BK yang dapat menghapus akun.', 'error');
      return;
    }
    if ((c.uid || c.id) === activeCounselor?.id) {
      showToast('Anda tidak dapat menghapus akun Anda sendiri yang sedang digunakan.', 'error');
      return;
    }
    setPendingPermanentDeleteUser(c);
  };

  const handleApproveCounselor = async (c: any) => {
    if (!isUserAdmin) {
      showToast('Akses Ditolak: Hanya Administrator BK yang berhak menyetujui pendaftaran akun.', 'error');
      return;
    }
    const uid = c.uid || c.id;
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const targetSchoolId = c.schoolId ? sanitizeSchoolId(c.schoolId) : '';
    if (!isSuperAdmin(activeCounselor) && targetSchoolId && targetSchoolId !== curSchoolId) {
      showToast('Akses Ditolak: Guru ini terdaftar di sekolah lain dan hanya dapat disetujui Admin sekolah tersebut.', 'error');
      return;
    }

    try {
      await approveUserViaCloudFunction(uid, curSchoolId, activeCounselor?.id);

      const updated: Counselor = {
        id: uid,
        uid,
        name: c.name || c.displayName || 'Guru BK',
        allowedClasses: Array.isArray(c.allowedClasses) ? c.allowedClasses : [],
        role: c.role || 'guru_bk',
        jabatan: c.jabatan || 'Guru Pembimbing BK',
        nip: c.nip || '-',
        email: c.email || '',
        username: c.username || '',
        avatar: c.avatar || '',
        isApproved: true,
        isActive: true,
        status: 'active',
        approvalStatus: 'approved',
        approvedAt: new Date().toISOString(),
        approvedBy: activeCounselor?.name || 'Administrator BK',
        isBlocked: false,
        schoolId: curSchoolId,
        schoolName: config.schoolName
      };

      if (onUpdateCounselor) {
        onUpdateCounselor(updated);
      }
      updateAccountRequestInCloud(updated).catch(console.warn);

      showToast(`Akun "${updated.name}" telah disetujui dan dapat login sekarang.`, 'success');
    } catch (err: any) {
      showToast('Gagal menyetujui akun: ' + (err?.message || err), 'error');
    }
  };

  const handleRejectCounselor = (c: any) => {
    if (!isUserAdmin) {
      showToast('Akses Ditolak: Hanya Administrator BK yang berhak menolak pendaftaran akun.', 'error');
      return;
    }
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const targetSchoolId = c.schoolId ? sanitizeSchoolId(c.schoolId) : '';
    if (!isSuperAdmin(activeCounselor) && targetSchoolId && targetSchoolId !== curSchoolId) {
      showToast('Akses Ditolak: Anda hanya dapat mengelola guru dari sekolah Anda sendiri.', 'error');
      return;
    }
    setRejectReasonInput('Data pendaftaran belum lengkap / belum diverifikasi');
    setPendingRejectUser(c);
  };

  const confirmRejectCounselor = async () => {
    if (!pendingRejectUser) return;
    const c = pendingRejectUser;
    const uid = c.uid || c.id;
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const reason = rejectReasonInput.trim() || 'Ditolak oleh Administrator BK';
    setPendingRejectUser(null);

    try {
      await rejectUserInFirestore(uid, curSchoolId, reason);

      const updated: Counselor = {
        id: uid,
        uid,
        name: c.name || c.displayName || 'Guru BK',
        allowedClasses: Array.isArray(c.allowedClasses) ? c.allowedClasses : [],
        role: c.role || 'guru_bk',
        jabatan: c.jabatan || 'Guru Pembimbing BK',
        nip: c.nip || '-',
        avatar: c.avatar || '',
        isApproved: false,
        isActive: false,
        status: 'rejected',
        approvalStatus: 'rejected',
        rejectionReason: reason,
        isBlocked: true,
        schoolId: curSchoolId
      };
      if (onUpdateCounselor) {
        onUpdateCounselor(updated);
      }
      updateAccountRequestInCloud(updated).catch(console.warn);

      showToast(`Permintaan pendaftaran akun "${c.name || c.email}" telah ditolak.`, 'info');
    } catch (err: any) {
      showToast('Gagal menolak akun: ' + (err?.message || err), 'error');
    }
  };

  const confirmPermanentDeleteUser = async () => {
    if (!pendingPermanentDeleteUser) return;
    const target = pendingPermanentDeleteUser;
    const uid = target.uid || target.id;
    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
    const targetSchoolId = target.schoolId ? sanitizeSchoolId(target.schoolId) : '';
    if (!isSuperAdmin(activeCounselor) && targetSchoolId && targetSchoolId !== curSchoolId) {
      setPendingPermanentDeleteUser(null);
      showToast('Akses Ditolak: Anda hanya dapat menghapus akun guru dari sekolah Anda sendiri.', 'error');
      return;
    }
    setPendingPermanentDeleteUser(null);
    try {
      await deleteUserInFirestore(uid);
      if (allCounselors.some(c => c.id === uid) && allCounselors.length > 1 && onDeleteCounselor) {
        onDeleteCounselor(uid);
      }
      showToast(`Akun "${target.name || target.email || uid}" telah dihapus dari sistem.`, 'success');
    } catch (err: any) {
      showToast('Gagal menghapus akun: ' + (err?.message || err), 'error');
    }
  };

  const handleApproveAllPending = () => {
    if (!isUserAdmin) return;
    if (allPendingCounselors.length === 0) return;

    setPendingPengaturanConfirm({
      kind: 'approve-all',
      title: 'Setujui Semua Pendaftaran?',
      message: `Setujui (ACC) sekaligus ${allPendingCounselors.length} permintaan pendaftaran akun guru baru?`,
      confirmLabel: 'Ya, Setujui Semua',
    });
  };

  const handleToggleDbMode = (mode: 'shared' | 'isolated') => {
    if (mode === dbMode) return;
    const message = mode === 'isolated'
      ? 'Aktifkan Isolasi Database (mandiri per akun)? Halaman akan dimuat ulang untuk menerapkan ruang penyimpanan terpisah.'
      : 'Kembalikan ke Database Bersama untuk seluruh akun di browser ini? Halaman akan dimuat ulang.';
    setPendingPengaturanConfirm({
      kind: 'db-mode',
      title: 'Ubah Mode Database',
      message,
      confirmLabel: 'Ya, Terapkan',
      payload: mode,
    });
  };

  const [isPurging, setIsPurging] = useState(false);

  const handlePurgeDummyData = () => {
    setPendingPengaturanConfirm({
      kind: 'purge-dummy',
      title: 'Bersihkan Data Bawaan',
      message: 'Bersihkan data bawaan contoh dari penyimpanan? Data buatan Anda sendiri tetap aman.',
      confirmLabel: 'Ya, Bersihkan',
    });
  };

  const handleExportDatabase = () => {
    try {
      const keysToExport = [
        'bk_students',
        'bk_violations',
        'bk_services',
        'bk_logs',
        'bk_database_mode',
        'bk_walikelas_config',
        'bk_school_config',
        'bk_email_threshold',
        'bk_attendance_history',
        'bk_parent_summons',
        'bk_daily_journals',
        'bk_home_visits'
      ];
      
      const backupData: Record<string, string | null> = {};
      const activeCounselorId = activeCounselor?.id || 'user';
      const isIsolated = localStorage.getItem('bk_database_mode') === 'isolated';

      keysToExport.forEach(key => {
        if (isIsolated && [
          'bk_students', 'bk_violations', 'bk_services', 'bk_logs', 
          'bk_attendance_history', 'bk_parent_summons', 'bk_daily_journals', 'bk_home_visits'
        ].includes(key)) {
          const isolatedKey = `${key}_${activeCounselorId}`;
          backupData[isolatedKey] = localStorage.getItem(isolatedKey);
        } else {
          backupData[key] = localStorage.getItem(key);
        }
      });

      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData, null, 2));
      const downloadAnchor = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `Backup_Database_BK_${activeCounselorId}_${dateStr}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    } catch (error) {
      showToast('Gagal mengekspor database: ' + error, 'error');
    }
  };

  const handleExportArchiveExcel = () => {
    try {
      const result = exportArchiveViolationsAndServicesExcel(activeCounselor);
      showToast(
        `Berhasil ekspor arsip Excel: ${result.violationsCount} catatan pelanggaran & ${result.servicesCount} layanan BK.`,
        'success'
      );
    } catch (error) {
      showToast('Gagal mengekspor arsip Excel: ' + error, 'error');
    }
  };

  const handleExportArchiveCSV = () => {
    try {
      const result = exportArchiveViolationsAndServicesCSV(activeCounselor);
      showToast(
        `Berhasil ekspor arsip CSV (${result.totalRows} baris, ${result.sizeLabel}).`,
        'success'
      );
    } catch (error) {
      showToast('Gagal mengekspor arsip CSV: ' + error, 'error');
    }
  };

  const handleImportDatabase = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsReadingImportFile(true);
    setImportProgress(null);
    setImportPreview(null);
    setImportingData(null);
    setImportStatusBanner({
      type: 'loading',
      text: `Memulihkan data... Membaca & memvalidasi file "${file.name}"`,
    });

    try {
      const rawText = await readJsonFileAsync(file);
      const preview = parseBackupFilePreview(rawText);
      if (!preview.valid || !preview.payload) {
        const msg = preview.error || 'File JSON tidak valid';
        setImportStatusBanner({ type: 'error', text: msg });
        showToast(msg, 'error');
        return;
      }

      setImportPreview(preview);
      setImportingData(preview.payload);
      setImportStatusBanner(null);
      setShowImportModal(true);
    } catch (err: any) {
      const msg = err?.message || 'File JSON tidak valid';
      setImportStatusBanner({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setIsReadingImportFile(false);
      e.target.value = '';
    }
  };

  const executeImportRestore = async (mode: 'merge' | 'replace') => {
    if (!importPreview?.valid || !importPreview.payload) return;

    setIsRestoringImport(true);
    setImportProgress({
      processed: 0,
      total: importPreview.counts.totalRecords,
      currentLabel: 'Memulai pemulihan data ke Firestore...',
      failedCount: 0,
    });
    setImportStatusBanner({
      type: 'loading',
      text: 'Memulihkan data...',
    });

    try {
      const res = await restoreBackupData(importPreview.payload, mode, activeCounselor, {
        onProgress: (progress) => setImportProgress(progress),
      });

      setShowImportModal(false);
      setImportingData(null);
      setImportPreview(null);

      const bannerType =
        res.failedCount > 0 || !res.cloudSynced ? 'warning' : 'success';

      setImportStatusBanner({
        type: bannerType,
        text: res.summaryText,
        details: [
          res.cloudSynced
            ? 'Data telah disimpan ke Cloud Firestore dan tampilan aplikasi otomatis diperbarui.'
            : `Sebagian/semua data dipulihkan lokal. Catatan Cloud: ${res.cloudError || 'Gagal sinkron ke Firestore'}.`,
          ...res.errors.slice(0, 5),
        ],
      });

      showToast(res.summaryText, bannerType === 'warning' ? 'warning' : 'success');
    } catch (err: any) {
      const msg = `Gagal memulihkan data: ${err?.message || String(err)}`;
      setImportStatusBanner({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setIsRestoringImport(false);
    }
  };

  const handleApplyMergeImport = () => {
    void executeImportRestore('merge');
  };

  const handleApplyOverwriteImport = () => {
    void executeImportRestore('replace');
  };

  const handleReloadDemoData = () => {
    setPendingPengaturanConfirm({
      kind: 'reload-demo',
      title: 'Sinkronkan Data Asli',
      message: 'Sinkronkan & pulihkan catatan kasus, layanan BK, dan daftar siswa sekolah Anda dari cadangan lokal?',
      confirmLabel: 'Ya, Sinkronkan',
    });
  };

  const handleSetupFreshSchool = () => {
    setPendingPengaturanConfirm({
      kind: 'fresh-school',
      title: 'Siapkan Database Sekolah Baru',
      message: 'Sistem akan mengunduh file cadangan data saat ini terlebih dahulu sebelum mengosongkan data siswa lama. Lanjutkan?',
      confirmLabel: 'Ya, Lanjutkan',
    });
  };

  const [waliKelasList, setWaliKelasList] = useState<WaliKelasConfig[]>(() => {
    const cloudList = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', activeSchoolIdResolved);
    return Array.isArray(cloudList) ? cloudList : [];
  });

  useEffect(() => {
    const initialCloud = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', activeSchoolIdResolved);
    setWaliKelasList(Array.isArray(initialCloud) ? initialCloud : []);
    const unsub = subscribeCloudCollection<WaliKelasConfig>('bk_walikelas_config', (incoming) => {
      setWaliKelasList(Array.isArray(incoming) ? incoming : []);
    }, activeSchoolIdResolved);
    return () => unsub();
  }, [activeSchoolIdResolved]);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editClass, setEditClass] = useState('');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');

  // Inline Wali Kelas editor inside Pengaturan Kelas tab
  const [editingClassWaliLabel, setEditingClassWaliLabel] = useState<string | null>(null);
  const [classWaliName, setClassWaliName] = useState('');
  const [classWaliPhone, setClassWaliPhone] = useState('');
  const [classWaliEmail, setClassWaliEmail] = useState('');

  const [isAdding, setIsAdding] = useState(false);
  const [newClass, setNewClass] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const waliKelasFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveThreshold = (newVal: number) => {
    setThreshold(newVal);
    localStorage.setItem('bk_email_threshold', newVal.toString());
  };

  const handleSaveWaliKelasList = (newList: WaliKelasConfig[]) => {
    const activeSid = activeCounselor?.schoolId || getActiveSchoolId();
    setWaliKelasList(newList);
    setCloudCollectionData('bk_walikelas_config', newList, activeSid);
    broadcastRealtimeChange({
      type: 'sync',
      key: 'bk_walikelas_config',
      data: newList,
      schoolId: activeSid
    });
    void syncSettingsToPengaturan(activeSid, { walikelasConfig: newList });
  };

  const handleEdit = (index: number) => {
    const item = waliKelasList[index];
    setEditingIndex(index);
    setEditClass(item.class);
    setEditName(item.name);
    setEditEmail(item.email);
    setEditPhone(item.phone || '');
  };

  const handleSaveEdit = (index: number) => {
    if (!editClass.trim() || !editName.trim()) {
      showToast('Nama kelas dan nama wali kelas wajib diisi!', 'error');
      return;
    }
    const updated = [...waliKelasList];
    updated[index] = {
      class: editClass.trim(),
      name: editName.trim(),
      email: editEmail.trim(),
      phone: editPhone.trim()
    };
    handleSaveWaliKelasList(updated);
    setEditingIndex(null);
  };

  const handleSaveClassWali = (classLabel: string) => {
    const cleanName = classWaliName.trim();
    const cleanPhone = classWaliPhone.trim();
    const cleanEmail = classWaliEmail.trim();
    if (!cleanName) {
      showToast('Nama wali kelas wajib diisi.', 'error');
      return;
    }
    const targetKey = getNormalizedClassKey(classLabel);
    const existingIdx = waliKelasList.findIndex(
      (item) => getNormalizedClassKey(item?.class || '') === targetKey
    );
    let updated: WaliKelasConfig[];
    if (existingIdx >= 0) {
      updated = [...waliKelasList];
      updated[existingIdx] = {
        ...updated[existingIdx],
        class: updated[existingIdx].class || `Kelas ${classLabel}`,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
      };
    } else {
      updated = [
        ...waliKelasList,
        {
          class: `Kelas ${classLabel}`,
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
        },
      ].sort((a, b) => compareClassNames(a.class, b.class));
    }
    handleSaveWaliKelasList(updated);
    setEditingClassWaliLabel(null);
    showToast(`Data wali kelas ${classLabel} berhasil disimpan.`, 'success');
  };

  const handleDelete = (index: number) => {
    const targetItem = waliKelasList[index];
    if (!targetItem) return;
    setPendingPengaturanConfirm({
      kind: 'delete-walikelas',
      title: 'Konfirmasi Hapus Wali Kelas',
      message: `Hapus data wali kelas ${targetItem.class} (${targetItem.name}) saja? Data wali kelas lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      payload: index,
    });
  };

  const handleAddNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClass.trim() || !newName.trim()) {
      showToast('Nama kelas dan nama wali kelas wajib diisi!', 'error');
      return;
    }
    const normNew = normalizeCanonicalClassName(newClass.trim()).toLowerCase();
    const exists = waliKelasList.some(
      (item) => normalizeCanonicalClassName(item.class).toLowerCase() === normNew
    );
    if (exists) {
      showToast(`Wali kelas untuk ${newClass} sudah terdaftar!`, 'error');
      return;
    }
    const updated = [
      ...waliKelasList,
      {
        class: newClass.trim(),
        name: newName.trim(),
        email: newEmail.trim(),
        phone: newPhone.trim()
      }
    ].sort((a, b) => compareClassNames(a.class, b.class));

    handleSaveWaliKelasList(updated);
    setIsAdding(false);
    setNewClass('');
    setNewName('');
    setNewEmail('');
    setNewPhone('');
  };

  const handleResetWaliKelas = () => {
    setPendingPengaturanConfirm({
      kind: 'reset-walikelas',
      title: 'Buat Daftar Wali Kelas dari Kelas Sekolah',
      message: `Susun ulang daftar Wali Kelas sesuai ${schoolClassGroups.allLabels.length} kelas milik ${userSchoolLabel}?`,
      confirmLabel: 'Ya, Susun Daftar',
    });
  };

  const handleDownloadWaliKelasTemplate = () => {
    const existingByClass = new Map<string, WaliKelasConfig>();
    waliKelasList.forEach((w) => {
      const key = normalizeCanonicalClassName(w.class).toLowerCase();
      if (key) existingByClass.set(key, w);
    });

    const classPool =
      schoolClassGroups.allLabels.length > 0
        ? schoolClassGroups.allLabels
        : waliKelasList.length > 0
        ? waliKelasList.map((w) => normalizeCanonicalClassName(w.class) || w.class)
        : ['7A'];

    const rows = classPool.map((clsLabel) => {
      const key = normalizeCanonicalClassName(clsLabel).toLowerCase();
      const existing = existingByClass.get(key);
      return {
        Kelas: clsLabel,
        'Nama Wali Kelas': existing?.name || '',
        Email: existing?.email || '',
        'No HP / WA': existing?.phone && existing.phone !== '-' ? existing.phone : '',
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 14 }, { wch: 32 }, { wch: 30 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Wali Kelas');
    XLSX.writeFile(wb, 'Template_Wali_Kelas_eling-bk.xlsx');
    showToast('Template Excel Wali Kelas berhasil diunduh.', 'success');
  };

  const handleImportWaliKelasExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result;
        if (!buffer) return;
        const wb = XLSX.read(buffer, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) {
          showToast('File Excel tidak memiliki sheet yang terbaca.', 'error');
          return;
        }
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[sheetName], {
          defval: '',
        });

        if (!Array.isArray(rawRows) || rawRows.length === 0) {
          showToast('Data Excel kosong. Silakan isi minimal 1 baris data Wali Kelas.', 'warning');
          return;
        }

        const pickField = (row: Record<string, any>, patterns: string[]): string => {
          const keys = Object.keys(row);
          for (const key of keys) {
            const normKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (patterns.some((p) => normKey.includes(p))) {
              const val = String(row[key] ?? '').trim();
              if (val) return val;
            }
          }
          return '';
        };

        const mergedMap = new Map<string, WaliKelasConfig>();
        waliKelasList.forEach((existing) => {
          const k = normalizeCanonicalClassName(existing.class).toLowerCase() || existing.class.toLowerCase();
          mergedMap.set(k, existing);
        });

        let importedCount = 0;
        rawRows.forEach((row) => {
          const rawClass = pickField(row, ['kelas', 'rombel', 'class']);
          const rawName = pickField(row, ['namawali', 'walikelas', 'nama', 'name', 'guru']);
          const rawEmail = pickField(row, ['email', 'surel', 'posel', 'mail']);
          const rawPhone = pickField(row, ['hp', 'wa', 'whatsapp', 'telepon', 'telp', 'phone', 'kontak']);

          if (!rawClass || !rawName) return;
          const canonicalClass = normalizeCanonicalClassName(rawClass) || rawClass.trim();
          const key = canonicalClass.toLowerCase();
          const prevItem = mergedMap.get(key);

          mergedMap.set(key, {
            class: canonicalClass,
            name: rawName,
            email: rawEmail || prevItem?.email || '-',
            phone: rawPhone || prevItem?.phone || '-',
          });
          importedCount += 1;
        });

        if (importedCount === 0) {
          showToast('Tidak ada baris valid. Pastikan ada kolom "Kelas" dan "Nama Wali Kelas".', 'warning');
          return;
        }

        const nextList = Array.from(mergedMap.values()).sort((a, b) =>
          compareClassNames(a.class, b.class)
        );
        handleSaveWaliKelasList(nextList);
        showToast(`Berhasil mengimpor ${importedCount} data Wali Kelas.`, 'success');
      } catch (err: any) {
        showToast(`Gagal membaca file Excel: ${err?.message || 'Format tidak valid'}`, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [hasCustomSchoolLogo, setHasCustomSchoolLogo] = useState(false);
  const [hasCustomKabupatenLogo, setHasCustomKabupatenLogo] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);

  // Load existing config
  useEffect(() => {
    const current = getSchoolConfig();
    setConfig(current);

    const checkCustomLogos = () => {
      setHasCustomSchoolLogo(!!localStorage.getItem('bk_custom_school_logo'));
      setHasCustomKabupatenLogo(!!localStorage.getItem('bk_custom_kabupaten_logo'));
    };

    const handleSchoolConfigUpdated = () => {
      setConfig(getSchoolConfig());
    };

    checkCustomLogos();
    window.addEventListener('logo-update', checkCustomLogos);
    window.addEventListener('bk_school_config_updated', handleSchoolConfigUpdated);
    return () => {
      window.removeEventListener('logo-update', checkCustomLogos);
      window.removeEventListener('bk_school_config_updated', handleSchoolConfigUpdated);
    };
  }, []);

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    key: 'bk_custom_school_logo' | 'bk_custom_kabupaten_logo',
    label: string
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.match('image/jpeg') && !file.type.match('image/png') && !file.type.match('image/jpg')) {
      showToast('Format file tidak didukung. Silakan unggah file gambar berformat JPG, JPEG, atau PNG.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        // Optimize logo sizes to max 250px to protect localStorage quota & guarantee PDF compilation speed
        const maxDim = 250;
        let width = img.width;
        let height = img.height;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const isPng = file.type.toLowerCase().includes('png');
          const base64 = canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', isPng ? undefined : 0.85);
          localStorage.setItem(key, base64);
          
          // Keep active school configuration updated with custom logo
          if (key === 'bk_custom_school_logo') {
            setConfig(prev => {
              const updated = { ...prev, customLogo: base64 };
              saveSchoolConfig(updated);
              return updated;
            });
          } else {
            setConfig(prev => {
              const updated = { ...prev, customKabupatenLogo: base64 };
              saveSchoolConfig(updated);
              return updated;
            });
          }

          // Dispatch notifications for other components
          window.dispatchEvent(new Event('logo-update'));
          window.dispatchEvent(new Event('storage'));
          window.dispatchEvent(new Event('bk_school_config_updated'));

          setUploadFeedback(`Berhasil mengunggah ${label}!`);
          setTimeout(() => setUploadFeedback(null), 3000);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleClearLogo = (key: 'bk_custom_school_logo' | 'bk_custom_kabupaten_logo', label: string) => {
    setPendingPengaturanConfirm({
      kind: 'clear-logo',
      title: 'Konfirmasi Hapus Logo Kustom',
      message: `Hapus custom ${label} saja dan kembali menggunakan logo default?`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      payload: { key, label },
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const lockedSchoolId = sanitizeSchoolId(
      activeCounselor?.schoolId || config.schoolId || getActiveSchoolId()
    );
    const lockedNpsn = String(
      activeCounselor?.schoolNpsn || getSchoolConfig(lockedSchoolId).npsn || config.npsn || ''
    ).trim();
    const resolvedSchoolCode = normalizeSchoolCode(
      config.schoolCode || deriveSchoolCode(config, lockedSchoolId)
    );
    const updatedConfig: SchoolConfig = {
      ...config,
      schoolId: lockedSchoolId,
      schoolCode: resolvedSchoolCode,
      schoolName: config.schoolName.trim(),
      namaSekolah: (config.namaSekolah || '').trim() || getKopSuratSchoolName(config),
      npsn: lockedNpsn,
      jenjang: config.jenjang || 'SMP',
      koordinatorBkName: (config.koordinatorBkName || '').trim() || activeCounselor?.name || 'Koordinator BK'
    };
    setConfig(updatedConfig);
    markManualSchoolIdentitySaved();
    saveSchoolConfig(updatedConfig);
    void syncSettingsToPengaturan(lockedSchoolId, { schoolConfig: updatedConfig });

    if (activeCounselor && onUpdateCounselor && updatedConfig.schoolName) {
      onUpdateCounselor({
        ...activeCounselor,
        name: updatedConfig.koordinatorBkName || activeCounselor.name,
        schoolId: lockedSchoolId,
        schoolNpsn: lockedNpsn,
        schoolName: updatedConfig.schoolName
      });
    }
    
    // Dispatch events so sidebar, headers, and pdf generators know config updated
    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new Event('bk_school_config_updated'));
    window.dispatchEvent(new Event('logo-update'));
    
    setSavedSuccess(true);
    showToast(`Identitas "${updatedConfig.schoolName}" berhasil disimpan!`, 'success');
    setTimeout(() => {
      setSavedSuccess(false);
    }, 3000);
  };

  const handleReset = () => {
    setPendingPengaturanConfirm({
      kind: 'reset-school',
      title: 'Reset Pengaturan Sekolah',
      message: 'Kembalikan pengaturan sekolah ke setelan awal?',
      confirmLabel: 'Ya, Kembalikan',
    });
  };

  const handleAddSchoolClassesFromSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUserAdmin) {
      showToast('Hanya Admin Sekolah yang dapat menambahkan kelas.', 'error');
      return;
    }
    if (!newCustomClassInput.trim()) {
      showToast('Isi nama atau rentang kelas (contoh: 7A atau 7A-7D).', 'error');
      return;
    }
    setIsSavingClassTab(true);
    try {
      const res = await addSchoolCustomClasses(
        activeSchoolIdResolved,
        newCustomClassInput,
        safeDisplayName || 'Admin Sekolah'
      );
      if (res.added.length > 0) {
        showToast(`Berhasil menambahkan ${res.added.length} kelas: ${res.added.join(', ')}`, 'success');
      } else {
        showToast('Semua kelas tersebut sudah terdaftar di sekolah ini.', 'info');
      }
      setNewCustomClassInput('');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menambahkan kelas.', 'error');
    } finally {
      setIsSavingClassTab(false);
    }
  };

  const handleConfirmRenameClass = async (oldLabel: string) => {
    if (!isUserAdmin) return;
    const cleanNew = normalizeCanonicalClassName(renameClassValue);
    if (!cleanNew) {
      showToast('Nama kelas baru tidak valid (contoh: 7A, 8B, 9C).', 'error');
      return;
    }
    setIsSavingClassTab(true);
    try {
      const res = await renameSchoolClassAndStudents(
        activeSchoolIdResolved,
        oldLabel,
        cleanNew,
        safeDisplayName || 'Admin Sekolah'
      );
      showToast(
        res.updatedStudentsCount > 0
          ? `Kelas ${res.oldLabel} diubah menjadi ${res.newLabel} (${res.updatedStudentsCount} data siswa diperbarui).`
          : `Kelas ${res.oldLabel} diubah menjadi ${res.newLabel}.`,
        'success'
      );
      setRenamingClassLabel(null);
      setRenameClassValue('');
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_students' } }));
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengubah nama kelas.', 'error');
    } finally {
      setIsSavingClassTab(false);
    }
  };

  const handleConfirmDeleteEmptyClass = async (clsLabel: string) => {
    if (!isUserAdmin) return;
    setIsSavingClassTab(true);
    try {
      await deleteEmptySchoolCustomClass(activeSchoolIdResolved, clsLabel, students || []);
      showToast(`Kelas kosong ${clsLabel} berhasil dihapus.`, 'success');
      setConfirmDeleteClassLabel(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus kelas.', 'error');
    } finally {
      setIsSavingClassTab(false);
    }
  };

  const subpageMeta: Record<string, { title: string; desc: string; tag: string; tagBg: string }> = {
    identitas: {
      title: 'Identitas & Logo Kop Dinas',
      desc: 'Nama sekolah, alamat, kepala sekolah, NPSN, & logo kop surat PDF.',
      tag: 'Kop Surat',
      tagBg: 'bg-[#E6F9FC]',
    },
    kelas: {
      title: 'Pengaturan Kelas',
      desc: `Kelola ${schoolClassGroups.allClasses.length} kelas (${schoolClassGroups.populatedClasses.length} terisi, ${schoolClassGroups.emptyCustomClasses.length} kosong) khusus ${userSchoolLabel}.`,
      tag: 'Rombel Sekolah',
      tagBg: 'bg-[#FFF5D6]',
    },
    walikelas: {
      title: 'Wali Kelas & Email',
      desc: `Kelola ${waliKelasList.length} wali kelas untuk notifikasi otomatis & laporan.`,
      tag: 'Wali Kelas',
      tagBg: 'bg-[#EEF3FF]',
    },
    'tata-tertib': {
      title: 'Bobot & Tata Tertib Pelanggaran',
      desc: 'Standar kategori, poin pelanggaran, dan panduan kedisiplinan sekolah.',
      tag: 'Tata Tertib',
      tagBg: 'bg-[#FFE5E7]',
    },
    database: {
      title: 'Database & Cadangan Sistem',
      desc: 'Sinkronisasi, arsip ekspor, & manajemen database sekolah.',
      tag: 'Database',
      tagBg: 'bg-[#E7FBF0]',
    },
    'database-personal': {
      title: 'Cadangan Data Saya',
      desc: 'Ekspor arsip data pribadi bimbingan & konseling Anda.',
      tag: 'Cadangan',
      tagBg: 'bg-[#E7FBF0]',
    },
    otomatisasi: {
      title: 'Otomatisasi Jurnal',
      desc: 'Atur catatan yang masuk otomatis ke Jurnal Harian BK.',
      tag: 'Otomatis',
      tagBg: 'bg-[#FFF5D6]',
    },
    panduan: {
      title: 'Buku Panduan & Fitur (PDF)',
      desc: 'Dokumentasi penggunaan aplikasi ELING BK siap unduh PDF.',
      tag: 'Panduan',
      tagBg: 'bg-[#E6F9FC]',
    },
    akses: {
      title: 'Hak Akses & Pengguna',
      desc: `Kelola ${allCounselors.length} akun Guru BK & persetujuan pendaftar baru.`,
      tag: 'Admin',
      tagBg: 'bg-[#E8F0FF]',
    },
  };

  const activeSubpage = subpageMeta[activeTab];
  const profileInitials = String(safeDisplayName || 'BK')
    .replace(/,\s*(S\.?Pd|M\.?Pd|S\.?Psi|S\.?Ag|S\.?Kom|M\.?Si).*$/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase() || 'BK';

  return (
    <div className="space-y-4 pb-10" id="pengaturan-view-container">
      {/* Header navigasi untuk sub-halaman Konfigurasi Sekolah (dipindahkan ke Menu Lainnya) */}
      {!isSuperAdminViewActive && activeTab !== 'profil' && activeSubpage && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => (onNavigate ? onNavigate('lainnya') : setActiveTab('profil'))}
              className="neo-btn-sm inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#141418] text-[11.5px] font-extrabold"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Menu Lainnya</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profil')}
              className="neo-btn-sm inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F5] text-[#141418] text-[11px] font-bold"
            >
              <User className="w-3.5 h-3.5" />
              <span>Profil Saya</span>
            </button>
          </div>

          <div className="neo-card p-3.5 space-y-1">
            <span className={`inline-block font-mono text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border border-[#141418] text-[#141418] ${activeSubpage.tagBg}`}>
              {activeSubpage.tag}
            </span>
            <h2 className="font-display text-[18px] font-extrabold text-[#141418] leading-tight">
              {activeSubpage.title}
            </h2>
            <p className="text-[11.5px] font-medium text-[#52525B] leading-snug">
              {activeSubpage.desc}
            </p>
          </div>
        </div>
      )}

      {/* Top Banner Alert for Admin: Pending Account Requests */}
      {!isSuperAdminViewActive && isUserAdmin && allPendingCounselors.length > 0 && activeTab !== 'akses' && (
        <div className="neo-card bg-[#FFF5D6] p-3.5 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-[11px] bg-[#FFC224] border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0">
              <UserCheck className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-display text-[13.5px] font-extrabold text-[#141418] leading-tight">
                {allPendingCounselors.length} Permintaan Akun Baru
              </h4>
              <p className="text-[11px] font-medium text-[#52525B] mt-0.5">
                Menunggu persetujuan (ACC) di menu Hak Akses &amp; Pengguna.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('akses')}
            className="neo-btn-sm w-full py-2 bg-[#141418] text-white text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <span>Tinjau &amp; ACC ({allPendingCounselors.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB: Profil Saya — Bersih & Fokus Akun Pribadi (Neo-Swiss 412px) */}
      {(isSuperAdminViewActive || activeTab === 'profil') && (
        <div className="space-y-3.5">
          {/* Kartu Identitas Ringkas */}
          <div className="neo-card p-4 space-y-3">
            <div className="flex items-center gap-3.5">
              <div className="relative shrink-0">
                <input
                  ref={profilePhotoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleProfilePhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => profilePhotoInputRef.current?.click()}
                  disabled={isProcessingPhoto}
                  title="Upload atau ganti foto profil"
                  aria-label="Upload atau ganti foto profil"
                  className="w-16 h-16 rounded-full overflow-hidden border-[2.5px] border-[#FFC224] ring-2 ring-[#141418]/12 shadow-sm bg-[#FFC224] flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                >
                  {activeCounselor?.avatar && /^(https?:|data:image\/|\/)/i.test(activeCounselor.avatar) ? (
                    <img referrerPolicy="no-referrer" src={activeCounselor.avatar} alt={profileName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="font-mono text-[20px] font-bold text-[#141418]">{profileInitials}</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => profilePhotoInputRef.current?.click()}
                  disabled={isProcessingPhoto}
                  aria-label="Ganti foto"
                  className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#141418] text-white border-2 border-white shadow-sm flex items-center justify-center cursor-pointer hover:bg-[#27272A]"
                >
                  <Camera className="w-3 h-3" />
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => profilePhotoInputRef.current?.click()}
                    disabled={isProcessingPhoto}
                    className="h-7 px-2.5 rounded-full bg-[#FAF9F5] hover:bg-[#FFC224]/30 border border-[#141418]/15 text-[10.5px] font-bold text-[#141418] cursor-pointer transition-colors"
                  >
                    {isProcessingPhoto ? 'Memproses...' : activeCounselor?.avatar ? 'Ganti Foto' : 'Upload Foto'}
                  </button>
                  {activeCounselor?.avatar && (
                    <button
                      type="button"
                      onClick={handleRemoveProfilePhoto}
                      className="h-7 px-2.5 rounded-full bg-white hover:bg-[#FFF0EC] border border-[#141418]/12 text-[10.5px] font-bold text-[#B42318] cursor-pointer transition-colors"
                    >
                      Hapus
                    </button>
                  )}
                </div>
                <h2 className="font-display text-[17px] font-extrabold text-[#141418] leading-tight truncate mt-1.5">
                  {safeDisplayName}
                </h2>
                <p className="text-[11.5px] font-semibold text-[#52525B] truncate mt-0.5">
                  {activeCounselor?.email || activeCounselor?.username || userSchoolLabel}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span className="inline-flex items-center gap-1 font-mono text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#141418] text-[#FFC224]">
                    <ShieldCheck className="w-3 h-3" />
                    <span>{isSuperAdminViewActive ? 'Super Admin' : isUserAdmin ? 'Admin Sekolah' : 'Guru BK'}</span>
                  </span>
                  <span className="font-mono text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#E7FBF0] border border-[#141418] text-[#05603A]">
                    {isSuperAdminViewActive
                      ? 'Global'
                      : isUserAdmin
                        ? 'Semua Kelas'
                        : `${getAssignedRombelList(activeCounselor).length || 'Semua'} Kelas`}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-[12px] bg-[#FAF9F5] border-[1.5px] border-[#141418]/25 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11.5px]">
              <div className="min-w-0">
                <p className="font-mono text-[9px] font-bold uppercase text-[#52525B]">Nama Guru</p>
                <p className="font-extrabold text-[#141418] truncate mt-0.5">{safeDisplayName}</p>
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[9px] font-bold uppercase text-[#52525B]">Jabatan</p>
                <p className="font-bold text-[#141418] truncate mt-0.5">
                  {activeCounselor?.jabatan || profileRole || (isSuperAdminViewActive ? 'Super Admin' : isUserAdmin ? 'Admin Sekolah & Koordinator BK' : 'Guru Pembimbing BK')}
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[9px] font-bold uppercase text-[#52525B]">Sekolah</p>
                <p className="font-extrabold text-[#00685f] truncate mt-0.5">
                  {activeCounselor?.schoolName || userSchoolLabel}
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[9px] font-bold uppercase text-[#52525B]">NPSN</p>
                <p className="font-mono text-[12px] font-bold text-[#141418] mt-0.5">
                  {activeCounselor?.schoolNpsn || (activeSchoolIdResolved === 'sch_20320262' ? '20320262' : config.npsn || '-')}
                </p>
              </div>
            </div>

            {isUserSuperAdmin && onSwitchActiveRole && (
              <div className="pt-2 border-t border-[#141418]/15 space-y-2">
                <p className="font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
                  Ganti Peran Aktif
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSwitchActiveRole('guru_bk')}
                    className={`w-full px-3 py-2 rounded-[10px] border-[1.5px] border-[#141418] text-[11.5px] font-extrabold text-left cursor-pointer ${
                      effectiveActiveRole === 'guru_bk' ? 'bg-[#00C875] text-[#141418]' : 'bg-[#FAF9F5] text-[#3F3F46]'
                    }`}
                  >
                    {effectiveActiveRole === 'guru_bk' ? '✓ ' : ''}Guru BK - {userSchoolLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchActiveRole('admin_sekolah')}
                    className={`w-full px-3 py-2 rounded-[10px] border-[1.5px] border-[#141418] text-[11.5px] font-extrabold text-left cursor-pointer ${
                      effectiveActiveRole === 'admin_sekolah' ? 'bg-[#2D6BFF] text-white' : 'bg-[#FAF9F5] text-[#3F3F46]'
                    }`}
                  >
                    {effectiveActiveRole === 'admin_sekolah' ? '✓ ' : ''}Admin Sekolah - {userSchoolLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchActiveRole('super_admin')}
                    className={`w-full px-3 py-2 rounded-[10px] border-[1.5px] border-[#141418] text-[11.5px] font-extrabold text-left cursor-pointer ${
                      effectiveActiveRole === 'super_admin' ? 'bg-[#2D6BFF] text-white' : 'bg-[#FAF9F5] text-[#3F3F46]'
                    }`}
                  >
                    {effectiveActiveRole === 'super_admin' ? '✓ ' : ''}Super Admin - Global
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Pengaturan Eling — Karakter Pengingat */}
          <ElingProfileSettingsCard activeCounselor={activeCounselor} />

          {profileSaved && (
            <div className="neo-card bg-[#E7FBF0] p-3 text-[12px] font-bold text-[#05603A] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Profil dan kredensial akun Anda berhasil disimpan!</span>
            </div>
          )}

          {/* Form Data Pribadi & Keamanan */}
          <form onSubmit={handleSavePersonalProfile} className="space-y-3.5">
            <div className="neo-card p-4 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-[#141418]/15">
                <User className="w-4 h-4 text-[#141418]" />
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#141418]">
                  Data Diri &amp; Kontak
                </h3>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                    Nama Lengkap &amp; Gelar
                  </label>
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    required
                    className="neo-input w-full px-3 py-2 text-[12.5px] font-semibold"
                    placeholder="Masukkan nama lengkap & gelar"
                  />
                </div>

                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                    NIP
                  </label>
                  <input
                    type="text"
                    value={profileNip}
                    onChange={(e) => setProfileNip(e.target.value)}
                    className="neo-input w-full px-3 py-2 text-[12.5px] font-semibold"
                    placeholder="Contoh: 1993..."
                  />
                </div>

                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                    Jabatan / Peran BK
                  </label>
                  <input
                    type="text"
                    value={profileRole}
                    onChange={(e) => setProfileRole(e.target.value)}
                    className="neo-input w-full px-3 py-2 text-[12.5px] font-semibold"
                    placeholder="Contoh: Guru BK / Koordinator BK"
                  />
                </div>

                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                    Email Akun
                  </label>
                  <input
                    type="email"
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    className="neo-input w-full px-3 py-2 text-[12.5px] font-semibold"
                    placeholder="email@guru.smp.belajar.id"
                  />
                </div>

                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                    No. WhatsApp / Telepon
                  </label>
                  <input
                    type="text"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    className="neo-input w-full px-3 py-2 text-[12.5px] font-semibold"
                    placeholder="08123456789"
                  />
                </div>
              </div>
            </div>

            {/* Keamanan Akun */}
            <div className="neo-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#141418] flex items-center gap-1.5">
                  <Key className="w-4 h-4" />
                  <span>Keamanan Akun</span>
                </h3>
                <span className="font-mono text-[10px] font-bold text-[#05603A]">
                  @{activeCounselor?.username || '-'}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNewPasswordInput('');
                    setConfirmPasswordInput('');
                    setPasswordTargetUser({
                      uid: activeCounselor?.uid || activeCounselor?.id || '',
                      name: activeCounselor?.name || 'Akun Saya',
                      username: activeCounselor?.username,
                    });
                  }}
                  className="neo-btn-sm w-full py-2.5 px-3 bg-[#E7FBF0] text-[#141418] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>Ubah Kata Sandi</span>
                </button>
                {(profileEmail || activeCounselor?.email || auth.currentUser?.email) && (
                  <button
                    type="button"
                    disabled={isSendingResetEmail}
                    onClick={handleSendMyPasswordReset}
                    className="neo-btn-sm w-full py-2 px-3 bg-white text-[#141418] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{isSendingResetEmail ? 'Mengirim...' : 'Kirim Link Reset ke Email'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Rombel Binaan Saya (ringkas) */}
            {!isSuperAdminViewActive && (
              <div className="neo-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#141418]">
                    Kelas Binaan Saya
                  </h3>
                  <span className="font-mono text-[9.5px] font-bold bg-[#FFF5D6] border border-[#141418] px-2 py-0.5 rounded-full">
                    {classFilterMode === 'all' ? 'Semua' : `${selectedClassesList.length} Kelas`}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setClassFilterMode('all');
                      setSelectedClassesList([]);
                      setProfileAllowedClasses('');
                    }}
                    className={`p-2.5 rounded-[11px] border-[1.5px] border-[#141418] text-[11.5px] font-extrabold cursor-pointer ${
                      classFilterMode === 'all'
                        ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FAF9F5] text-[#52525B]'
                    }`}
                  >
                    Semua Kelas
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClassFilterMode('custom');
                      if (selectedClassesList.length === 0) {
                        const defaultGrade = detectedClasses.filter((c) => c.startsWith('8')).length > 0
                          ? detectedClasses.filter((c) => c.startsWith('8'))
                          : detectedClasses.slice(0, 6);
                        setSelectedClassesList(defaultGrade);
                        setProfileAllowedClasses(defaultGrade.join(', '));
                      }
                    }}
                    className={`p-2.5 rounded-[11px] border-[1.5px] border-[#141418] text-[11.5px] font-extrabold cursor-pointer ${
                      classFilterMode === 'custom'
                        ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FAF9F5] text-[#52525B]'
                    }`}
                  >
                    Pilih Tertentu
                  </button>
                </div>

                {classFilterMode === 'custom' && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => handleSelectAllGrade('7')} className="px-2 py-1 rounded-[7px] bg-[#FAF9F5] border border-[#141418] text-[10px] font-bold cursor-pointer">+ Kls 7</button>
                      <button type="button" onClick={() => handleSelectAllGrade('8')} className="px-2 py-1 rounded-[7px] bg-[#FAF9F5] border border-[#141418] text-[10px] font-bold cursor-pointer">+ Kls 8</button>
                      <button type="button" onClick={() => handleSelectAllGrade('9')} className="px-2 py-1 rounded-[7px] bg-[#FAF9F5] border border-[#141418] text-[10px] font-bold cursor-pointer">+ Kls 9</button>
                      <button type="button" onClick={handleSelectAllClasses} className="px-2 py-1 rounded-[7px] bg-[#E7FBF0] border border-[#141418] text-[10px] font-bold cursor-pointer">Semua</button>
                      <button type="button" onClick={handleClearSelectedClasses} className="px-2 py-1 rounded-[7px] bg-[#FFE5E0] border border-[#141418] text-[10px] font-bold text-[#B42318] cursor-pointer">Reset</button>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {detectedClasses.map((cls) => {
                        const isSelected = selectedClassesList.includes(cls);
                        const count = classStudentCounts[normalizeRombelCode(cls)] || 0;
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => {
                              setShowEmptyRombelConfirm(false);
                              handleToggleClassSelect(cls);
                            }}
                            className={`py-1.5 px-1 rounded-[9px] border-[1.3px] border-[#141418] text-[11px] font-extrabold cursor-pointer flex flex-col items-center leading-tight ${
                              isSelected ? 'bg-[#00C875] text-[#141418]' : 'bg-[#FAF9F5] text-[#52525B]'
                            }`}
                          >
                            <span>{cls}</span>
                            <span className="font-mono text-[8.5px] opacity-80">{count}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={customClassInput}
                        onChange={(e) => setCustomClassInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomClass();
                          }
                        }}
                        placeholder="Tambah kelas manual..."
                        className="neo-input flex-1 px-2.5 py-1.5 text-[11.5px]"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomClass}
                        className="neo-btn-sm px-3 py-1.5 bg-[#141418] text-white text-[11px] font-bold"
                      >
                        + Tambah
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {showEmptyRombelConfirm && (
              <div className="neo-card bg-[#FFF5D6] p-3 space-y-2">
                <p className="text-[12px] font-extrabold text-[#141418]">
                  Belum ada kelas dipilih — tampilkan semua dulu?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmptyRombelConfirm(false);
                      setClassFilterMode('custom');
                    }}
                    className="neo-btn-sm py-2 bg-white text-[#141418] text-[11px] font-bold"
                  >
                    Pilih Kelas
                  </button>
                  <button
                    type="button"
                    onClick={() => commitProfileSave([])}
                    className="neo-btn-sm py-2 bg-[#141418] text-white text-[11px] font-bold"
                  >
                    Ya, Semua Dulu
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              className="neo-btn w-full py-3 bg-[#00C875] text-[#141418] text-[13px] font-extrabold flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Perubahan Profil</span>
            </button>
          </form>

          {/* Arahkan ke Pusat Berkas (semua dokumen resmi PDF di satu tempat) */}
          {!isSuperAdminViewActive && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('pusat-berkas')}
              className="neo-card-interactive w-full p-3.5 bg-white flex items-center justify-between gap-2.5 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[12px] bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-[13.5px] font-extrabold text-[#141418] leading-tight">
                    Dokumen BK
                  </p>
                  <p className="text-[11px] font-medium text-[#52525B] mt-0.5 leading-snug">
                    Buat dan cetak rekap, laporan, dan surat.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#141418] shrink-0" />
            </button>
          )}

          {/* Arahkan konfigurasi sekolah/sistem ke Menu Lainnya */}
          {!isSuperAdminViewActive && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('lainnya')}
              className="neo-card-interactive w-full p-3.5 bg-white flex items-center justify-between gap-2.5 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[12px] bg-[#ECEAE2] border-[1.6px] border-[#141418] flex items-center justify-center shrink-0">
                  <Grid className="w-5 h-5 text-[#141418]" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-[13.5px] font-extrabold text-[#141418] leading-tight">
                    Konfigurasi Sekolah &amp; Sistem
                  </p>
                  <p className="text-[11px] font-medium text-[#52525B] mt-0.5 leading-snug">
                    Kop surat, wali kelas, tata tertib, hak akses, &amp; database ada di Menu Lainnya.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#141418] shrink-0" />
            </button>
          )}

          {/* Keluar / Ganti Akun */}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="neo-btn w-full py-2.5 bg-[#FFF0F3] text-[#B42318] text-[12.5px] font-extrabold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar / Ganti Akun</span>
            </button>
          )}
        </div>
      )}

      {/* TAB: Personal Data Backup (For Non-Admin) */}
      {!isSuperAdminViewActive && activeTab === 'database-personal' && !isUserAdmin && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-6">
            <div className="pb-3 border-b border-gray-100">
              <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2">
                <Database className="w-4.5 h-4.5 text-[#00685f]" />
                <span>Pencadangan & Ekspor Data Saya</span>
              </h3>
              <p className="text-xs text-[#3d4947] mt-1">
                Unduh salinan cadangan data aktivitas bimbingan dan jurnal Anda untuk arsip pribadi.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-teal-50/50 rounded-2xl border border-teal-200/60 space-y-3">
                <h4 className="font-extrabold text-xs text-[#0b1c30] flex items-center gap-2">
                  <Download className="w-4 h-4 text-[#00685f]" />
                  <span>Cadangkan Catatan Konseling & Jurnal</span>
                </h4>
                <p className="text-xs text-gray-600 leading-relaxed font-medium">
                  Unduh seluruh riwayat layanan BK dan rekap jurnal harian yang telah Anda input ke komputer dalam format berkas JSON terenkripsi.
                </p>
                <button
                  type="button"
                  onClick={handleExportDatabase}
                  className="w-full py-2.5 px-3 bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh File Cadangan JSON</span>
                </button>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleExportArchiveExcel}
                    className="py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Ekspor Arsip Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportArchiveCSV}
                    className="py-2 px-3 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-300 text-[11px] font-bold rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Arsip CSV</span>
                  </button>
                </div>
              </div>

              <div className="p-4 bg-slate-50 rounded-2xl border border-gray-200/80 space-y-3">
                <h4 className="font-extrabold text-xs text-[#0b1c30] flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-[#00685f]" />
                  <span>Status Sinkronisasi Cloud</span>
                </h4>
                <p className="text-xs text-gray-600 leading-relaxed font-medium">
                  Aplikasi BK {getSchoolConfig().schoolName} tersinkronisasi secara realtime dengan database Firestore dan penyimpanan lokal peramban Anda.
                </p>
                <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl text-[11px] font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Database Online Tersinkronisasi Aktif</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Identitas & Logo Kop Dinas */}
      {!isSuperAdminViewActive && activeTab === 'identitas' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in duration-200">
          {/* Left Side: Logo Preview & Upload Section (4 Cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-6">
              <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2 pb-2 border-b border-gray-100">
                <ImageIcon className="w-4.5 h-4.5 text-[#00685f]" />
                <span>Daftar Logo Kop Surat</span>
              </h3>

              {/* Notification Feedback */}
              {uploadFeedback && (
                <div className="p-3 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{uploadFeedback}</span>
                </div>
              )}

              {/* Logo 1: Logo Kabupaten */}
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-200/60 space-y-3.5">
                <div className="flex justify-between items-center">
                  <div>
                    <h4 className="font-bold text-xs text-gray-700">1. Logo Kabupaten (Kop Kiri)</h4>
                    <p className="text-[10px] text-gray-500 font-medium">Format JPG/PNG • Maks 5MB (Kompres otomatis)</p>
                  </div>
                  {hasCustomKabupatenLogo ? (
                    <span className="text-[9px] font-extrabold bg-[#00685f]/10 text-[#00685f] px-2 py-0.5 rounded-full uppercase">Kustom</span>
                  ) : (
                    <span className="text-[9px] font-bold bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full uppercase">Bawaan</span>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <KabupatenLogo size={70} className="shrink-0 border shadow-sm bg-white" />
                  <div className="flex-1 space-y-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-97">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Unggah JPG</span>
                      <input 
                        type="file" 
                        accept="image/jpeg,image/png,image/jpg" 
                        onChange={(e) => handleImageUpload(e, 'bk_custom_kabupaten_logo', 'Logo Kabupaten')} 
                        className="hidden" 
                      />
                    </label>
                    
                    {hasCustomKabupatenLogo && (
                      <button
                        type="button"
                        onClick={() => handleClearLogo('bk_custom_kabupaten_logo', 'Logo Kabupaten')}
                        className="ml-2 inline-flex items-center gap-1 px-2.5 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title="Kembalikan ke Default"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Preset Logo Kop Kiri */}
                <div className="pt-2 border-t border-gray-200/60 space-y-1.5">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Atau Pilih Logo Resmi 1-Klik:</p>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => handleApplyPresetLogo('bk_custom_kabupaten_logo', PRESET_LOGOS.tutwuri, 'Tut Wuri Handayani')}
                      className="px-2 py-1 bg-white hover:bg-teal-50 text-[#00685f] border border-teal-200 rounded-lg text-[10px] font-extrabold cursor-pointer transition-all shadow-2xs"
                    >
                      ⭐ Tut Wuri Handayani
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPresetLogo('bk_custom_kabupaten_logo', PRESET_LOGOS.kemenag, 'Kemenag RI')}
                      className="px-2 py-1 bg-white hover:bg-teal-50 text-[#00685f] border border-teal-200 rounded-lg text-[10px] font-extrabold cursor-pointer transition-all shadow-2xs"
                    >
                      ⭐ Kemenag RI
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPresetLogo('bk_custom_kabupaten_logo', PRESET_LOGOS.pemda, 'Perisai Pemda')}
                      className="px-2 py-1 bg-white hover:bg-teal-50 text-[#00685f] border border-teal-200 rounded-lg text-[10px] font-extrabold cursor-pointer transition-all shadow-2xs"
                    >
                      ⭐ Perisai Pemda
                    </button>
                  </div>
                </div>
              </div>

              {/* Logo 2: Logo Sekolah */}
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-200/60 space-y-3.5">
                <div className="flex justify-between items-center">
                  <div>
                    <h4 className="font-bold text-xs text-gray-700">2. Logo Sekolah (Kop Kanan)</h4>
                    <p className="text-[10px] text-gray-500 font-medium">Format JPG/PNG • Maks 5MB (Kompres otomatis)</p>
                  </div>
                  {hasCustomSchoolLogo ? (
                    <span className="text-[9px] font-extrabold bg-[#00685f]/10 text-[#00685f] px-2 py-0.5 rounded-full uppercase">Kustom</span>
                  ) : (
                    <span className="text-[9px] font-bold bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full uppercase">Bawaan</span>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <SchoolLogo size={70} className="shrink-0 border shadow-sm" />
                  <div className="flex-1 space-y-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-97">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Unggah JPG</span>
                      <input 
                        type="file" 
                        accept="image/jpeg,image/png,image/jpg" 
                        onChange={(e) => handleImageUpload(e, 'bk_custom_school_logo', 'Logo Sekolah')} 
                        className="hidden" 
                      />
                    </label>

                    {hasCustomSchoolLogo && (
                      <button
                        type="button"
                        onClick={() => handleClearLogo('bk_custom_school_logo', 'Logo Sekolah')}
                        className="ml-2 inline-flex items-center gap-1 px-2.5 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title="Kembalikan ke Default"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Preset Logo Kop Kanan */}
                <div className="pt-2 border-t border-gray-200/60 space-y-1.5">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Atau Pilih Logo 1-Klik:</p>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => handleApplyPresetLogo('bk_custom_school_logo', PRESET_LOGOS.toga, 'Toga Pendidikan')}
                      className="px-2 py-1 bg-white hover:bg-teal-50 text-[#00685f] border border-teal-200 rounded-lg text-[10px] font-extrabold cursor-pointer transition-all shadow-2xs"
                    >
                      ⭐ Toga Pendidikan Modern
                    </button>
                  </div>
                </div>
              </div>

              {/* Pratinjau Kop Surat Resmi */}
              <div className="p-4 bg-gray-50/80 rounded-2xl border border-gray-200/80 space-y-3">
                <div className="flex items-center justify-between pb-1.5 border-b border-gray-200">
                  <h4 className="font-extrabold text-xs text-[#0b1c30] flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-[#00685f]" />
                    <span>Pratinjau Kop Surat Dokumen PDF</span>
                  </h4>
                  <span className="text-[9px] bg-teal-50 text-[#00685f] font-extrabold px-2 py-0.5 rounded-full border border-teal-200">
                    Live
                  </span>
                </div>
                
                {/* Simulated Sheet of Paper */}
                <div className="p-3 bg-white border border-gray-300 rounded-xl shadow-xs text-center space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <KabupatenLogo size={46} className="shrink-0" />
                    <div className="flex-1 space-y-0.5">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-gray-700 leading-tight">
                        {config.governmentName || 'PEMERINTAH DAERAH'}
                      </p>
                      <p className="text-[8px] font-extrabold uppercase tracking-wide text-gray-800 leading-tight">
                        {config.departmentName || 'DINAS PENDIDIKAN DAN KEBUDAYAAN'}
                      </p>
                      <p className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-[#0b1c30] leading-tight">
                        {config.schoolName || 'NAMA SATUAN PENDIDIKAN'}
                      </p>
                      <p className="text-[8px] text-gray-500 leading-tight">
                        {config.schoolAddress || 'Alamat Lengkap Satuan Pendidikan'}
                      </p>
                      {config.phoneEmail && (
                        <p className="text-[7.5px] text-gray-400 font-semibold">{config.phoneEmail}</p>
                      )}
                    </div>
                    <SchoolLogo size={46} className="shrink-0" />
                  </div>
                  {/* Double underline separator */}
                  <div className="mt-2 pt-0.5 border-t-2 border-black border-b border-gray-400 h-0.5"></div>
                </div>
              </div>

              {/* Note alert */}
              <div className="pt-2 text-[11px] leading-relaxed text-amber-800 bg-amber-50/50 p-3.5 rounded-xl border border-amber-200/40 font-semibold space-y-1">
                <div className="flex gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p>
                    <strong>Catatan Desain:</strong> Logo yang Anda pilih atau unggah akan secara otomatis disinkronkan di sidebar, header, serta disematkan pada kop surat berkas PDF (Siswa, Layanan, Absensi) demi dokumen yang seragam dan profesional.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Side: Identity Form Card (7 Cols) */}
          <div className="lg:col-span-7 bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-5">
            {/* Guidance Banner for Multi-School Customization */}
            <div className="p-4 bg-[#E7FBF0] border border-teal-200 rounded-2xl space-y-2">
              <div className="flex items-center gap-2 text-[#00685f] font-black text-xs uppercase tracking-wider">
                <Lightbulb className="w-4 h-4" />
                <span>Fleksibilitas Lintas Sekolah (Multi-Sekolah)</span>
              </div>
              <p className="text-xs text-gray-700 leading-relaxed font-medium">
                Aplikasi ini bersifat fleksibel dan dapat digunakan oleh <strong>Guru BK dari sekolah lain mana pun</strong> (SMP/MTs, SMA/MA, SMK, SD). Isikan nama sekolah, dinas, alamat, nama kepala sekolah, dan NIP Anda di bawah ini, lalu klik <strong>Simpan Pengaturan</strong>. Semua kop surat, surat panggilan, home visit, cetakan PDF, dan sidebar akan otomatis menyesuaikan identitas sekolah Anda!
              </p>

              {/* Quick Template Switcher */}
              <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-teal-200/60">
                <span className="text-[10px] font-bold text-gray-500 uppercase">Isi Cepat Contoh Sekolah:</span>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      governmentName: 'PEMERINTAH PROVINSI JAWA TENGAH',
                      departmentName: 'DINAS PENDIDIKAN DAN KEBUDAYAAN',
                      schoolName: 'SMA NEGERI 1 KOTA SEMARANG',
                      schoolAddress: 'Jl. Menteri Supeno No. 1, Mugassari, Kec. Semarang Selatan, Kota Semarang 50249',
                      principalName: 'Dra. Endang Sulastri, M.Pd.',
                      principalNip: '19670515 199203 2 004',
                    })
                  }
                  className="px-2.5 py-1 bg-white hover:bg-teal-100 text-[#00685f] border border-teal-300 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer"
                >
                  🏫 Contoh SMA
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      governmentName: 'PEMERINTAH PROVINSI JAWA TENGAH',
                      departmentName: 'DINAS PENDIDIKAN DAN KEBUDAYAAN',
                      schoolName: 'SMK NEGERI 2 SURAKARTA',
                      schoolAddress: 'Jl. PU. Mangkubumen, Banjarsari, Kota Surakarta, Jawa Tengah 57139',
                      principalName: 'Drs. Bambang Haryono, S.T., M.T.',
                      principalNip: '19710812 199802 1 003',
                    })
                  }
                  className="px-2.5 py-1 bg-white hover:bg-teal-100 text-[#00685f] border border-teal-300 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer"
                >
                  🏫 Contoh SMK
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      governmentName: 'KEMENTERIAN AGAMA REPUBLIK INDONESIA',
                      departmentName: 'KANTOR KEMENTERIAN AGAMA KABUPATEN SEMARANG',
                      schoolName: 'MTs NEGERI 1 SEMARANG',
                      schoolAddress: 'Jl. Raya Suruh-Karanggede Km. 1, Suruh, Kab. Semarang',
                      principalName: 'H. Muhammad Ridwan, S.Ag., M.Pd.I.',
                      principalNip: '19750310 200112 1 002',
                    })
                  }
                  className="px-2.5 py-1 bg-white hover:bg-teal-100 text-[#00685f] border border-teal-300 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer"
                >
                  🕌 Contoh MTs / MA
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              <div className="space-y-4">
                {/* Government Name Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                    Instansi Pemerintah / Pemerintah Daerah (Kop Baris 1)
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                      <Building className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      required
                      value={config.governmentName}
                      onChange={(e) => setConfig({ ...config, governmentName: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-semibold"
                      placeholder="Contoh: PEMERINTAH KABUPATEN SEMARANG"
                    />
                  </div>
                </div>

                {/* Department Name Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                    Dinas Terkait (Kop Baris 2)
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                      <Building className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      required
                      value={config.departmentName}
                      onChange={(e) => setConfig({ ...config, departmentName: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-semibold"
                      placeholder="Contoh: DINAS PENDIDIKAN, KEBUDAYAAN, KEPEMUDAAN DAN OLAHRAGA"
                    />
                  </div>
                </div>

                {/* School Name, Nama Resmi Kop Surat & NPSN Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Nama Sekolah (Header &amp; Sidebar)
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                        <Building className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        required
                        value={config.schoolName}
                        onChange={(e) => setConfig({ ...config, schoolName: e.target.value })}
                        className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-bold"
                        placeholder="Contoh: SMP N 2 Susukan"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Nama Sekolah di Kop Surat
                    </label>
                    <input
                      type="text"
                      value={config.namaSekolah ?? getKopSuratSchoolName(config)}
                      onChange={(e) => setConfig({ ...config, namaSekolah: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-bold"
                      placeholder="Contoh: SMP Negeri 2 Susukan"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5 uppercase tracking-wider">
                        <Lock className="w-3.5 h-3.5 text-[#00685f]" />
                        <span>NPSN (Terkunci Per Akun)</span>
                      </label>
                      <button
                        type="button"
                        onClick={openNpsnSwitchModal}
                        className="text-[11px] font-extrabold text-[#00685f] hover:text-[#005049] bg-[#e6f4f1] hover:bg-teal-100 px-2.5 py-1 rounded-lg border border-[#00685f]/25 transition-colors cursor-pointer"
                      >
                        Ubah NPSN
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        readOnly
                        value={config.npsn || activeCounselor?.schoolNpsn || ''}
                        className="w-full px-3.5 py-2.5 pr-24 bg-slate-100/90 border border-slate-300 rounded-xl text-sm font-bold font-mono text-[#0b1c30] cursor-not-allowed select-all"
                        placeholder="Belum ada NPSN"
                      />
                      <span className="absolute inset-y-0 right-2.5 flex items-center text-[10px] font-mono font-bold text-slate-500">
                        {sanitizeSchoolId(activeCounselor?.schoolId || config.schoolId || getActiveSchoolId())}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <p className="text-[11px] text-[#3d4947]">
                        Data sekolah diisolasi berdasarkan <code className="font-mono font-bold">schoolId</code> akun, bukan input bebas.
                      </p>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('diagnosa-data')}
                          className="text-[11px] font-extrabold text-amber-700 hover:underline cursor-pointer"
                        >
                          Diagnosa Data &amp; Pulihkan Sekolah Lama →
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Kode Unik Sekolah untuk Form Tata Tertib (/tatib/[KODE_SEKOLAH]) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                    Kode Unik Sekolah (Link Laporan Tata Tertib /tatib/...)
                  </label>
                  <input
                    type="text"
                    value={config.schoolCode ?? deriveSchoolCode(config)}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        schoolCode: normalizeSchoolCode(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-bold font-mono uppercase"
                    placeholder="Contoh: SMPN2SUSUKAN"
                  />
                </div>

                {/* Jenjang, Status, Akreditasi Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Jenjang Satuan Pendidikan
                    </label>
                    <select
                      value={config.jenjang || 'SMP'}
                      onChange={(e) => setConfig({ ...config, jenjang: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    >
                      <option value="SMP">SMP (Sekolah Menengah Pertama)</option>
                      <option value="MTs">MTs (Madrasah Tsanawiyah)</option>
                      <option value="SMA">SMA (Sekolah Menengah Atas)</option>
                      <option value="SMK">SMK (Sekolah Menengah Kejuruan)</option>
                      <option value="MA">MA (Madrasah Aliyah)</option>
                      <option value="SD">SD (Sekolah Dasar)</option>
                      <option value="MI">MI (Madrasah Ibtidaiyah)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Status Sekolah
                    </label>
                    <select
                      value={config.statusSekolah || 'Negeri'}
                      onChange={(e) => setConfig({ ...config, statusSekolah: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    >
                      <option value="Negeri">Negeri</option>
                      <option value="Swasta">Swasta</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Akreditasi
                    </label>
                    <select
                      value={config.akreditasi || 'A'}
                      onChange={(e) => setConfig({ ...config, akreditasi: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    >
                      <option value="A">Akreditasi A (Unggul)</option>
                      <option value="B">Akreditasi B (Baik)</option>
                      <option value="C">Akreditasi C (Cukup)</option>
                      <option value="Belum Terakreditasi">Belum Terakreditasi</option>
                    </select>
                  </div>
                </div>

                {/* School Address Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                    Alamat Lengkap Sekolah (Jalan, Kelurahan, Kecamatan, Kab/Kota, Kode Pos)
                  </label>
                  <div className="relative">
                    <span className="absolute top-3 left-0 pl-3 flex items-start text-gray-400">
                      <MapPin className="w-4 h-4" />
                    </span>
                    <textarea
                      required
                      rows={2}
                      value={config.schoolAddress}
                      onChange={(e) => setConfig({ ...config, schoolAddress: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all"
                      placeholder="Tuliskan jalan, kecamatan, kabupaten, dan kode pos"
                    />
                  </div>
                </div>

                {/* Kontak & Nomor Surat Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Kontak Sekolah (Email, Telepon & Website)
                    </label>
                    <input
                      type="text"
                      value={config.phoneEmail || ''}
                      onChange={(e) => setConfig({ ...config, phoneEmail: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      placeholder="Email: sekolah@sch.id | Telp: (021) 123456"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Prefix Format Penomoran Surat
                    </label>
                    <input
                      type="text"
                      value={config.nomorSuratPrefix || '421.3 / BK / '}
                      onChange={(e) => setConfig({ ...config, nomorSuratPrefix: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#00685f] font-mono"
                      placeholder="Contoh: 421.3 / BK-SMP / "
                    />
                  </div>
                </div>

                {/* Kepala Sekolah Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Nama Kepala Sekolah & Gelar
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                        <User className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        required
                        value={config.principalName}
                        onChange={(e) => setConfig({ ...config, principalName: e.target.value })}
                        className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-semibold"
                        placeholder="Contoh: Drs. H. Suhardi, M.Pd."
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      NIP Kepala Sekolah
                    </label>
                    <input
                      type="text"
                      required
                      value={config.principalNip}
                      onChange={(e) => setConfig({ ...config, principalNip: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-transparent transition-all font-mono"
                      placeholder="Contoh: 19680320 199403 1 005"
                    />
                  </div>
                </div>

                {/* Guru BK / Koordinator BK Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Nama Guru BK / Koordinator BK
                    </label>
                    <input
                      type="text"
                      value={config.koordinatorBkName ?? activeCounselor?.name ?? 'Koordinator BK'}
                      onChange={(e) => setConfig({ ...config, koordinatorBkName: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      placeholder="Nama Koordinator BK"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      NIP Koordinator BK
                    </label>
                    <input
                      type="text"
                      value={config.koordinatorBkNip || '-'}
                      onChange={(e) => setConfig({ ...config, koordinatorBkNip: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#00685f] font-mono"
                      placeholder="NIP Koordinator BK"
                    />
                  </div>
                </div>

                {/* Tahun Ajaran & Semester Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Tahun Ajaran Aktif
                    </label>
                    <input
                      type="text"
                      value={config.tahunAjaran || '2024/2025'}
                      onChange={(e) => setConfig({ ...config, tahunAjaran: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      placeholder="2024/2025"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                      Semester Aktif
                    </label>
                    <select
                      value={config.semester || 'Ganjil'}
                      onChange={(e) => setConfig({ ...config, semester: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    >
                      <option value="Ganjil">Semester Ganjil (1)</option>
                      <option value="Genap">Semester Genap (2)</option>
                    </select>
                  </div>
                </div>

                {/* Konfigurasi Standar Panduan BK & PPKSP Permendikbudristek 46/2023 */}
                <div className="pt-4 border-t border-gray-200/80 space-y-4">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4.5 h-4.5 text-[#00685f]" />
                    <h4 className="text-xs font-black uppercase tracking-wider text-[#00685f]">
                      Konfigurasi Panduan BK Kurikulum Merdeka & Tim TPPK (PPKSP 2023)
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Kurikulum */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                        Kurikulum Satuan Pendidikan
                      </label>
                      <select
                        value={config.kurikulum || 'Kurikulum Merdeka'}
                        onChange={(e) => setConfig({ ...config, kurikulum: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      >
                        <option value="Kurikulum Merdeka">Kurikulum Merdeka (Standar Terbaru BSKAP)</option>
                        <option value="Kurikulum 2013">Kurikulum 2013 (K13 Revisi)</option>
                      </select>
                    </div>

                    {/* Ketua TPPK */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                        Ketua Tim TPPK Satuan Pendidikan
                      </label>
                      <input
                        type="text"
                        value={config.tppkKetua || ''}
                        onChange={(e) => setConfig({ ...config, tppkKetua: e.target.value })}
                        placeholder="Contoh: Koordinator BK / Wakasek Kesiswaan"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      />
                    </div>

                    {/* Nomor SK TPPK */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                        Nomor SK Penetapan TPPK Sekolah
                      </label>
                      <input
                        type="text"
                        value={config.tppkSkPenetapan || ''}
                        onChange={(e) => setConfig({ ...config, tppkSkPenetapan: e.target.value })}
                        placeholder="Contoh: SK/001/TPPK/SMPN2/2024"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      />
                    </div>

                    {/* Kontak Pengaduan Hotline TPPK */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-gray-700 block uppercase tracking-wider">
                        Kontak / Hotline Pengaduan TPPK Sekolah
                      </label>
                      <input
                        type="text"
                        value={config.tppkKontakPengaduan || ''}
                        onChange={(e) => setConfig({ ...config, tppkKontakPengaduan: e.target.value })}
                        placeholder="Contoh: 0812-3456-7890 (Layanan Pengaduan BK)"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {savedSuccess && (
                <div className="p-3 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-semibold animate-in fade-in slide-in-from-top-1">
                  Berhasil menyimpan pengaturan identitas sekolah! Data cetak PDF kini diperbarui secara real-time.
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="flex-1 flex items-center justify-center gap-2 px-5 py-3 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-sm font-bold transition-all shadow-md cursor-pointer active:scale-97"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Perubahan</span>
                </button>
                
                <button
                  type="button"
                  onClick={handleReset}
                  className="flex items-center justify-center gap-2 px-4 py-3 border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-xl text-sm font-bold transition-all cursor-pointer"
                  title="Reset ke Default"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span className="hidden sm:inline">Reset Default</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tab: Pengaturan Kelas Khusus Sekolah */}
      {!isSuperAdminViewActive && activeTab === 'kelas' && (
        <div className="space-y-4 animate-in fade-in duration-200" id="pengaturan-kelas-tab">
          <div className="bg-white rounded-2xl p-5 border border-[#bcc9c6]/40 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2">
                  <Grid className="w-4 h-4 text-[#00685f]" />
                  <span>Daftar Kelas {userSchoolLabel}</span>
                </h3>
                <p className="text-[11px] text-[#3d4947] font-medium mt-0.5">
                  Terisi: <strong>{schoolClassGroups.populatedClasses.length}</strong> kelas &bull; Kosong (buatan admin): <strong>{schoolClassGroups.emptyCustomClasses.length}</strong> kelas &bull; Total: <strong>{schoolClassGroups.allClasses.length}</strong> kelas
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshClasses(true)}
                disabled={isLoadingClasses}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#bcc9c6]/60 bg-[#f8faf9] hover:bg-gray-100 text-xs font-bold text-[#00685f] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingClasses ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {!isUserAdmin ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex items-start gap-2">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>Hanya Admin Sekolah yang dapat menambah, mengubah nama, atau menghapus kelas. Anda melihat daftar kelas sekolah secara baca-saja.</span>
              </div>
            ) : (
              <form onSubmit={handleAddSchoolClassesFromSettings} className="p-4 rounded-2xl bg-[#FAF9F5] border border-[#141418]/15 space-y-3">
                <div>
                  <h4 className="text-xs font-extrabold text-[#141418]">Tambah Kelas Baru</h4>
                  <p className="text-[11px] text-[#52525B]">
                    Ketik satu kelas (<span className="font-mono font-bold">7A</span>), daftar (<span className="font-mono font-bold">7A, 7B</span>), atau rentang (<span className="font-mono font-bold">7A-7D</span>).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newCustomClassInput}
                    onChange={(e) => setNewCustomClassInput(e.target.value)}
                    placeholder="Contoh: 7A atau 7A-7D, 8A-8D"
                    className="flex-1 min-w-[180px] px-3.5 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                  <button
                    type="submit"
                    disabled={isSavingClassTab}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isSavingClassTab ? 'Menyimpan...' : 'Tambah Kelas'}</span>
                  </button>
                </div>

                {/* Pembuat Rentang Cepat */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-200/70 text-[11px]">
                  <span className="font-bold text-[#52525B]">Buat cepat:</span>
                  <select
                    value={quickRangeGrade}
                    onChange={(e) => setQuickRangeGrade(e.target.value as '7' | '8' | '9')}
                    className="px-2 py-1 bg-white border border-gray-300 rounded-lg font-bold text-[#141418]"
                  >
                    <option value="7">Kelas 7</option>
                    <option value="8">Kelas 8</option>
                    <option value="9">Kelas 9</option>
                  </select>
                  <select
                    value={quickRangeStart}
                    onChange={(e) => setQuickRangeStart(e.target.value)}
                    className="px-2 py-1 bg-white border border-gray-300 rounded-lg font-bold text-[#141418]"
                  >
                    {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                  <span className="font-bold text-[#52525B]">s/d</span>
                  <select
                    value={quickRangeEnd}
                    onChange={(e) => setQuickRangeEnd(e.target.value)}
                    className="px-2 py-1 bg-white border border-gray-300 rounded-lg font-bold text-[#141418]"
                  >
                    {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const rangeToken = `${quickRangeGrade}${quickRangeStart}-${quickRangeGrade}${quickRangeEnd}`;
                      setNewCustomClassInput((prev) => (prev.trim() ? `${prev.trim()}, ${rangeToken}` : rangeToken));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#FFC224] border border-[#141418] text-[#141418] font-extrabold cursor-pointer"
                  >
                    Sisipkan {quickRangeGrade}{quickRangeStart}-{quickRangeGrade}{quickRangeEnd}
                  </button>
                </div>
              </form>
            )}

            {/* Daftar Kelas Sekolah */}
            {schoolClassGroups.allClasses.length === 0 ? (
              <div className="p-8 rounded-2xl border-2 border-dashed border-gray-200 bg-[#FAF9F5] text-center space-y-1.5">
                <p className="text-sm font-extrabold text-[#141418]">Belum ada kelas di sekolah ini.</p>
                <p className="text-xs text-[#52525B]">
                  Tambahkan kelas di atas (misal: 7A-7D) atau import data siswa di menu Data Siswa.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-2xl overflow-hidden bg-white">
                {schoolClassGroups.allClasses.map((cls) => {
                  const isRenaming = renamingClassLabel === cls.label;
                  const isConfirmingDelete = confirmDeleteClassLabel === cls.label;
                  const isEditingWali = editingClassWaliLabel === cls.label;
                  const canDelete = cls.total === 0;
                  const matchedWali = waliKelasList.find(
                    (w) => getNormalizedClassKey(w?.class || '') === getNormalizedClassKey(cls.label)
                  );
                  const hasValidWali = Boolean(matchedWali?.name?.trim() && matchedWali.name.trim() !== '-');
                  return (
                    <div key={cls.key} className="p-3.5 space-y-2.5 hover:bg-gray-50/70">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`px-3 py-1.5 rounded-xl border-[1.6px] border-[#141418] font-extrabold text-sm shrink-0 ${
                              cls.total > 0 ? 'bg-[#E7FBF0] text-[#05603A]' : 'bg-[#FFF5D6] text-[#7A5300]'
                            }`}
                          >
                            {cls.label}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#0b1c30]">
                              {cls.total} Siswa{' '}
                              <span className="font-mono text-[10.5px] font-semibold text-[#52525B]">
                                (L:{cls.male} P:{cls.female})
                              </span>
                            </p>
                            <p className="text-[11px] font-semibold text-[#3d4947] mt-0.5">
                              {hasValidWali ? (
                                <>
                                  Wali Kelas: <strong className="text-[#0b1c30]">{matchedWali!.name}</strong>
                                  {matchedWali!.phone && matchedWali!.phone !== '-' ? (
                                    <span className="font-mono text-[10.5px] text-[#00685f]"> · WA: {matchedWali!.phone}</span>
                                  ) : (
                                    <span className="text-[10.5px] text-amber-700"> · No. WA belum diisi</span>
                                  )}
                                </>
                              ) : (
                                <span className="text-amber-700">Wali kelas belum diatur</span>
                              )}
                            </p>
                          </div>
                        </div>

                        {isUserAdmin && (
                          <div className="flex flex-wrap items-center gap-2">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={renameClassValue}
                                  onChange={(e) => setRenameClassValue(e.target.value)}
                                  placeholder="Nama baru (mis. 7B)"
                                  className="w-28 px-2.5 py-1.5 border border-[#00685f] rounded-lg text-xs font-bold text-[#141418]"
                                />
                                <button
                                  type="button"
                                  disabled={isSavingClassTab}
                                  onClick={() => handleConfirmRenameClass(cls.label)}
                                  className="p-1.5 rounded-lg bg-[#00685f] text-white cursor-pointer disabled:opacity-50"
                                  title="Simpan nama kelas"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingClassLabel(null);
                                    setRenameClassValue('');
                                  }}
                                  className="p-1.5 rounded-lg bg-gray-100 text-gray-600 cursor-pointer"
                                  title="Batal"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : isConfirmingDelete ? (
                              <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl">
                                <span className="text-[11px] font-bold text-rose-800">Hapus {cls.label}?</span>
                                <button
                                  type="button"
                                  disabled={isSavingClassTab}
                                  onClick={() => handleConfirmDeleteEmptyClass(cls.label)}
                                  className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Ya
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteClassLabel(null)}
                                  className="px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-700 text-[11px] font-bold cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingClassLabel(null);
                                    setConfirmDeleteClassLabel(null);
                                    if (isEditingWali) {
                                      setEditingClassWaliLabel(null);
                                    } else {
                                      setEditingClassWaliLabel(cls.label);
                                      setClassWaliName(hasValidWali ? matchedWali!.name : '');
                                      setClassWaliPhone(matchedWali?.phone && matchedWali.phone !== '-' ? matchedWali.phone : '');
                                      setClassWaliEmail(matchedWali?.email || '');
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                                    hasValidWali
                                      ? 'border-[#00685f]/35 bg-[#e6f4f1] hover:bg-[#d5ece7] text-[#005049]'
                                      : 'border-[#141418] bg-[#FFC224] hover:bg-[#f2b316] text-[#141418]'
                                  }`}
                                >
                                  <UserCheck className="w-3 h-3" />
                                  <span>{isEditingWali ? 'Tutup' : hasValidWali ? 'Edit Wali Kelas' : 'Atur Wali Kelas'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingClassWaliLabel(null);
                                    setConfirmDeleteClassLabel(null);
                                    setRenamingClassLabel(cls.label);
                                    setRenameClassValue(cls.label);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-[#0b1c30] cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Ubah Nama</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={!canDelete}
                                  onClick={() => {
                                    if (!canDelete) return;
                                    setEditingClassWaliLabel(null);
                                    setRenamingClassLabel(null);
                                    setConfirmDeleteClassLabel(cls.label);
                                  }}
                                  title={canDelete ? `Hapus kelas kosong ${cls.label}` : 'Kelas yang masih memiliki siswa tidak dapat dihapus'}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold ${
                                    canDelete
                                      ? 'border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer'
                                      : 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                                  }`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Hapus</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {isUserAdmin && isEditingWali && (
                        <div className="p-3 rounded-xl bg-[#FAF9F5] border border-[#141418]/20 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-4 space-y-1">
                            <label className="text-[10px] font-bold text-[#3d4947] uppercase tracking-wider block">
                              Nama Wali Kelas {cls.label}
                            </label>
                            <input
                              type="text"
                              value={classWaliName}
                              onChange={(e) => setClassWaliName(e.target.value)}
                              placeholder="Contoh: Ibu Siti Aminah, S.Pd."
                              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                            />
                          </div>
                          <div className="sm:col-span-3 space-y-1">
                            <label className="text-[10px] font-bold text-[#3d4947] uppercase tracking-wider block">
                              No. WhatsApp
                            </label>
                            <input
                              type="text"
                              value={classWaliPhone}
                              onChange={(e) => setClassWaliPhone(e.target.value)}
                              placeholder="081234567890"
                              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs font-mono font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                            />
                          </div>
                          <div className="sm:col-span-3 space-y-1">
                            <label className="text-[10px] font-bold text-[#3d4947] uppercase tracking-wider block">
                              Email Akun (opsional)
                            </label>
                            <input
                              type="email"
                              value={classWaliEmail}
                              onChange={(e) => setClassWaliEmail(e.target.value)}
                              placeholder="wali@sekolah.sch.id"
                              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                            />
                          </div>
                          <div className="sm:col-span-2 flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveClassWali(cls.label)}
                              className="flex-1 px-3 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-lg text-xs font-extrabold cursor-pointer"
                            >
                              Simpan
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab: Wali Kelas & Notifikasi Email */}
      {!isSuperAdminViewActive && activeTab === 'walikelas' && (
        <div className="space-y-6 animate-in fade-in duration-200" id="walikelas-tab-container">
          {/* Email Notification Settings Banner/Card */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-8 space-y-2">
              <h3 className="font-extrabold text-[#0b1c30] flex items-center gap-2">
                <Settings className="w-5 h-5 text-[#00685f]" />
                <span>Atur Ambang Batas Eskalasi Dukungan Karakter</span>
              </h3>
              <p className="text-xs text-gray-600 font-medium leading-relaxed">
                Tentukan jumlah akumulasi bobot pembinaan perilaku minimal yang akan memicu pengiriman draft email pendampingan kesiswaan otomatis ke Wali Kelas yang bersangkutan.
              </p>
            </div>
            <div className="md:col-span-4 flex items-center gap-3 justify-end">
              <label className="text-xs font-bold text-gray-700 uppercase shrink-0">Minimal Bobot:</label>
              <input
                type="number"
                min={1}
                max={250}
                value={threshold}
                onChange={(e) => handleSaveThreshold(parseInt(e.target.value) || 20)}
                className="w-24 px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-center font-bold text-sm text-[#00685f] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
              />
              <span className="text-xs text-gray-500 font-semibold">Bobot</span>
            </div>
          </div>

          {/* Wali Kelas Management Section */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
              <div>
                <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2">
                  <Users className="w-4.5 h-4.5 text-[#00685f]" />
                  <span>Daftar Wali Kelas {userSchoolLabel}</span>
                </h3>
                <p className="text-[11px] text-gray-500 font-medium">Hubungkan nama kelas dengan nama wali kelas serta alamat email aktif.</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={waliKelasFileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportWaliKelasExcel}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={handleDownloadWaliKelasTemplate}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  title="Unduh template Excel Wali Kelas"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => waliKelasFileInputRef.current?.click()}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-[#00685f]/40 bg-[#e6f4f1] hover:bg-[#d5ece7] text-[#005049] rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                  title="Impor data Wali Kelas dari file Excel"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Import Excel</span>
                </button>
                {schoolClassGroups.allLabels.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetWaliKelas}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    title="Susun daftar wali kelas dari kelas sekolah saat ini"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Isi dari Kelas</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsAdding(!isAdding)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {isAdding ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{isAdding ? 'Batal' : 'Tambah Wali Kelas'}</span>
                </button>
              </div>
            </div>

            {/* Add New Wali Kelas Form Panel */}
            {isAdding && (
              <form onSubmit={handleAddNew} className="bg-gray-50 rounded-xl p-5 border border-gray-200/80 grid grid-cols-1 md:grid-cols-12 gap-4 animate-in slide-in-from-top-2 duration-200">
                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-[10px] font-bold text-gray-700 block uppercase tracking-wider">Nama Kelas</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 7A"
                    value={newClass}
                    onChange={(e) => setNewClass(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#00685f] font-semibold"
                  />
                </div>
                <div className="md:col-span-3 space-y-1.5">
                  <label className="text-[10px] font-bold text-gray-700 block uppercase tracking-wider">Nama Wali Kelas & Gelar</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Ibu Nona Marlina, S.Pd."
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>
                <div className="md:col-span-3 space-y-1.5">
                  <label className="text-[10px] font-bold text-gray-700 block uppercase tracking-wider">Alamat Email (Opsional)</label>
                  <input
                    type="email"
                    placeholder="Contoh: wali.kelas.7a@sekolah.sch.id"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>
                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-[10px] font-bold text-gray-700 block uppercase tracking-wider">No. HP / WA</label>
                  <input
                    type="text"
                    placeholder="Contoh: 081234567801"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>
                <div className="md:col-span-2 flex items-end">
                  <button
                    type="submit"
                    className="w-full min-h-[44px] py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
                  >
                    Simpan Baru
                  </button>
                </div>
              </form>
            )}

            {/* Filter Search Bar */}
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400 pointer-events-none">
                <Search className="w-4 h-4" />
              </span>
              <input
                type="text"
                placeholder="Cari kelas, nama wali kelas atau email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full min-h-[44px] pl-9 pr-4 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#00685f] font-semibold"
              />
            </div>

            {(() => {
              const filteredWaliRows = waliKelasList
                .map((item, origIndex) => ({ item, origIndex }))
                .filter(({ item }) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.class.toLowerCase().includes(q) ||
                    item.name.toLowerCase().includes(q) ||
                    item.email.toLowerCase().includes(q) ||
                    (item.phone && item.phone.toLowerCase().includes(q))
                  );
                });

              return (
                <>
                  {/* Mobile Card List (< md) */}
                  <div className="md:hidden space-y-2.5">
                    {filteredWaliRows.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-gray-200 bg-gray-50/70 text-xs font-semibold text-gray-500">
                        Belum ada wali kelas terdaftar. Unggah file Excel, tekan &quot;Isi dari Kelas&quot;, atau &quot;Tambah Wali Kelas&quot;.
                      </div>
                    ) : (
                      filteredWaliRows.map(({ item, origIndex }) => {
                        const isEditing = editingIndex === origIndex;
                        return (
                          <div
                            key={`${item.class}-${origIndex}`}
                            className={`p-3.5 rounded-xl border border-gray-200 bg-[#f8faf9] space-y-2.5 ${
                              isEditing ? 'ring-2 ring-[#00685f]' : ''
                            }`}
                          >
                            {isEditing ? (
                              <div className="space-y-2.5">
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    value={editClass}
                                    onChange={(e) => setEditClass(e.target.value)}
                                    placeholder="Kelas"
                                    className="w-full min-h-[44px] px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs font-bold"
                                  />
                                  <input
                                    type="text"
                                    value={editPhone}
                                    onChange={(e) => setEditPhone(e.target.value)}
                                    placeholder="No. HP / WA"
                                    className="w-full min-h-[44px] px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs"
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  placeholder="Nama Wali Kelas"
                                  className="w-full min-h-[44px] px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs font-semibold"
                                />
                                <input
                                  type="email"
                                  value={editEmail}
                                  onChange={(e) => setEditEmail(e.target.value)}
                                  placeholder="Email Wali Kelas"
                                  className="w-full min-h-[44px] px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingIndex(null)}
                                    className="min-h-[44px] px-3 py-2 bg-gray-100 text-gray-700 rounded-lg text-xs font-bold cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEdit(origIndex)}
                                    className="min-h-[44px] px-3 py-2 bg-[#00685f] text-white rounded-lg text-xs font-extrabold cursor-pointer"
                                  >
                                    Simpan
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-extrabold text-[#0b1c30]">
                                      {item.class} · {item.name}
                                    </p>
                                    <p className="text-[11px] font-mono text-gray-600 truncate mt-0.5">
                                      {item.email}
                                    </p>
                                    <p className="text-[11px] font-mono text-gray-600 mt-0.5 tabular-nums">
                                      WA: {item.phone || '-'}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleEdit(origIndex)}
                                      className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 rounded-lg transition-colors cursor-pointer"
                                      title="Edit"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDelete(origIndex)}
                                      className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-white border border-gray-200 hover:bg-red-50 text-red-600 rounded-lg transition-colors cursor-pointer"
                                      title="Hapus"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Table of Wali Kelas (Desktop >= md) */}
                  <div className="hidden md:block overflow-x-auto rounded-xl border border-gray-200/80">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-50 text-gray-700 font-extrabold uppercase border-b border-gray-200 tracking-wider">
                          <th className="px-4 py-3 w-1/5">Kelas</th>
                          <th className="px-4 py-3 w-1/4">Wali Kelas</th>
                          <th className="px-4 py-3 w-1/4">Email Notifikasi</th>
                          <th className="px-4 py-3 w-1/5">No. HP / WA</th>
                          <th className="px-4 py-3 text-center w-24">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                        {filteredWaliRows.map(({ item, origIndex }) => {
                          const isEditing = editingIndex === origIndex;
                          return (
                            <tr key={`${item.class}-${origIndex}`} className={`hover:bg-gray-50/50 transition-colors ${isEditing ? 'bg-amber-50/20' : ''}`}>
                              {isEditing ? (
                                <>
                                  <td className="px-3 py-2">
                                    <input
                                      type="text"
                                      value={editClass}
                                      onChange={(e) => setEditClass(e.target.value)}
                                      className="w-full px-2 py-1.5 border border-gray-300 rounded bg-white font-bold"
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <input
                                      type="text"
                                      value={editName}
                                      onChange={(e) => setEditName(e.target.value)}
                                      className="w-full px-2 py-1.5 border border-gray-300 rounded bg-white"
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <input
                                      type="email"
                                      value={editEmail}
                                      onChange={(e) => setEditEmail(e.target.value)}
                                      className="w-full px-2 py-1.5 border border-gray-300 rounded bg-white"
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <input
                                      type="text"
                                      value={editPhone}
                                      onChange={(e) => setEditPhone(e.target.value)}
                                      className="w-full px-2 py-1.5 border border-gray-300 rounded bg-white"
                                      placeholder="Contoh: 081234567801"
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEdit(origIndex)}
                                        className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 rounded cursor-pointer"
                                        title="Simpan"
                                      >
                                        <Check className="w-4 h-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingIndex(null)}
                                        className="p-1.5 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded cursor-pointer"
                                        title="Batal"
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="px-4 py-3 font-bold text-gray-900">{item.class}</td>
                                  <td className="px-4 py-3 text-gray-800">{item.name}</td>
                                  <td className="px-4 py-3 font-mono text-[11px] text-gray-500">
                                    <span className="flex items-center gap-1">
                                      <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                      <span>{item.email}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 font-mono text-[11px] text-gray-500 tabular-nums">
                                    <span className="flex items-center gap-1">
                                      <span className="text-emerald-600 font-bold px-1 bg-emerald-50 rounded text-[9px] mr-1">WA</span>
                                      <span>{item.phone || '-'}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleEdit(origIndex)}
                                        className="p-1.5 hover:bg-gray-100 text-gray-500 hover:text-gray-800 rounded transition-colors cursor-pointer"
                                        title="Edit"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDelete(origIndex)}
                                        className="p-1.5 hover:bg-red-50 text-red-500 hover:text-red-700 rounded transition-colors cursor-pointer"
                                        title="Hapus"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                        {filteredWaliRows.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-gray-400 font-semibold">
                              Belum ada wali kelas terdaftar. Unggah file Excel, tekan &quot;Isi dari Kelas&quot;, atau &quot;Tambah Wali Kelas&quot; untuk memulai.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              );
            })()}

            {/* Alert Banner */}
            <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-200/40 flex gap-3 text-xs text-emerald-800 font-semibold">
              <Info className="w-4.5 h-4.5 text-emerald-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Alur Kerja Sistem Otomatis:</strong> Setiap kali kasus baru dicatat untuk siswa yang membuat total akumulasi bobot pembinaannya menyentuh atau melebihi batas <strong>{threshold} bobot</strong>, sistem akan secara otomatis memicu draf surat elektronik bimbingan konseling/pendampingan karakter yang siap dikirimkan secara instan ke email Wali Kelas di atas.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Standar Tata Tertib & Bobot Pelanggaran Fleksibel */}
      {!isSuperAdminViewActive && activeTab === 'tata-tertib' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header Banner Penyesuaian Panduan BK Terbaru */}
          <div className="bg-[#141418] border-2 border-[#141418] shadow-[3px_3px_0px_#FFC224] rounded-2xl p-5 text-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 border border-teal-700/60">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-teal-300 text-teal-950">
                  Panduan BK Resmi Kemendikbudristek
                </span>
                <span className="text-teal-200 text-xs font-semibold">Permendikbudristek No. 46/2023 & BSKAP</span>
              </div>
              <h3 className="text-base font-black">
                Konfigurasi Standar Disiplin Positif & Alur TPPK (Kurikulum Merdeka)
              </h3>
              <p className="text-xs text-teal-100/90 font-medium leading-relaxed">
                Menyesuaikan tata tertib sekolah Anda secara otomatis dengan 6 bentuk kekerasan satuan pendidikan, pendekatan Segitiga Restitusi, perlindungan kerahasiaan murid, dan peran Manajer Guru BK.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const res = applyLatestBkGuideConfig();
                setUploadFeedback(`Standar Panduan BK & PPKSP Terbaru berhasil diterapkan (${res.count} kategori aktif)!`);
                setTimeout(() => setUploadFeedback(null), 4500);
              }}
              className="px-4.5 py-2.5 bg-white text-[#00685f] hover:bg-teal-50 active:scale-97 rounded-xl text-xs font-black transition-all shadow-md cursor-pointer shrink-0 flex items-center gap-2 self-start md:self-center"
            >
              <Lightbulb className="w-4 h-4 text-[#00685f]" />
              <span>Terapkan Standar BK Terbaru (1-Klik)</span>
            </button>
          </div>

          <PengaturanTataTertibPelanggaran
            onShowToast={(msg, type) => {
              setUploadFeedback(msg);
              setTimeout(() => setUploadFeedback(null), 4500);
            }}
          />
        </div>
      )}

      {/* Tab: Multi-Akun & Manajemen Database */}
      {!isSuperAdminViewActive && activeTab === 'database' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Card Penjelasan Utama */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-6">
            <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2 pb-2 border-b border-gray-100">
              <Users className="w-4.5 h-4.5 text-[#00685f]" />
              <span>Solusi Penggunaan Bersama Rekan Sejawat (3 Guru BK)</span>
            </h3>

            <p className="text-xs text-[#3d4947] leading-relaxed">
              ELING BK ({config.schoolName}) didesain untuk mendukung fleksibilitas kolaborasi bimbingan konseling secara terintegrasi maupun mandiri. Berikut adalah pilihan konfigurasi terbaik untuk Anda dan 2 rekan sejawat BK lainnya:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Card Opsi A */}
              <div className="p-4 bg-[#f8fafa] rounded-xl border border-gray-100 space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-teal-50 text-[#00685f] text-[11px] font-bold flex items-center justify-center border border-[#00685f]/20">A</span>
                  <h4 className="font-extrabold text-xs text-[#0b1c30]">Berbeda Laptop / Perangkat (Sangat Direkomendasikan)</h4>
                </div>
                <p className="text-[11px] text-[#3d4947]/85 leading-relaxed">
                  Karena aplikasi ini berjalan langsung pada browser, maka membuka aplikasi di laptop/perangkat pribadi masing-masing otomatis akan membuat database lokal yang terpisah secara alami di browser tersebut. 
                </p>
                <p className="text-[11px] text-[#3d4947]/85 leading-relaxed font-bold">
                  Setiap Guru BK hanya perlu masuk ke menu &quot;Integrasi Google&quot; dan menyinkronkan dengan akun Google & file Spreadsheet pribadinya masing-masing!
                </p>
              </div>

              {/* Card Opsi B */}
              <div className="p-4 bg-[#f8fafa] rounded-xl border border-gray-100 space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-teal-50 text-[#00685f] text-[11px] font-bold flex items-center justify-center border border-[#00685f]/20">B</span>
                  <h4 className="font-extrabold text-xs text-[#0b1c30]">Berbagi Browser / Perangkat yang Sama</h4>
                </div>
                <p className="text-[11px] text-[#3d4947]/85 leading-relaxed">
                  Jika Anda dan rekan sejawat bergantian menggunakan satu laptop/komputer yang sama, Anda dapat mengaktifkan fitur <strong>Isolasi Database (Database Mandiri per Akun)</strong> di bawah ini.
                </p>
                <p className="text-[11px] text-[#3d4947]/85 leading-relaxed font-bold">
                  Sistem akan mengisolasi ruang penyimpanan localStorage berdasarkan Akun Konselor yang sedang aktif sehingga data Anda tidak akan tercampur!
                </p>
              </div>
            </div>
          </div>

          {/* Status Database Realtime Cloud (Firebase Firestore) */}
          <div className="bg-[#141418] border-2 border-[#141418] shadow-[3px_3px_0px_#00C875] text-white rounded-2xl p-6 shadow-md space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/15">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/10 backdrop-blur-md rounded-xl text-emerald-300">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <span>Database Cloud Realtime (Firebase Firestore)</span>
                  </h3>
                  <p className="text-[11px] text-emerald-100/80">
                    Sinkronisasi otomatis tanpa perlu ekspor/impor manual
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-400/20 text-emerald-200 border border-emerald-300/30 rounded-full text-[10px] font-extrabold uppercase tracking-wide">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400"></span>
                </span>
                Cloud Realtime Aktif
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="bg-white/10 p-3.5 rounded-xl border border-white/10 space-y-1">
                <p className="font-extrabold text-emerald-200 text-[11px]">⚡ Otomatis Realtime</p>
                <p className="text-[11px] text-emerald-50/80 leading-relaxed">
                  Setiap kali menambah/mengedit siswa, pelanggaran, bimbingan, atau jurnal, data langsung tersimpan secara live.
                </p>
              </div>
              <div className="bg-white/10 p-3.5 rounded-xl border border-white/10 space-y-1">
                <p className="font-extrabold text-emerald-200 text-[11px]">🔒 Bebas Tertimpa</p>
                <p className="text-[11px] text-emerald-50/80 leading-relaxed">
                  Sistem Cloud Firestore menyimpan setiap dokumen secara mandiri sehingga risiko data terhapus atau tertimpa sangat minim.
                </p>
              </div>
              <div className="bg-white/10 p-3.5 rounded-xl border border-white/10 space-y-1">
                <p className="font-extrabold text-emerald-200 text-[11px]">📱 Multi-Perangkat</p>
                <p className="text-[11px] text-emerald-50/80 leading-relaxed">
                  Sekali login di laptop atau HP mana pun, data langsung terhubung otomatis tanpa harus ekspor/impor JSON lagi.
                </p>
              </div>
            </div>
          </div>

          {/* Pengaturan Mode Database */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-5">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2">
                <Database className="w-4.5 h-4.5 text-[#00685f]" />
                <span>Mode Penyimpanan Database Lokal</span>
              </h3>
              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide uppercase ${
                dbMode === 'isolated' 
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' 
                  : 'bg-amber-50 text-amber-700 border border-amber-100'
              }`}>
                {dbMode === 'isolated' ? 'Isolasi Akun Aktif' : 'Database Bersama (Shared)'}
              </span>
            </div>

            <p className="text-xs text-[#3d4947]/80 leading-relaxed">
              Pilih mode penyimpanan yang sesuai dengan kebutuhan operasional BK di SMP Negeri 2 Susukan:
            </p>

            <div className="space-y-3">
              {/* Mode Bersama */}
              <button
                type="button"
                onClick={() => handleToggleDbMode('shared')}
                className={`w-full text-left p-4 rounded-xl border transition-all flex gap-3 cursor-pointer items-start ${
                  dbMode === 'shared'
                    ? 'bg-[#00685f]/5 border-[#00685f] ring-1 ring-[#00685f]/20'
                    : 'bg-white border-gray-200 hover:border-gray-300'
                }`}
              >
                <Layers className={`w-5 h-5 mt-0.5 shrink-0 ${dbMode === 'shared' ? 'text-[#00685f]' : 'text-gray-400'}`} />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-xs text-[#0b1c30]">Mode Database Bersama (Shared Database)</span>
                    {dbMode === 'shared' && <span className="bg-[#00685f] text-white text-[8px] font-extrabold px-1.5 py-0.2 rounded-full">AKTIF</span>}
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Satu database lokal yang sama digunakan bersama-sama oleh semua akun konselor pada browser ini. Data siswa, catatan pelanggaran, dan riwayat bimbingan konseling digabungkan dalam satu wadah global.
                  </p>
                </div>
              </button>

              {/* Mode Isolasi */}
              <button
                type="button"
                onClick={() => handleToggleDbMode('isolated')}
                className={`w-full text-left p-4 rounded-xl border transition-all flex gap-3 cursor-pointer items-start ${
                  dbMode === 'isolated'
                    ? 'bg-[#00685f]/5 border-[#00685f] ring-1 ring-[#00685f]/20'
                    : 'bg-white border-gray-200 hover:border-gray-300'
                }`}
              >
                <Lock className={`w-5 h-5 mt-0.5 shrink-0 ${dbMode === 'isolated' ? 'text-[#00685f]' : 'text-gray-400'}`} />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-xs text-[#0b1c30]">Mode Database Mandiri per Akun (Isolated Database)</span>
                    {dbMode === 'isolated' && <span className="bg-[#00685f] text-white text-[8px] font-extrabold px-1.5 py-0.2 rounded-full">AKTIF</span>}
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Setiap akun konselor yang masuk akan memiliki ruang kerja lokal yang terpisah secara otomatis berdasarkan UID akun masing-masing.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Petunjuk Penyusunan & Sinkronisasi */}
          <div className="bg-[#00685f]/5 rounded-xl border border-[#00685f]/15 p-4 space-y-3">
            <h4 className="font-extrabold text-xs text-[#00685f] flex items-center gap-2">
              <Info className="w-4.5 h-4.5 shrink-0" />
              <span>Panduan Kolaborasi Multi-Konselor (Rekan Sejawat)</span>
            </h4>
            <div className="space-y-2 text-[11px] text-[#3d4947] leading-relaxed">
              <p>
                <strong>1. Pembagian Kelas Bimbingan:</strong> Admin dapat mengatur hak akses kelas bimbingan setiap Guru BK di tab Hak Akses & Pengguna:
              </p>
              <ul className="list-disc list-inside pl-2 space-y-1 font-semibold text-gray-700 font-sans">
                <li>Guru BK Kelas 7 &rarr; Kelas Bimbingan 7</li>
                <li>Guru BK Kelas 8 &rarr; Kelas Bimbingan 8</li>
                <li>Guru BK Kelas 9 &rarr; Kelas Bimbingan 9</li>
              </ul>
              <p className="mt-2">
                <strong>2. Pengaturan Sinkronisasi Google Sheets:</strong> Jika Anda menggunakan <strong>Mode Database Mandiri per Akun</strong>, setiap kali akun konselor masuk, mereka dapat menautkan akun Google pribadinya di menu <strong>Integrasi Google</strong>. Spreadsheet baru bernama <em>&quot;Database BK Sekolah&quot;</em> akan otomatis dibuat di Google Drive masing-masing konselor, memastikan kedaulatan data tetap aman di akun Google Drive pribadi mereka.
              </p>
            </div>
          </div>

          {/* Pembersihan Data Dummy / Bawaan */}
          <div className="bg-amber-50/50 rounded-2xl p-6 border border-amber-200 shadow-sm space-y-4">
            <h3 className="font-extrabold text-sm text-amber-900 flex items-center gap-2 pb-2 border-b border-amber-200/60">
              <Trash2 className="w-4.5 h-4.5 text-amber-700" />
              <span>Bersihkan & Hapus Data Bawaan / Dummy</span>
            </h3>
            
            <p className="text-xs text-amber-900/80 leading-relaxed">
              Jika Anda ingin memastikan database benar-benar bersih dari data sampel/dummy bawaan (seperti siswa contoh, pelanggaran sampel, atau jurnal simulasi), tekan tombol di bawah. Sistem akan memindai dan menghapus seluruh data dummy secara permanen dari LocalStorage dan Firestore Cloud Database.
            </p>

            <div className="pt-1">
              <button
                type="button"
                onClick={handlePurgeDummyData}
                disabled={isPurging}
                className="inline-flex items-center gap-2 px-4.5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-97"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isPurging ? 'Memproses Pembersihan...' : 'Bersihkan Data Dummy Sekarang'}</span>
              </button>
            </div>
          </div>

          {/* Fitur Backup & Restore Data Manual */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-4">
            <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2 pb-2 border-b border-gray-100">
              <RefreshCw className="w-4.5 h-4.5 text-[#00685f]" />
              <span>Pencadangan & Pemulihan Data Manual (Backup & Restore)</span>
            </h3>
            
            <p className="text-xs text-[#3d4947]/80 leading-relaxed">
              Untuk mengantisipasi terhapusnya data akibat pembersihan cache browser oleh banyak pengguna, Anda dapat mengunduh seluruh isi database Anda berupa file cadangan <code className="bg-gray-100 px-1 py-0.5 rounded font-mono font-bold text-gray-700">.json</code> ke komputer Anda, serta memulihkannya kapan saja.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={handleExportDatabase}
                className="inline-flex items-center gap-1.5 px-4.5 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-97"
              >
                <Download className="w-4 h-4" />
                <span>Unduh File Cadangan (Export JSON)</span>
              </button>

              <button
                type="button"
                onClick={handleExportArchiveExcel}
                className="inline-flex items-center gap-1.5 px-4.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-97"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Ekspor Arsip ke Excel</span>
              </button>

              <button
                type="button"
                onClick={handleExportArchiveCSV}
                className="inline-flex items-center gap-1.5 px-4.5 py-2.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-97"
              >
                <Download className="w-4 h-4" />
                <span>Ekspor Arsip ke CSV</span>
              </button>
              
              <label
                className={`inline-flex items-center gap-1.5 px-4.5 py-2.5 border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-97 ${
                  isReadingImportFile || isRestoringImport
                    ? 'opacity-60 pointer-events-none'
                    : 'cursor-pointer'
                }`}
              >
                {isReadingImportFile || isRestoringImport ? (
                  <RefreshCw className="w-4 h-4 text-[#00685f] animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 text-gray-500" />
                )}
                <span>
                  {isReadingImportFile
                    ? 'Membaca JSON...'
                    : isRestoringImport
                    ? 'Memulihkan data...'
                    : 'Pulihkan dari File (Import JSON)'}
                </span>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={isReadingImportFile || isRestoringImport}
                  onChange={handleImportDatabase}
                  className="hidden"
                />
              </label>
            </div>

            {importStatusBanner && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                  importStatusBanner.type === 'loading'
                    ? 'bg-teal-50 border-teal-200 text-[#00685f]'
                    : importStatusBanner.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : importStatusBanner.type === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-extrabold">
                  <div className="flex items-center gap-2">
                    {importStatusBanner.type === 'loading' ? (
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    ) : importStatusBanner.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{importStatusBanner.text}</span>
                  </div>
                  {importStatusBanner.type === 'loading' && importProgress && (
                    <span className="tabular-nums">
                      {importProgress.processed} / {importProgress.total}
                    </span>
                  )}
                </div>
                {importStatusBanner.type === 'loading' && importProgress && (
                  <p className="text-[11px] font-semibold">
                    Sedang memproses: {importProgress.currentLabel}
                  </p>
                )}
                {importStatusBanner.details && importStatusBanner.details.length > 0 && (
                  <div className="space-y-0.5 pt-0.5">
                    {importStatusBanner.details.map((d, idx) => (
                      <p key={idx} className="text-[11px]">
                        {d}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] text-[#3d4947]/75">
              Tombol <strong>Ekspor Arsip ke Excel / CSV</strong> mengekspor seluruh catatan <strong>violations</strong> (riwayat lama &amp; rujukan catatan kedisiplinan) beserta <strong>services</strong> (layanan BK) untuk arsip sekolah.
            </p>
          </div>

          {/* Persiapan Go Public & Setup Database Sekolah Baru */}
          <div className="bg-[#E7FBF0] rounded-2xl p-6 border border-teal-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-teal-200/60">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-[#00685f] text-white rounded-xl">
                  <Lightbulb className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0b1c30]">
                    Kesiapan Rilis Publik (Go Public) & Setup Sekolah Baru
                  </h3>
                  <p className="text-[11px] text-[#00685f] font-semibold">
                    Alat bantu konfigurasi mandiri untuk satuan pendidikan baru atau pemulihan data
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-black uppercase tracking-wider bg-teal-100 text-teal-800 px-2.5 py-1 rounded-full border border-teal-300">
                Multi-Sekolah Ready
              </span>
            </div>

            <p className="text-xs text-gray-700 leading-relaxed font-medium">
              Aplikasi ELING BK siap digunakan untuk sekolah umum di seluruh Indonesia. Anda dapat membersihkan data siswa contoh untuk mulai dari nol, memulihkan data percontohan jika ingin uji coba, atau memulihkan akun Koordinator BK jika akun Anda hilang/terhapus.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">

              {/* 2. Setup Bersih Sekolah Baru */}
              <div className="p-4 bg-white rounded-xl border border-teal-200 shadow-2xs space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700">
                    <Building2 className="w-4 h-4" />
                    <span>Setup Sekolah Baru</span>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-snug">
                    Unduh cadangan otomatis lalu kosongkan data siswa lama untuk memulai sekolah baru dengan data bersih.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSetupFreshSchool}
                  className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-97 text-center"
                >
                  ✨ Mulai Database Bersih
                </button>
              </div>

              {/* 3. Muat Ulang Data Percontohan / Demo */}
              <div className="p-4 bg-white rounded-xl border border-teal-200 shadow-2xs space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700">
                    <Database className="w-4 h-4" />
                    <span>Muat Data Demo</span>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-snug">
                    Muat kembali data simulasi siswa, pelanggaran, dan layanan BK untuk kebutuhan demonstrasi atau pelatihan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleReloadDemoData}
                  className="w-full py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-97 text-center"
                >
                  📥 Muat Data Demo
                </button>
              </div>
            </div>
          </div>

          {/* Konsep Keamanan Database Anti-Penimpaan */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-4">
            <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2 pb-2 border-b border-gray-100">
              <ShieldAlert className="w-4.5 h-4.5 text-[#ba1a1a]" />
              <span>Konsep Keamanan Database & Pencegahan Penimpaan Data</span>
            </h3>
            
            <p className="text-xs text-[#3d4947]/90 leading-relaxed">
              Ketika sistem digunakan oleh banyak guru secara bersamaan, risiko kehilangan data akibat penimpaan (race conditions) merupakan hal yang sangat kritis. Sistem ini dirancang dengan prinsip-prinsip berikut untuk meminimalkan risiko tersebut:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3 bg-red-50/30 rounded-xl border border-red-100 space-y-1">
                <h5 className="font-extrabold text-[#ba1a1a]">1. Isolasi Key Namespace</h5>
                <p className="text-[11px] text-gray-600 leading-relaxed">
                  Dalam Mode Mandiri, database per konselor diisolasi menggunakan suffix ID unik (<code className="font-mono text-[10px] bg-white px-0.5 border">_counselorId</code>). Hal ini mencegah guru BK A menimpa data siswa guru BK B secara sengaja maupun tidak sengaja pada browser yang sama.
                </p>
              </div>
              <div className="p-3 bg-teal-50/30 rounded-xl border border-teal-100 space-y-1">
                <h5 className="font-extrabold text-[#00685f]">2. Desain Granular (Sub-Koleksi)</h5>
                <p className="text-[11px] text-gray-600 leading-relaxed">
                  Jika beralih ke cloud (seperti Firestore), data disimpan per dokumen individu (misal: 1 dokumen untuk 1 laporan pelanggaran) alih-alih 1 array besar. Ini menjamin proses tulis mandiri tanpa mengganggu data lain.
                </p>
              </div>
              <div className="p-3 bg-blue-50/30 rounded-xl border border-blue-100 space-y-1">
                <h5 className="font-extrabold text-blue-700">3. Transaksi Atomik Cloud</h5>
                <p className="text-[11px] text-gray-600 leading-relaxed">
                  Aplikasi ini siap diintegrasikan dengan Firebase Firestore yang mendukung Transaksi Atomik. Transaksi memastikan operasi baca-dan-tulis berjalan utuh atau gagal seluruhnya (all-or-nothing), mencegah tabrakan data.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Hak Akses & Pengguna */}
      {!isSuperAdminViewActive && activeTab === 'akses' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {!isUserAdmin && (
            <div className="p-4 bg-teal-50 border border-teal-200 rounded-2xl flex items-start gap-3 shadow-2xs">
              <ShieldCheck className="w-5 h-5 text-[#00685f] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="font-extrabold text-xs text-[#00685f]">Wewenang Akses &amp; Persetujuan (ACC) Akun</h4>
                <p className="text-xs text-[#3d4947] leading-relaxed">
                  Persetujuan pendaftaran akun baru, pengaturan role Admin/Guru, dan penghapusan akun hanya dapat dilakukan oleh Administrator / Koordinator BK sekolah.
                </p>
              </div>
            </div>
          )}

          {/* Ringkasan Kebijakan Keamanan Firebase Auth */}
          <div className="bg-white rounded-2xl p-5 border border-[#bcc9c6]/30 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-[#0b1c30]">Keamanan Autentikasi Firebase Aktif</h3>
                <p className="text-xs text-[#3d4947] mt-0.5 leading-relaxed">
                  Seluruh login diverifikasi lewat Firebase Authentication dan status persetujuan Admin pada koleksi <code className="font-mono text-[#00685f]">users</code>. Akun pendaftar baru otomatis berstatus <strong>pending</strong> hingga disetujui Admin.
                </p>
              </div>
            </div>
            <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-[10px] font-black rounded-full border border-emerald-200 uppercase shrink-0 self-start sm:self-center">
              Terproteksi Admin
            </span>
          </div>

          {/* Form Edit Pengguna */}
          {editingCounselorId && (
            <div className="bg-slate-50 rounded-2xl p-6 border border-[#bcc9c6] shadow-md space-y-4 animate-in slide-in-from-top-4 duration-200">
              <div className="flex justify-between items-center pb-2 border-b border-gray-200">
                <h4 className="font-extrabold text-sm text-gray-800 flex items-center gap-1.5">
                  <Pencil className="w-4 h-4 text-[#00685f]" />
                  <span>Edit Profil &amp; Hak Akses Pengguna</span>
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingCounselorId(null)}
                  className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">Nama Lengkap &amp; Gelar</label>
                  <input
                    type="text"
                    value={editCName}
                    onChange={(e) => setEditCName(e.target.value)}
                    className="w-full text-xs p-2.5 border border-gray-300 rounded-xl bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">NIP</label>
                  <input
                    type="text"
                    value={editCNip}
                    onChange={(e) => setEditCNip(e.target.value)}
                    className="w-full text-xs p-2.5 border border-gray-300 rounded-xl bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">Role Akses Sistem</label>
                  <select
                    value={editCRole}
                    onChange={(e) => setEditCRole(e.target.value as 'GURU_BK' | 'ADMIN_SEKOLAH')}
                    disabled={!isUserAdmin || editingCounselorId === activeCounselor?.id}
                    className="w-full text-xs p-2.5 border border-gray-300 rounded-xl bg-white disabled:opacity-60"
                  >
                    <option value="GURU_BK">GURU BK</option>
                    <option value="ADMIN_SEKOLAH">ADMIN SEKOLAH</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">Jabatan / Keterangan</label>
                  <input
                    type="text"
                    value={editCJabatan}
                    onChange={(e) => setEditCJabatan(e.target.value)}
                    placeholder="Contoh: Guru Pembimbing Kelas 8"
                    className="w-full text-xs p-2.5 border border-gray-300 rounded-xl bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">Email Akun</label>
                  <input
                    type="email"
                    value={editCEmail}
                    onChange={(e) => setEditCEmail(e.target.value)}
                    placeholder="email@guru.smp.belajar.id"
                    className="w-full text-xs p-2.5 border border-gray-300 rounded-xl bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">Hak Kelas Bimbingan</label>
                  <input
                    type="text"
                    value={editCClasses}
                    onChange={(e) => setEditCClasses(e.target.value)}
                    placeholder="Contoh: 8A, 8B (Kosongkan jika semua kelas)"
                    className="w-full text-xs p-2.5 border border-gray-300 rounded-xl bg-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setEditingCounselorId(null)}
                  className="px-4 py-2 border border-gray-200 text-gray-500 hover:bg-gray-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveCounselorEdit}
                  className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </div>
          )}

          {/* SECTION: Manajemen & Persetujuan Pengajuan Akun Guru BK Realtime */}
          {isUserAdmin && (
            <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#00685f] border border-teal-200/80 flex items-center justify-center shadow-2xs shrink-0">
                    <UserCheck className="w-5 h-5 text-[#00685f]" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-extrabold text-sm text-[#0b1c30]">Persetujuan Guru</h4>
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-md border border-emerald-200 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                        Realtime Firebase
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 font-medium">
                      Kelola permintaan guru yang mendaftar untuk <strong>{config.schoolName}</strong> (NPSN: {config.npsn || '-'}).
                    </p>
                  </div>
                </div>

                {/* 3 Tab: [Menunggu (X)] [Aktif] [Ditolak] */}
                <div className="flex items-center bg-gray-100/90 p-1 rounded-xl border border-gray-200/70">
                  <button
                    type="button"
                    onClick={() => setUserAccountTab('pending')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      userAccountTab === 'pending'
                        ? 'bg-[#00685f] text-white shadow-2xs'
                        : 'text-gray-600 hover:text-[#00685f]'
                    }`}
                  >
                    <span>Menunggu</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      userAccountTab === 'pending'
                        ? 'bg-amber-400 text-amber-950'
                        : 'bg-amber-100 text-amber-900 border border-amber-300'
                    }`}>
                      {realtimeSchoolUsers.pending.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUserAccountTab('active')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      userAccountTab === 'active'
                        ? 'bg-[#00685f] text-white shadow-2xs'
                        : 'text-gray-600 hover:text-[#00685f]'
                    }`}
                  >
                    <span>Aktif</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      userAccountTab === 'active'
                        ? 'bg-white/30 text-white'
                        : 'bg-emerald-50 text-emerald-800'
                    }`}>
                      {realtimeSchoolUsers.active.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUserAccountTab('rejected')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      userAccountTab === 'rejected'
                        ? 'bg-[#00685f] text-white shadow-2xs'
                        : 'text-gray-600 hover:text-[#00685f]'
                    }`}
                  >
                    <span>Ditolak</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      userAccountTab === 'rejected'
                        ? 'bg-white/30 text-white'
                        : 'bg-rose-50 text-rose-800'
                    }`}>
                      {realtimeSchoolUsers.rejected.length}
                    </span>
                  </button>
                </div>
              </div>

              {/* TAB 1: MENUNGGU (PENDING) */}
              {userAccountTab === 'pending' && (
                <div className="space-y-3">
                  {realtimeSchoolUsers.pending.length === 0 ? (
                    <div className="p-6 text-center bg-gray-50/70 border border-dashed border-gray-200 rounded-xl space-y-1">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                      <p className="text-xs font-bold text-gray-700">Tidak ada pengajuan akun baru yang menunggu</p>
                      <p className="text-[11px] text-gray-400">Semua pengajuan akun guru untuk sekolah ini telah diproses.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 border border-gray-200/80 rounded-xl overflow-hidden bg-white shadow-2xs">
                      {realtimeSchoolUsers.pending.map((u) => {
                        const uid = u.uid || u.id || '';
                        return (
                          <div key={uid} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-amber-50/30 transition-colors">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center font-bold text-[#00685f] text-sm shrink-0">
                                {(u.name || u.displayName || 'G').charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h5 className="font-extrabold text-xs sm:text-sm text-[#0b1c30] truncate">
                                    {u.name || u.displayName || 'Nama Belum Diisi'}
                                  </h5>
                                  <span className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-black rounded-full">
                                    Menunggu ACC
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
                                  <span>Username: <strong className="font-mono text-[#00685f]">@{u.username || '-'}</strong></span>
                                  {u.email && (
                                    <>
                                      <span>•</span>
                                      <span>Email: <strong className="font-mono text-gray-700">{u.email}</strong></span>
                                    </>
                                  )}
                                  <span>•</span>
                                  <span>Jabatan: <strong className="text-[#00685f]">{u.jabatan || 'Guru Pembimbing BK'}</strong></span>
                                  <span>•</span>
                                  <span>Diajukan: <strong className="text-gray-700 font-semibold">{formatTanggalPengajuan(u.createdAt)}</strong></span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-100 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleRejectCounselor(u)}
                                className="px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 hover:border-rose-300 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-97"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Tolak</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingPermanentDeleteUser(u)}
                                className="p-1.5 text-gray-400 hover:text-red-700 hover:bg-red-50 rounded-xl border border-gray-200 cursor-pointer"
                                title="Hapus Pengajuan"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApproveCounselor(u)}
                                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5 active:scale-97"
                              >
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>Setujui</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: AKTIF */}
              {userAccountTab === 'active' && (
                <div className="space-y-3">
                  {realtimeSchoolUsers.active.length === 0 ? (
                    <div className="p-6 text-center bg-gray-50/70 border border-dashed border-gray-200 rounded-xl space-y-1">
                      <p className="text-xs font-bold text-gray-700">Belum ada akun guru berstatus aktif</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 border border-gray-200/80 rounded-xl overflow-hidden bg-white shadow-2xs">
                      {realtimeSchoolUsers.active.map((u) => {
                        const uid = u.uid || u.id || '';
                        const isSelf = uid === activeCounselor?.id;
                        return (
                          <div key={uid} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50 transition-colors">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center font-bold text-xs shrink-0">
                                {(u.name || u.displayName || 'G').charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="font-extrabold text-xs text-[#0b1c30] truncate">
                                    {u.name || u.displayName}
                                  </p>
                                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[9px] font-bold rounded-md border border-emerald-200">
                                    Aktif
                                  </span>
                                  <span className={`px-2 py-0.5 text-[9px] font-bold rounded-md border uppercase ${
                                    isSchoolAdmin(u)
                                      ? 'bg-[#EEF3FF] text-[#141418] border-[#141418]/20'
                                      : 'bg-teal-50 text-teal-800 border-teal-200'
                                  }`}>
                                    {isSchoolAdmin(u) ? 'ADMIN SEKOLAH' : 'GURU BK'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-gray-500 font-mono truncate">
                                  @{u.username || '-'}{u.email ? ` • ${u.email}` : ''} • Disetujui: {formatTanggalPengajuan(u.approvedAt || u.createdAt)}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewPasswordInput('');
                                  setConfirmPasswordInput('');
                                  setPasswordTargetUser({
                                    uid,
                                    name: u.name || u.displayName || 'Guru BK',
                                    username: u.username
                                  });
                                }}
                                className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-[#00685f] rounded-lg text-[10px] font-bold cursor-pointer border border-teal-200/70"
                              >
                                Reset Sandi
                              </button>
                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserRole({
                                      id: uid,
                                      uid,
                                      name: u.name || u.displayName || 'Guru BK',
                                      nip: u.nip || '-',
                                      role: u.role || 'GURU_BK',
                                      avatar: u.avatar || '',
                                      allowedClasses: Array.isArray(u.allowedClasses) ? u.allowedClasses : []
                                    })}
                                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer"
                                  >
                                    {isSchoolAdmin(u) ? 'Jadikan GURU BK' : 'Jadikan ADMIN SEKOLAH'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingPermanentDeleteUser(u)}
                                    className="p-1.5 text-gray-400 hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                                    title="Hapus Akun"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: DITOLAK */}
              {userAccountTab === 'rejected' && (
                <div className="space-y-3">
                  {realtimeSchoolUsers.rejected.length === 0 ? (
                    <div className="p-6 text-center bg-gray-50/70 border border-dashed border-gray-200 rounded-xl space-y-1">
                      <p className="text-xs font-bold text-gray-700">Tidak ada pengajuan akun yang ditolak</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 border border-rose-200/60 rounded-xl overflow-hidden bg-white shadow-2xs">
                      {realtimeSchoolUsers.rejected.map((u) => {
                        const uid = u.uid || u.id || '';
                        return (
                          <div key={uid} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-rose-50/20 hover:bg-rose-50/40 transition-colors">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-full bg-rose-100 border border-rose-200 text-rose-800 flex items-center justify-center font-bold text-xs shrink-0">
                                {(u.name || u.displayName || 'G').charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="font-extrabold text-xs text-[#0b1c30] truncate">
                                    {u.name || u.displayName}
                                  </p>
                                  <span className="px-2 py-0.5 bg-rose-100 text-rose-800 text-[9px] font-bold rounded-md border border-rose-200">
                                    Ditolak
                                  </span>
                                </div>
                                <p className="text-[11px] text-rose-800/80">
                                  Alasan: {u.rejectionReason || 'Ditolak oleh Administrator'}
                                </p>
                                <p className="text-[10px] text-gray-400 font-mono">
                                  {u.email || '-'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={() => setPendingPermanentDeleteUser(u)}
                                className="px-2.5 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApproveCounselor(u)}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1 active:scale-97"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Setujui Kembali</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tabel Pengguna Terdaftar (Tanpa Kolom Password) */}
          <div className="bg-white rounded-2xl border border-[#bcc9c6]/30 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-100 flex flex-wrap justify-between items-center gap-4">
              <div>
                <h4 className="font-extrabold text-sm text-[#0b1c30]">Daftar Akun Guru BK &amp; Pembimbing</h4>
                <p className="text-[11px] text-gray-500 font-medium mt-0.5">
                  Guru baru mendaftar lewat tombol &ldquo;Daftar Guru BK&rdquo; di halaman Login atau ditambahkan langsung oleh Admin.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isUserAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddUserName('');
                      setAddUserUsername('');
                      setAddUserPassword('');
                      setAddUserRole('GURU_BK');
                      setAddUserJabatan('Guru Pembimbing BK');
                      setAddUserNip('');
                      setAddUserClasses('');
                      setShowAddUserModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-50 hover:bg-teal-100 text-[#00685f] border border-[#00685f]/30 text-xs font-bold rounded-xl transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Akun</span>
                  </button>
                )}
                {isUserAdmin && allPendingCounselors.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApproveAllPending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer active:scale-97"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Setujui Semua ({allPendingCounselors.length})</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-gray-100 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                    <th className="py-3 px-5">Nama / Jabatan / NIP</th>
                    <th className="py-3 px-5">Username &amp; Role</th>
                    <th className="py-3 px-5">Hak Akses Kelas</th>
                    <th className="py-3 px-5 text-center">Status</th>
                    <th className="py-3 px-5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {counselorsInCurrentSchoolTable.map((c) => {
                    const uid = c.uid || c.id;
                    const isSelf = activeCounselor?.id === uid;
                    const cClasses = Array.isArray(c.allowedClasses) ? c.allowedClasses : [];
                    const isGlobalScope = cClasses.length === 0;
                    const isPending = c.approvalStatus === 'pending' || c.status === 'pending';
                    const isRejected = c.approvalStatus === 'rejected' || c.status === 'rejected';
                    const isRoleAdmin = isSchoolAdmin(c);

                    return (
                      <tr
                        key={uid}
                        className={`hover:bg-slate-50/50 transition-colors ${
                          isPending
                            ? 'bg-amber-50/30'
                            : isRejected
                              ? 'opacity-65 bg-rose-50/20'
                              : c.isBlocked
                                ? 'opacity-65 bg-red-50/10'
                                : ''
                        }`}
                      >
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full overflow-hidden border bg-teal-50 text-[#00685f] flex items-center justify-center font-bold text-xs shrink-0">
                              {c.avatar ? (
                                <img referrerPolicy="no-referrer" src={c.avatar} alt={c.name} className="w-full h-full object-cover" />
                              ) : (
                                (c.name || 'G').charAt(0).toUpperCase()
                              )}
                            </div>
                            <div>
                              <p className="font-extrabold text-[#0b1c30] flex items-center gap-1.5 flex-wrap">
                                <span>{c.name}</span>
                                {isSelf && (
                                  <span className="bg-blue-50 text-blue-700 text-[8px] font-bold px-1.5 py-0.2 rounded border border-blue-100">
                                    AKUN ANDA
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-gray-500 font-semibold">{c.jabatan || 'Guru Pembimbing BK'}</p>
                              <p className="text-[9px] text-gray-400 font-medium">NIP: {c.nip || '-'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-[11px]">
                          <p className="font-mono font-bold text-[#00685f]">@{c.username || '-'}</p>
                          {c.email && <p className="font-mono text-[10px] text-gray-500">{c.email}</p>}
                          <span className={`inline-block mt-1 px-2 py-0.5 text-[9px] font-extrabold rounded-full border uppercase ${
                            isRoleAdmin
                              ? 'bg-[#EEF3FF] text-[#143B9E] border-[#141418]/20'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}>
                            {isRoleAdmin ? 'ADMIN SEKOLAH' : 'GURU BK'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5">
                          {isGlobalScope ? (
                            <span className="bg-[#EEF3FF] text-[#143B9E] text-[9px] font-extrabold px-2 py-0.5 rounded-full border border-[#141418]/20 uppercase">
                              Semua Kelas
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span className="bg-teal-50 text-teal-700 text-[9px] font-bold px-2 py-0.5 rounded-full border border-teal-100 uppercase">
                                Terbatas
                              </span>
                              <p className="text-[10px] text-gray-500 font-bold mt-0.5 pl-1">
                                Kelas: {cClasses.join(', ')}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          {isPending ? (
                            <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-[9px] font-extrabold px-2.5 py-0.5 rounded-full border border-amber-300 uppercase">
                              Menunggu ACC
                            </span>
                          ) : isRejected ? (
                            <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-800 text-[9px] font-extrabold px-2.5 py-0.5 rounded-full border border-rose-200 uppercase">
                              Ditolak
                            </span>
                          ) : c.isBlocked ? (
                            <span className="inline-flex items-center gap-1 bg-red-50 text-red-700 text-[9px] font-extrabold px-2.5 py-0.5 rounded-full border border-red-100 uppercase">
                              <UserX className="w-3 h-3" />
                              <span>Ditangguhkan</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 text-[9px] font-extrabold px-2.5 py-0.5 rounded-full border border-emerald-100 uppercase">
                              <UserCheck className="w-3 h-3" />
                              <span>Aktif</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isPending && isUserAdmin && (
                              <button
                                type="button"
                                onClick={() => handleApproveCounselor(c)}
                                className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold rounded-lg transition-all shadow-2xs cursor-pointer flex items-center gap-1"
                                title="Setujui (ACC) Akun Ini"
                              >
                                <Check className="w-3 h-3" />
                                <span>Setujui</span>
                              </button>
                            )}

                            {isRejected && isUserAdmin && (
                              <button
                                type="button"
                                onClick={() => handleApproveCounselor(c)}
                                className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold rounded-lg transition-all shadow-2xs cursor-pointer flex items-center gap-1"
                                title="Setujui Ulang Pendaftaran Akun"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>ACC Ulang</span>
                              </button>
                            )}

                            {(isUserAdmin || isSelf) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCounselorId(uid);
                                  setEditCName(c.name);
                                  setEditCNip(c.nip || '-');
                                  setEditCRole(isRoleAdmin ? 'ADMIN_SEKOLAH' : 'GURU_BK');
                                  setEditCJabatan(c.jabatan || 'Guru Pembimbing BK');
                                  setEditCEmail(c.email || '');
                                  setEditCClasses(cClasses.join(', '));
                                }}
                                className="p-1.5 text-gray-500 hover:text-[#00685f] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                                title="Edit Profil &amp; Hak Akses"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {isUserAdmin && (
                              <button
                                type="button"
                                onClick={() => handleToggleBlockUser(c)}
                                disabled={isSelf}
                                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                  isSelf
                                    ? 'text-gray-300 cursor-not-allowed'
                                    : c.isBlocked
                                      ? 'text-emerald-600 hover:bg-emerald-50'
                                      : 'text-red-600 hover:bg-red-50'
                                }`}
                                title={c.isBlocked ? 'Aktifkan Akun' : 'Nonaktifkan/Blokir Akun'}
                              >
                                {c.isBlocked ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                              </button>
                            )}

                            {isUserAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(c)}
                                disabled={isSelf}
                                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                  isSelf
                                    ? 'text-gray-300 cursor-not-allowed'
                                    : 'text-gray-400 hover:text-red-700 hover:bg-red-50'
                                }`}
                                title="Hapus Akun Pengguna"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!isSuperAdminViewActive && activeTab === 'otomatisasi' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 flex-wrap gap-2">
              <div>
                <h3 className="font-extrabold text-sm text-[#0b1c30] flex items-center gap-2">
                  <Lightbulb className="w-4.5 h-4.5 text-[#00685f]" />
                  <span>Pengaturan Otomatisasi Jurnal Harian BK</span>
                </h3>
                <p className="text-xs text-[#3d4947] mt-1">
                  Atur jenis aktivitas mana saja yang akan otomatis dimasukkan ke Jurnal Harian BK tanpa perlu mengetik dua kali.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const defaultSettings: AutoJournalSettings = {
                    syncViolations: false,
                    syncServices: true,
                    syncSummonsAndVisits: true,
                    syncAchievements: true,
                  };
                  setAutoJournalSettings(defaultSettings);
                  saveAutoJournalSettings(defaultSettings);
                  showToast('Pengaturan otomatisasi jurnal dikembalikan ke standar awal.', 'info');
                }}
                className="px-3 py-1.5 text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Standar</span>
              </button>
            </div>

            {/* List of 4 Categories */}
            <div className="space-y-4">
              {/* 1. Catatan Pelanggaran Siswa */}
              <div className="p-4 bg-amber-50/50 rounded-2xl border border-amber-200/70 flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-amber-100 text-amber-800 rounded-xl shrink-0 mt-0.5">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-extrabold text-[#0b1c30]">Catatan Pelanggaran Siswa</h4>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        autoJournalSettings.syncViolations 
                          ? 'bg-emerald-100 text-emerald-800' 
                          : 'bg-amber-200 text-amber-900 font-extrabold'
                      }`}>
                        {autoJournalSettings.syncViolations ? 'Sync Aktif' : 'TIDAK MASUK JURNAL (Standar)'}
                      </span>
                    </div>
                    <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                      Laporan kasus & poin pelanggaran disiplin siswa. Bila dinonaktifkan (standar), pencatatan pelanggaran <strong>TIDAK akan masuk ke Jurnal Harian BK</strong> agar jurnal harian tetap rapi dan terfokus pada kegiatan pelayanan.
                    </p>
                  </div>
                </div>

                <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                  <input
                    type="checkbox"
                    checked={autoJournalSettings.syncViolations}
                    onChange={(e) => handleToggleAutoJournal('syncViolations', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#00685f]"></div>
                </label>
              </div>

              {/* 2. Layanan Konseling */}
              <div className="p-4 bg-teal-50/40 rounded-2xl border border-teal-200/60 flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-[#00685f]/10 text-[#00685f] rounded-xl shrink-0 mt-0.5">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-extrabold text-[#0b1c30]">Layanan Konseling & Bimbingan BK</h4>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        autoJournalSettings.syncServices 
                          ? 'bg-emerald-100 text-emerald-800' 
                          : 'bg-gray-200 text-gray-700'
                      }`}>
                        {autoJournalSettings.syncServices ? 'Otomatis Masuk Jurnal' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                      Mencakup seluruh jenis layanan BK: <strong>Orientasi, Informasi, Penempatan & Penyaluran, Penguasaan Konten, Konseling Perorangan, Bimbingan Kelompok, Konseling Kelompok, Konsultasi, Mediasi</strong>, Bimbingan Klasikal, serta Pembinaan Restitusi.
                    </p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {['Orientasi', 'Informasi', 'Penempatan/Penyaluran', 'Penguasaan Konten', 'Konseling Perorangan', 'Bimbingan Kelompok', 'Konseling Kelompok', 'Konsultasi', 'Mediasi'].map((st) => (
                        <span key={st} className="text-[9px] font-extrabold bg-[#00685f]/10 text-[#00685f] px-1.5 py-0.5 rounded border border-[#00685f]/20">
                          {st}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                  <input
                    type="checkbox"
                    checked={autoJournalSettings.syncServices}
                    onChange={(e) => handleToggleAutoJournal('syncServices', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#00685f]"></div>
                </label>
              </div>

              {/* 3. Pemanggilan Ortu / Home Visit */}
              <div className="p-4 bg-[#EEF3FF]/40 rounded-2xl border border-[#141418]/20 flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-[#E8F0FF] text-[#141418] rounded-xl shrink-0 mt-0.5">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-extrabold text-[#0b1c30]">Pemanggilan Orang Tua & Kunjungan Rumah (Home Visit)</h4>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        autoJournalSettings.syncSummonsAndVisits 
                          ? 'bg-emerald-100 text-emerald-800' 
                          : 'bg-gray-200 text-gray-700'
                      }`}>
                        {autoJournalSettings.syncSummonsAndVisits ? 'Otomatis Masuk Jurnal' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                      Penerbitan surat panggilan orang tua, notulen konfirmasi kehadiran ortu di sekolah, serta laporan pelaksanaan Home Visit.
                    </p>
                  </div>
                </div>

                <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                  <input
                    type="checkbox"
                    checked={autoJournalSettings.syncSummonsAndVisits}
                    onChange={(e) => handleToggleAutoJournal('syncSummonsAndVisits', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#00685f]"></div>
                </label>
              </div>

              {/* 4. Apresiasi & Prestasi */}
              <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-200/60 flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-emerald-100 text-emerald-800 rounded-xl shrink-0 mt-0.5">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-extrabold text-[#0b1c30]">Apresiasi & Reward Prestasi Siswa</h4>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        autoJournalSettings.syncAchievements 
                          ? 'bg-emerald-100 text-emerald-800' 
                          : 'bg-gray-200 text-gray-700'
                      }`}>
                        {autoJournalSettings.syncAchievements ? 'Otomatis Masuk Jurnal' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                      Pemberian poin apresiasi, penghargaan prestasi akademik/non-akademik, dan reward karakter positif siswa.
                    </p>
                  </div>
                </div>

                <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                  <input
                    type="checkbox"
                    checked={autoJournalSettings.syncAchievements}
                    onChange={(e) => handleToggleAutoJournal('syncAchievements', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#00685f]"></div>
                </label>
              </div>
            </div>

            {/* Info Banner */}
            <div className="p-4 bg-[#f8faf9] rounded-2xl border border-[#bcc9c6]/40 flex items-start gap-3">
              <Info className="w-5 h-5 text-[#00685f] shrink-0 mt-0.5" />
              <div className="text-xs text-[#3d4947] space-y-1">
                <p className="font-bold text-[#0b1c30]">Prinsip Otomatisasi Jurnal Harian</p>
                <p className="leading-relaxed">
                  Setiap kali Guru BK menginput data Layanan Konseling, Pemanggilan Orang Tua, atau Home Visit, sistem akan otomatis mencatatnya ke <strong>Jurnal Harian BK</strong> di latar belakang. Berdasarkan preferensi Anda, <strong>Catatan Pelanggaran Siswa secara default tidak masuk jurnal</strong> agar rekap jurnal harian tetap berfokus pada aktivitas pelayanan aktif.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Buku Panduan & Dokumentasi Fitur Aplikasi (PDF) */}
      {!isSuperAdminViewActive && activeTab === 'panduan' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Hero Banner */}
          <div className="bg-[#141418] border-2 border-[#141418] shadow-[4px_4px_0px_#FFC224] rounded-3xl p-6 sm:p-8 text-white relative overflow-hidden shadow-lg border border-[#00685f]/30">
            <div className="relative z-10 max-w-3xl space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-xs text-white text-xs font-black uppercase tracking-wider">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Dokumentasi Resmi Aplikasi ELING BK</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-snug">
                Buku Panduan Operasional ELING BK (PDF)
              </h2>
              <p className="text-teal-50 text-xs sm:text-sm leading-relaxed font-medium">
                Panduan komprehensif 18 Bab ELING BK agar guru pembimbing BK, koordinator BK, wali kelas, dan pimpinan sekolah dapat langsung mengoperasikan seluruh modul dengan mudah, cepat, dan sesuai standar dinas pendidikan.
              </p>

              <div className="pt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => generateUserManualPDF()}
                  className="flex items-center gap-2.5 px-6 py-3 bg-white text-[#00685f] hover:bg-teal-50 active:scale-97 rounded-xl text-xs sm:text-sm font-black transition-all shadow-md cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#00685f]" />
                  <span>Unduh Buku Panduan Lengkap (PDF)</span>
                </button>
                <div className="text-[11px] text-teal-100 font-semibold flex items-center gap-1.5 px-3 py-2 bg-white/10 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  <span>Kop surat dinamis otomatis menyesuaikan: {config.schoolName}</span>
                </div>
              </div>
            </div>

            {/* Subtle decorative circles */}
            <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-64 h-64 bg-white/5 rounded-full pointer-events-none blur-3xl" />
          </div>

          {/* Chapters Overview Grid */}
          <div className="bg-white rounded-2xl p-6 border border-[#bcc9c6]/30 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-[#0b1c30]">
                  Struktur 18 Bab Buku Panduan
                </h3>
                <p className="text-xs text-[#3d4947] mt-0.5">
                  Seluruh panduan di bawah ini tersusun lengkap dan sistematis di dalam dokumen PDF hasil unduhan:
                </p>
              </div>
              <button
                type="button"
                onClick={() => generateUserManualPDF()}
                className="inline-flex items-center gap-2 text-xs font-black text-[#00685f] hover:text-[#005049] bg-teal-50 hover:bg-teal-100 px-3.5 py-1.5 rounded-xl transition-all cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Cetak / Unduh PDF</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { num: '01', title: 'Pengenalan & Konsep Dasar BK Digital', desc: 'Filosofi pembinaan ramah anak, disiplin positif, dan arsitektur data tanpa kertas.' },
                { num: '02', title: 'Persiapan & Akun Multi-Sekolah', desc: 'Pengaturan NPSN, logo sekolah/pemda, dan pembagian hak akses kelas (RBAC).' },
                { num: '03', title: 'Dashboard & Early Warning System', desc: 'Metrik KPI, grafik tren layanan, notifikasi siswa berisiko, dan memo interaktif.' },
                { num: '04', title: 'Manajemen Data Siswa 360°', desc: 'Impor massal Excel Dapodik, pencarian instan, dan kartu portofolio rekam jejak.' },
                { num: '05', title: 'Absensi Kelas & Deteksi Bolos', desc: 'Presensi per rombel, rekapitulasi, dan integrasi penanganan alfa otomatis.' },
                { num: '06', title: 'Pelanggaran & Restitusi Positif', desc: 'Bobot poin tertib ringan s/d sangat berat, tiket kasus, dan sanksi edukatif.' },
                { num: '07', title: 'Apresiasi & Prestasi Siswa', desc: 'Penghargaan kejuaraan lomba, akhlak terpuji, dan kompensasi poin positif.' },
                { num: '08', title: 'Layanan Konseling Komprehensif', desc: 'Sesi individu, kelompok, klasikal, berita acara konseling, dan dokumentasi.' },
                { num: '09', title: 'Administrasi Panggilan Orang Tua', desc: 'Surat panggilan ke-1 s/d ke-3 resmi dinas, QR code validasi, dan lembar tanda terima.' },
                { num: '10', title: 'Kunjungan Rumah (Home Visit)', desc: 'Surat tugas kepala sekolah, instrumen wawancara keluarga, dan komitmen orang tua.' },
                { num: '11', title: 'Pembinaan & Pendisiplinan Khusus', desc: 'Surat perjanjian siswa, kontrak perilaku terukur, jurnal bertahap, dan RTL.' },
                { num: '12', title: 'Asesmen AKPD & Gaya Belajar', desc: 'Angket kebutuhan 4 bidang bimbingan dan pemetaan modalitas belajar siswa.' },
                { num: '13', title: 'Jurnal Harian Guru BK Terintegrasi', desc: 'Pencatatan agenda kerja harian otomatis untuk pelaporan kinerja SKP / PMM.' },
                { num: '14', title: 'Rekapitulasi Laporan Dinas', desc: 'Rekap bulanan, semesteran, dan tahunan siap ekspor ke PDF resmi dan Excel.' },
                { num: '15', title: 'Kecerdasan Buatan (Gemini AI)', desc: 'Analisis psikopedagogis akar masalah siswa dan saran alternatif pendekatan konseling.' },
                { num: '16', title: 'Cloud Sync & Google Sheets', desc: 'Sinkronisasi instan <1 ms (BroadcastChannel & Firestore), dan cadangan data.' },
                { num: '17', title: 'Instalasi Aplikasi (PWA)', desc: 'Cara memasang aplikasi di PC, laptop, dan smartphone Android tanpa toko aplikasi.' },
                { num: '18', title: 'Tanya Jawab (FAQ) & Solusi', desc: 'Solusi cache browser, lupa sandi akun, status offline, dan tips pemeliharaan.' },
              ].map((item) => (
                <div
                  key={item.num}
                  className="p-3.5 bg-[#f8faf9] rounded-xl border border-[#bcc9c6]/30 hover:border-[#00685f]/40 hover:bg-white transition-all space-y-1 group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black text-[#00685f] uppercase tracking-wider bg-[#e6f4f1] px-2 py-0.5 rounded-md">
                      Bab {item.num}
                    </span>
                  </div>
                  <h4 className="text-xs font-black text-[#0b1c30] group-hover:text-[#00685f] transition-colors leading-snug">
                    {item.title}
                  </h4>
                  <p className="text-[11px] text-[#3d4947]/80 leading-relaxed font-medium">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>

            {/* Callout Info */}
            <div className="p-4 bg-[#e6f4f1] rounded-2xl border border-[#00685f]/20 flex items-start gap-3">
              <Lightbulb className="w-5 h-5 text-[#00685f] shrink-0 mt-0.5" />
              <div className="text-xs text-[#3d4947] space-y-1">
                <p className="font-bold text-[#0b1c30]">Siap Dibagikan ke Rekan Guru dan Dinas</p>
                <p className="leading-relaxed">
                  Buku panduan PDF yang dihasilkan sudah memiliki format rapi dengan penomoran halaman otomatis, kop surat resmi sekolah, dan daftar isi lengkap. Sangat cocok dicetak sebagai modul pegangan ruang BK atau dikirimkan via WhatsApp ke rekan guru.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Import Choice Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-gray-100 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 bg-[#6b38d4]/10 rounded-full flex items-center justify-center shrink-0 text-[#6b38d4]">
                <Database className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-extrabold text-[#0b1c30]">
                  Opsi Pemulihan Database Cerdas
                </h4>
                <p className="text-[11px] text-gray-500 font-medium">
                  {importPreview
                    ? `Terdeteksi ${importPreview.counts.students} siswa, ${importPreview.counts.violations} pelanggaran, ${importPreview.counts.services} layanan (${importPreview.counts.totalRecords} total data).`
                    : 'Kami mendeteksi file cadangan database Anda. Silakan pilih metode pemulihan:'}
                </p>
              </div>
            </div>

            {isRestoringImport && importProgress && (
              <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-extrabold text-[#00685f]">
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Memulihkan data...
                  </span>
                  <span className="tabular-nums">
                    {importProgress.processed} / {importProgress.total}
                  </span>
                </div>
                <div className="w-full h-2 bg-teal-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#00685f] transition-all duration-200"
                    style={{
                      width: `${
                        importProgress.total > 0
                          ? Math.min(100, Math.round((importProgress.processed / importProgress.total) * 100))
                          : 100
                      }%`,
                    }}
                  />
                </div>
                <p className="text-[11px] font-semibold text-[#3d4947]">
                  {importProgress.currentLabel}
                  {importProgress.failedCount > 0 ? ` (${importProgress.failedCount} gagal)` : ''}
                </p>
              </div>
            )}

            <div className="space-y-3">
              {/* Option 1: Safe Merge (Recommended) */}
              <button
                type="button"
                disabled={isRestoringImport}
                onClick={handleApplyMergeImport}
                className="w-full text-left p-4 bg-[#E7FBF0] hover:bg-[#D5F7E5] disabled:opacity-60 rounded-2xl border border-emerald-200 hover:border-emerald-300 transition-all flex gap-3.5 cursor-pointer items-start active:scale-99"
              >
                <CheckCircle2 className="w-5 h-5 mt-0.5 text-emerald-600 shrink-0" />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-[#0b1c30]">GABUNGKAN DATA (Safe Merge)</span>
                    <span className="bg-emerald-600 text-white text-[8px] font-black px-2 py-0.2 rounded-full uppercase tracking-wider">Sangat Aman</span>
                  </div>
                  <p className="text-[11px] text-gray-600 leading-relaxed font-semibold">
                    Data siswa, pelanggaran, bimbingan, dan rekam jurnal baru dari file akan digabungkan ke Firestore berdasarkan ID unik. <strong className="text-emerald-700 font-bold">Tidak ada data Anda saat ini yang akan terhapus atau hilang!</strong>
                  </p>
                </div>
              </button>

              {/* Option 2: Full Overwrite */}
              <button
                type="button"
                disabled={isRestoringImport}
                onClick={handleApplyOverwriteImport}
                className="w-full text-left p-4 bg-red-50/10 hover:bg-red-50/40 disabled:opacity-60 rounded-2xl border border-red-200 hover:border-red-300 transition-all flex gap-3.5 cursor-pointer items-start active:scale-99"
              >
                <AlertTriangle className="w-5 h-5 mt-0.5 text-[#ba1a1a] shrink-0" />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-[#0b1c30]">TIMPA PENUH (Full Overwrite)</span>
                    <span className="bg-red-100 text-red-700 text-[8px] font-extrabold px-2 py-0.2 rounded-full uppercase tracking-wider">Hapus Data Awal</span>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Mengganti seluruh data saat ini dengan isi dari berkas cadangan ini dan menyinkronkannya ke Firestore. Gunakan hanya jika Anda ingin mereset total isi data.
                  </p>
                </div>
              </button>
            </div>

            <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
              <button
                type="button"
                disabled={isRestoringImport}
                onClick={() => {
                  setShowImportModal(false);
                  setImportingData(null);
                  setImportPreview(null);
                }}
                className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-100 disabled:opacity-50 rounded-xl transition-all cursor-pointer"
              >
                Batal Pemulihan
              </button>
            </div>
          </div>
        </div>
      )}
      {passwordTargetUser && (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Atur Kata Sandi</h3>
                <p className="text-[11px] text-gray-500">
                  {passwordTargetUser.name} {passwordTargetUser.username ? `(@${passwordTargetUser.username})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTargetUser(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (newPasswordInput.length < 6) {
                  showToast('Kata sandi baru minimal 6 karakter.', 'error');
                  return;
                }
                if (newPasswordInput !== confirmPasswordInput) {
                  showToast('Konfirmasi kata sandi tidak sama.', 'error');
                  return;
                }
                setIsSavingNewPassword(true);
                try {
                  await updateUserPasswordHashInFirestore(passwordTargetUser.uid, newPasswordInput);
                  showToast(`Kata sandi "${passwordTargetUser.name}" berhasil diperbarui.`, 'success');
                  setPasswordTargetUser(null);
                  setNewPasswordInput('');
                  setConfirmPasswordInput('');
                } catch (err: any) {
                  showToast(err?.message || 'Gagal memperbarui kata sandi.', 'error');
                } finally {
                  setIsSavingNewPassword(false);
                }
              }}
              className="space-y-3"
              autoComplete="off"
            >
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">Kata Sandi Baru (min. 6 karakter)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Masukkan kata sandi baru"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">Ulangi Kata Sandi Baru</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Ketik ulang kata sandi baru"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordTargetUser(null)}
                  className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingNewPassword}
                  className="px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingNewPassword ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddUserModal && (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Tambah Akun Guru / Admin BK</h3>
                <p className="text-[11px] text-gray-500">Buat akun login langsung dengan Username &amp; Kata Sandi</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cleanUsername = normalizeUsername(addUserUsername);
                if (!addUserName.trim() || !cleanUsername || addUserPassword.length < 6) {
                  showToast('Nama, Username, dan Kata Sandi (min. 6 karakter) wajib diisi.', 'error');
                  return;
                }
                const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
                setIsCreatingUser(true);
                try {
                  const dup = await checkGlobalUsernameEmailConflict({ username: cleanUsername });
                  if (dup.usernameTaken) {
                    showToast('Username sudah terdaftar di ELING BK. Gunakan username lain.', 'error');
                    setIsCreatingUser(false);
                    return;
                  }
                  const parsedClasses = addUserClasses
                    .split(',')
                    .map((cl) => cl.trim().toUpperCase())
                    .filter(Boolean);
                  await registerUsernameAccountInFirestore({
                    name: addUserName.trim(),
                    username: cleanUsername,
                    password: addUserPassword,
                    nip: addUserNip.trim() || '-',
                    jabatan: addUserJabatan.trim() || (addUserRole === 'ADMIN_SEKOLAH' ? 'Admin Sekolah / Koordinator BK' : 'Guru Pembimbing BK'),
                    allowedClasses: parsedClasses,
                    schoolId: curSchoolId,
                    schoolName: config.schoolName || 'Sekolah Terdaftar',
                    schoolNpsn: config.npsn || '',
                    forceActiveRole: addUserRole
                  });
                  showToast(`Akun "@${cleanUsername}" berhasil dibuat dan langsung aktif.`, 'success');
                  setShowAddUserModal(false);
                } catch (err: any) {
                  showToast(err?.message || 'Gagal menambah akun.', 'error');
                } finally {
                  setIsCreatingUser(false);
                }
              }}
              className="space-y-3"
              autoComplete="off"
            >
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">Nama Lengkap &amp; Gelar *</label>
                <input
                  type="text"
                  required
                  value={addUserName}
                  onChange={(e) => setAddUserName(e.target.value)}
                  placeholder="Contoh: Siti Aminah, S.Pd."
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">Username *</label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={addUserUsername}
                    onChange={(e) => setAddUserUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="Contoh: siti_bk"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">Kata Sandi *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={addUserPassword}
                    onChange={(e) => setAddUserPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">Role</label>
                  <select
                    value={addUserRole}
                    onChange={(e) => setAddUserRole(e.target.value as 'GURU_BK' | 'ADMIN_SEKOLAH')}
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                  >
                    <option value="GURU_BK">GURU BK</option>
                    <option value="ADMIN_SEKOLAH">ADMIN SEKOLAH</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">NIP (Opsional)</label>
                  <input
                    type="text"
                    value={addUserNip}
                    onChange={(e) => setAddUserNip(e.target.value)}
                    placeholder="NIP"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">Jabatan</label>
                <input
                  type="text"
                  value={addUserJabatan}
                  onChange={(e) => setAddUserJabatan(e.target.value)}
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">Kelas Binaan (Opsional)</label>
                <input
                  type="text"
                  value={addUserClasses}
                  onChange={(e) => setAddUserClasses(e.target.value)}
                  placeholder="Contoh: 7A, 7B (kosongkan jika semua kelas)"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddUserModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreatingUser}
                  className="px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isCreatingUser ? 'Menyimpan...' : 'Simpan Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {pendingDeleteCounselor && (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Konfirmasi Hapus Akun Konselor</h3>
                <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                  Hapus akun "{pendingDeleteCounselor.name}" saja? Akun konselor lain tidak akan terhapus.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteCounselor(null)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDeleteCounselor;
                  setPendingDeleteCounselor(null);
                  if (!isValidDeleteId(target?.id)) {
                    showToast('Gagal: ID akun tidak valid, hapus dibatalkan', 'error');
                    return;
                  }
                  if (onDeleteCounselor) {
                    onDeleteCounselor(target.id);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus 1 Ini Saja
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingPengaturanConfirm && (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">{pendingPengaturanConfirm.title}</h3>
                <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">{pendingPengaturanConfirm.message}</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingPengaturanConfirm(null)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const act = pendingPengaturanConfirm;
                  setPendingPengaturanConfirm(null);
                  if (act.kind === 'approve-all') {
                    const curSchoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId();
                    await Promise.all(
                      allPendingCounselors.map(async (c) => {
                        const uid = c.uid || c.id;
                        await approveUserViaCloudFunction(uid, curSchoolId, activeCounselor?.id).catch(console.warn);
                        const updated: Counselor = {
                          ...c,
                          id: uid,
                          uid,
                          allowedClasses: Array.isArray(c.allowedClasses) ? c.allowedClasses : [],
                          role: c.role || 'guru',
                          nip: c.nip || '-',
                          avatar: c.avatar || '',
                          isApproved: true,
                          status: 'active',
                          approvalStatus: 'approved',
                          approvedAt: new Date().toISOString(),
                          approvedBy: activeCounselor?.name || 'Administrator BK',
                          isBlocked: false
                        };
                        if (onUpdateCounselor) onUpdateCounselor(updated);
                        updateAccountRequestInCloud(updated).catch(console.warn);
                      })
                    );
                    showToast(`Berhasil menyetujui ${allPendingCounselors.length} akun guru baru.`, 'success');
                  } else if (act.kind === 'db-mode') {
                    const mode = act.payload as 'shared' | 'isolated';
                    localStorage.setItem('bk_database_mode', mode);
                    setDbMode(mode);
                    window.dispatchEvent(new Event('storage'));
                    setTimeout(() => window.location.reload(), 300);
                  } else if (act.kind === 'purge-dummy') {
                    setIsPurging(true);
                    try {
                      const { totalPurged } = await purgeDummyData();
                      showToast(
                        totalPurged > 0
                          ? `Berhasil membersihkan ${totalPurged} catatan data bawaan.`
                          : 'Database sudah bersih.',
                        'success'
                      );
                      setTimeout(() => window.location.reload(), 600);
                    } catch (err: any) {
                      showToast('Gagal membersihkan data: ' + (err?.message || err), 'error');
                    } finally {
                      setIsPurging(false);
                    }
                  } else if (act.kind === 'reload-demo') {
                    const activeSId = getActiveSchoolId();
                    const res = await restoreOriginalUserData(activeSId);
                    showToast(res.message, 'success');
                    window.dispatchEvent(new Event('storage'));
                  } else if (act.kind === 'fresh-school') {
                    onResetToFreshSchool?.();
                  } else if (act.kind === 'delete-walikelas') {
                    const idx = Number(act.payload);
                    const nextList = waliKelasList.filter((_, i) => i !== idx);
                    const guarded = safeGuardMassDrop(waliKelasList, nextList);
                    if (!guarded.ok) return;
                    handleSaveWaliKelasList(guarded.next);
                    showToast('Data wali kelas dihapus', 'info');
                  } else if (act.kind === 'reset-walikelas') {
                    const generatedWaliList: WaliKelasConfig[] = schoolClassGroups.allLabels.map((lbl) => ({
                      class: `Kelas ${lbl}`,
                      name: `Wali Kelas ${lbl}`,
                      email: `wali.kelas.${lbl.toLowerCase().replace(/[^a-z0-9]/g, '')}@sekolah.sch.id`,
                      phone: '-',
                    }));
                    handleSaveWaliKelasList(generatedWaliList);
                    handleSaveThreshold(20);
                    showToast(`Daftar Wali Kelas disusun untuk ${generatedWaliList.length} kelas`, 'info');
                  } else if (act.kind === 'clear-logo') {
                    const { key, label } = act.payload || {};
                    if (key) {
                      localStorage.removeItem(key);
                      if (key === 'bk_custom_school_logo') {
                        setConfig(prev => {
                          const updated = { ...prev, customLogo: undefined };
                          saveSchoolConfig(updated);
                          return updated;
                        });
                      } else {
                        setConfig(prev => {
                          const updated = { ...prev, customKabupatenLogo: undefined };
                          saveSchoolConfig(updated);
                          return updated;
                        });
                      }
                      window.dispatchEvent(new Event('logo-update'));
                      window.dispatchEvent(new Event('storage'));
                      window.dispatchEvent(new Event('bk_school_config_updated'));
                      setUploadFeedback(`${label} dikembalikan ke bawaan sistem.`);
                      setTimeout(() => setUploadFeedback(null), 3000);
                    }
                  } else if (act.kind === 'reset-school') {
                    resetSchoolConfigToDefault();
                    const defaultConfig = getSchoolConfig(activeSchoolIdResolved);
                    setConfig(defaultConfig);
                    window.dispatchEvent(new Event('logo-update'));
                    window.dispatchEvent(new Event('storage'));
                    setSavedSuccess(true);
                    setTimeout(() => setSavedSuccess(false), 3000);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {pendingPengaturanConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingRejectUser && (
        <div className="fixed inset-0 z-[125] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl border border-rose-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <UserX className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-black text-[#0b1c30]">Tolak Pendaftaran Akun</h3>
                <p className="text-xs text-[#3d4947] mt-1">
                  Masukkan alasan penolakan untuk <strong>{pendingRejectUser.name || pendingRejectUser.email}</strong> (opsional):
                </p>
              </div>
            </div>
            <textarea
              value={rejectReasonInput}
              onChange={(e) => setRejectReasonInput(e.target.value)}
              rows={2}
              className="w-full p-2.5 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500"
              placeholder="Contoh: Data pendaftaran belum lengkap"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRejectUser(null)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => { void confirmRejectCounselor(); }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Tolak Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingPermanentDeleteUser && (
        <div className="fixed inset-0 z-[125] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-red-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Hapus Akun Pengguna?</h3>
                <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                  Akun <strong>{pendingPermanentDeleteUser.name || pendingPermanentDeleteUser.email}</strong> akan dihapus permanen dari daftar pengguna Firestore.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingPermanentDeleteUser(null)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => { void confirmPermanentDeleteUser(); }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus Akun
              </button>
            </div>
          </div>
        </div>
      )}
      {showNpsnSwitchModal && (
        <div className="fixed inset-0 z-[130] bg-[#0b1c30]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="liquid-glass-strong w-full max-w-lg rounded-3xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-200/70">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-[#0b1c30]">Ganti NPSN / Pindah Sekolah</h3>
                  <p className="text-[11px] text-[#3d4947]">
                    NPSN aktif saat ini: <strong className="font-mono">{config.npsn || '-'}</strong> ({config.schoolName || '-'})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNpsnSwitchModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-300 text-xs text-amber-950 font-semibold leading-relaxed">
              Mengganti NPSN akan membuat Anda masuk ke data sekolah lain yang kosong. Data sekolah lama tidak hilang, tapi tidak akan terlihat.
            </div>

            <form onSubmit={handleConfirmSwitchNpsn} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-[#0b1c30] block">
                  1. Masukkan NPSN Sekolah Tujuan
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newNpsnInput}
                    onChange={(e) => {
                      setNewNpsnInput(e.target.value);
                      setNpsnCheckResult(null);
                      setNpsnModalError(null);
                    }}
                    placeholder="Contoh: 20320124"
                    className="flex-1 px-3.5 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                  <button
                    type="button"
                    onClick={() => { void handleCheckNpsnInCloud(); }}
                    disabled={isCheckingNpsn}
                    className="px-3.5 py-2.5 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isCheckingNpsn ? 'Mengecek...' : 'Cek NPSN'}
                  </button>
                </div>
              </div>

              {npsnCheckResult && (
                <div className={`p-3 rounded-2xl border text-xs ${
                  npsnCheckResult.exists
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-sky-50 border-sky-200 text-sky-900'
                }`}>
                  {npsnCheckResult.exists ? (
                    <p className="font-bold">
                      Sekolah ditemukan di Cloud: <strong>{npsnCheckResult.schoolName || npsnCheckResult.schoolId}</strong> (ID: <code className="font-mono">{npsnCheckResult.schoolId}</code>).
                    </p>
                  ) : (
                    <p className="font-bold">
                      NPSN <code className="font-mono">{npsnCheckResult.checkedNpsn}</code> belum terdaftar di Cloud Firestore. Anda dapat memilih membuat sekolah baru di bawah ini.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-extrabold text-[#0b1c30] block">
                  2. Buat sekolah baru atau gabung ke sekolah yang sudah ada?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNpsnSwitchMode('join')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      npsnSwitchMode === 'join'
                        ? 'bg-[#e6f4f1] border-[#00685f] ring-1 ring-[#00685f]'
                        : 'bg-white border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <p className="text-xs font-black text-[#0b1c30]">Gabung Sekolah yang Sudah Ada</p>
                    <p className="text-[10px] text-[#3d4947] mt-0.5">
                      Masuk ke database sekolah yang sudah terdaftar di Cloud (wajib lolos Cek NPSN).
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNpsnSwitchMode('create')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      npsnSwitchMode === 'create'
                        ? 'bg-[#e6f4f1] border-[#00685f] ring-1 ring-[#00685f]'
                        : 'bg-white border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <p className="text-xs font-black text-[#0b1c30]">Buat Sekolah Baru</p>
                    <p className="text-[10px] text-[#3d4947] mt-0.5">
                      Daftarkan workspace sekolah baru dengan NPSN ini secara eksplisit.
                    </p>
                  </button>
                </div>
              </div>

              {npsnSwitchMode === 'create' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-extrabold text-[#0b1c30] block">
                    Nama Sekolah Baru <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={newSchoolNameModalInput}
                    onChange={(e) => setNewSchoolNameModalInput(e.target.value)}
                    placeholder="Contoh: SMP Negeri 1 Contoh"
                    className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-[#0b1c30] block">
                  3. Ketik <code className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-mono">PINDAH SEKOLAH</code> untuk konfirmasi
                </label>
                <input
                  type="text"
                  value={pindahConfirmText}
                  onChange={(e) => {
                    setPindahConfirmText(e.target.value);
                    setNpsnModalError(null);
                  }}
                  placeholder="Ketik PINDAH SEKOLAH"
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              {npsnModalError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                  {npsnModalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-200/70">
                <button
                  type="button"
                  onClick={() => setShowNpsnSwitchModal(false)}
                  className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSwitchingNpsn || pindahConfirmText.trim().toUpperCase() !== 'PINDAH SEKOLAH'}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-45"
                >
                  {isSwitchingNpsn ? 'Memindahkan Sekolah...' : 'Konfirmasi Pindah Sekolah'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
