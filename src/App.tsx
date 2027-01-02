import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import LandingView from './components/LandingView';
import SideNavRail from './components/SideNavRail';
import DashboardView, { AttentionHandlePayload } from './components/DashboardView';
import DataSiswaView from './components/DataSiswaView';
import CatatPelanggaranForm from './components/CatatPelanggaranForm';
import CatatApresiasiForm from './components/CatatApresiasiForm';
import TambahLayananForm from './components/TambahLayananForm';
import ProfilSiswaView from './components/ProfilSiswaView';
import PengaturanView from './components/PengaturanView';
import AbsensiView from './components/AbsensiView';
import GoogleIntegrationView from './components/GoogleIntegrationView';
import BackupRestoreView from './components/BackupRestoreView';
import JurnalHarianView from './components/JurnalHarianView';
import PanggilanOrangTuaView from './components/PanggilanOrangTuaView';
import HomeVisitView from './components/HomeVisitView';
import LoginView from './components/LoginView';
import AsesmenBkView from './components/AsesmenBkView';
import PembinaanPendisiplinanView from './components/PembinaanPendisiplinanView';
import LaporanRekapView from './components/LaporanRekapView';
import StudioPdfMakerView from './components/StudioPdfMakerView';
import PusatBerkasView, { PusatBerkasPreset } from './components/PusatBerkasView';
import EditLayananModal from './components/EditLayananModal';
import LayananDetailModal from './components/LayananDetailModal';
import ErrorBoundary from './components/ErrorBoundary';
import ToastContainer from './components/ToastContainer';
import NeoDialogModal from './components/NeoDialogModal';
import BottomNavBar from './components/BottomNavBar';
import QuickInputMenu from './components/QuickInputMenu';
import MobileMenuSheet from './components/MobileMenuSheet';
import ElingMascotWidget from './components/ElingMascotWidget';
import { SIDEBAR_PINNED_STORAGE_KEY, QuickInputId } from './utils/navigationConfig';
import PageHeaderBanner from './components/PageHeaderBanner';
import LainnyaView from './components/LainnyaView';
import PeringatanView, { PeringatanFilterTab } from './components/PeringatanView';
import { RiwayatLayananView } from './components/RiwayatLayananView';
import EvaluasiProgramView from './components/EvaluasiProgramView';
import EvaluasiWizardModal from './components/EvaluasiWizardModal';
import ProtaView from './components/ProtaView';
import RujukanPiketView from './components/RujukanPiketView';
import FormPembinaanModal, { PembinaanPrefillDraft, PembinaanSubmitPayload } from './components/FormPembinaanModal';
import { getServiceSasaranDisplay, isTanpaSiswaService } from './utils/serviceTargetHelper';
import { getRujukanItemStatus, getRujukanCategoryLabel, isRujukanBaruPiket } from './utils/rujukanHelper';
import { downloadSingleEvaluationCardPDF } from './utils/evaluationPdfGenerator';
import { showToast } from './utils/toast';
import { isValidDeleteId, safeFilterSingleDelete, generateUniqueId } from './utils/safeDelete';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { PAGE_SHAPE_MORPH_VARIANTS, SHAPE_MORPH_EASE } from './utils/shapeMorph';
import { useLenisSmoothScroll, useScrollRevealEffects } from './utils/scrollEffects';
import { downloadServicePDF, generateServicePDF, autoArchiveServiceToDrive, autoArchiveViolationToDrive } from './utils/pdfGenerator';
import { formatCardDateTime, formatCardDate, formatCardTime } from './utils/dateFormatter';
import { exportSingleServiceToIcs, exportServicesToIcs } from './utils/calendarSync';
import { triggerBackgroundAutoSync, ensureDriveFolderStructure } from './utils/googleSync';
import { getDeletedIds, registerDeletedId, registerSyncedIds, cleanupSyncedIds } from './utils/deletionTracker';
import { autoPushToJournal } from './utils/journalAutoLink';
import {
  CANONICAL_AULIA_VIOLATIONS,
  CANONICAL_AULIA_SERVICES,
  CANONICAL_AULIA_HOME_VISITS,
  CANONICAL_AULIA_PARENT_SUMMONS,
  CANONICAL_AULIA_JOURNALS
} from './data/canonicalAuliaData';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { 
  stopRealtimeFirestoreSync,
  reconnectRealtimeFirestoreSync,
  fetchCollectionFallbackOnce,
  isTargetAlreadyExistsError,
  forceFullCloudSync,
  flushPendingCloudQueue,
  saveBulkToFirestore, 
  saveToFirestore, 
  softDeleteFromFirestore,
  softDeleteBulkStudentsFromFirestore,
  saveAccountRequestToCloud,
  updateAccountRequestInCloud,
  deleteAccountRequestFromCloud,
  getCloudCollectionData,
  setCloudCollectionData,
  getCloudConnectionInfo,
  testConnection,
  promoteFrequentGuestTeachers,
  getUserDocFromFirestore,
  setCurrentAuthCounselorProfile,
  isAuthRegistrationInProgress,
  updateUserDocInFirestore,
  ensureFirebaseAuth,
  purgeTestHihuuData,
  ensureDefaultSuperAdminDoc,
  ensureUserDocSchoolFields,
  clearSessionMemoryCaches,
  cleanResetBeforeAccountSwitch,
  clearSharedDeviceSchoolData,
  getCachedServerSchoolCounts,
  syncViewDataFromServer,
  triggerManualCloudRefresh,
  CloudConnectionInfo,
  ServerSchoolCounts,
  UserAccountDoc
} from './utils/firestoreSync';
import { firebaseConfig, auth } from './firebase';
import { googleSignIn, clearExpiredGoogleToken } from './utils/firebaseAuth';
import PiketPage from './components/PiketPage';
import TatibPage from './components/TatibPage';
import AbsensiSharePage from './components/AbsensiSharePage';
import KelolaGuruPiketView from './components/KelolaGuruPiketView';
import SuperAdminSchoolsView from './components/SuperAdminSchoolsView';
import DiagnosaDataView from './components/DiagnosaDataView';
import { isSuperAdmin, isSuperAdminIdentity, getEffectiveCounselorId } from './utils/superAdminConfig';
import { getActiveSchoolId, setActiveSchoolId, isValidSchoolId, getSchoolConfig, loadSchoolData, saveSchoolData, sanitizeSchoolId, resolveImmutableSchoolId, switchSchoolWorkspace, getRegisteredSchools, getValidatedSchoolIdentity, buildSchoolStamp, enforceCanonicalSchoolCacheRepair, recordSchoolLoginHistory, DEFAULT_SCHOOL_CONFIG } from './utils/schoolConfig';
import { runStartupStorageCheck } from './utils/storageQuota';
import { purgeDummyData, purgeDummyStudents, isDummyStudent, deduplicateAndPurgeAllData, isRealNonDummyViolation, isRealNonDummyService } from './utils/purgeDummyData';
import { applyTheme, getIsDarkMode } from './utils/theme';
import { ensureSchoolDocumentExists, autoMigrateLegacyServicesIfNeeded } from './utils/multiSchoolMigration';

import { Student, ViolationRecord, CounselingService, BKComponentType, BKJournalEntry, ActivityLog, Counselor, StudentAchievement, PresetServiceData, ProgramEvaluation, ActiveRoleMode, AttendanceStatusCode, CaseAiAdvice, CaseDelegationHistoryEntry } from './types';
import { DelegationActionPayload } from './components/CaseAiAdvisorCard';
import { HeartHandshake, Calendar, Clock, Plus, UserCheck, Download, Edit2, Trash2, CheckCircle2, Search, Filter, Home, Mail, Layers, Info, BookOpen, Target, ShieldAlert, Settings, FileText, Printer, ArrowLeft, AlertTriangle, RefreshCw } from 'lucide-react';
import { filterStudents, filterViolations, filterServices, filterAchievements, filterHomeVisits, filterLogs, canAccessLayananBK, isAdministrator, getAssignedRombelList, shouldFilterByAssignedClasses } from './utils/accessControl';
import { BK_COMPONENTS_DATA, getBKComponentForService, getComponentColorConfig, getPilarBadge, SIKLUS_LAYANAN_TERPADU } from './utils/bkKomprehensif';
import { syncCloudBehaviorUsageFromViolations } from './utils/violationRulesConfig';

function isPiketPublicPath(): boolean {
  if (typeof window === 'undefined') return false;
  const path = (window.location.pathname || '').toLowerCase();
  const hash = (window.location.hash || '').toLowerCase();
  return (
    path === '/piket' ||
    path.startsWith('/piket/') ||
    hash === '#/piket' ||
    hash.startsWith('#/piket/') ||
    path === '/catatan' ||
    path.startsWith('/catatan/') ||
    hash === '#/catatan' ||
    hash.startsWith('#/catatan/')
  );
}

function getTatibRouteFromLocation(): { isTatib: boolean; schoolCode: string | null } {
  if (typeof window === 'undefined') return { isTatib: false, schoolCode: null };
  const path = window.location.pathname || '';
  const hash = window.location.hash || '';

  const pathMatch = path.match(/^\/tatib(?:\/([^/?#]+))?\/?$/i);
  if (pathMatch) {
    const code = pathMatch[1]
      ? decodeURIComponent(pathMatch[1]).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
      : null;
    return { isTatib: true, schoolCode: code || null };
  }

  const hashMatch = hash.match(/^#\/tatib(?:\/([^/?#]+))?\/?$/i);
  if (hashMatch) {
    const code = hashMatch[1]
      ? decodeURIComponent(hashMatch[1]).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
      : null;
    return { isTatib: true, schoolCode: code || null };
  }

  return { isTatib: false, schoolCode: null };
}

function getAbsensiShareRouteFromLocation(): { isAbsensiShare: boolean; schoolSlug: string | null } {
  if (typeof window === 'undefined') return { isAbsensiShare: false, schoolSlug: null };
  const path = window.location.pathname || '';
  const hash = window.location.hash || '';

  const pathMatch = path.match(/^\/absensi(?:\/([^/?#]+))?\/?$/i);
  if (pathMatch) {
    const slug = pathMatch[1]
      ? decodeURIComponent(pathMatch[1]).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
      : null;
    return { isAbsensiShare: true, schoolSlug: slug || null };
  }

  const hashMatch = hash.match(/^#\/absensi(?:\/([^/?#]+))?\/?$/i);
  if (hashMatch) {
    const slug = hashMatch[1]
      ? decodeURIComponent(hashMatch[1]).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
      : null;
    return { isAbsensiShare: true, schoolSlug: slug || null };
  }

  return { isAbsensiShare: false, schoolSlug: null };
}

const KNOWN_DEEP_LINK_VIEWS = new Set([
  'pusat-berkas',
  'jurnal-harian',
  'jurnal',
  'riwayat-layanan',
  'riwayat',
  'riwayat-konseling',
  'tambah-layanan',
  'input-konseling',
  'layanan-konseling',
  'data-siswa',
  'evaluasi-bk',
  'evaluasi-program',
  'prota',
  'peringatan',
  'panggilan-ortu',
  'panggilan-orang-tua',
  'surat-panggilan',
  'rujukan-piket',
  'pengaturan',
  'lainnya',
  'backup-restore',
  'diagnosa-data',
  'rekap-semester',
  'apresiasi',
  'pembinaan-pendisiplinan',
  'asesmen-bk',
  'home-visit',
  'studio-pdf',
]);

function getDeepLinkViewFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search || '');
    const queryView = (params.get('view') || params.get('page') || '')
      .trim()
      .toLowerCase();
    if (queryView && KNOWN_DEEP_LINK_VIEWS.has(queryView)) {
      return queryView;
    }

    const hashClean = (window.location.hash || '')
      .replace(/^#\/?/, '')
      .split(/[?#]/)[0]
      .trim()
      .toLowerCase();
    if (hashClean && KNOWN_DEEP_LINK_VIEWS.has(hashClean)) {
      return hashClean;
    }

    const pathClean = (window.location.pathname || '')
      .replace(/^\/+|\/+$/g, '')
      .split('/')[0]
      .trim()
      .toLowerCase();
    if (pathClean && KNOWN_DEEP_LINK_VIEWS.has(pathClean)) {
      return pathClean;
    }
  } catch {
    return null;
  }
  return null;
}

function hasStoredSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      localStorage.getItem('bk_is_logged_in') === 'true' ||
      sessionStorage.getItem('bk_session_logged_in') === 'true'
    );
  } catch {
    return false;
  }
}

const DEFAULT_STUDIO_LAPORAN_PRESET: PusatBerkasPreset = {
  docId: 'studio-laporan',
};

export default function App() {
  const [isPiketRoute, setIsPiketRoute] = useState<boolean>(() => isPiketPublicPath());
  const [tatibRoute, setTatibRoute] = useState<{ isTatib: boolean; schoolCode: string | null }>(() =>
    getTatibRouteFromLocation()
  );
  const [absensiRoute, setAbsensiRoute] = useState<{ isAbsensiShare: boolean; schoolSlug: string | null }>(() =>
    getAbsensiShareRouteFromLocation()
  );

  useEffect(() => {
    const handleRouteChange = () => {
      setIsPiketRoute(isPiketPublicPath());
      setTatibRoute(getTatibRouteFromLocation());
      setAbsensiRoute(getAbsensiShareRouteFromLocation());
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, []);

  // Route publik /piket: langsung tampilkan form piket tanpa cek login / onAuthStateChanged
  if (isPiketRoute) {
    return (
      <>
        <PiketPage />
        <ToastContainer />
      </>
    );
  }

  // Route publik /tatib/[KODE_SEKOLAH]: form laporan tata tertib per sekolah tanpa login
  if (tatibRoute.isTatib) {
    return (
      <>
        <TatibPage schoolCode={tatibRoute.schoolCode} />
        <ToastContainer />
      </>
    );
  }

  // Route publik /absensi/[SLUG_SEKOLAH]: form share absensi & jurnal kegiatan tanpa login
  if (absensiRoute.isAbsensiShare) {
    return (
      <>
        <AbsensiSharePage schoolSlug={absensiRoute.schoolSlug} />
        <ToastContainer />
      </>
    );
  }

  return <AuthenticatedBkApp />;
}

function AuthenticatedBkApp() {
  // Navigation Routing States
  const initialDeepLink = useMemo(() => getDeepLinkViewFromLocation(), []);
  const [pendingDeepLinkView, setPendingDeepLinkView] = useState<string | null>(initialDeepLink);
  const pendingDeepLinkRef = useRef<string | null>(initialDeepLink);
  const [unauthPhase, setUnauthPhase] = useState<'landing' | 'transitioning' | 'login'>('landing');
  const [loginFadeActive, setLoginFadeActive] = useState(false);
  const fadeTimerRef = useRef<number | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const [loginRegisterMode, setLoginRegisterMode] = useState<'existing' | 'new_school' | null>(null);

  const clearLandingFadeTimers = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (fadeRafRef.current !== null) {
      window.cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLandingFadeTimers();
    };
  }, [clearLandingFadeTimers]);

  const handleLandingTap = useCallback(() => {
    if (unauthPhase === 'login') return;
    if (unauthPhase === 'transitioning') {
      clearLandingFadeTimers();
      setLoginFadeActive(true);
      setUnauthPhase('login');
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      clearLandingFadeTimers();
      setLoginFadeActive(true);
      setUnauthPhase('login');
      return;
    }
    setLoginRegisterMode(null);
    setLoginFadeActive(false);
    setUnauthPhase('transitioning');
    fadeRafRef.current = window.requestAnimationFrame(() => {
      fadeRafRef.current = window.requestAnimationFrame(() => {
        setLoginFadeActive(true);
      });
    });
    fadeTimerRef.current = window.setTimeout(() => {
      fadeTimerRef.current = null;
      setUnauthPhase('login');
    }, 500);
  }, [unauthPhase, clearLandingFadeTimers]);
  const [currentView, setCurrentView] = useState<string>('dashboard');
  const [isSidebarPinned, setIsSidebarPinned] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_PINNED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const handleToggleSidebarPin = useCallback(() => {
    setIsSidebarPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_PINNED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const [quickInputOpen, setQuickInputOpen] = useState<boolean>(false);
  const [quickInputAnchor, setQuickInputAnchor] = useState<'header' | 'sidebar' | 'mobile'>('mobile');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const handleOpenQuickInput = useCallback((anchor: 'header' | 'sidebar' | 'mobile') => {
    setMobileMenuOpen(false);
    setQuickInputAnchor(anchor);
    setQuickInputOpen(true);
  }, []);
  const [peringatanFilter, setPeringatanFilter] = useState<PeringatanFilterTab>('semua');
  const [preSelectedStudentId, setPreSelectedStudentId] = useState<string | undefined>(undefined);
  const [violationInitialTab, setViolationInitialTab] = useState<'input' | 'arsip'>('input');
  const [violationInitialSearch, setViolationInitialSearch] = useState('');
  const [violationInitialOpenId, setViolationInitialOpenId] = useState<string | undefined>(undefined);
  const [rujukanInitialSearch, setRujukanInitialSearch] = useState('');
  const [pembinaanTargetViolation, setPembinaanTargetViolation] = useState<ViolationRecord | null>(null);
  const [pembinaanPrefillDraft, setPembinaanPrefillDraft] = useState<PembinaanPrefillDraft | null>(null);
  const [selectedProfileStudentId, setSelectedProfileStudentId] = useState<string | null>(null);
  const [previousView, setPreviousView] = useState<string>('dashboard');
  const [presetServiceData, setPresetServiceData] = useState<PresetServiceData | null>(null);
  const [presetJournalData, setPresetJournalData] = useState<{
    className?: string;
    topic?: string;
    subject?: string;
    startTime?: string;
    endTime?: string;
    period?: string;
    title?: string;
    description?: string;
    activityType?: BKJournalEntry['activityType'];
    target?: string;
    absentStudents?: string;
    status?: BKJournalEntry['status'];
  } | null>(null);
  const [pendingDataSiswaAction, setPendingDataSiswaAction] = useState<'import' | 'add-student' | null>(null);

  // Active Role state for 3-role multi-account
  const SIKAP_ACTIVE_ROLE_KEY = 'sikap_activeRole';
  const SIKAP_ROLE_EXPLICIT_KEY = 'sikap_role_explicit';
  const [activeRole, setActiveRole] = useState<ActiveRoleMode>(() => {
    try {
      const isExplicit = localStorage.getItem(SIKAP_ROLE_EXPLICIT_KEY) === 'true';
      const saved = localStorage.getItem(SIKAP_ACTIVE_ROLE_KEY);
      if (isExplicit && (saved === 'guru_bk' || saved === 'admin_sekolah' || saved === 'super_admin')) return saved;
    } catch {}
    return 'admin_sekolah';
  });
  const [showAllSchoolStudents, setShowAllSchoolStudents] = useState<boolean>(true);

  // Authentication states: Strictly Firebase Auth + Firestore users/{uid} approval (no localStorage sessions)
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);
  const [authBlockedMessage, setAuthBlockedMessage] = useState<string | null>(null);
  const [loginSchoolNotice, setLoginSchoolNotice] = useState<string | null>(null);
  const activeSessionUidRef = useRef<string | null>(null);
  const purgedTestDataRef = useRef<boolean>(false);

  const [allCounselors, setAllCounselors] = useState<Counselor[]>(() => {
    enforceCanonicalSchoolCacheRepair();
    const currentSchoolId = getActiveSchoolId();
    const list: Counselor[] = loadSchoolData('bk_counselors', [], currentSchoolId);
    return (Array.isArray(list) ? list : []).map((c) => {
      const { password: _ignored, ...safe } = c as any;
      return {
        ...safe,
        allowedClasses: Array.isArray(c.allowedClasses) ? c.allowedClasses : [],
        role: c.role || 'guru',
        nip: c.nip || '-',
        avatar: c.avatar || ''
      };
    });
  });

  const [activeCounselor, setActiveCounselor] = useState<Counselor | null>(null);
  const activeCounselorRef = useRef<Counselor | null>(null);
  useEffect(() => {
    activeCounselorRef.current = activeCounselor;
  }, [activeCounselor]);

  const activateAuthenticatedSession = async (counselor: Counselor) => {
    const uid = counselor.uid || counselor.id;
    const prevUid = activeSessionUidRef.current;
    const prevSchoolId = getActiveSchoolId();
    activeSessionUidRef.current = uid;

    const isSuper = isSuperAdmin(counselor) || isSuperAdminIdentity(counselor);
    const cleanNpsn = counselor.schoolNpsn ? String(counselor.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
    const hasCounselorSchool = Boolean(counselor.schoolId || cleanNpsn || counselor.schoolName);
    const finalSchoolId = hasCounselorSchool
      ? resolveImmutableSchoolId({
          schoolId: counselor.schoolId,
          schoolNpsn: cleanNpsn,
          schoolName: counselor.schoolName
        })
      : (isSuper ? 'sch_20320262' : getActiveSchoolId());

    const isSwitchingSession = Boolean((prevUid && prevUid !== uid) || (prevSchoolId && prevSchoolId !== finalSchoolId));

    // Hentikan listener lama; bersihkan cache sesi & reset state hanya saat berpindah akun/sekolah
    stopRealtimeFirestoreSync();
    if (isSwitchingSession) {
      clearSessionMemoryCaches();
      setHasLoadedServerCounts(false);
      setServerCounts(getCachedServerSchoolCounts(finalSchoolId));
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    if ((hasCounselorSchool || isSuper) && finalSchoolId !== getActiveSchoolId()) {
      const registered = getRegisteredSchools();
      const targetSchool = registered.find(
        (s) => s.schoolId === finalSchoolId || (cleanNpsn && s.npsn === cleanNpsn)
      ) || {
        schoolId: finalSchoolId,
        schoolName: counselor.schoolName || getSchoolConfig(finalSchoolId).schoolName || 'Sekolah Terdaftar',
        npsn: cleanNpsn || counselor.schoolNpsn || (finalSchoolId === 'sch_20320262' ? '20320262' : ''),
        schoolAddress: 'Alamat Sekolah',
        principalName: 'Kepala Sekolah',
        principalNip: '-',
        governmentName: 'PEMERINTAH KABUPATEN / KOTA',
        departmentName: 'DINAS PENDIDIKAN'
      };
      switchSchoolWorkspace(targetSchool, { skipReconnectEvent: true });
    }

    if (hasCounselorSchool || isSuper) {
      setActiveSchoolId(finalSchoolId);
    }

    const { password: _ignored, ...safeCounselor } = counselor as any;
    const effectiveCid = safeCounselor.counselorId || getEffectiveCounselorId({ ...safeCounselor, id: uid, uid });
    const syncedClasses = Array.isArray(counselor.assignedClassIds) && counselor.assignedClassIds.length > 0
      ? counselor.assignedClassIds
      : Array.isArray(counselor.assignedRombel) && counselor.assignedRombel.length > 0
        ? counselor.assignedRombel
        : Array.isArray(counselor.allowedClasses)
          ? counselor.allowedClasses
          : [];
    const finalizedCounselor: Counselor = {
      ...safeCounselor,
      id: uid,
      uid,
      counselorId: effectiveCid,
      isSuperAdmin: isSuper ? true : Boolean(safeCounselor.isSuperAdmin),
      role: safeCounselor.role || (isSuper ? 'Koordinator BK & Administrator Sekolah' : 'GURU_BK'),
      jabatan: safeCounselor.jabatan || (isSuper ? 'Koordinator BK & Administrator Sekolah' : 'Guru Pembimbing BK'),
      schoolId: finalSchoolId,
      schoolNpsn: cleanNpsn || counselor.schoolNpsn || getSchoolConfig(finalSchoolId).npsn || '',
      schoolName: counselor.schoolName || getSchoolConfig(finalSchoolId).schoolName || '',
      allowedClasses: syncedClasses,
      assignedClassIds: Array.isArray(counselor.assignedClassIds) ? counselor.assignedClassIds : syncedClasses,
      assignedRombel: Array.isArray(counselor.assignedRombel) ? counselor.assignedRombel : syncedClasses
    };

    let resolvedRole: ActiveRoleMode = isAdministrator(finalizedCounselor) ? 'admin_sekolah' : 'guru_bk';
    if (isSuper) {
      try {
        localStorage.removeItem('sikap_viewMode');
        const isExplicit = localStorage.getItem(SIKAP_ROLE_EXPLICIT_KEY) === 'true';
        const storedRole = localStorage.getItem(SIKAP_ACTIVE_ROLE_KEY);
        if (isExplicit && (storedRole === 'guru_bk' || storedRole === 'admin_sekolah' || storedRole === 'super_admin')) {
          resolvedRole = storedRole;
        } else {
          resolvedRole = finalSchoolId ? 'admin_sekolah' : 'super_admin';
          localStorage.setItem(SIKAP_ACTIVE_ROLE_KEY, resolvedRole);
        }
      } catch {
        resolvedRole = finalSchoolId ? 'admin_sekolah' : 'super_admin';
      }
    }
    setActiveRole(resolvedRole);

    activeCounselorRef.current = finalizedCounselor;
    setCurrentAuthCounselorProfile(finalizedCounselor);
    try {
      sessionStorage.setItem('bk_active_tab_uid', uid);
    } catch {}

    const cachedStudents = getCloudCollectionData<Student>('bk_students', finalSchoolId);
    const cachedViolations = getCloudCollectionData<ViolationRecord>('bk_violations', finalSchoolId);
    const cachedServices = getCloudCollectionData<CounselingService>('bk_services', finalSchoolId);
    const cachedLogs = getCloudCollectionData<ActivityLog>('bk_logs', finalSchoolId);
    const cachedHomeVisits = getCloudCollectionData<any>('bk_home_visits', finalSchoolId);
    const cachedAchievements = getCloudCollectionData<any>('bk_achievements', finalSchoolId);
    const cachedProgEval = getCloudCollectionData<ProgramEvaluation>('bk_program_evaluations', finalSchoolId);
    const cachedSrvEval = getCloudCollectionData<ProgramEvaluation>('bk_service_evaluations', finalSchoolId);

    if (isSwitchingSession || cachedStudents.length > 0) setStudents(cachedStudents);
    if (isSwitchingSession || cachedViolations.length > 0) setViolations(cachedViolations);
    if (isSwitchingSession || cachedServices.length > 0) setServices(cachedServices);
    if (isSwitchingSession || cachedLogs.length > 0) setLogs(cachedLogs);
    if (isSwitchingSession || cachedHomeVisits.length > 0) setHomeVisits(cachedHomeVisits);
    if (isSwitchingSession || cachedAchievements.length > 0) setAchievements(cachedAchievements);
    if (isSwitchingSession || cachedProgEval.length > 0) setProgramEvaluations(cachedProgEval);
    if (isSwitchingSession || cachedSrvEval.length > 0) setServiceEvaluations(cachedSrvEval);

    const cachedSrvCounts = getCachedServerSchoolCounts(finalSchoolId);
    if (cachedSrvCounts) {
      setServerCounts(cachedSrvCounts);
    }

    setActiveCounselor(finalizedCounselor);
    setAuthBlockedMessage(null);
    setIsLoggedIn(true);
    setAuthChecked(true);

    const targetDeepLink = pendingDeepLinkRef.current;
    if (targetDeepLink && KNOWN_DEEP_LINK_VIEWS.has(targetDeepLink)) {
      pendingDeepLinkRef.current = null;
      setPendingDeepLinkView(null);
      setCurrentView(targetDeepLink);
    } else if (isSuper && resolvedRole === 'super_admin') {
      setCurrentView((prev) => (prev === 'pengaturan' ? 'pengaturan' : 'persetujuan-sekolah'));
    } else {
      setCurrentView((prev) => (prev === 'persetujuan-sekolah' ? 'dashboard' : prev));
    }

    try {
      if (!auth.currentUser) {
        await ensureFirebaseAuth();
      }
      if (isSuper && !purgedTestDataRef.current) {
        purgedTestDataRef.current = true;
        purgeTestHihuuData().catch(() => {});
      }
      await ensureSchoolDocumentExists(finalSchoolId, finalizedCounselor);

      const loadedCounselors = loadSchoolData<Counselor[]>('bk_counselors', [], finalSchoolId);
      const mergedCounselors = [...(Array.isArray(loadedCounselors) ? loadedCounselors : [])];
      const idx = mergedCounselors.findIndex((mc) => mc.id === finalizedCounselor.id);
      if (idx !== -1) mergedCounselors[idx] = { ...mergedCounselors[idx], ...finalizedCounselor };
      else mergedCounselors.push(finalizedCounselor);

      setAllCounselors(mergedCounselors);
      saveSchoolData('bk_counselors', mergedCounselors, finalSchoolId);
      recordSchoolLoginHistory({
        schoolId: finalSchoolId,
        npsn: finalizedCounselor.schoolNpsn || getSchoolConfig(finalSchoolId).npsn,
        schoolName: finalizedCounselor.schoolName || getSchoolConfig(finalSchoolId).schoolName,
        email: finalizedCounselor.email,
        counselorName: finalizedCounselor.name
      });

      const assignedForReconnect = shouldFilterByAssignedClasses(finalizedCounselor, resolvedRole, false)
        ? getAssignedRombelList(finalizedCounselor)
        : undefined;
      await reconnectRealtimeFirestoreSync(200, assignedForReconnect);
      await flushPendingCloudQueue();

      if (finalSchoolId === 'sch_20320262') {
        const latestCounts = getCachedServerSchoolCounts(finalSchoolId);
        const currentSrvCount = Math.max(latestCounts?.services ?? 0, cachedServices.length);
        if (currentSrvCount <= 5) {
          void autoMigrateLegacyServicesIfNeeded(finalizedCounselor).then((migRes) => {
            if (migRes.ran && migRes.verifiedCount > 0) {
              const latest = getCloudCollectionData<CounselingService>('bk_services', finalSchoolId);
              if (Array.isArray(latest) && latest.length > 0) {
                setServices(latest);
              }
              const updatedCounts = getCachedServerSchoolCounts(finalSchoolId);
              if (updatedCounts) {
                setServerCounts(updatedCounts);
                setHasLoadedServerCounts(true);
              }
            }
          }).catch(() => {});
        }
      }
    } catch (syncErr: any) {
      const msg = syncErr?.message || String(syncErr);
      if (!isTargetAlreadyExistsError(msg)) {
        setFirebaseConnectionError(msg);
      }
    }
  };

  const handleUpdateCounselor = (updatedRaw: Counselor) => {
    const { password: _ignored, ...cleanRaw } = updatedRaw as any;
    const isSuper = isSuperAdmin(cleanRaw) || isSuperAdminIdentity(cleanRaw);
    const resolvedAssigned = Array.isArray(cleanRaw.assignedClassIds)
      ? cleanRaw.assignedClassIds
      : Array.isArray(cleanRaw.assignedRombel)
        ? cleanRaw.assignedRombel
        : Array.isArray(cleanRaw.allowedClasses)
          ? cleanRaw.allowedClasses
          : [];

    if (isSuper) {
      const uid = cleanRaw.uid || cleanRaw.id;
      const preservedSchoolId = cleanRaw.schoolId ?? activeCounselor?.schoolId ?? 'sch_20320262';
      const resolvedCid = cleanRaw.counselorId || activeCounselor?.counselorId || 'c1';
      const updatedSuper: Counselor = {
        ...cleanRaw,
        id: uid,
        uid,
        counselorId: resolvedCid,
        isSuperAdmin: true,
        role: cleanRaw.role || activeCounselor?.role || 'Koordinator BK & Administrator Sekolah',
        jabatan: cleanRaw.jabatan || activeCounselor?.jabatan || 'Koordinator BK & Administrator Sekolah',
        schoolId: preservedSchoolId,
        schoolNpsn: cleanRaw.schoolNpsn ?? activeCounselor?.schoolNpsn ?? '20320262',
        schoolName: cleanRaw.schoolName ?? activeCounselor?.schoolName ?? 'SMP N 2 Susukan',
        allowedClasses: resolvedAssigned,
        assignedClassIds: resolvedAssigned,
        assignedRombel: resolvedAssigned,
        nip: cleanRaw.nip || '-',
        avatar: cleanRaw.avatar || ''
      };
      if (activeCounselor?.id === updatedSuper.id) {
        setActiveCounselor(updatedSuper);
        activeCounselorRef.current = updatedSuper;
        setCurrentAuthCounselorProfile(updatedSuper);
      }
      // Jangan timpa isSuperAdmin, role, schoolId, schoolName, schoolNpsn, atau status di Firestore; mirror ke counselors/c1
      updateUserDocInFirestore(uid, {
        name: updatedSuper.name,
        username: updatedSuper.username,
        nip: updatedSuper.nip,
        jabatan: updatedSuper.jabatan,
        email: updatedSuper.email,
        phone: updatedSuper.phone,
        counselorId: resolvedCid,
        schoolId: preservedSchoolId || undefined,
        avatar: updatedSuper.avatar || '',
        allowedClasses: resolvedAssigned,
        assignedClassIds: resolvedAssigned,
        assignedRombel: resolvedAssigned
      }).catch(console.warn);
      return;
    }

    const cleanNpsn = cleanRaw.schoolNpsn ? String(cleanRaw.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
    const currentSchoolId = getActiveSchoolId();
    const targetSchoolId = (cleanRaw.schoolId ? sanitizeSchoolId(cleanRaw.schoolId) : '') ||
                           (cleanNpsn ? sanitizeSchoolId(cleanNpsn) : currentSchoolId);
    const resolvedCid = cleanRaw.counselorId || getEffectiveCounselorId(cleanRaw);

    const updated: Counselor = {
      ...cleanRaw,
      counselorId: resolvedCid,
      schoolId: targetSchoolId,
      schoolNpsn: cleanNpsn || cleanRaw.schoolNpsn,
      allowedClasses: resolvedAssigned,
      assignedClassIds: resolvedAssigned,
      assignedRombel: resolvedAssigned,
      role: cleanRaw.role || 'GURU_BK',
      nip: cleanRaw.nip || '-',
      avatar: cleanRaw.avatar || ''
    };

    if (targetSchoolId === currentSchoolId) {
      const exists = allCounselors.some(c => c.id === updated.id);
      const newList = exists
        ? allCounselors.map(c => c.id === updated.id ? updated : c)
        : [...allCounselors, updated];
      setAllCounselors(newList);
      if (activeCounselor?.id === updated.id) {
        setActiveCounselor(updated);
        activeCounselorRef.current = updated;
        setCurrentAuthCounselorProfile(updated);
      }
      saveSchoolData('bk_counselors', newList, targetSchoolId);
    } else {
      const otherSchoolList = loadSchoolData<Counselor[]>('bk_counselors', [], targetSchoolId);
      const exists = otherSchoolList.some(c => c.id === updated.id);
      const updatedOtherList = exists
        ? otherSchoolList.map(c => c.id === updated.id ? updated : c)
        : [...otherSchoolList, updated];
      saveSchoolData('bk_counselors', updatedOtherList, targetSchoolId);

      if (allCounselors.some(c => c.id === updated.id)) {
        setAllCounselors(prev => prev.map(c => c.id === updated.id ? updated : c));
      }
    }

    const uid = updated.uid || updated.id;
    updateUserDocInFirestore(uid, {
      name: updated.name,
      username: updated.username,
      nip: updated.nip,
      role: updated.role,
      jabatan: updated.jabatan,
      email: updated.email,
      phone: updated.phone,
      counselorId: resolvedCid,
      allowedClasses: resolvedAssigned,
      assignedClassIds: resolvedAssigned,
      assignedRombel: resolvedAssigned,
      isBlocked: updated.isBlocked,
      schoolId: targetSchoolId,
      schoolName: updated.schoolName,
      schoolNpsn: updated.schoolNpsn,
      avatar: updated.avatar || ''
    }).catch(console.warn);
    saveToFirestore('bk_counselors', updated, targetSchoolId);
    updateAccountRequestInCloud(updated).catch(console.warn);
    window.dispatchEvent(new Event('storage'));
  };

  const handleChangeCounselor = (counselor: Counselor) => {
    const { password: _ignored, ...clean } = counselor as any;
    const sanitized = {
      ...clean,
      allowedClasses: Array.isArray(counselor.allowedClasses) ? counselor.allowedClasses : []
    };
    setActiveCounselor(sanitized);
    setCurrentAuthCounselorProfile(sanitized);
    window.dispatchEvent(new Event('storage'));
  };

  const handleCreateCounselor = (newCounselorRaw: Counselor, makeActive: boolean = false) => {
    const { password: _ignored, ...cleanRaw } = newCounselorRaw as any;
    const currentSchoolId = activeCounselor?.schoolId || getActiveSchoolId();
    const targetSchoolId = cleanRaw.schoolId || currentSchoolId;
    const targetSchoolName = cleanRaw.schoolName || (getSchoolConfig(targetSchoolId).schoolName || '');

    const newCounselor: Counselor = {
      ...cleanRaw,
      schoolId: targetSchoolId,
      schoolName: targetSchoolName,
      allowedClasses: Array.isArray(cleanRaw.allowedClasses) ? cleanRaw.allowedClasses : [],
      role: cleanRaw.role || 'guru',
      nip: cleanRaw.nip || '-',
      avatar: cleanRaw.avatar || ''
    };

    if (targetSchoolId === currentSchoolId) {
      const newList = [...allCounselors.filter(c => c.id !== newCounselor.id), newCounselor];
      setAllCounselors(newList);
      if (makeActive) {
        setActiveCounselor(newCounselor);
        setCurrentAuthCounselorProfile(newCounselor);
      }
      saveSchoolData('bk_counselors', newList, targetSchoolId);
    } else {
      const otherSchoolList = loadSchoolData<Counselor[]>('bk_counselors', [], targetSchoolId);
      const updatedOtherList = [...otherSchoolList.filter(c => c.id !== newCounselor.id), newCounselor];
      saveSchoolData('bk_counselors', updatedOtherList, targetSchoolId);
    }

    saveToFirestore('bk_counselors', newCounselor, targetSchoolId);
    saveAccountRequestToCloud(newCounselor).catch(console.warn);
    window.dispatchEvent(new Event('storage'));
  };

  const handleDeleteCounselor = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    if (allCounselors.length <= 1) {
      showToast('Tidak dapat menghapus satu-satunya profil guru pembimbing.', 'error');
      return;
    }
    const targetCounselor = allCounselors.find(c => c.id === id);
    const targetSchoolId = targetCounselor?.schoolId || getActiveSchoolId();
    let aborted = false;
    let nextActiveFallback: Counselor | null = null;

    setAllCounselors(prev => {
      if (prev.length <= 1) {
        aborted = true;
        return prev;
      }
      const res = safeFilterSingleDelete(prev, id);
      if (!res.ok || res.next.length === 0) {
        aborted = true;
        return prev;
      }
      saveSchoolData('bk_counselors', res.next, targetSchoolId);
      if (activeCounselor?.id === id) {
        nextActiveFallback = res.next[0];
      }
      return res.next;
    });

    if (aborted) return;
    if (nextActiveFallback) {
      setActiveCounselor(nextActiveFallback);
      setCurrentAuthCounselorProfile(nextActiveFallback);
    }

    softDeleteFromFirestore('bk_counselors', targetCounselor || id, {
      customSchoolId: targetSchoolId,
      deletedBy: activeCounselor?.name || 'Koordinator BK',
      entityType: 'Akun Konselor'
    });
    deleteAccountRequestFromCloud(id, targetSchoolId).catch(console.warn);
    window.dispatchEvent(new Event('storage'));
    showToast(`Akun "${targetCounselor?.name || 'Konselor'}" berhasil dihapus.`, 'success');
  };

  const handleResetToFreshSchool = () => {
    // 1. Automatically trigger a backup download before clearing
    const fullBackup = {
      app: 'ELING BK',
      version: '2.5.0-pro',
      timestamp: new Date().toISOString(),
      schoolId: getActiveSchoolId(),
      schoolConfig: getSchoolConfig(),
      students,
      violations,
      services,
      logs,
      achievements,
      homeVisits,
      counselors: allCounselors
    };
    const blob = new Blob([JSON.stringify(fullBackup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eling-bk_Backup_Sebelum_Reset_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);

    // 2. Empty students, violations, services, logs for the active school
    const currentSchoolId = getActiveSchoolId();
    setStudents([]);
    setViolations([]);
    setServices([]);
    setLogs([]);
    setAchievements([]);
    setHomeVisits([]);

    localStorage.setItem(`bk_cleared_${currentSchoolId}`, 'true');
    setCloudCollectionData('bk_students', [], currentSchoolId);
    setCloudCollectionData('bk_violations', [], currentSchoolId);
    setCloudCollectionData('bk_services', [], currentSchoolId);
    setCloudCollectionData('bk_logs', [], currentSchoolId);
    setCloudCollectionData('bk_achievements', [], currentSchoolId);
    setCloudCollectionData('bk_home_visits', [], currentSchoolId);

    saveBulkToFirestore('bk_students', [], currentSchoolId, true);
    saveBulkToFirestore('bk_violations', [], currentSchoolId, true);
    saveBulkToFirestore('bk_services', [], currentSchoolId, true);
    saveBulkToFirestore('bk_logs', [], currentSchoolId, true);

    window.dispatchEvent(new Event('storage'));
    showToast('Database sekolah siap! Berkas cadangan otomatis telah diunduh.', 'success');
  };

  // Search State
  const [searchQuery, setSearchQuery] = useState('');

  // Sub-tab state for Layanan BK with slide animation direction tracking
  const [layananSubTab, setLayananSubTab] = useState<'sesi' | 'homevisit' | 'panggilan'>('sesi');
  const [layananTabDirection, setLayananTabDirection] = useState<number>(1);

  // Mobile navigation drawer toggle
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Core database states fed ONLY by Firestore onSnapshot (never seeded from localStorage or mockData)
  const [firebaseConnectionError, setFirebaseConnectionError] = useState<string | null>(() => {
    const info = getCloudConnectionInfo();
    if (
      (info.status === 'error' || info.status === 'quota_exceeded') &&
      info.lastError &&
      !isTargetAlreadyExistsError(info.lastError)
    ) {
      return info.lastError;
    }
    return null;
  });
  const [isReconnectingCloud, setIsReconnectingCloud] = useState(false);
  const [cloudStatusInfo, setCloudStatusInfo] = useState<CloudConnectionInfo>(() => getCloudConnectionInfo());
  const [serverCounts, setServerCounts] = useState<ServerSchoolCounts | null>(() => getCachedServerSchoolCounts());
  const [hasLoadedServerCounts, setHasLoadedServerCounts] = useState<boolean>(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [services, setServices] = useState<CounselingService[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [achievements, setAchievements] = useState<any[]>([]);
  const [homeVisits, setHomeVisits] = useState<any[]>([]);
  const [programEvaluations, setProgramEvaluations] = useState<ProgramEvaluation[]>([]);
  const [serviceEvaluations, setServiceEvaluations] = useState<ProgramEvaluation[]>([]);

  // Modal & Filter states for Layanan BK
  const [editingService, setEditingService] = useState<CounselingService | null>(null);
  const [detailService, setDetailService] = useState<CounselingService | null>(null);
  const [pendingPostSaveService, setPendingPostSaveService] = useState<CounselingService | null>(null);
  const [globalEvalServiceTarget, setGlobalEvalServiceTarget] = useState<CounselingService | null>(null);
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    step: 1 | 2;
    onConfirm: () => void;
  } | null>(null);
  const [serviceStatusFilter, setServiceStatusFilter] = useState<'semua' | 'Terjadwal' | 'Selesai' | 'Dibatalkan'>('semua');
  const [servicePillarFilter, setServicePillarFilter] = useState<'semua' | BKComponentType>('semua');
  const [serviceSearchTerm, setServiceSearchTerm] = useState('');
  const [selectedAbsensiClass, setSelectedAbsensiClass] = useState<string | undefined>(undefined);
  const [pusatBerkasPreset, setPusatBerkasPreset] = useState<PusatBerkasPreset | null>(null);
  const handleOpenPusatBerkas = (preset?: PusatBerkasPreset) => {
    setPusatBerkasPreset(preset || null);
    setCurrentView('pusat-berkas');
  };

  // Redirect URL lama /catat, /catat-pelanggaran, /catat-kasus ke halaman Rujukan dari Piket
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const checkAndRedirectOldCatatRoute = () => {
      const path = window.location.pathname || '';
      const hash = window.location.hash || '';
      const isOldPath = /^\/catat(-pelanggaran|-kasus)?\/?$/i.test(path);
      const isOldHash = /^#\/?catat(-pelanggaran|-kasus)?\/?$/i.test(hash);
      if (isOldPath || isOldHash) {
        setCurrentView('rujukan-piket');
        try {
          window.history.replaceState(null, '', '/rujukan');
        } catch {
          // ignore history error
        }
        showToast('Menu Catat Pelanggaran kini dialihkan ke Rujukan dari Catatan Kedisiplinan.', 'info');
      }
    };
    checkAndRedirectOldCatatRoute();
    window.addEventListener('popstate', checkAndRedirectOldCatatRoute);
    window.addEventListener('hashchange', checkAndRedirectOldCatatRoute);
    return () => {
      window.removeEventListener('popstate', checkAndRedirectOldCatatRoute);
      window.removeEventListener('hashchange', checkAndRedirectOldCatatRoute);
    };
  }, []);


  // Initialize Firebase Auth Gate, Realtime Firestore Synchronization, Theme & Connection Health on mount
  useEffect(() => {
    runStartupStorageCheck();
    applyTheme(getIsDarkMode());

    // Bersihkan sisa key sesi lokal lama agar autentikasi murni lewat Firebase Auth
    try {
      sessionStorage.removeItem('bk_session_logged_in');
      localStorage.removeItem('bk_is_logged_in');
      localStorage.removeItem('bk_active_counselor_id');
      localStorage.removeItem('bk_active_counselor');
      localStorage.removeItem('bk_require_login');
      localStorage.removeItem('bk_hide_simulation_helpers');
    } catch {}

    // Verify Firebase connection immediately & listen for status errors
    testConnection().then((res) => {
      if (!res.ok && res.error && !isTargetAlreadyExistsError(res.error)) {
        setFirebaseConnectionError(res.error);
      } else if (res.ok) {
        setFirebaseConnectionError(null);
      }
    }).catch((err: any) => {
      const msg = err?.message || String(err);
      if (!isTargetAlreadyExistsError(msg)) {
        setFirebaseConnectionError(msg);
      }
    });

    const handleCloudStatus = (e: any) => {
      const info = e?.detail;
      if (!info) return;
      setCloudStatusInfo(info);
      if ((info.status === 'error' || info.status === 'quota_exceeded') && info.lastError) {
        if (isTargetAlreadyExistsError(info.lastError)) {
          setFirebaseConnectionError(null);
        } else {
          setFirebaseConnectionError(info.lastError);
        }
      } else if (info.status === 'connected') {
        setFirebaseConnectionError(null);
        if (!info.isRefreshing) {
          setHasLoadedServerCounts(true);
        }
      }
    };
    const handleCountsUpdated = (e: any) => {
      const next = e?.detail?.counts;
      if (next) {
        setServerCounts(next);
        setHasLoadedServerCounts(true);
      }
    };
    window.addEventListener('bk_cloud_status', handleCloudStatus);
    window.addEventListener('bk_student_counts_updated', handleCountsUpdated);

    const tryRestoreTabSession = async (): Promise<boolean> => {
      let tabUid: string | null = null;
      try {
        tabUid = sessionStorage.getItem('bk_active_tab_uid');
      } catch {}
      if (!tabUid) return false;
      if (activeSessionUidRef.current === tabUid) {
        setAuthChecked(true);
        return true;
      }
      try {
        let userDoc = await getUserDocFromFirestore(tabUid);
        const isConfigSuper = isSuperAdminIdentity({
          uid: tabUid,
          email: userDoc?.email || (auth.currentUser?.uid === tabUid ? auth.currentUser?.email || '' : ''),
          username: userDoc?.username || ''
        });
        if (isConfigSuper) {
          if (
            !userDoc ||
            !isValidSchoolId(userDoc.schoolId) ||
            !String((userDoc as any).npsn || userDoc.schoolNpsn || '').trim() ||
            !String((userDoc as any).namaSekolah || userDoc.schoolName || '').trim()
          ) {
            userDoc = await ensureDefaultSuperAdminDoc(
              tabUid,
              auth.currentUser?.uid === tabUid ? auth.currentUser?.email || '' : userDoc?.email || '',
              auth.currentUser?.uid === tabUid ? auth.currentUser?.displayName || '' : userDoc?.name || '',
              userDoc?.username
            ).catch(() => userDoc);
          }
          if (userDoc?.isBlocked === true) return false;
          const repairedSuper = await ensureUserDocSchoolFields({
            uid: tabUid,
            userDoc,
            email: userDoc?.email,
            displayName: userDoc?.name,
            username: userDoc?.username
          });
          userDoc = repairedSuper.userDoc || userDoc;
          const cleanNpsn = repairedSuper.npsn;
          const resolvedSchoolId = repairedSuper.schoolId;
          await activateAuthenticatedSession({
            id: tabUid,
            uid: tabUid,
            counselorId: userDoc?.counselorId || 'c1',
            name: (() => {
              const raw = String(userDoc?.name || userDoc?.displayName || '').trim();
              if (!raw || raw.toLowerCase() === 'super admin sikap-bk') return 'Aulia Aji Sasongko';
              return raw.replace(/\s*\(Super Admin\)/gi, '').trim() || 'Aulia Aji Sasongko';
            })(),
            role: userDoc?.role || 'Koordinator BK & Administrator Sekolah',
            jabatan: userDoc?.jabatan || 'Koordinator BK & Administrator Sekolah',
            nip: userDoc?.nip || '-',
            avatar: userDoc?.avatar || '',
            allowedClasses: Array.isArray(userDoc?.allowedClasses) ? userDoc.allowedClasses : [],
            assignedClassIds: Array.isArray(userDoc?.assignedClassIds) ? userDoc.assignedClassIds : undefined,
            assignedRombel: Array.isArray(userDoc?.assignedRombel) ? userDoc.assignedRombel : undefined,
            email: userDoc?.email || '',
            phone: userDoc?.phone || '',
            username: userDoc?.username || 'auliasasongko12',
            isSuperAdmin: true,
            isApproved: true,
            isActive: true,
            status: (userDoc?.status as any) || 'active',
            approvalStatus: 'approved',
            isBlocked: false,
            schoolId: resolvedSchoolId,
            schoolNpsn: cleanNpsn || getSchoolConfig(resolvedSchoolId).npsn || '20320262',
            schoolName: userDoc?.schoolName || repairedSuper.namaSekolah || getSchoolConfig(resolvedSchoolId).schoolName || 'SMP N 2 Susukan'
          });
          return true;
        }
        if (
          userDoc &&
          userDoc.isApproved === true &&
          userDoc.isActive !== false &&
          userDoc.status !== 'pending' &&
          userDoc.status !== 'rejected' &&
          userDoc.approvalStatus !== 'pending' &&
          userDoc.approvalStatus !== 'rejected' &&
          userDoc.isBlocked !== true
        ) {
          const repaired = await ensureUserDocSchoolFields({
            uid: tabUid,
            userDoc,
            email: userDoc.email,
            displayName: userDoc.name || userDoc.displayName,
            username: userDoc.username
          });
          userDoc = repaired.userDoc || userDoc;
          const cleanNpsn = repaired.npsn;
          const resolvedSchoolId = repaired.schoolId;
          await activateAuthenticatedSession({
            id: tabUid,
            uid: tabUid,
            counselorId: userDoc.counselorId,
            name: userDoc.name || userDoc.displayName || 'Guru Pembimbing BK',
            role: userDoc.role || 'GURU_BK',
            jabatan: userDoc.jabatan || ((userDoc.role === 'admin' || userDoc.role === 'ADMIN_SEKOLAH') ? 'Admin Sekolah / Koordinator BK' : 'Guru Pembimbing BK'),
            nip: userDoc.nip || '-',
            avatar: userDoc.avatar || '',
            allowedClasses: Array.isArray(userDoc.allowedClasses) ? userDoc.allowedClasses : [],
            assignedClassIds: Array.isArray(userDoc.assignedClassIds) ? userDoc.assignedClassIds : undefined,
            assignedRombel: Array.isArray(userDoc.assignedRombel) ? userDoc.assignedRombel : undefined,
            email: userDoc.email || '',
            phone: userDoc.phone || '',
            username: userDoc.username || '',
            isApproved: true,
            status: 'active',
            approvalStatus: 'approved',
            isBlocked: false,
            schoolId: resolvedSchoolId,
            schoolNpsn: cleanNpsn || '',
            schoolName: userDoc.schoolName || repaired.namaSekolah || getSchoolConfig(resolvedSchoolId).schoolName || ''
          });
          return true;
        }
      } catch {}
      try {
        sessionStorage.removeItem('bk_active_tab_uid');
      } catch {}
      return false;
    };

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (isAuthRegistrationInProgress()) {
        return;
      }

      if (!fbUser || fbUser.isAnonymous) {
        if (activeSessionUidRef.current) {
          setAuthChecked(true);
          return;
        }
        const restored = await tryRestoreTabSession();
        if (restored) return;

        activeSessionUidRef.current = null;
        stopRealtimeFirestoreSync();
        setCurrentAuthCounselorProfile(null);
        setActiveCounselor(null);
        setIsLoggedIn(false);
        setStudents([]);
        setViolations([]);
        setServices([]);
        setLogs([]);
        setAchievements([]);
        setHomeVisits([]);
        setAuthChecked(true);
        return;
      }

      try {
        let userDoc: UserAccountDoc | null = await getUserDocFromFirestore(fbUser.uid);
        const isConfigSuper = isSuperAdminIdentity({
          uid: fbUser.uid,
          email: fbUser.email || userDoc?.email || '',
          username: userDoc?.username || ''
        });

        if (isConfigSuper) {
          if (
            !userDoc ||
            !isValidSchoolId(userDoc.schoolId) ||
            !String((userDoc as any).npsn || userDoc.schoolNpsn || '').trim() ||
            !String((userDoc as any).namaSekolah || userDoc.schoolName || '').trim()
          ) {
            userDoc = await ensureDefaultSuperAdminDoc(
              fbUser.uid,
              fbUser.email || userDoc?.email || '',
              fbUser.displayName || userDoc?.name || '',
              userDoc?.username
            );
          }

          if (userDoc?.isBlocked === true) {
            await signOut(auth).catch(() => {});
            activeSessionUidRef.current = null;
            setCurrentAuthCounselorProfile(null);
            setActiveCounselor(null);
            setIsLoggedIn(false);
            setAuthBlockedMessage('Akun Super Admin dinonaktifkan.');
            setAuthChecked(true);
            return;
          }

          if (activeSessionUidRef.current === fbUser.uid) {
            setAuthChecked(true);
            return;
          }

          const repairedSuper = await ensureUserDocSchoolFields({
            uid: fbUser.uid,
            userDoc,
            email: fbUser.email || userDoc?.email,
            displayName: fbUser.displayName || userDoc?.name,
            username: userDoc?.username
          });
          userDoc = repairedSuper.userDoc || userDoc;
          const cleanNpsn = repairedSuper.npsn;
          const resolvedSchoolId = repairedSuper.schoolId;

          await activateAuthenticatedSession({
            id: fbUser.uid,
            uid: fbUser.uid,
            counselorId: userDoc?.counselorId || 'c1',
            name: (() => {
              const raw = String(userDoc?.name || userDoc?.displayName || fbUser.displayName || '').trim();
              if (!raw || raw.toLowerCase() === 'super admin sikap-bk') return 'Aulia Aji Sasongko';
              return raw.replace(/\s*\(Super Admin\)/gi, '').trim() || 'Aulia Aji Sasongko';
            })(),
            role: userDoc?.role || 'Koordinator BK & Administrator Sekolah',
            jabatan: userDoc?.jabatan || 'Koordinator BK & Administrator Sekolah',
            nip: userDoc?.nip || '-',
            avatar: userDoc?.avatar || fbUser.photoURL || '',
            allowedClasses: Array.isArray(userDoc?.allowedClasses) ? userDoc.allowedClasses : [],
            assignedClassIds: Array.isArray(userDoc?.assignedClassIds) ? userDoc.assignedClassIds : undefined,
            assignedRombel: Array.isArray(userDoc?.assignedRombel) ? userDoc.assignedRombel : undefined,
            email: userDoc?.email || fbUser.email || '',
            phone: userDoc?.phone || '',
            username: userDoc?.username || 'auliasasongko12',
            isSuperAdmin: true,
            isApproved: true,
            isActive: true,
            status: (userDoc?.status as any) || 'active',
            approvalStatus: 'approved',
            isBlocked: false,
            schoolId: resolvedSchoolId,
            schoolNpsn: cleanNpsn || getSchoolConfig(resolvedSchoolId).npsn || '20320262',
            schoolName: userDoc?.schoolName || repairedSuper.namaSekolah || getSchoolConfig(resolvedSchoolId).schoolName || 'SMP N 2 Susukan'
          });
          return;
        }

        if (
          !userDoc ||
          userDoc.isApproved !== true ||
          userDoc.isActive === false ||
          userDoc.status === 'pending' ||
          userDoc.approvalStatus === 'pending'
        ) {
          await signOut(auth).catch(() => {});
          activeSessionUidRef.current = null;
          setCurrentAuthCounselorProfile(null);
          setActiveCounselor(null);
          setIsLoggedIn(false);
          const pendingSchoolLabel = String(
            userDoc?.schoolName ||
            (userDoc?.schoolId ? getSchoolConfig(sanitizeSchoolId(userDoc.schoolId)).schoolName : '') ||
            'sekolah Anda'
          ).trim();
          setAuthBlockedMessage(
            userDoc?.pendingSchoolRequestId
              ? `Akun Anda menunggu persetujuan Super Admin untuk sekolah ${pendingSchoolLabel}.`
              : userDoc
                ? `Akun Anda masih menunggu persetujuan admin ${pendingSchoolLabel}.`
                : 'Email Google ini belum terdaftar. Silakan gunakan Daftar Guru BK atau Daftar Sekolah Baru.'
          );
          setAuthChecked(true);
          return;
        }

        if (userDoc.status === 'rejected' || userDoc.approvalStatus === 'rejected') {
          await signOut(auth).catch(() => {});
          activeSessionUidRef.current = null;
          setCurrentAuthCounselorProfile(null);
          setActiveCounselor(null);
          setIsLoggedIn(false);
          const rejSchoolLabel = String(
            userDoc.schoolName ||
            (userDoc.schoolId ? getSchoolConfig(sanitizeSchoolId(userDoc.schoolId)).schoolName : '') ||
            'sekolah Anda'
          ).trim();
          setAuthBlockedMessage(`Pendaftaran akun Anda ditolak oleh admin ${rejSchoolLabel}.`);
          setAuthChecked(true);
          return;
        }

        if (userDoc.isBlocked === true) {
          await signOut(auth).catch(() => {});
          activeSessionUidRef.current = null;
          setCurrentAuthCounselorProfile(null);
          setActiveCounselor(null);
          setIsLoggedIn(false);
          const blkSchoolLabel = String(
            userDoc.schoolName ||
            (userDoc.schoolId ? getSchoolConfig(sanitizeSchoolId(userDoc.schoolId)).schoolName : '') ||
            'sekolah Anda'
          ).trim();
          setAuthBlockedMessage(`Akun Anda dinonaktifkan oleh admin ${blkSchoolLabel}.`);
          setAuthChecked(true);
          return;
        }

        if (activeSessionUidRef.current === fbUser.uid) {
          setAuthChecked(true);
          return;
        }

        const repairedUser = await ensureUserDocSchoolFields({
          uid: fbUser.uid,
          userDoc,
          email: fbUser.email || userDoc.email,
          displayName: fbUser.displayName || userDoc.name,
          username: userDoc.username
        });
        userDoc = repairedUser.userDoc || userDoc;
        const cleanNpsn = repairedUser.npsn;
        const resolvedSchoolId = repairedUser.schoolId;

        const counselorProfile: Counselor = {
          id: fbUser.uid,
          uid: fbUser.uid,
          counselorId: userDoc.counselorId,
          name: userDoc.name || userDoc.displayName || fbUser.displayName || 'Guru Pembimbing BK',
          role: userDoc.role || 'GURU_BK',
          jabatan: userDoc.jabatan || ((userDoc.role === 'admin' || userDoc.role === 'ADMIN_SEKOLAH') ? 'Admin Sekolah / Koordinator BK' : 'Guru Pembimbing BK'),
          nip: userDoc.nip || '-',
          avatar: userDoc.avatar || fbUser.photoURL || '',
          allowedClasses: Array.isArray(userDoc.allowedClasses) ? userDoc.allowedClasses : [],
          assignedClassIds: Array.isArray(userDoc.assignedClassIds) ? userDoc.assignedClassIds : undefined,
          assignedRombel: Array.isArray(userDoc.assignedRombel) ? userDoc.assignedRombel : undefined,
          email: userDoc.email || fbUser.email || '',
          phone: userDoc.phone || '',
          username: userDoc.username || (fbUser.email ? fbUser.email.split('@')[0] : ''),
          isApproved: true,
          status: 'active',
          approvalStatus: 'approved',
          isBlocked: false,
          schoolId: resolvedSchoolId,
          schoolNpsn: cleanNpsn || '',
          schoolName: userDoc.schoolName || repairedUser.namaSekolah || getSchoolConfig(resolvedSchoolId).schoolName || ''
        };

        await activateAuthenticatedSession(counselorProfile);
      } catch (authCheckErr: any) {
        await signOut(auth).catch(() => {});
        activeSessionUidRef.current = null;
        setCurrentAuthCounselorProfile(null);
        setActiveCounselor(null);
        setIsLoggedIn(false);
        setAuthBlockedMessage(
          authCheckErr?.code === 'permission-denied'
            ? 'Akun kamu belum terverifikasi atau belum disetujui Admin Sekolah.'
            : (authCheckErr?.message || 'Gagal memverifikasi status akun.')
        );
        setAuthChecked(true);
      }
    });

    const handleGoogleSessionRestored = (e: any) => {
      if (!activeCounselorRef.current?.schoolId && (isSuperAdmin(activeCounselorRef.current) || isSuperAdminIdentity(activeCounselorRef.current))) return;
      const tok = e?.detail?.token;
      ensureDriveFolderStructure(tok, true).catch(console.warn);
    };
    window.addEventListener('bk_google_session_restored', handleGoogleSessionRestored as EventListener);

    const handleRealtimeSync = (e: any) => {
      if (!activeCounselorRef.current?.schoolId && (isSuperAdmin(activeCounselorRef.current) || isSuperAdminIdentity(activeCounselorRef.current))) {
        return;
      }
      const eventType = e.detail?.type;
      const key = e.detail?.key;
      const data = e.detail?.data;
      const itemId = e.detail?.itemId;
      const schoolId = e.detail?.schoolId;
      const activeSchoolId = getActiveSchoolId();

      if (schoolId && schoolId !== activeSchoolId && key !== 'bk_counselors') {
        return;
      }
      if (!key) return;

      if (eventType === 'doc_deleted' && isValidDeleteId(itemId)) {
        const cleanTarget = String(itemId).trim();
        if (key === 'bk_students') {
          setStudents(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_violations' || key === 'bk_cases') {
          setViolations(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_services' || key === 'bk_counseling') {
          setServices(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_logs') {
          setLogs(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_achievements' || key === 'bk_student_achievements') {
          setAchievements(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_home_visits') {
          setHomeVisits(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_program_evaluations') {
          setProgramEvaluations(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        } else if (key === 'bk_service_evaluations') {
          setServiceEvaluations(prev => safeFilterSingleDelete(prev, cleanTarget).next);
        }
        return;
      }

      const getSafeData = (k: string) => {
        if (Array.isArray(data)) return data;
        return getCloudCollectionData(k, activeSchoolId);
      };

      if (key === 'bk_students') {
        const val = getSafeData('bk_students');
        if (Array.isArray(val)) setStudents(val);
      } else if (key === 'bk_violations' || key === 'bk_cases') {
        const val = getSafeData('bk_violations');
        if (Array.isArray(val)) setViolations(val);
      } else if (key === 'bk_services' || key === 'bk_counseling') {
        const val = getSafeData('bk_services');
        if (Array.isArray(val)) setServices(val);
      } else if (key === 'bk_logs') {
        const val = getSafeData('bk_logs');
        if (Array.isArray(val)) setLogs(val.slice(0, 80));
      } else if (key === 'bk_achievements' || key === 'bk_student_achievements') {
        const val = getSafeData('bk_achievements');
        if (Array.isArray(val)) setAchievements(val);
      } else if (key === 'bk_home_visits') {
        const val = getSafeData('bk_home_visits');
        if (Array.isArray(val)) setHomeVisits(val);
      } else if (key === 'bk_program_evaluations') {
        const val = getSafeData('bk_program_evaluations');
        if (Array.isArray(val)) setProgramEvaluations(val);
      } else if (key === 'bk_service_evaluations') {
        const val = getSafeData('bk_service_evaluations');
        if (Array.isArray(val)) setServiceEvaluations(val);
      } else if (key === 'bk_counselors') {
        const val = getSafeData('bk_counselors');
        if (val && Array.isArray(val) && val.length > 0) {
          setAllCounselors(prev => {
            const map = new Map<string, Counselor>();
            (prev || []).forEach(c => map.set(c.id, c));
            val.forEach((c: Counselor) => {
              const existing = map.get(c.id);
              const merged = { ...(existing || {}), ...c };
              map.set(c.id, {
                ...merged,
                allowedClasses: Array.isArray(merged.allowedClasses) ? merged.allowedClasses : [],
                role: merged.role || 'Guru Pembimbing BK',
                nip: merged.nip || '-',
                avatar: merged.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=120'
              });
            });
            return Array.from(map.values());
          });
        }
      } else if (key === 'bk_walikelas_config') {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('storage'));
        }
      }
    };

    const handleAccountRequestsUpdated = (e: any) => {
      if (!activeCounselorRef.current?.schoolId && (isSuperAdmin(activeCounselorRef.current) || isSuperAdminIdentity(activeCounselorRef.current))) return;
      const requests = e.detail?.requests;
      if (Array.isArray(requests)) {
        const curSchoolId = getActiveSchoolId();
        const schoolRequests = requests.filter((req: Counselor) => {
          const reqSchoolId = req.schoolId ? sanitizeSchoolId(req.schoolId) : '';
          const reqNpsn = (req as any).schoolNpsn ? sanitizeSchoolId((req as any).schoolNpsn) : '';
          if (reqSchoolId === curSchoolId || reqNpsn === curSchoolId) return true;
          if (!reqSchoolId && !reqNpsn && curSchoolId === 'sch_20320262') return true;
          return false;
        });

        if (schoolRequests.length > 0) {
          setAllCounselors(prev => {
            const map = new Map<string, Counselor>();
            (prev || []).forEach(c => map.set(c.id, c));
            schoolRequests.forEach((req: Counselor) => {
              const existing = map.get(req.id);
              const merged = { ...(existing || {}), ...req, schoolId: curSchoolId };
              map.set(req.id, {
                ...merged,
                allowedClasses: Array.isArray(merged.allowedClasses) ? merged.allowedClasses : [],
                role: merged.role || 'Guru Pembimbing BK',
                nip: merged.nip || '-',
                avatar: merged.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=120'
              });
            });
            return Array.from(map.values());
          });
        }
      }
    };

    const handleSchoolChanged = (e: any) => {
      if (!activeCounselorRef.current) return;
      if (!activeCounselorRef.current?.schoolId && (isSuperAdmin(activeCounselorRef.current) || isSuperAdminIdentity(activeCounselorRef.current))) return;
      const newSchoolId = e.detail?.schoolId || getActiveSchoolId();
      setStudents(getCloudCollectionData<Student>('bk_students', newSchoolId));
      setViolations(getCloudCollectionData<ViolationRecord>('bk_violations', newSchoolId));
      setServices(getCloudCollectionData<CounselingService>('bk_services', newSchoolId));
      setLogs(getCloudCollectionData<ActivityLog>('bk_logs', newSchoolId).slice(0, 80));
      setAchievements(getCloudCollectionData<any>('bk_achievements', newSchoolId));
      setHomeVisits(getCloudCollectionData<any>('bk_home_visits', newSchoolId));
      setProgramEvaluations(getCloudCollectionData<ProgramEvaluation>('bk_program_evaluations', newSchoolId));
      setServiceEvaluations(getCloudCollectionData<ProgramEvaluation>('bk_service_evaluations', newSchoolId));

      const loadedCounselors = loadSchoolData<Counselor[]>('bk_counselors', [], newSchoolId);
      if (loadedCounselors && loadedCounselors.length > 0) {
        setAllCounselors(loadedCounselors);
      }
    };

    window.addEventListener('bk_realtime_sync', handleRealtimeSync);
    window.addEventListener('bk_school_changed', handleSchoolChanged);
    window.addEventListener('bk_account_requests_updated', handleAccountRequestsUpdated);

    return () => {
      unsubAuth();
      window.removeEventListener('bk_cloud_status', handleCloudStatus);
      window.removeEventListener('bk_student_counts_updated', handleCountsUpdated);
      window.removeEventListener('bk_realtime_sync', handleRealtimeSync);
      window.removeEventListener('bk_school_changed', handleSchoolChanged);
      window.removeEventListener('bk_account_requests_updated', handleAccountRequestsUpdated);
      window.removeEventListener('bk_google_session_restored', handleGoogleSessionRestored as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!activeCounselor?.schoolId) return;
    saveSchoolData('bk_counselors', allCounselors, activeCounselor.schoolId);
  }, [allCounselors, activeCounselor?.schoolId]);

  // Background Auto-Sync Trigger when core data changes (debounced to avoid network spikes)
  const isInitialMount = useRef(true);

  useEffect(() => {
    const cached = getCachedServerSchoolCounts(activeCounselor?.schoolId);
    if (cached) setServerCounts(cached);
  }, [activeCounselor?.schoolId]);

  const handleManualRefresh = async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    try {
      const assigned = shouldFilterByAssignedClasses(activeCounselor, effectiveActiveRole, showAllSchoolStudents)
        ? getAssignedRombelList(activeCounselor)
        : undefined;
      await triggerManualCloudRefresh(currentView, assigned);
      showToast('Data terbaru berhasil disinkronkan dari server Cloud.', 'success');
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (!isTargetAlreadyExistsError(msg)) {
        showToast(`Gagal memperbarui data: ${msg}`, 'error');
      }
    } finally {
      setIsManualRefreshing(false);
    }
  };

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    
    // Run the background sync quietly with debounce to keep Google Sheets up-to-date smoothly
    const timer = setTimeout(() => {
      triggerBackgroundAutoSync();
    }, 2500);

    return () => clearTimeout(timer);
  }, [students, violations, services, achievements]);

  useEffect(() => {
    const targetSchoolId = activeCounselor?.schoolId || getActiveSchoolId();
    if (targetSchoolId && Array.isArray(violations)) {
      syncCloudBehaviorUsageFromViolations(targetSchoolId, violations);
    }
  }, [activeCounselor?.schoolId, violations]);

  // Global search navigation trigger
  const handleNavigateToStudentTab = () => {
    setCurrentView('data-siswa');
  };

  // Centralized tab navigation with contextual parameter passing
  const handleNavigateToTab = (
    tab: string,
    searchQueryOrClass?: string,
    presetJournal?: {
      className?: string;
      topic?: string;
      subject?: string;
      startTime?: string;
      endTime?: string;
      period?: string;
    }
  ) => {
    if (tab === 'pusat-berkas') {
      handleOpenPusatBerkas();
      return;
    }
    if (tab === 'studio-pdf' || tab === 'pdf-maker' || tab === 'studio-pdf-maker') {
      handleOpenPusatBerkas({ docId: 'studio-laporan' });
      return;
    }
    if (tab === 'jadwal' || tab === 'jadwal-mengajar') {
      setCurrentView('dashboard');
      return;
    }
    if (tab === 'persetujuan-sekolah' && isSuperAdmin(activeCounselor)) {
      setActiveRole('super_admin');
      try {
        localStorage.setItem(SIKAP_ACTIVE_ROLE_KEY, 'super_admin');
        localStorage.setItem(SIKAP_ROLE_EXPLICIT_KEY, 'true');
      } catch {}
    } else if (tab !== 'pengaturan' && isSuperAdmin(activeCounselor) && activeRole === 'super_admin') {
      setActiveRole('admin_sekolah');
      try {
        localStorage.setItem(SIKAP_ACTIVE_ROLE_KEY, 'admin_sekolah');
        localStorage.setItem(SIKAP_ROLE_EXPLICIT_KEY, 'true');
      } catch {}
    }
    if (tab === 'absensi' && searchQueryOrClass) {
      setSelectedAbsensiClass(searchQueryOrClass);
    }
    if (presetJournal) {
      setPresetJournalData(presetJournal);
    }
    if (tab === 'data-siswa' && searchQueryOrClass) {
      setSearchQuery(searchQueryOrClass);
    }
    if (tab === 'home-visit' || tab === 'homevisit') {
      const currentIdx = layananSubTab === 'sesi' ? 0 : layananSubTab === 'homevisit' ? 1 : 2;
      setLayananTabDirection(1 >= currentIdx ? 1 : -1);
      setLayananSubTab('homevisit');
      setCurrentView('layanan-bk');
    } else if (tab === 'panggilan-ortu' || tab === 'panggilan-orang-tua' || tab === 'panggilan') {
      const currentIdx = layananSubTab === 'sesi' ? 0 : layananSubTab === 'homevisit' ? 1 : 2;
      setLayananTabDirection(2 >= currentIdx ? 1 : -1);
      setLayananSubTab('panggilan');
      setCurrentView('layanan-bk');
    } else if (tab === 'tambah-layanan' || tab === 'input-konseling' || tab === 'layanan-konseling' || tab === 'konseling') {
      setCurrentView('tambah-layanan');
    } else if (
      tab === 'catat' ||
      tab === 'catat-pelanggaran' ||
      tab === 'catat-kasus' ||
      tab === 'rujukan-piket' ||
      tab === 'rujukan'
    ) {
      setRujukanInitialSearch(searchQueryOrClass || '');
      setCurrentView('rujukan-piket');
      if (tab.startsWith('catat')) {
        showToast('Menu Catat Pelanggaran dialihkan ke Rujukan dari Catatan Kedisiplinan.', 'info');
      }
    } else if (
      tab === 'pelanggaran' ||
      tab === 'arsip-pembinaan' ||
      tab === 'arsip-pelanggaran' ||
      tab === 'arsip-restitusi'
    ) {
      setViolationInitialOpenId(undefined);
      if (searchQueryOrClass) {
        setViolationInitialSearch(searchQueryOrClass);
        setViolationInitialTab('arsip');
      } else {
        setViolationInitialTab('arsip');
        setViolationInitialSearch('');
      }
      setCurrentView('arsip-pembinaan');
    } else if (tab === 'profil-siswa' || tab === 'profil' || tab === 'profile') {
      if (searchQueryOrClass) {
        const qClean = searchQueryOrClass.trim();
        const qLower = qClean.toLowerCase();
        const matched = students.find(
          (s) =>
            s.id === qClean ||
            (s.nisn && s.nisn.trim() === qClean && qClean !== '-') ||
            (s.nis && s.nis.trim() === qClean && qClean !== '-') ||
            (s.name && s.name.trim().toLowerCase() === qLower)
        );
        if (matched) {
          setSelectedProfileStudentId(matched.id);
        } else {
          const classMatch = searchQueryOrClass.match(/\((\d+[A-Za-z]?)\)/);
          if (classMatch) {
            const cls = classMatch[1];
            const inClass = students.filter((s) => s.class.includes(cls));
            if (inClass.length > 0) {
              const numMatch = searchQueryOrClass.match(/Siswa\s+(\d+)/i);
              const idx = numMatch ? Math.max(0, parseInt(numMatch[1], 10) - 1) : 0;
              setSelectedProfileStudentId(inClass[idx % inClass.length].id);
            }
          } else {
            setSelectedProfileStudentId(searchQueryOrClass);
          }
        }
      }
      setPreviousView(currentView);
      setCurrentView('profil-siswa');
    } else if (tab === 'peringatan') {
      if (
        searchQueryOrClass === 'restitusi' ||
        searchQueryOrClass === 'belum-dievaluasi' ||
        searchQueryOrClass === 'followup' ||
        searchQueryOrClass === 'semua'
      ) {
        setPeringatanFilter(searchQueryOrClass);
      } else {
        setPeringatanFilter('semua');
      }
      setCurrentView('peringatan');
    } else {
      setCurrentView(tab);
    }
  };

  // Navigasi cepat langsung ke Profil Siswa Khusus Guru BK
  const handleNavigateToProfile = (studentIdOrName: string) => {
    handleNavigateToTab('profil-siswa', studentIdOrName);
  };

  // Safe navigation form trigger with contextual student parameter binding
  const handleNavigateToForm = (form: string, selectStudentId?: string) => {
    setPreSelectedStudentId(selectStudentId);
    if (form === 'panggilan-ortu' || form === 'panggilan-orang-tua' || form === 'panggilan') {
      setLayananSubTab('panggilan');
      setCurrentView('layanan-bk');
    } else if (form === 'home-visit' || form === 'homevisit') {
      setLayananSubTab('homevisit');
      setCurrentView('layanan-bk');
    } else if (form === 'input-konseling' || form === 'layanan-konseling' || form === 'konseling' || form === 'tambah-layanan') {
      setCurrentView('tambah-layanan');
    } else if (
      form === 'catat' ||
      form === 'catat-pelanggaran' ||
      form === 'catat-kasus' ||
      form === 'rujukan-piket' ||
      form === 'rujukan'
    ) {
      setCurrentView('rujukan-piket');
      if (form.startsWith('catat')) {
        showToast('Menu Catat Pelanggaran dialihkan ke Rujukan dari Catatan Kedisiplinan.', 'info');
      }
    } else if (form === 'pelanggaran' || form === 'arsip-pembinaan') {
      setViolationInitialTab('arsip');
      setCurrentView('arsip-pembinaan');
    } else if (form === 'apresiasi' || form === 'catat-apresiasi') {
      setCurrentView('apresiasi');
    } else {
      setCurrentView(form);
    }
  };

  // Aksi cepat dari tombol Plus (+) — selalu membuka form input dari halaman mana pun
  const handleQuickInputSelect = (id: QuickInputId) => {
    setMobileMenuOpen(false);
    if (isSuperAdmin(activeCounselor) && activeRole === 'super_admin') {
      setActiveRole('guru_bk');
      try {
        localStorage.setItem(SIKAP_ACTIVE_ROLE_KEY, 'guru_bk');
        localStorage.setItem(SIKAP_ROLE_EXPLICIT_KEY, 'true');
      } catch {}
    }

    if (id === 'layanan-bk') {
      setPreSelectedStudentId(undefined);
      setPresetServiceData(null);
      setCurrentView('tambah-layanan');
    } else if (id === 'absensi') {
      setCurrentView('absensi');
    } else if (id === 'kedisiplinan') {
      setRujukanInitialSearch('');
      setCurrentView('rujukan-piket');
    } else if (id === 'apresiasi') {
      setPreSelectedStudentId(undefined);
      setCurrentView('apresiasi');
    } else if (id === 'kegiatan-jurnal') {
      setPresetJournalData({
        activityType: 'Bimbingan Klasikal',
        status: 'Selesai',
      });
      setCurrentView('jurnal-harian');
    }
  };

  // State trigger: Add standard student
  const handleAddStudent = (newStudent: Omit<Student, 'id' | 'initials'>) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return;
    }

    const nameWords = newStudent.name.trim().split(' ');
    const initials = nameWords.map((w) => w[0]).join('').substring(0, 2).toUpperCase();

    const stamp = buildSchoolStamp(schoolValidation, activeCounselor?.name || 'Guru BK');
    const currentSchoolId = schoolValidation.schoolId;
    const rawNisn = String(newStudent.nisn || newStudent.nis || '').trim();
    const added: Student = {
      ...newStudent,
      nisn: rawNisn,
      nis: String(newStudent.nis || rawNisn).trim(),
      ...stamp,
      id: generateUniqueId('s'),
      initials,
    };

    setStudents((prev) => [added, ...prev.filter((s) => s.id !== added.id)]);
    saveToFirestore('bk_students', added, currentSchoolId);
    showToast(`✅ Data siswa "${added.name}" berhasil disimpan!`, 'success');
  };

  const handleStudentsImported = (importedList: Student[]) => {
    if (!Array.isArray(importedList) || importedList.length === 0) return;
    setStudents((prev) => {
      const existingIds = new Set(prev.map((s) => s.id));
      const newItems = importedList.filter((s) => s && s.id && !existingIds.has(s.id));
      return [...newItems, ...prev];
    });
  };

  // State trigger: Update student profile
  const handleUpdateStudent = (updatedStudent: Student) => {
    const currentSchoolId = activeCounselor?.schoolId || getActiveSchoolId();
    const currentSchoolName = activeCounselor?.schoolName || getSchoolConfig(currentSchoolId).schoolName || 'SMP N 2 Susukan';
    const nameWords = updatedStudent.name.trim().split(' ');
    const initials = nameWords.map((w) => w[0]).join('').substring(0, 2).toUpperCase();
    const resolvedNisn = String(updatedStudent.nisn || updatedStudent.nis || '').trim();
    const studentWithInitials: Student = { 
      ...updatedStudent, 
      nisn: resolvedNisn,
      nis: String(updatedStudent.nis || resolvedNisn).trim(),
      initials, 
      schoolId: updatedStudent.schoolId || currentSchoolId,
      schoolName: updatedStudent.schoolName || currentSchoolName
    };

    setStudents((prev) => prev.map((s) => (s.id === updatedStudent.id ? studentWithInitials : s)));
    saveToFirestore('bk_students', studentWithInitials, currentSchoolId);
    showToast(`✅ Profil siswa "${studentWithInitials.name}" berhasil diperbarui!`, 'success');
  };

  // State trigger: Soft delete student (persists to Firestore + hapusLog)
  const executeDeleteStudent = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const cleanId = String(id).trim();
    const currentSchoolId = getActiveSchoolId();
    const targetStudent = students.find((s) => String(s.id).trim() === cleanId);
    let aborted = false;

    setStudents((prev) => {
      const res = safeFilterSingleDelete(prev, cleanId);
      if (!res.ok) {
        aborted = true;
        return prev;
      }
      return res.next;
    });

    if (aborted) return;

    registerDeletedId(cleanId);
    softDeleteFromFirestore('bk_students', targetStudent || cleanId, {
      customSchoolId: currentSchoolId,
      deletedBy: activeCounselor?.name || 'Koordinator BK',
      entityType: 'Siswa',
      studentId: cleanId,
      studentName: targetStudent?.name,
      studentClass: targetStudent?.class
    });
    window.dispatchEvent(new Event('storage'));
    showToast(`Siswa "${targetStudent?.name || 'terpilih'}" dihapus`, 'success');
  };

  const handleDeleteStudent = (id: string, skipConfirm: boolean = false) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const targetStudent = students.find((s) => String(s.id).trim() === String(id).trim());
    if (!targetStudent) return;
    if (skipConfirm) {
      executeDeleteStudent(id);
      return;
    }
    setDeleteConfirmModal({
      title: 'Hapus 1 Data Siswa',
      message: `Hapus ${targetStudent.name} (${targetStudent.class}) saja? Siswa lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      step: 1,
      onConfirm: () => executeDeleteStudent(id)
    });
  };

  // State trigger: Clear all students via bulk soft-delete
  const handleClearAllStudents = () => {
    const currentSchoolId = getActiveSchoolId();
    const toClear = [...students];

    toClear.forEach((s) => registerDeletedId(s.id));
    setStudents([]);

    localStorage.setItem(`bk_students_cleared_${currentSchoolId}`, 'true');
    localStorage.setItem(`bk_cleared_${currentSchoolId}`, 'true');
    localStorage.setItem('bk_dummy_students_purged', 'true');
    setCloudCollectionData('bk_students', [], currentSchoolId);
    softDeleteBulkStudentsFromFirestore(toClear, activeCounselor?.name || 'Koordinator BK', currentSchoolId);

    window.dispatchEvent(new Event('storage'));
  };

  const pushActivityLog = (newLog: ActivityLog) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    const stampedLog: ActivityLog = schoolValidation.ok
      ? { ...buildSchoolStamp(schoolValidation, activeCounselor?.name || 'Guru BK'), ...newLog }
      : newLog;
    setLogs((prev) => [stampedLog, ...prev.slice(0, 79)]);
    if (schoolValidation.ok) {
      saveToFirestore('bk_logs', stampedLog, schoolValidation.schoolId);
    }
  };

  // State trigger: Record violation and update scores & activity feeds
  const handleSaveViolation = (newViolation: Omit<ViolationRecord, 'id' | 'ticketId'>) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return;
    }

    const randomTicketNum = Math.floor(1000 + Math.random() * 9000);
    const generatedTicketId = `PLG-${new Date().getFullYear()}-${randomTicketNum}`;
    const currentSchoolId = schoolValidation.schoolId;
    const stamp = buildSchoolStamp(schoolValidation, activeCounselor?.name || newViolation.reportedBy || 'Guru BK');

    const matchedViolationStudent = students.find((s) => s.id === newViolation.studentId);
    const resolvedViolationNisn = String(
      (newViolation as any).nisn || matchedViolationStudent?.nisn || matchedViolationStudent?.nis || newViolation.nis || ''
    ).trim();
    const added: ViolationRecord = {
      ...newViolation,
      ...stamp,
      ...(resolvedViolationNisn ? { nisn: resolvedViolationNisn, nis: String(newViolation.nis || resolvedViolationNisn).trim() } : {}),
      id: generateUniqueId('v'),
      ticketId: generatedTicketId,
      counselorId: activeCounselor?.id,
      reportedBy: newViolation.reportedBy || activeCounselor?.name || 'Guru BK',
    };

    // Optimistic UI update + immediate direct write to Firestore
    setViolations((prev) => [added, ...prev.filter((v) => v.id !== added.id)]);
    saveToFirestore('bk_violations', added, currentSchoolId);

    setStudents((prev) =>
      prev.map((student) => {
        if (student.id === newViolation.studentId) {
          const updatedStudent = {
            ...student,
            violationPoints: (student.violationPoints || 0) + newViolation.pointsAdded,
          };
          saveToFirestore('bk_students', updatedStudent, currentSchoolId);
          return updatedStudent;
        }
        return student;
      })
    );

    // Provide immediate, joyful success feedback
    showToast(
      `✅ Catatan pelanggaran ${newViolation.studentName} (${generatedTicketId}) berhasil disimpan & disinkronkan!`,
      'success'
    );

    // Create live activity feed log
    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
      today.getMinutes()
    ).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;

    const newLog: ActivityLog = {
      id: `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      timeLabel,
      type: 'violation',
      title: `Pelanggaran: ${newViolation.category}`,
      description: `${newViolation.studentName} (${newViolation.studentClass}) dilaporkan di ${newViolation.location}.`,
      studentName: newViolation.studentName,
      studentClass: newViolation.studentClass,
      timestamp: new Date(),
    };

    pushActivityLog(newLog);

    // Automatically link to Jurnal Harian (with sourceType checking)
    autoPushToJournal({
      sourceType: 'violation',
      date: newViolation.date,
      startTime: newViolation.time || '09:00',
      endTime: '09:30',
      activityType: 'Kasus Mendesak',
      title: `Pembinaan Restitusi Pelanggaran: ${newViolation.category}`,
      description: `Pencatatan kasus pelanggaran & pembinaan ${newViolation.studentName} (${newViolation.studentClass}). Lokasi: ${newViolation.location}. Pelapor: ${newViolation.reportedBy}. Catatan: ${newViolation.notes || '-'}`,
      target: `${newViolation.studentName} (${newViolation.studentClass})`,
      status: newViolation.handledBy && newViolation.handledBy !== 'Belum Ditangani' ? 'Selesai' : 'Perlu Tindak Lanjut',
      counselorId: activeCounselor?.id || '',
      proofPhotoUrl: newViolation.proofPhotoUrl,
      proofPhotoName: newViolation.proofPhotoName
    });

    // Otomatis buat dan arsipkan dokumen PDF ke Google Drive (SIKAP-BK/Pelanggaran) agar data aman bila aplikasi crash
    autoArchiveViolationToDrive(added).catch((driveErr) => {
      console.warn('Auto-archive violation to Drive note:', driveErr);
    });

    // Reset pre-selection and route back
    setPreSelectedStudentId(undefined);
    setCurrentView('dashboard');
  };

  // Synchronize attendance violations (Alpa -> Pembinaan)
  const handleSyncAttendanceViolations = (
    attendanceRecords: { studentId: string; studentName: string; nis: string; status: AttendanceStatusCode; notes?: string }[],
    date: string,
    className: string,
    pointWeight: number
  ) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return 0;
    }
    let syncedCount = 0;

    // Identify alpa students and non-alpa students
    const alpaRecords = attendanceRecords.filter((r) => r.status === 'A');
    const presentOrExcusedIds = attendanceRecords.filter((r) => r.status !== 'A').map((r) => r.studentId);

    // 1. Remove previously auto-synced violations for students who are no longer marked 'A' on this date
    let updatedViolations = [...violations];
    let pointsToRemoveByStudent: Record<string, number> = {};

    updatedViolations = updatedViolations.filter((v) => {
      const isAutoSyncedAtt =
        v.date === date &&
        v.location === 'Absensi Harian Sekolah' &&
        v.category.includes('Tanpa Keterangan');

      if (isAutoSyncedAtt && presentOrExcusedIds.includes(v.studentId)) {
        pointsToRemoveByStudent[v.studentId] = (pointsToRemoveByStudent[v.studentId] || 0) + v.pointsAdded;
        registerDeletedId(v.id);
        return false;
      }
      return true;
    });

    // Deduct points from students whose Alpa status was removed
    if (Object.keys(pointsToRemoveByStudent).length > 0) {
      setStudents((prev) =>
        prev.map((student) => {
          if (pointsToRemoveByStudent[student.id]) {
            return {
              ...student,
              violationPoints: Math.max(0, student.violationPoints - pointsToRemoveByStudent[student.id]),
            };
          }
          return student;
        })
      );
    }

    // 2. Add violations for students currently marked 'A'
    const newViolationsToAdd: ViolationRecord[] = [];
    const pointsToAddByStudent: Record<string, number> = {};

    alpaRecords.forEach((rec) => {
      // Check if violation already exists for this student on this date
      const alreadyExists = updatedViolations.some(
        (v) =>
          v.studentId === rec.studentId &&
          v.date === date &&
          v.location === 'Absensi Harian Sekolah' &&
          v.category.includes('Tanpa Keterangan')
      );

      if (!alreadyExists) {
        const studentObj = students.find((s) => s.id === rec.studentId);
        const studentName = studentObj ? studentObj.name : rec.studentName;
        const randomTicketNum = Math.floor(1000 + Math.random() * 9000);
        const generatedTicketId = `PLG-${new Date().getFullYear()}-${randomTicketNum}`;

        const resolvedAttNisn = String(studentObj?.nisn || studentObj?.nis || rec.nis || '').trim();
        const stamp = buildSchoolStamp(schoolValidation, activeCounselor?.name || 'Guru BK');
        const newV: ViolationRecord = {
          ...stamp,
          id: `v-att-${rec.studentId}-${date}-${Date.now()}`,
          ticketId: generatedTicketId,
          studentId: rec.studentId,
          studentName,
          studentClass: className,
          ...(resolvedAttNisn ? { nisn: resolvedAttNisn, nis: String(rec.nis || resolvedAttNisn).trim() } : {}),
          category: 'Kedisiplinan & Ketertiban: Tidak Masuk Tanpa Keterangan (Alpa)',
          pointsAdded: pointWeight,
          date,
          time: '07:30',
          location: 'Absensi Harian Sekolah',
          reportedBy: `Absensi Harian (${activeCounselor?.name || 'Guru BK'})`,
          notes: rec.notes
            ? `Absensi Alpa: ${rec.notes}`
            : `Tidak masuk tanpa keterangan pada tanggal ${date} (Diinput via Absensi Harian)`,
          handledBy: 'Belum Ditangani',
          counselorId: activeCounselor?.id,
        };

        newViolationsToAdd.push(newV);
        pointsToAddByStudent[rec.studentId] = (pointsToAddByStudent[rec.studentId] || 0) + pointWeight;
        syncedCount++;
      }
    });

    if (newViolationsToAdd.length > 0) {
      updatedViolations = [...newViolationsToAdd, ...updatedViolations];

      // Save each new violation to Firestore in real-time
      newViolationsToAdd.forEach((v) => {
        saveToFirestore('bk_violations', v).catch(console.warn);
      });

      // Update student points & persist to Firestore
      setStudents((prev) => {
        const nextStudents = prev.map((student) => {
          if (pointsToAddByStudent[student.id]) {
            const updatedStudent = {
              ...student,
              violationPoints: student.violationPoints + pointsToAddByStudent[student.id],
            };
            saveToFirestore('bk_students', updatedStudent).catch(console.warn);
            return updatedStudent;
          }
          return student;
        });
        return nextStudents;
      });

      // Create logs for each new violation
      const today = new Date();
      const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
        today.getMinutes()
      ).padStart(2, '0')}`;
      const timeLabel = `HARI INI, ${formattedHour}`;

      const newLogs: ActivityLog[] = newViolationsToAdd.map((v) => ({
        id: `log-att-${v.id}`,
        timeLabel,
        type: 'violation',
        title: `Pelanggaran Absensi (Alpa)`,
        description: `${v.studentName} (${v.studentClass}) dicatat Alpa pada ${date}. (+${v.pointsAdded} Bobot).`,
        studentName: v.studentName,
        studentClass: v.studentClass,
        timestamp: new Date(),
      }));

      newLogs.forEach((log) => {
        saveToFirestore('bk_logs', log).catch(console.warn);
      });

      setLogs((prev) => [...newLogs, ...prev].slice(0, 80));
    }

    setViolations(updatedViolations);
    return syncedCount;
  };

  // State trigger: Record counseling session, update services count and activity logs
  const handleSaveService = (newService: Omit<CounselingService, 'id'>) => {
    if (!canAccessLayananBK(activeCounselor, effectiveActiveRole)) {
      showToast('Pilih mode Guru BK atau Admin Sekolah untuk menyimpan Layanan BK.', 'error');
      return;
    }

    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return;
    }

    const currentSchoolId = schoolValidation.schoolId;
    const effectiveCounselorId =
      (newService as Partial<CounselingService>).counselorId || getEffectiveCounselorId(activeCounselor);
    const stamp = buildSchoolStamp(schoolValidation, newService.counselorName || activeCounselor?.name || 'Guru BK');
    const normalizedStudents = (newService.students || []).map((st) => {
      const stNisn = String(st?.nisn || st?.nis || '').trim();
      const cleanSt = stNisn === '-' ? '' : stNisn;
      return {
        ...st,
        nisn: cleanSt,
        nis: String(st?.nis && st.nis !== '-' ? st.nis : cleanSt || '-').trim(),
      };
    });
    const primaryNisn = String(
      (newService as any).nisn ||
      (newService as any).nis ||
      normalizedStudents[0]?.nisn ||
      normalizedStudents[0]?.nis ||
      ''
    ).trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;

    const added: CounselingService = {
      ...newService,
      ...stamp,
      students: normalizedStudents,
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      schoolId: currentSchoolId,
      counselorId: effectiveCounselorId,
      id: (newService as Partial<CounselingService>).id || generateUniqueId('srv'),
    };

    // Optimistic UI update + immediate direct write to Firestore
    setServices((prev) => [added, ...prev.filter((s) => s.id !== added.id)]);
    saveToFirestore('bk_services', added, currentSchoolId);

    if (added.linkedViolationId || added.linkedTicketId) {
      const vId = added.linkedViolationId;
      const tId = added.linkedTicketId;
      setViolations((prevViolations) =>
        prevViolations.map((v) => {
          if ((vId && v.id === vId) || (tId && v.ticketId === tId)) {
            const updatedV: ViolationRecord = {
              ...v,
              handledBy: 'Guru BK',
              handlingProgress: `Telah ditindaklanjuti via sesi ${added.serviceType} (${added.date || 'Hari ini'}) oleh ${added.counselorName || 'Guru BK'}. Hasil: ${added.output || 'Telah disepakati komitmen perbaikan perilaku/restitusi.'}`,
            };
            saveToFirestore('bk_violations', updatedV, currentSchoolId);
            return updatedV;
          }
          return v;
        })
      );
    }
    setPresetServiceData(null);

    const participantIds = newService.students.map((s) => s.id);
    setStudents((prev) =>
      prev.map((student) => {
        if (participantIds.includes(student.id)) {
          const updatedStudent = {
            ...student,
            bkServicesCount: (student.bkServicesCount || 0) + 1,
          };
          saveToFirestore('bk_students', updatedStudent, currentSchoolId);
          return updatedStudent;
        }
        return student;
      })
    );

    const isAddedTanpaSiswa = isTanpaSiswaService(added);
    const sasaranLabel = getServiceSasaranDisplay(added);
    const primaryStudentName = isAddedTanpaSiswa
      ? sasaranLabel
      : newService.students[0]?.name || '-';
    showToast(
      `✅ Rekam layanan ${added.serviceType}${primaryStudentName && primaryStudentName !== '-' ? ` (${primaryStudentName})` : ''} berhasil disimpan & disinkronkan!`,
      'success'
    );

    // Generate recent activity log item
    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
      today.getMinutes()
    ).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;

    const primaryStudentClass = isAddedTanpaSiswa ? '' : newService.students[0]?.class || '';

    const newLog: ActivityLog = {
      id: `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      timeLabel,
      type: 'counseling',
      title: newService.serviceType,
      description: isAddedTanpaSiswa
        ? `Kegiatan ${newService.status}${primaryStudentName !== '-' ? ` bersama ${primaryStudentName}` : ''}. Topik: ${newService.problem}.`
        : `Sesi ${newService.status} dengan ${primaryStudentName} ${
            newService.students.length > 1 ? `dan ${newService.students.length - 1} lainnya` : ''
          }. Masalah: ${newService.problem}.`,
      studentName: primaryStudentName,
      studentClass: primaryStudentClass,
      timestamp: new Date(),
    };

    pushActivityLog(newLog);

    // Automatically link to Jurnal Harian
    const targetNamesStr = newService.students.map(s => `${s.name} (${s.class})`).join(', ');
    autoPushToJournal({
      sourceType: 'service',
      date: newService.date,
      startTime: newService.startTime || '08:00',
      endTime: newService.endTime || '08:45',
      activityType: 'Bimbingan Klasikal',
      title: `Rekam Layanan BK (${newService.serviceType}): ${newService.problem}`,
      description: `Sesi ${newService.status}. Rincian Sesi: ${newService.description}. Hasil/Output: ${newService.output}. Tindak Lanjut: ${newService.followUp}`,
      target: targetNamesStr || 'Siswa',
      status: newService.status === 'Selesai' ? 'Selesai' : newService.status === 'Terjadwal' ? 'Dalam Proses' : 'Perlu Tindak Lanjut',
      counselorId: getEffectiveCounselorId(activeCounselor),
      proofPhotoUrl: newService.proofPhotoUrl,
      proofPhotoName: newService.proofPhotoName
    });

    // Otomatis buat dan arsipkan dokumen PDF ke Google Drive (SIKAP-BK/Laporan_Layanan) agar data aman bila aplikasi crash
    autoArchiveServiceToDrive(added).catch((driveErr) => {
      console.warn('Auto-archive service to Drive note:', driveErr);
    });

    // Reset pre-selected parameters and IMMEDIATELY show post-save Evaluasi Layanan prompt
    setPreSelectedStudentId(undefined);
    setPendingPostSaveService(added);
  };

  const handleSaveAchievement = (newAchievement: any) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return;
    }
    const stamp = buildSchoolStamp(schoolValidation, activeCounselor?.name || 'Guru BK');
    const added = {
      ...newAchievement,
      ...stamp,
      id: generateUniqueId('ach')
    };

    setAchievements((prev) => [added, ...prev]);
    saveToFirestore('bk_achievements', added, schoolValidation.schoolId);

    // Update associated student achievementPoints
    setStudents((prevStudents) =>
      prevStudents.map((student) => {
        if (student.id === newAchievement.studentId) {
          const currentAchievements = student.achievementPoints || 0;
          const updated = {
            ...student,
            achievementPoints: currentAchievements + newAchievement.pointsReward,
          };
          saveToFirestore('bk_students', updated);
          return updated;
        }
        return student;
      })
    );

    // Create live activity feed log
    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
      today.getMinutes()
    ).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;

    const newLog: ActivityLog = {
      id: `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      timeLabel,
      type: 'attendance', // Use attendance to color-code or default styling
      title: `Penghargaan Prestasi: ${newAchievement.achievementName}`,
      description: `${newAchievement.studentName} (${newAchievement.studentClass}) meraih penghargaan dengan +${newAchievement.pointsReward} bobot apresiasi.`,
      studentName: newAchievement.studentName,
      studentClass: newAchievement.studentClass,
      timestamp: new Date(),
    };

    pushActivityLog(newLog);

    // Automatically link to Jurnal Harian
    autoPushToJournal({
      sourceType: 'achievement',
      date: newAchievement.date,
      startTime: newAchievement.time || '08:00',
      endTime: '08:30',
      activityType: 'Lain-lain',
      title: `Pemberian Apresiasi / Prestasi: ${newAchievement.achievementName}`,
      description: `Pencatatan prestasi & apresiasi positif siswa ${newAchievement.studentName} (${newAchievement.studentClass}). Kategori: ${newAchievement.category}. Bobot Apresiasi: +${newAchievement.pointsReward}. Catatan: ${newAchievement.notes || '-'}`,
      target: `${newAchievement.studentName} (${newAchievement.studentClass})`,
      status: 'Selesai',
      counselorId: activeCounselor?.id || ''
    });
  };

  const handleAddAttendanceActivityLog = (
    title: string,
    description: string,
    studentName: string,
    studentClass: string,
    type: 'attendance'
  ) => {
    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
      today.getMinutes()
    ).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;

    const newLog: ActivityLog = {
      id: `log-${Date.now()}`,
      timeLabel,
      type,
      title,
      description,
      studentName,
      studentClass,
      timestamp: new Date(),
    };

    pushActivityLog(newLog);
  };

  const handleUpdateViolationStatus = (
    violationId: string,
    handledBy: 'Belum Ditangani' | 'Wali Kelas' | 'Guru BK' | 'Wali Kelas & Guru BK',
    handlingProgress: string
  ) => {
    const currentSchoolId = getActiveSchoolId();
    const targetV = violations.find((v) => v.id === violationId);
    if (targetV) {
      const updatedV: ViolationRecord = {
        ...targetV,
        handledBy,
        handlingProgress,
      };
      setViolations((prev) => prev.map((v) => (v.id === violationId ? updatedV : v)));
      saveToFirestore('bk_violations', updatedV, currentSchoolId);

      const today = new Date();
      const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
        today.getMinutes()
      ).padStart(2, '0')}`;
      const timeLabel = `HARI INI, ${formattedHour}`;

      const newLog: ActivityLog = {
        id: `log-${Date.now()}`,
        timeLabel,
        type: 'violation',
        title: `Penanganan Kasus: ${targetV.studentName}`,
        description: `Kasus "${targetV.category}" ditangani oleh ${handledBy}. Progres: ${handlingProgress}`,
        studentName: targetV.studentName,
        studentClass: targetV.studentClass,
        timestamp: new Date(),
      };
      pushActivityLog(newLog);
    }
  };

  const handleHandleAttentionItem = (payload: AttentionHandlePayload) => {
    const currentSchoolId = getActiveSchoolId();
    const matchedStudent = filteredStudents.find(
      (s) =>
        (payload.studentId && s.id === payload.studentId) ||
        (s.name &&
          payload.studentName &&
          s.name.trim().toLowerCase() === payload.studentName.trim().toLowerCase())
    );
    const targetStudentId = matchedStudent?.id || payload.studentId;

    if (payload.violation) {
      const targetV = violations.find((v) => v.id === payload.violation!.id) || payload.violation;
      const updatedV: ViolationRecord = {
        ...targetV,
        handledBy: 'Guru BK',
        pembinaanStatus: 'Proses',
        handlingProgress:
          targetV.handlingProgress || 'Sedang ditangani melalui Layanan BK.',
      };
      setViolations((prev) => prev.map((v) => (v.id === updatedV.id ? updatedV : v)));
      saveToFirestore('bk_violations', updatedV, currentSchoolId);
      showToast(`Status rujukan ${payload.studentName} diubah jadi Proses.`, 'info');
    }

    setPresetServiceData({
      serviceType: 'Layanan Konseling Perorangan (Individual)',
      bkComponent: 'Layanan Responsif',
      targetType: 'Individu',
      problem: payload.problem,
      description: payload.description,
      studentIds: targetStudentId ? [targetStudentId] : [],
      status: 'Terjadwal',
      scheduleDate: new Date().toISOString().slice(0, 10),
      linkedViolationId: payload.violation?.id,
      linkedTicketId: payload.violation?.ticketId,
      violationContext: payload.violation
        ? {
            category: payload.violation.category || payload.problem,
            pointsAdded: payload.violation.pointsAdded || 0,
            date: payload.violation.date,
            notes: payload.violation.notes,
            ticketId: payload.violation.ticketId,
            violationId: payload.violation.id,
          }
        : undefined,
    });
    if (targetStudentId) {
      setPreSelectedStudentId(targetStudentId);
    }
    setCurrentView('tambah-layanan');
  };

  const handleUpdateServiceStatus = (
    serviceId: string,
    status: 'Terjadwal' | 'Selesai' | 'Dibatalkan',
    followUp?: string
  ) => {
    const currentSchoolId = getActiveSchoolId();
    const targetS = services.find((s) => s.id === serviceId);
    if (targetS) {
      const updatedS: CounselingService = {
        ...targetS,
        status,
        followUp: followUp || targetS.followUp,
      };
      setServices((prev) => prev.map((s) => (s.id === serviceId ? updatedS : s)));
      saveToFirestore('bk_services', updatedS, currentSchoolId);

      const today = new Date();
      const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
        today.getMinutes()
      ).padStart(2, '0')}`;
      const timeLabel = `HARI INI, ${formattedHour}`;

      const studentNames = targetS.students.map((st) => st.name).join(', ');
      const newLog: ActivityLog = {
        id: `log-${Date.now()}`,
        timeLabel,
        type: 'counseling',
        title: `Layanan BK ${status}: ${studentNames}`,
        description: `Layanan "${targetS.serviceType}" diubah statusnya menjadi ${status}.`,
        studentName: targetS.students[0]?.name || '',
        studentClass: targetS.students[0]?.class || '',
        timestamp: new Date(),
      };
      pushActivityLog(newLog);
    }
  };

  const executeDeleteViolation = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const cleanId = String(id).trim();
    const currentSchoolId = getActiveSchoolId();
    const violationToDelete = violations.find(v => String(v.id).trim() === cleanId);
    if (!violationToDelete) return;

    let aborted = false;
    setViolations(prev => {
      const res = safeFilterSingleDelete(prev, cleanId);
      if (!res.ok) {
        aborted = true;
        return prev;
      }
      setCloudCollectionData('bk_violations', res.next, currentSchoolId);
      return res.next;
    });

    if (aborted) return;

    registerDeletedId(cleanId);
    softDeleteFromFirestore('bk_violations', violationToDelete, {
      customSchoolId: currentSchoolId,
      deletedBy: activeCounselor?.name || 'Guru BK',
      entityType: 'Kasus / Pelanggaran'
    });

    setStudents(prevStudents => {
      const updatedStudents = prevStudents.map(student => {
        if (student.id === violationToDelete.studentId) {
          const upd = {
            ...student,
            violationPoints: Math.max(0, student.violationPoints - violationToDelete.pointsAdded)
          };
          saveToFirestore('bk_students', upd, currentSchoolId);
          return upd;
        }
        return student;
      });
      setCloudCollectionData('bk_students', updatedStudents, currentSchoolId);
      return updatedStudents;
    });

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;
    const newLog: ActivityLog = {
      id: generateUniqueId('log'),
      timeLabel,
      type: 'violation',
      title: `Hapus Pelanggaran: ${violationToDelete.category}`,
      description: `Catatan pelanggaran ${violationToDelete.studentName} (${violationToDelete.studentClass}) telah dihapus. Bobot dikurangi: -${violationToDelete.pointsAdded}.`,
      studentName: violationToDelete.studentName,
      studentClass: violationToDelete.studentClass,
      timestamp: new Date(),
    };
    pushActivityLog(newLog);
    window.dispatchEvent(new Event('storage'));
    showToast(`Kasus "${violationToDelete.category}" berhasil dihapus`, 'success');
  };

  const handleDeleteViolation = (id: string, skipConfirm: boolean = false) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const violationToDelete = violations.find(v => String(v.id).trim() === String(id).trim());
    if (!violationToDelete) return;
    if (skipConfirm) {
      executeDeleteViolation(id);
      return;
    }
    setDeleteConfirmModal({
      title: 'Hapus 1 Catatan Kasus / Pelanggaran',
      message: `Hapus kasus "${violationToDelete.category}" milik ${violationToDelete.studentName} (${violationToDelete.studentClass}) saja? Kasus lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      step: 1,
      onConfirm: () => executeDeleteViolation(id)
    });
  };

  const handleUpdateViolation = (updated: ViolationRecord) => {
    const oldViolation = violations.find(v => v.id === updated.id);
    if (!oldViolation) return;

    const currentSchoolId = getActiveSchoolId();
    const ensured: ViolationRecord = {
      ...updated,
      schoolId: updated.schoolId || oldViolation.schoolId || currentSchoolId,
      counselorId: updated.counselorId || oldViolation.counselorId || activeCounselor?.id,
      reportedBy: updated.reportedBy || oldViolation.reportedBy || activeCounselor?.name || 'Guru BK'
    };

    setViolations(prev => prev.map(v => v.id === updated.id ? ensured : v));
    saveToFirestore('bk_violations', ensured, currentSchoolId);

    const pointsDiff = updated.pointsAdded - oldViolation.pointsAdded;
    if (pointsDiff !== 0) {
      setStudents(prevStudents =>
        prevStudents.map(student => {
          if (student.id === updated.studentId) {
            const upd = {
              ...student,
              violationPoints: Math.max(0, student.violationPoints + pointsDiff)
            };
            saveToFirestore('bk_students', upd);
            return upd;
          }
          return student;
        })
      );
    }

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;
    const newLog: ActivityLog = {
      id: `log-${Date.now()}`,
      timeLabel,
      type: 'violation',
      title: `Perbarui Pelanggaran: ${updated.category}`,
      description: `Data pelanggaran untuk ${updated.studentName} (${updated.studentClass}) diperbarui.`,
      studentName: updated.studentName,
      studentClass: updated.studentClass,
      timestamp: new Date(),
    };
    pushActivityLog(newLog);
  };

  // Simpan saran AI pada kasus tertentu (hanya saran, tidak mengubah status/keputusan Guru BK)
  const handleSaveCaseAiAdvice = (violationId: string, advice: CaseAiAdvice) => {
    const currentSchoolId = getActiveSchoolId();
    const target = violations.find((v) => v.id === violationId);
    if (!target) return;

    const updatedViolation: ViolationRecord = {
      ...target,
      aiCaseAdvice: advice,
      schoolId: target.schoolId || currentSchoolId,
      counselorId: target.counselorId || activeCounselor?.id,
    };

    setViolations((prev) => prev.map((v) => (v.id === violationId ? updatedViolation : v)));
    setPembinaanTargetViolation((prev) =>
      prev && prev.id === violationId ? updatedViolation : prev
    );
    saveToFirestore('bk_violations', updatedViolation, currentSchoolId);
  };

  const handleOpenPengaturanKelas = () => {
    setPembinaanTargetViolation(null);
    try {
      sessionStorage.setItem('bk_settings_subtab', 'kelas');
    } catch {}
    setCurrentView('pengaturan');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: 'kelas' } }));
    }, 60);
  };

  const handleCaseDelegationAction = (payload: DelegationActionPayload) => {
    const currentSchoolId = getActiveSchoolId();
    const target = violations.find((v) => v.id === payload.violationId);
    if (!target) return;

    const nowIso = new Date().toISOString();
    const actorName = activeCounselor?.name || 'Guru BK';
    const existingHistory = Array.isArray(target.delegationHistory) ? target.delegationHistory : [];
    const newEntry: CaseDelegationHistoryEntry = {
      id: `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action: payload.action,
      at: nowIso,
      byName: actorName,
      byRole: effectiveActiveRole === 'admin_sekolah' ? 'Admin Sekolah' : 'Guru BK',
      waliName: payload.waliName || target.delegation?.waliName,
      waliClass: payload.waliClass || target.delegation?.waliClass || target.studentClass,
      message: payload.message,
      note: payload.note,
      reason: payload.reason,
    };

    let updated: ViolationRecord = {
      ...target,
      schoolId: target.schoolId || currentSchoolId,
      counselorId: target.counselorId || activeCounselor?.id,
      delegationHistory: [...existingHistory, newEntry],
      updatedAt: nowIso,
    };

    if (payload.action === 'dilimpahkan') {
      const isCollab = target.aiCaseAdvice?.ranahPenanganan === 'Kolaborasi Wali Kelas dan Guru BK';
      updated = {
        ...updated,
        handledBy: isCollab ? 'Wali Kelas & Guru BK' : 'Wali Kelas',
        pembinaanStatus: 'Proses',
        handlingProgress: `Dilimpahkan ke Wali Kelas ${payload.waliClass || target.studentClass}: ${payload.waliName || ''}`,
        delegation: {
          status: 'aktif',
          waliName: payload.waliName || '',
          waliPhone: payload.waliPhone || '',
          waliEmail: payload.waliEmail || '',
          waliClass: payload.waliClass || target.studentClass,
          delegatedAt: nowIso,
          delegatedBy: actorName,
          message: payload.message || '',
          batasWaktuLapor: payload.batasWaktuLapor,
        },
      };
      showToast(`Kasus dilimpahkan ke Wali Kelas ${payload.waliClass || target.studentClass}: ${payload.waliName || ''}.`, 'success');
    } else if (payload.action === 'ditarik') {
      updated = {
        ...updated,
        handledBy: 'Guru BK',
        pembinaanStatus: 'Proses',
        handlingProgress: 'Pelimpahan ditarik kembali oleh Guru BK (status kembali Proses).',
        delegation: target.delegation
          ? {
              ...target.delegation,
              status: 'ditarik',
              recalledAt: nowIso,
            }
          : null,
      };
      showToast('Pelimpahan ditarik kembali. Status kasus kembali Proses.', 'info');
    } else if (payload.action === 'laporan_wali') {
      const cleanedNote = String(payload.note || '').trim();
      updated = {
        ...updated,
        handlingProgress: cleanedNote
          ? `Umpan balik wali kelas (${actorName}): ${cleanedNote}`
          : target.handlingProgress,
        delegation: target.delegation
          ? {
              ...target.delegation,
              reportNote: cleanedNote || target.delegation.reportNote,
              reportedAt: nowIso,
            }
          : null,
      };
      showToast('Catatan umpan balik wali kelas tersimpan.', 'success');
    } else if (payload.action === 'selesai_wali') {
      updated = {
        ...updated,
        pembinaanStatus: 'Selesai',
        restitutionStatus: 'Selesai / Dipantau',
        handlingProgress: payload.note || 'Diselesaikan oleh Wali Kelas.',
        pembinaanResult: payload.note || target.pembinaanResult,
        delegation: target.delegation
          ? {
              ...target.delegation,
              status: 'selesai_wali',
              reportNote: payload.note,
              reportedAt: nowIso,
            }
          : null,
      };
      showToast('Laporan wali kelas tersimpan dan kasus ditandai Selesai.', 'success');
    } else if (payload.action === 'dikembalikan_bk') {
      updated = {
        ...updated,
        handledBy: 'Guru BK',
        pembinaanStatus: 'Proses',
        restitutionStatus: 'Proses Restitusi',
        handlingProgress: `Dikembalikan wali kelas: ${payload.reason || 'Perlu penanganan Guru BK.'}`,
        delegation: target.delegation
          ? {
              ...target.delegation,
              status: 'dikembalikan_bk',
              reportNote: payload.note,
              returnReason: payload.reason,
              returnedAt: nowIso,
            }
          : null,
      };
      showToast('Kasus dikembalikan ke BK dengan alasan tercatat.', 'info');
    }

    setViolations((prev) => prev.map((v) => (v.id === payload.violationId ? updated : v)));
    setPembinaanTargetViolation((prev) => (prev && prev.id === payload.violationId ? updated : prev));
    saveToFirestore('bk_violations', updated, currentSchoolId);
  };

  // Simpan Pembinaan 3 Langkah dari FormPembinaanModal (tetap menjaga seluruh field asal rujukan Piket / data lama)
  const handleSavePembinaan = (payload: PembinaanSubmitPayload) => {
    const currentSchoolId = getActiveSchoolId();
    const orig = payload.violation;
    const counselorName = activeCounselor?.name || 'Guru BK';
    const nextRestitutionStatus =
      payload.pembinaanStatus === 'Selesai' ? 'Selesai / Dipantau' : 'Proses Restitusi';

    const updatedViolation: ViolationRecord = {
      ...orig,
      schoolId: orig.schoolId || currentSchoolId,
      counselorId: orig.counselorId || activeCounselor?.id,
      pembinaanDate: payload.pembinaanDate,
      pembinaanKronologi: payload.pembinaanKronologi,
      pembinaanResult: payload.pembinaanResult,
      pembinaanFollowUpPlan: payload.pembinaanFollowUpPlan,
      pembinaanStatus: payload.pembinaanStatus,
      pembinaanCounselor: counselorName,
      handledBy: 'Guru BK',
      handlingProgress:
        payload.pembinaanResult ||
        payload.pembinaanFollowUpPlan ||
        'Pembinaan telah dilakukan oleh Guru BK',
      restitutionStatus: nextRestitutionStatus,
      restitutionAgreement: payload.pembinaanFollowUpPlan || orig.restitutionAgreement,
      restitutionSupervisor: counselorName || orig.restitutionSupervisor || 'Guru BK',
      restitutionCompletedDate:
        payload.pembinaanStatus === 'Selesai'
          ? payload.pembinaanDate
          : orig.restitutionCompletedDate,
      updatedAt: new Date().toISOString(),
    };

    setViolations((prev) => prev.map((v) => (v.id === updatedViolation.id ? updatedViolation : v)));
    saveToFirestore('bk_violations', updatedViolation, currentSchoolId);

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
      today.getMinutes()
    ).padStart(2, '0')}`;
    const catLabel = getRujukanCategoryLabel(orig);
    pushActivityLog({
      id: `log-pembinaan-${Date.now()}`,
      timeLabel: `HARI INI, ${formattedHour}`,
      type: 'violation',
      title: `Pembinaan BK (${payload.pembinaanStatus}): ${orig.studentName}`,
      description: `Tindak lanjut rujukan "${catLabel}" untuk ${orig.studentName} (${orig.studentClass}). Hasil: ${payload.pembinaanResult || '-'}`,
      studentName: orig.studentName,
      studentClass: orig.studentClass,
      timestamp: new Date(),
    });

    autoPushToJournal({
      sourceType: 'violation',
      date: payload.pembinaanDate,
      startTime: formattedHour,
      endTime: formattedHour,
      activityType: 'Kasus Mendesak',
      title: `Pembinaan Rujukan: ${catLabel}`,
      description: `Kronologi & Restitusi: ${payload.pembinaanKronologi}\nHasil: ${payload.pembinaanResult}\nRencana Tindak Lanjut: ${payload.pembinaanFollowUpPlan || '-'}`,
      target: `${orig.studentName} (${orig.studentClass})`,
      status: payload.pembinaanStatus === 'Selesai' ? 'Selesai' : 'Perlu Tindak Lanjut',
      counselorId: activeCounselor?.id,
    });

    setPembinaanTargetViolation(null);
    showToast(
      `Pembinaan ${orig.studentName} berhasil disimpan (${payload.pembinaanStatus}).`,
      'success'
    );

    if (payload.scheduleCounseling) {
      const matchedStudent = filteredStudents.find(
        (s) =>
          s.id === orig.studentId ||
          (s.name &&
            orig.studentName &&
            s.name.trim().toLowerCase() === orig.studentName.trim().toLowerCase())
      );
      const targetStudentId = matchedStudent?.id || orig.studentId;
      setPresetServiceData({
        serviceType: 'Layanan Konseling Perorangan (Individual)',
        bkComponent: 'Layanan Responsif',
        targetType: 'Individu',
        problem: `Pembinaan Rujukan: ${catLabel}`,
        description: `${payload.pembinaanKronologi}${
          payload.pembinaanFollowUpPlan
            ? `\nRencana Tindak Lanjut: ${payload.pembinaanFollowUpPlan}`
            : ''
        }`,
        studentIds: targetStudentId ? [targetStudentId] : [],
        status: 'Terjadwal',
        scheduleDate: payload.pembinaanDate,
        linkedViolationId: orig.id,
        linkedTicketId: orig.ticketId,
        violationContext: {
          category: catLabel,
          pointsAdded: orig.pointsAdded || 0,
          date: orig.date,
          notes: orig.notes,
          ticketId: orig.ticketId,
          violationId: orig.id,
        },
      });
      if (targetStudentId) {
        setPreSelectedStudentId(targetStudentId);
      }
      setCurrentView('tambah-layanan');
    }
  };

  // Tandai Semua Alpa Lama Sudah Dibina (1 klik tanpa menghapus data lama)
  const handleBulkMarkAlpaDone = async (targetItems: ViolationRecord[]) => {
    if (!targetItems || targetItems.length === 0) return;
    const currentSchoolId = getActiveSchoolId();
    const counselorName = activeCounselor?.name || 'Guru BK';
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const targetIds = new Set(targetItems.map((it) => it.id));

    const updatedMap = new Map<string, ViolationRecord>();
    violations.forEach((v) => {
      if (!targetIds.has(v.id)) return;
      updatedMap.set(v.id, {
        ...v,
        schoolId: v.schoolId || currentSchoolId,
        pembinaanStatus: 'Selesai',
        pembinaanDate: v.pembinaanDate || nowDate,
        pembinaanCounselor: v.pembinaanCounselor || counselorName,
        handledBy: v.handledBy && v.handledBy !== 'Belum Ditangani' ? v.handledBy : 'Guru BK',
        handlingProgress: v.handlingProgress || 'Alpa lama ditandai sudah dibina oleh Guru BK',
        restitutionStatus: 'Selesai / Dipantau',
        restitutionCompletedDate: v.restitutionCompletedDate || nowDate,
        updatedAt: nowIso,
      });
    });

    const updatedItems = Array.from(updatedMap.values());
    if (updatedItems.length === 0) return;

    setViolations((prev) => prev.map((v) => updatedMap.get(v.id) || v));
    await saveBulkToFirestore('bk_violations', updatedItems, currentSchoolId, false, {
      stampMissingSchoolId: true,
    });
    showToast(`${updatedItems.length} catatan Alpa lama ditandai sudah dibina.`, 'success');
  };

  // Tandai satu kasus rujukan selesai dalam 1 ketukan
  const handleQuickMarkReferralDone = async (violation: ViolationRecord) => {
    if (!violation?.id) return;
    const currentSchoolId = getActiveSchoolId();
    const counselorName = activeCounselor?.name || 'Guru BK';
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    const updated: ViolationRecord = {
      ...violation,
      schoolId: violation.schoolId || currentSchoolId,
      pembinaanStatus: 'Selesai',
      pembinaanDate: violation.pembinaanDate || nowDate,
      pembinaanCounselor: violation.pembinaanCounselor || counselorName,
      handledBy:
        violation.handledBy && violation.handledBy !== 'Belum Ditangani'
          ? violation.handledBy
          : 'Guru BK',
      handlingProgress:
        violation.handlingProgress || 'Ditandai selesai langsung oleh Guru BK',
      restitutionStatus: 'Selesai / Dipantau',
      restitutionCompletedDate: violation.restitutionCompletedDate || nowDate,
      updatedAt: nowIso,
    };

    setViolations((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    await saveBulkToFirestore('bk_violations', [updated], currentSchoolId, false, {
      stampMissingSchoolId: true,
    });
    showToast(`Kasus ${violation.studentName || 'siswa'} ditandai selesai.`, 'success');
  };

  // Tandai beberapa kasus tindak lanjut sekaligus sebagai Selesai (dengan konfirmasi)
  const handleBulkCompletePending = async (targetItems: ViolationRecord[]) => {
    if (!targetItems || targetItems.length === 0) return;
    const currentSchoolId = getActiveSchoolId();
    const counselorName = activeCounselor?.name || 'Guru BK';
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const targetIds = new Set(targetItems.map((it) => it.id));

    const updatedMap = new Map<string, ViolationRecord>();
    violations.forEach((v) => {
      if (!targetIds.has(v.id)) return;
      updatedMap.set(v.id, {
        ...v,
        schoolId: v.schoolId || currentSchoolId,
        pembinaanStatus: 'Selesai',
        pembinaanDate: v.pembinaanDate || nowDate,
        pembinaanCounselor: v.pembinaanCounselor || counselorName,
        handledBy: v.handledBy && v.handledBy !== 'Belum Ditangani' ? v.handledBy : 'Guru BK',
        handlingProgress: v.handlingProgress || 'Ditandai selesai serentak oleh Guru BK',
        restitutionStatus: 'Selesai / Dipantau',
        restitutionCompletedDate: v.restitutionCompletedDate || nowDate,
        updatedAt: nowIso,
      });
    });

    const updatedItems = Array.from(updatedMap.values());
    if (updatedItems.length === 0) return;

    setViolations((prev) => prev.map((v) => updatedMap.get(v.id) || v));
    await saveBulkToFirestore('bk_violations', updatedItems, currentSchoolId, false, {
      stampMissingSchoolId: true,
    });
    showToast(`${updatedItems.length} kasus tindak lanjut ditandai selesai.`, 'success');
  };

  // Arsipkan Semua Data Lama dari daftar Rujukan aktif (tetap tersimpan aman di Firestore & Arsip)
  const handleArchiveAllDataLama = async (targetItems: ViolationRecord[]) => {
    if (!targetItems || targetItems.length === 0) return;
    const currentSchoolId = getActiveSchoolId();
    const counselorName = activeCounselor?.name || 'Guru BK';
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const targetIds = new Set(targetItems.map((it) => it.id));

    const updatedMap = new Map<string, ViolationRecord>();
    violations.forEach((v) => {
      if (!targetIds.has(v.id)) return;
      updatedMap.set(v.id, {
        ...v,
        schoolId: v.schoolId || currentSchoolId,
        archivedFromRujukan: true,
        pembinaanStatus: v.pembinaanStatus || 'Selesai',
        pembinaanDate: v.pembinaanDate || nowDate,
        pembinaanCounselor: v.pembinaanCounselor || counselorName,
        handledBy: v.handledBy && v.handledBy !== 'Belum Ditangani' ? v.handledBy : 'Guru BK',
        handlingProgress: v.handlingProgress || 'Data lama diarsipkan ke Arsip Pembinaan',
        restitutionStatus: 'Selesai / Dipantau',
        updatedAt: nowIso,
      });
    });

    const updatedItems = Array.from(updatedMap.values());
    if (updatedItems.length === 0) return;

    setViolations((prev) => prev.map((v) => updatedMap.get(v.id) || v));
    await saveBulkToFirestore('bk_violations', updatedItems, currentSchoolId, false, {
      stampMissingSchoolId: true,
    });
    showToast(
      `${updatedItems.length} data lama diarsipkan. Tetap bisa diakses di tab Data Lama & Arsip.`,
      'success'
    );
  };

  const executeDeleteService = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const cleanId = String(id).trim();
    const currentSchoolId = getActiveSchoolId();
    const serviceToDelete = services.find(s => String(s.id).trim() === cleanId);
    if (!serviceToDelete) return;

    let aborted = false;
    setServices(prev => {
      const res = safeFilterSingleDelete(prev, cleanId);
      if (!res.ok) {
        aborted = true;
        return prev;
      }
      setCloudCollectionData('bk_services', res.next, currentSchoolId);
      return res.next;
    });

    if (aborted) return;

    registerDeletedId(cleanId);
    softDeleteFromFirestore('bk_services', serviceToDelete, {
      customSchoolId: currentSchoolId,
      deletedBy: activeCounselor?.name || 'Guru BK',
      entityType: 'Layanan BK'
    });

    const participantIds = (serviceToDelete.students || []).map(s => s.id);
    setStudents(prevStudents => {
      const updatedStudents = prevStudents.map(student => {
        if (participantIds.includes(student.id)) {
          const upd = {
            ...student,
            bkServicesCount: Math.max(0, student.bkServicesCount - 1)
          };
          saveToFirestore('bk_students', upd, currentSchoolId);
          return upd;
        }
        return student;
      });
      setCloudCollectionData('bk_students', updatedStudents, currentSchoolId);
      return updatedStudents;
    });

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;
    const primaryStudentName = serviceToDelete.students[0]?.name || 'Siswa';
    const primaryStudentClass = serviceToDelete.students[0]?.class || '';
    const newLog: ActivityLog = {
      id: generateUniqueId('log'),
      timeLabel,
      type: 'counseling',
      title: `Hapus Layanan BK`,
      description: `Arsip sesi layanan bimbingan dengan ${primaryStudentName} telah dihapus.`,
      studentName: primaryStudentName,
      studentClass: primaryStudentClass,
      timestamp: new Date(),
    };
    pushActivityLog(newLog);
    window.dispatchEvent(new Event('storage'));
    showToast(`Layanan "${serviceToDelete.serviceType}" berhasil dihapus`, 'success');
  };

  const handleDeleteService = (id: string, skipConfirm: boolean = false) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const serviceToDelete = services.find(s => String(s.id).trim() === String(id).trim());
    if (!serviceToDelete) return;
    if (skipConfirm) {
      executeDeleteService(id);
      return;
    }
    const primaryStudentName = serviceToDelete.students[0]?.name || 'Siswa';
    setDeleteConfirmModal({
      title: 'Hapus 1 Rekam Layanan BK',
      message: `Hapus layanan "${serviceToDelete.serviceType}" untuk ${primaryStudentName} saja? Layanan lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      step: 1,
      onConfirm: () => executeDeleteService(id)
    });
  };

  const handleUpdateService = (updated: CounselingService) => {
    const oldService = services.find(s => s.id === updated.id);
    if (!oldService) return;

    const currentSchoolId = updated.schoolId || oldService.schoolId || activeCounselor?.schoolId || getActiveSchoolId();
    const nowIso = new Date().toISOString();
    const normalizedStudents = (updated.students || []).map((st) => {
      const stNisn = String(st?.nisn || st?.nis || '').trim();
      const cleanSt = stNisn === '-' ? '' : stNisn;
      return {
        ...st,
        nisn: cleanSt,
        nis: String(st?.nis && st.nis !== '-' ? st.nis : cleanSt || '-').trim(),
      };
    });
    const primaryNisn = String(
      updated.nisn ||
      updated.nis ||
      normalizedStudents[0]?.nisn ||
      normalizedStudents[0]?.nis ||
      oldService.nisn ||
      oldService.nis ||
      ''
    ).trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const resolvedNpsn = String(
      updated.npsn ||
      oldService.npsn ||
      (currentSchoolId === 'sch_20320262' ? '20320262' : currentSchoolId.replace(/^sch_/, ''))
    ).trim();
    const ensuredUpdated: CounselingService = {
      ...updated,
      students: normalizedStudents,
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: String(updated.nis && updated.nis !== '-' ? updated.nis : cleanPrimaryNisn) } : {}),
      ...(resolvedNpsn ? { npsn: resolvedNpsn, schoolNpsn: updated.schoolNpsn || resolvedNpsn } : {}),
      schoolId: currentSchoolId,
      counselorId: updated.counselorId || oldService.counselorId || getEffectiveCounselorId(activeCounselor),
      updatedAt: nowIso,
      createdAt: (updated as any).createdAt || (oldService as any).createdAt || nowIso,
    } as CounselingService;

    setServices(prev => {
      const next = prev.map(s => s.id === ensuredUpdated.id ? ensuredUpdated : s);
      setCloudCollectionData('bk_services', next, currentSchoolId);
      return next;
    });
    saveToFirestore('bk_services', ensuredUpdated, currentSchoolId).catch((err) => {
      showToast('Gagal menyimpan perubahan layanan ke cloud: ' + (err?.message || err), 'error');
    });

    const oldParticipantIds = oldService.students.map(st => st.id);
    const newParticipantIds = ensuredUpdated.students.map(st => st.id);

    const removedIds = oldParticipantIds.filter(id => !newParticipantIds.includes(id));
    const addedIds = newParticipantIds.filter(id => !oldParticipantIds.includes(id));

    if (removedIds.length > 0 || addedIds.length > 0) {
      setStudents(prevStudents => {
        const nextStudents = prevStudents.map(student => {
          if (removedIds.includes(student.id)) {
            const upd = { ...student, bkServicesCount: Math.max(0, student.bkServicesCount - 1), updatedAt: nowIso };
            saveToFirestore('bk_students', upd, currentSchoolId).catch(() => {});
            return upd;
          }
          if (addedIds.includes(student.id)) {
            const upd = { ...student, bkServicesCount: student.bkServicesCount + 1, updatedAt: nowIso };
            saveToFirestore('bk_students', upd, currentSchoolId).catch(() => {});
            return upd;
          }
          return student;
        });
        setCloudCollectionData('bk_students', nextStudents, currentSchoolId);
        return nextStudents;
      });
    }

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;
    const primaryStudentName = updated.students[0]?.name || 'Siswa';
    const primaryStudentClass = updated.students[0]?.class || '';
    const newLog: ActivityLog = {
      id: `log-${Date.now()}`,
      timeLabel,
      type: 'counseling',
      title: `Perbarui Layanan BK: ${updated.serviceType}`,
      description: `Sesi ${updated.status} diperbarui untuk ${primaryStudentName}. Masalah: ${updated.problem}.`,
      studentName: primaryStudentName,
      studentClass: primaryStudentClass,
      timestamp: new Date(),
    };
    pushActivityLog(newLog);
  };

  const executeDeleteAchievement = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const cleanId = String(id).trim();
    const currentSchoolId = getActiveSchoolId();
    const achToDelete = achievements.find(a => String(a.id).trim() === cleanId);
    if (!achToDelete) return;

    let aborted = false;
    setAchievements(prev => {
      const res = safeFilterSingleDelete(prev, cleanId);
      if (!res.ok) {
        aborted = true;
        return prev;
      }
      setCloudCollectionData('bk_achievements', res.next, currentSchoolId);
      return res.next;
    });

    if (aborted) return;

    registerDeletedId(cleanId);
    softDeleteFromFirestore('bk_achievements', achToDelete, {
      customSchoolId: currentSchoolId,
      deletedBy: activeCounselor?.name || 'Guru BK',
      entityType: 'Prestasi / Apresiasi'
    });

    setStudents(prevStudents => {
      const updatedStudents = prevStudents.map(student => {
        if (student.id === achToDelete.studentId) {
          const upd = {
            ...student,
            achievementPoints: Math.max(0, (student.achievementPoints || 0) - achToDelete.pointsReward)
          };
          saveToFirestore('bk_students', upd, currentSchoolId);
          return upd;
        }
        return student;
      });
      setCloudCollectionData('bk_students', updatedStudents, currentSchoolId);
      return updatedStudents;
    });

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;
    const newLog: ActivityLog = {
      id: generateUniqueId('log'),
      timeLabel,
      type: 'attendance',
      title: `Hapus Apresiasi: ${achToDelete.achievementName}`,
      description: `Bobot apresiasi untuk ${achToDelete.studentName} (${achToDelete.studentClass}) telah dihapus. Bobot dikurangi: -${achToDelete.pointsReward}.`,
      studentName: achToDelete.studentName,
      studentClass: achToDelete.studentClass,
      timestamp: new Date(),
    };
    pushActivityLog(newLog);
    window.dispatchEvent(new Event('storage'));
    showToast(`Apresiasi "${achToDelete.achievementName}" berhasil dihapus`, 'success');
  };

  const handleDeleteAchievement = (id: string, skipConfirm: boolean = false) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const achToDelete = achievements.find(a => String(a.id).trim() === String(id).trim());
    if (!achToDelete) return;
    if (skipConfirm) {
      executeDeleteAchievement(id);
      return;
    }
    setDeleteConfirmModal({
      title: 'Hapus 1 Bobot Apresiasi',
      message: `Hapus apresiasi "${achToDelete.achievementName}" milik ${achToDelete.studentName} (${achToDelete.studentClass}) saja? Apresiasi lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      step: 1,
      onConfirm: () => executeDeleteAchievement(id)
    });
  };

  const handleUpdateAchievement = (updated: any) => {
    const oldAch = achievements.find(a => a.id === updated.id);
    if (!oldAch) return;

    setAchievements(prev => prev.map(a => a.id === updated.id ? updated : a));
    saveToFirestore('bk_achievements', updated);

    const pointsDiff = updated.pointsReward - oldAch.pointsReward;
    if (pointsDiff !== 0) {
      setStudents(prevStudents =>
        prevStudents.map(student => {
          if (student.id === updated.studentId) {
            const upd = {
              ...student,
              achievementPoints: Math.max(0, (student.achievementPoints || 0) + pointsDiff)
            };
            saveToFirestore('bk_students', upd);
            return upd;
          }
          return student;
        })
      );
    }

    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;
    const newLog: ActivityLog = {
      id: `log-${Date.now()}`,
      timeLabel,
      type: 'attendance',
      title: `Perbarui Apresiasi: ${updated.achievementName}`,
      description: `Data apresiasi diperbarui untuk ${updated.studentName} (${updated.studentClass}). Bobot baru: ${updated.pointsReward}.`,
      studentName: updated.studentName,
      studentClass: updated.studentClass,
      timestamp: new Date(),
    };
    pushActivityLog(newLog);
  };

  const handleSaveEvaluation = (evaluation: ProgramEvaluation) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return;
    }
    const currentSchoolId = schoolValidation.schoolId;
    const stamp = buildSchoolStamp(schoolValidation, activeCounselor?.name || 'Guru BK', evaluation.createdAt);
    const stamped: ProgramEvaluation = {
      ...evaluation,
      ...stamp,
    };
    setProgramEvaluations((prev) => {
      const exists = prev.some((e) => e.id === stamped.id);
      const next = exists
        ? prev.map((e) => (e.id === stamped.id ? stamped : e))
        : [stamped, ...prev];
      setCloudCollectionData('bk_program_evaluations', next, currentSchoolId);
      return next;
    });
    saveToFirestore('bk_program_evaluations', stamped, currentSchoolId);
  };

  const executeDeleteEvaluation = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const cleanId = String(id).trim();
    const currentSchoolId = getActiveSchoolId();
    const targetEval = programEvaluations.find(e => String(e.id).trim() === cleanId);
    let aborted = false;

    setProgramEvaluations((prev) => {
      const res = safeFilterSingleDelete(prev, cleanId);
      if (!res.ok) {
        aborted = true;
        return prev;
      }
      setCloudCollectionData('bk_program_evaluations', res.next, currentSchoolId);
      return res.next;
    });

    if (aborted) return;

    registerDeletedId(cleanId);
    softDeleteFromFirestore('bk_program_evaluations', targetEval || cleanId, {
      customSchoolId: currentSchoolId,
      deletedBy: activeCounselor?.name || 'Guru BK',
      entityType: 'Evaluasi Program'
    });
    showToast('1 evaluasi program berhasil dihapus', 'success');
  };

  const handleDeleteEvaluation = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const targetEval = programEvaluations.find(e => String(e.id).trim() === String(id).trim());
    const label = targetEval?.namaProgram || targetEval?.bidang || 'evaluasi program ini';
    setDeleteConfirmModal({
      title: 'Hapus 1 Evaluasi Program',
      message: `Hapus "${label}" saja? Evaluasi lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      step: 1,
      onConfirm: () => executeDeleteEvaluation(id)
    });
  };

  const handleSaveServiceEvaluation = (evaluation: ProgramEvaluation) => {
    const schoolValidation = getValidatedSchoolIdentity(activeCounselor);
    if (!schoolValidation.ok) {
      showToast('Gagal: Sekolah belum diatur', 'error');
      return;
    }
    const currentSchoolId = schoolValidation.schoolId;
    const stamp = buildSchoolStamp(schoolValidation, activeCounselor?.name || 'Guru BK', evaluation.createdAt);
    const stamped: ProgramEvaluation = {
      ...evaluation,
      ...stamp,
      evaluationScope: 'layanan',
    };
    setServiceEvaluations((prev) => {
      const exists = prev.some((e) => e.id === stamped.id);
      const next = exists
        ? prev.map((e) => (e.id === stamped.id ? stamped : e))
        : [stamped, ...prev];
      setCloudCollectionData('bk_service_evaluations', next, currentSchoolId);
      return next;
    });
    saveToFirestore('bk_service_evaluations', stamped, currentSchoolId);
  };

  const executeDeleteServiceEvaluation = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const cleanId = String(id).trim();
    const currentSchoolId = getActiveSchoolId();
    const targetEval = serviceEvaluations.find(e => String(e.id).trim() === cleanId);
    let aborted = false;

    setServiceEvaluations((prev) => {
      const res = safeFilterSingleDelete(prev, cleanId);
      if (!res.ok) {
        aborted = true;
        return prev;
      }
      setCloudCollectionData('bk_service_evaluations', res.next, currentSchoolId);
      return res.next;
    });

    if (aborted) return;

    registerDeletedId(cleanId);
    softDeleteFromFirestore('bk_service_evaluations', targetEval || cleanId, {
      customSchoolId: currentSchoolId,
      deletedBy: activeCounselor?.name || 'Guru BK',
      entityType: 'Evaluasi Layanan'
    });
    showToast('1 evaluasi layanan berhasil dihapus', 'success');
  };

  const handleDeleteServiceEvaluation = (id: string) => {
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const targetEval = serviceEvaluations.find(e => String(e.id).trim() === String(id).trim());
    const label = targetEval?.namaProgram || targetEval?.bidang || 'evaluasi layanan ini';
    setDeleteConfirmModal({
      title: 'Hapus 1 Evaluasi Layanan',
      message: `Hapus "${label}" saja? Evaluasi lain tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus 1 Ini Saja',
      step: 1,
      onConfirm: () => executeDeleteServiceEvaluation(id)
    });
  };

  // State trigger: Handle imported Google database sync
  const handleGoogleDataImported = (data: {
    students?: Student[];
    violations?: ViolationRecord[];
    services?: CounselingService[];
    attendance?: any[];
    journals?: any[];
    homeVisits?: any[];
    achievements?: StudentAchievement[];
  }) => {
    localStorage.setItem('bk_google_sync_verified', 'true');
    window.dispatchEvent(new Event('storage'));

    const importSchoolId = getActiveSchoolId();
    const importSchoolCfg = getSchoolConfig(importSchoolId);
    const importNpsn = String(
      activeCounselor?.schoolNpsn ||
      importSchoolCfg?.npsn ||
      (importSchoolId === 'sch_20320262' ? '20320262' : importSchoolId.replace(/^sch_/, ''))
    ).trim();
    const importSchoolName = String(
      activeCounselor?.schoolName || importSchoolCfg?.schoolName || 'Sekolah'
    ).trim();

    const stampImported = <T extends Record<string, any>>(items: T[]): T[] =>
      items.map((item) => ({
        ...item,
        schoolId: importSchoolId,
        sekolahId: importSchoolId,
        npsn: importNpsn,
        schoolNpsn: importNpsn,
        schoolName: importSchoolName,
        namaSekolah: importSchoolName,
      }));

    if (data.students) {
      const stamped = stampImported(data.students);
      setStudents(stamped);
      setCloudCollectionData('bk_students', stamped, importSchoolId);
      void saveBulkToFirestore('bk_students', stamped, importSchoolId);
    }
    if (data.violations) {
      const stamped = stampImported(data.violations);
      setViolations(stamped);
      setCloudCollectionData('bk_violations', stamped, importSchoolId);
      void saveBulkToFirestore('bk_violations', stamped, importSchoolId);
    }
    if (data.services) {
      const stamped = stampImported(data.services);
      setServices(stamped);
      setCloudCollectionData('bk_services', stamped, importSchoolId);
      void saveBulkToFirestore('bk_services', stamped, importSchoolId);
    }
    if (data.achievements) {
      const stamped = stampImported(data.achievements);
      setAchievements(stamped);
      setCloudCollectionData('bk_achievements', stamped, importSchoolId);
      void saveBulkToFirestore('bk_achievements', stamped, importSchoolId);
    }
    if (data.attendance) {
      const stamped = stampImported(data.attendance);
      setCloudCollectionData('bk_attendance_history', stamped, importSchoolId);
      void saveBulkToFirestore('bk_attendance_history', stamped, importSchoolId);
    }
    if (data.journals) {
      const stamped = stampImported(data.journals);
      setCloudCollectionData('bk_daily_journals', stamped, importSchoolId);
      void saveBulkToFirestore('bk_daily_journals', stamped, importSchoolId);
    }
    if (data.homeVisits) {
      const stamped = stampImported(data.homeVisits);
      setHomeVisits(stamped);
      setCloudCollectionData('bk_home_visits', stamped, importSchoolId);
      void saveBulkToFirestore('bk_home_visits', stamped, importSchoolId);
    }

    // Register all imported IDs as synced
    const allActiveIds = [
      ...(data.students || []).map((s: any) => s.id),
      ...(data.violations || []).map((v: any) => v.id),
      ...(data.services || []).map((s: any) => s.id),
      ...(data.attendance || []).map((a: any) => a.id),
      ...(data.journals || []).map((j: any) => j.id),
      ...(data.homeVisits || []).map((h: any) => h.id),
      ...(data.achievements || []).map((a: any) => a.id)
    ].filter(Boolean);
    registerSyncedIds(allActiveIds);
    cleanupSyncedIds(allActiveIds);

    // Insert sync event into activity feed
    const today = new Date();
    const formattedHour = `${String(today.getHours()).padStart(2, '0')}:${String(
      today.getMinutes()
    ).padStart(2, '0')}`;
    const timeLabel = `HARI INI, ${formattedHour}`;

    const syncLog: ActivityLog = {
      id: `log-sync-${Date.now()}`,
      timeLabel,
      type: 'attendance',
      title: 'Sinkronisasi Google Sheets',
      description: 'Seluruh database disinkronkan dengan data awan Google Sheets Anda.',
      studentName: 'Sistem',
      studentClass: 'Semua',
      timestamp: new Date(),
    };

    pushActivityLog(syncLog);
  };

  const isUserSuperAdmin = isSuperAdmin(activeCounselor);
  const effectiveActiveRole: ActiveRoleMode = isUserSuperAdmin
    ? activeRole
    : (isAdministrator(activeCounselor) ? 'admin_sekolah' : 'guru_bk');
  const isSuperAdminViewActive = isUserSuperAdmin && effectiveActiveRole === 'super_admin';

  // Global Lenis smooth scroll + GSAP ScrollTrigger staggered cards + AOS fade-up (600ms) sections
  useLenisSmoothScroll();
  useScrollRevealEffects(`${isLoggedIn ? 'in' : 'out'}_${effectiveActiveRole}_${currentView}`);

  // Selalu tampilkan seluruh siswa sekolah sch_20320262 tanpa terpotong filter Rombel Ampu
  useEffect(() => {
    setShowAllSchoolStudents(true);
  }, [currentView, effectiveActiveRole]);

  useEffect(() => {
    if (!isLoggedIn) return;
    const activeSid = getActiveSchoolId();
    if (!isValidSchoolId(activeSid)) return;
    if (isSuperAdmin(activeCounselor) && !activeCounselor?.schoolId) return;
    const assigned = shouldFilterByAssignedClasses(activeCounselor, effectiveActiveRole, showAllSchoolStudents)
      ? getAssignedRombelList(activeCounselor)
      : undefined;
    void syncViewDataFromServer(currentView, activeSid, false, assigned);
  }, [isLoggedIn, currentView, activeCounselor, effectiveActiveRole, showAllSchoolStudents]);

  // Rigorous Role-Based & School-Partitioned Filtered States (Zero Data-Leakage, DB students stays intact)
  const schoolAllStudents = useMemo(
    () => filterStudents(students, activeCounselor, 'admin_sekolah'),
    [students, activeCounselor]
  );
  const assignedOnlyStudentsCount = useMemo(
    () => filterStudents(students, activeCounselor, 'guru_bk', { showAllSchoolStudents: false }).length,
    [students, activeCounselor]
  );
  const effectiveSchoolStudentsCount = useMemo(() => {
    const srv = serverCounts?.students ?? 0;
    return Math.max(schoolAllStudents.length, srv);
  }, [schoolAllStudents.length, serverCounts]);
  const effectiveAssignedStudentsCount = useMemo(() => {
    const srvAssigned = serverCounts?.assignedStudents;
    if (typeof srvAssigned === 'number') {
      return Math.max(assignedOnlyStudentsCount, srvAssigned);
    }
    return assignedOnlyStudentsCount;
  }, [assignedOnlyStudentsCount, serverCounts]);
  const effectiveServicesCount = useMemo(() => {
    const srv = serverCounts?.services ?? 0;
    return Math.max(services.length, srv);
  }, [services.length, serverCounts]);
  const effectiveNavStudentCount = useMemo(
    () =>
      shouldFilterByAssignedClasses(activeCounselor, effectiveActiveRole, showAllSchoolStudents)
        ? effectiveAssignedStudentsCount
        : effectiveSchoolStudentsCount,
    [activeCounselor, effectiveActiveRole, showAllSchoolStudents, effectiveAssignedStudentsCount, effectiveSchoolStudentsCount]
  );

  const isLoadingCounts =
    !hasLoadedServerCounts &&
    schoolAllStudents.length === 0 &&
    (serverCounts === null || cloudStatusInfo.status === 'syncing' || cloudStatusInfo.isRefreshing);

  const filteredStudents = useMemo(
    () => filterStudents(students, activeCounselor, effectiveActiveRole, { showAllSchoolStudents }),
    [students, activeCounselor, effectiveActiveRole, showAllSchoolStudents]
  );
  const filteredViolations = useMemo(
    () => filterViolations(violations, activeCounselor, effectiveActiveRole, { showAllSchoolStudents }),
    [violations, activeCounselor, effectiveActiveRole, showAllSchoolStudents]
  );
  const filteredServices = useMemo(
    () => filterServices(services, activeCounselor, effectiveActiveRole, { showAllSchoolStudents, allStudents: students }),
    [services, activeCounselor, effectiveActiveRole, showAllSchoolStudents, students]
  );
  const filteredAchievements = useMemo(
    () => filterAchievements(achievements, activeCounselor, effectiveActiveRole, { showAllSchoolStudents }),
    [achievements, activeCounselor, effectiveActiveRole, showAllSchoolStudents]
  );
  const filteredHomeVisits = useMemo(
    () => filterHomeVisits(homeVisits, activeCounselor, effectiveActiveRole, { showAllSchoolStudents }),
    [homeVisits, activeCounselor, effectiveActiveRole, showAllSchoolStudents]
  );
  const filteredLogs = useMemo(
    () => filterLogs(logs, activeCounselor, effectiveActiveRole, { showAllSchoolStudents }),
    [logs, activeCounselor, effectiveActiveRole, showAllSchoolStudents]
  );

  const rujukanBaruCount = useMemo(
    () =>
      filteredViolations.filter(
        (v) =>
          v &&
          v.isDeleted !== true &&
          isRealNonDummyViolation(v) &&
          isRujukanBaruPiket(v) &&
          !v.archivedFromRujukan &&
          getRujukanItemStatus(v) === 'Baru'
      ).length,
    [filteredViolations]
  );

  const pendingRemindersCount = useMemo(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const overdueReferrals = filteredViolations.filter(
      (v) =>
        v &&
        v.isDeleted !== true &&
        isRealNonDummyViolation(v) &&
        isRujukanBaruPiket(v) &&
        !v.archivedFromRujukan &&
        getRujukanItemStatus(v) === 'Baru' &&
        Boolean(String(v.date || '').slice(0, 10) && String(v.date || '').slice(0, 10) < todayStr)
    ).length;

    const realSrvs = filteredServices.filter(
      (s) => s && s.isDeleted !== true && isRealNonDummyService(s)
    );

    const pendingServices = realSrvs.filter((s) => {
      const st = String(s.status || '').trim().toLowerCase();
      return st !== 'selesai' && st !== 'tuntas' && st !== 'batal' && st !== 'dibatalkan';
    }).length;

    const activeProg = (programEvaluations || []).filter(
      (e) => e && e.isDeleted !== true && e.evaluationScope !== 'prota-dinamis'
    );
    const programOnly = activeProg.filter(
      (e) =>
        e.evaluationScope === 'program' ||
        e.evaluationScope === 'rencana-tahunan' ||
        e.evaluationScope === 'kebutuhan-awal' ||
        !e.serviceId
    );
    let pendingEvaluations = 0;
    if (programOnly.length > 0) {
      pendingEvaluations = programOnly.filter(
        (e) => e.statusTindakLanjut !== 'Selesai' && e.statusKetercapaian !== 'Tercapai'
      ).length;
    } else {
      const evalServiceIds = new Set<string>();
      [...activeProg, ...(serviceEvaluations || [])].forEach((e) => {
        if (e && e.isDeleted !== true && e.serviceId) {
          evalServiceIds.add(String(e.serviceId).trim());
        }
      });
      pendingEvaluations = realSrvs.filter((s) => !evalServiceIds.has(String(s.id).trim())).length;
    }

    return overdueReferrals + pendingServices + pendingEvaluations;
  }, [filteredViolations, filteredServices, programEvaluations, serviceEvaluations]);

  // Otomatis masukkan guru tamu (+ Nama Lain) ke koleksi `teachers` jika sudah dipakai >= 3x di laporan Piket
  useEffect(() => {
    if (!isLoggedIn || (isSuperAdmin(activeCounselor) && !activeCounselor?.schoolId) || filteredViolations.length === 0) return;
    void promoteFrequentGuestTeachers(filteredViolations, activeCounselor?.schoolId);
  }, [isLoggedIn, filteredViolations, activeCounselor]);

  const handleOpenRombelAmpuSetting = () => {
    try {
      sessionStorage.setItem('bk_settings_subtab', 'profil');
    } catch {}
    setCurrentView('kelola-guru-piket');
  };

  const handleSwitchActiveRole = (nextRole: ActiveRoleMode) => {
    if (!isUserSuperAdmin) return;
    setActiveRole(nextRole);
    try {
      localStorage.setItem(SIKAP_ACTIVE_ROLE_KEY, nextRole);
      localStorage.setItem(SIKAP_ROLE_EXPLICIT_KEY, 'true');
    } catch {}
    if (nextRole === 'super_admin') {
      setCurrentView((prev) => (prev === 'pengaturan' ? 'pengaturan' : 'persetujuan-sekolah'));
    } else if (nextRole === 'admin_sekolah') {
      setCurrentView((prev) => (prev === 'persetujuan-sekolah' ? 'dashboard' : prev));
    } else {
      setCurrentView((prev) => (prev === 'persetujuan-sekolah' ? 'dashboard' : prev));
    }
  };

  const handleWorkspaceRestoredOrSwitched = useCallback((info: { schoolId: string; npsn: string; schoolName: string }) => {
    const sid = sanitizeSchoolId(info.schoolId);
    if (activeCounselorRef.current) {
      const nextCounselor: Counselor = {
        ...activeCounselorRef.current,
        schoolId: sid,
        schoolNpsn: info.npsn,
        schoolName: info.schoolName
      };
      setActiveCounselor(nextCounselor);
      activeCounselorRef.current = nextCounselor;
      setCurrentAuthCounselorProfile(nextCounselor);
    }
    setStudents(getCloudCollectionData<Student>('bk_students', sid));
    setViolations(getCloudCollectionData<ViolationRecord>('bk_violations', sid));
    setServices(getCloudCollectionData<CounselingService>('bk_services', sid));
    setLogs(getCloudCollectionData<ActivityLog>('bk_logs', sid).slice(0, 80));
    setAchievements(getCloudCollectionData<any>('bk_achievements', sid));
    setHomeVisits(getCloudCollectionData<any>('bk_home_visits', sid));
    setProgramEvaluations(getCloudCollectionData<ProgramEvaluation>('bk_program_evaluations', sid));
    setServiceEvaluations(getCloudCollectionData<ProgramEvaluation>('bk_service_evaluations', sid));
    const loadedCounselors = loadSchoolData<Counselor[]>('bk_counselors', [], sid);
    if (Array.isArray(loadedCounselors) && loadedCounselors.length > 0) {
      setAllCounselors(loadedCounselors);
    }
  }, []);

  // Render individual view layout switch
  const renderMainView = () => {
    if (isSuperAdminViewActive) {
      if (currentView === 'pengaturan') {
        return (
          <PengaturanView
            activeCounselor={activeCounselor}
            allCounselors={allCounselors}
            students={students}
            onUpdateCounselor={handleUpdateCounselor}
            activeRole={effectiveActiveRole}
            onSwitchActiveRole={handleSwitchActiveRole}
            onNavigate={handleNavigateToTab}
            onWorkspaceSwitched={handleWorkspaceRestoredOrSwitched}
          />
        );
      }
      if (currentView === 'diagnosa-data' && activeCounselor) {
        return (
          <DiagnosaDataView
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            students={students}
            filteredStudents={filteredStudents}
            services={services}
            filteredServices={filteredServices}
            totalSchoolStudentsCount={effectiveSchoolStudentsCount}
            assignedOnlyStudentsCount={effectiveAssignedStudentsCount}
            totalServicesCount={effectiveServicesCount}
            showAllSchoolStudents={showAllSchoolStudents}
            onWorkspaceUpdated={handleWorkspaceRestoredOrSwitched}
            onSwitchAccountCleanly={handleLogout}
            onNavigate={handleNavigateToTab}
          />
        );
      }
      return <SuperAdminSchoolsView activeCounselor={activeCounselor} />;
    }

    switch (currentView) {
      case 'jadwal':
      case 'jadwal-mengajar':
      case 'dashboard':
        return (
          <DashboardView
            students={filteredStudents}
            totalSchoolStudentsCount={effectiveSchoolStudentsCount}
            assignedOnlyStudentsCount={effectiveAssignedStudentsCount}
            totalServicesCount={serverCounts?.services}
            isLoadingCounts={isLoadingCounts}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            onOpenRombelAmpuSetting={handleOpenRombelAmpuSetting}
            violations={filteredViolations}
            services={filteredServices}
            logs={filteredLogs}
            achievements={filteredAchievements}
            serviceEvaluations={serviceEvaluations}
            programEvaluations={programEvaluations}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToForm={handleNavigateToForm}
            onHandleAttentionItem={handleHandleAttentionItem}
            onOpenMenu={() => setMobileMenuOpen(true)}
            onTindakLanjuti={(v) => setPembinaanTargetViolation(v)}
            onOpenViolationDetail={(v) => {
              setViolationInitialTab('arsip');
              setViolationInitialSearch(v.ticketId || v.studentName || '');
              setViolationInitialOpenId(v.id);
              setCurrentView('arsip-pembinaan');
            }}
            onUpdateViolationStatus={handleUpdateViolationStatus}
            onUpdateServiceStatus={handleUpdateServiceStatus}
            onEditService={(srv) => setEditingService(srv)}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onOpenOnboardingAction={(action) => {
              if (action === 'import-siswa') {
                setPendingDataSiswaAction('import');
                setCurrentView('data-siswa');
              } else {
                try {
                  sessionStorage.setItem('bk_settings_subtab', action);
                } catch {}
                setCurrentView('pengaturan');
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: action } }));
                }, 50);
              }
            }}
            onLogout={handleLogout}
          />
        );
      case 'absensi':
        return (
          <AbsensiView
            key={`absensi-${activeCounselor?.schoolId || getActiveSchoolId()}`}
            students={filteredStudents}
            totalSchoolStudentsCount={effectiveSchoolStudentsCount}
            assignedOnlyStudentsCount={effectiveAssignedStudentsCount}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            initialClass={selectedAbsensiClass}
            onOpenPusatBerkas={handleOpenPusatBerkas}
            onAddActivityLog={handleAddAttendanceActivityLog}
            onAttendanceChanged={() => triggerBackgroundAutoSync()}
            onSyncAttendanceViolations={handleSyncAttendanceViolations}
            onBackToDashboard={() => setCurrentView('dashboard')}
            onOpenDataSiswaAction={(action) => {
              setPendingDataSiswaAction(action);
              setCurrentView('data-siswa');
            }}
            onOpenPengaturanKelas={() => {
              try {
                sessionStorage.setItem('bk_settings_subtab', 'kelas');
              } catch {}
              setCurrentView('pengaturan');
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: 'kelas' } }));
              }, 50);
            }}
          />
        );
      case 'data-siswa':
        return (
          <DataSiswaView
            key={`siswa-${activeCounselor?.schoolId || getActiveSchoolId()}`}
            students={filteredStudents}
            totalSchoolStudentsCount={effectiveSchoolStudentsCount}
            assignedOnlyStudentsCount={effectiveAssignedStudentsCount}
            isLoadingCounts={isLoadingCounts}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            activeRole={effectiveActiveRole}
            violations={filteredViolations}
            services={filteredServices}
            achievements={filteredAchievements}
            onSaveAchievement={handleSaveAchievement}
            onDeleteViolation={(id) => handleDeleteViolation(id, true)}
            onUpdateViolation={handleUpdateViolation}
            onDeleteService={(id) => handleDeleteService(id, true)}
            onUpdateService={handleUpdateService}
            onDeleteAchievement={(id) => handleDeleteAchievement(id, true)}
            onUpdateAchievement={handleUpdateAchievement}
            activeCounselor={activeCounselor}
            onAddStudent={handleAddStudent}
            onStudentsImported={handleStudentsImported}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={(id) => handleDeleteStudent(id, true)}
            onClearAllStudents={handleClearAllStudents}
            onNavigateToForm={handleNavigateToForm}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToTab={handleNavigateToTab}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            initialAction={pendingDataSiswaAction}
            onConsumeInitialAction={() => setPendingDataSiswaAction(null)}
            onOpenPengaturanKelas={() => {
              try {
                sessionStorage.setItem('bk_settings_subtab', 'kelas');
              } catch {}
              setCurrentView('pengaturan');
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: 'kelas' } }));
              }, 50);
            }}
          />
        );
      case 'kelola-guru-piket':
      case 'guru-piket':
        return (
          <KelolaGuruPiketView
            activeCounselor={activeCounselor}
            students={schoolAllStudents}
            onUpdateCounselor={handleUpdateCounselor}
            onBack={() => setCurrentView('dashboard')}
          />
        );
      case 'rujukan-piket':
      case 'rujukan':
      case 'catat':
      case 'catat-pelanggaran':
      case 'catat-kasus':
        return (
          <RujukanPiketView
            violations={filteredViolations}
            students={filteredStudents}
            activeSchoolId={activeCounselor?.schoolId}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            totalSchoolStudentsCount={schoolAllStudents.length}
            assignedOnlyStudentsCount={assignedOnlyStudentsCount}
            initialSearch={rujukanInitialSearch}
            onTindakLanjuti={(v) => setPembinaanTargetViolation(v)}
            onQuickComplete={handleQuickMarkReferralDone}
            onBulkCompletePending={handleBulkCompletePending}
            onNavigateToProfile={handleNavigateToProfile}
            onOpenArsip={() => setCurrentView('arsip-pembinaan')}
            onBulkMarkAlpaDone={handleBulkMarkAlpaDone}
            onArchiveAllDataLama={handleArchiveAllDataLama}
            onSaveCaseAiAdvice={handleSaveCaseAiAdvice}
            onDelegationAction={handleCaseDelegationAction}
            onOpenPengaturanKelas={handleOpenPengaturanKelas}
          />
        );
      case 'arsip-pembinaan':
      case 'arsip-pelanggaran':
      case 'arsip-restitusi':
      case 'pelanggaran':
        return (
          <CatatPelanggaranForm
            students={filteredStudents}
            violations={filteredViolations}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            totalSchoolStudentsCount={schoolAllStudents.length}
            assignedOnlyStudentsCount={assignedOnlyStudentsCount}
            preSelectedStudentId={preSelectedStudentId}
            initialTab="arsip"
            initialArchiveSearch={violationInitialSearch}
            initialOpenViolationId={violationInitialOpenId}
            onClearInitialOpenViolation={() => setViolationInitialOpenId(undefined)}
            onNavigateToProfile={handleNavigateToProfile}
            onSaveViolation={handleSaveViolation}
            onUpdateViolation={handleUpdateViolation}
            onDeleteViolation={(id) => handleDeleteViolation(id, true)}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={(id) => handleDeleteStudent(id, true)}
            onTindakLanjuti={(v) => setPembinaanTargetViolation(v)}
            onCreateFollowUpCounseling={(data) => {
              const studentId = data.students[0]?.id;
              setPresetServiceData({
                serviceType: data.serviceType || 'Layanan Konseling Perorangan (Individual)',
                bkComponent: data.bkComponent || 'Layanan Responsif',
                targetType: data.targetType || 'Individu',
                problem: data.problem,
                description: data.description,
                studentIds: data.students.map((s) => s.id),
                status: data.status || 'Terjadwal',
                linkedViolationId: data.violationContext?.ticketId
                  ? violations.find((v) => v.ticketId === data.violationContext?.ticketId)?.id
                  : undefined,
                linkedTicketId: data.violationContext?.ticketId,
                violationContext: data.violationContext,
              });
              if (studentId) {
                setPreSelectedStudentId(studentId);
              }
              setCurrentView('tambah-layanan');
            }}
            onCancel={() => {
              setPreSelectedStudentId(undefined);
              setCurrentView('dashboard');
            }}
          />
        );
      case 'apresiasi':
      case 'catat-apresiasi':
        return (
          <CatatApresiasiForm
            students={filteredStudents}
            achievements={filteredAchievements}
            violations={filteredViolations}
            activeCounselor={activeCounselor}
            preSelectedStudentId={preSelectedStudentId}
            onSaveAchievement={handleSaveAchievement}
            onDeleteAchievement={(id) => handleDeleteAchievement(id, true)}
            onUpdateAchievement={handleUpdateAchievement}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={(id) => handleDeleteStudent(id, true)}
            onCancel={() => {
              setPreSelectedStudentId(undefined);
              setCurrentView('dashboard');
            }}
          />
        );
      case 'layanan-bk':
      case 'layanan':
        return (
          <RiwayatLayananView
            services={filteredServices}
            homeVisits={filteredHomeVisits}
            students={filteredStudents}
            serviceEvaluations={serviceEvaluations}
            activeCounselor={activeCounselor}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToForm={handleNavigateToForm}
            onEditService={(srv) => setEditingService(srv)}
            onUpdateService={handleUpdateService}
            onUpdateServiceStatus={(id, st) => handleUpdateServiceStatus(id, st)}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onDeleteService={handleDeleteService}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onOpenPusatBerkas={handleOpenPusatBerkas}
          />
        );
      case 'home-visit':
      case 'homevisit':
        return (
          <HomeVisitView
            students={filteredStudents}
            activeCounselor={activeCounselor}
            onOpenPusatBerkas={handleOpenPusatBerkas}
          />
        );
      case 'panggilan-orang-tua':
      case 'panggilan-ortu':
      case 'panggilan':
        return (
          <PanggilanOrangTuaView
            students={filteredStudents}
            activeCounselor={activeCounselor}
          />
        );
      case 'tambah-layanan':
      case 'input-konseling':
      case 'layanan-konseling':
      case 'konseling':
      case 'form-layanan':
        return (
          <TambahLayananForm
            students={filteredStudents}
            violations={filteredViolations}
            existingServices={filteredServices}
            activeCounselor={activeCounselor}
            preSelectedStudentId={preSelectedStudentId}
            presetServiceData={presetServiceData}
            onClearPresetServiceData={() => setPresetServiceData(null)}
            onSaveService={(newService) => {
              handleSaveService(newService);
              setPresetServiceData(null);
            }}
            onCancel={() => {
              setPreSelectedStudentId(undefined);
              setPresetServiceData(null);
              setCurrentView('dashboard');
            }}
            onNavigateToRiwayat={() => {
              setPreSelectedStudentId(undefined);
              setPresetServiceData(null);
              setCurrentView('riwayat-layanan');
            }}
          />
        );
      case 'riwayat-layanan':
      case 'riwayat':
      case 'riwayat-konseling':
        return (
          <RiwayatLayananView
            services={filteredServices}
            homeVisits={filteredHomeVisits}
            students={filteredStudents}
            serviceEvaluations={serviceEvaluations}
            activeCounselor={activeCounselor}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToForm={handleNavigateToForm}
            onEditService={(srv) => setEditingService(srv)}
            onUpdateService={handleUpdateService}
            onUpdateServiceStatus={(id, st) => handleUpdateServiceStatus(id, st)}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onDeleteService={handleDeleteService}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onOpenPusatBerkas={handleOpenPusatBerkas}
          />
        );
      case 'asesmen-bk':
      case 'asesmen':
        return (
          <AsesmenBkView
            students={filteredStudents}
            onNavigateToForm={handleNavigateToForm}
          />
        );
      case 'pembinaan-pendisiplinan':
      case 'pembinaan':
      case 'pendisiplinan':
        return (
          <PembinaanPendisiplinanView
            students={filteredStudents}
            violations={filteredViolations}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            totalSchoolStudentsCount={schoolAllStudents.length}
            assignedOnlyStudentsCount={assignedOnlyStudentsCount}
            onNavigateToTab={(v) => setCurrentView(v)}
          />
        );
      case 'jurnal-harian':
      case 'jurnal':
        return (
          <JurnalHarianView
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            totalSchoolStudentsCount={schoolAllStudents.length}
            assignedOnlyStudentsCount={assignedOnlyStudentsCount}
            services={filteredServices}
            violations={filteredViolations}
            students={filteredStudents}
            presetJournalData={presetJournalData}
            onClearPresetJournalData={() => setPresetJournalData(null)}
            onOpenPusatBerkas={handleOpenPusatBerkas}
            onAddActivityLog={(data: any) => handleAddAttendanceActivityLog(
              data.title,
              data.description,
              data.studentName,
              data.studentClass,
              'attendance'
            )}
          />
        );
      case 'laporan-rekap':
      case 'laporan':
        return (
          <LaporanRekapView
            students={filteredStudents}
            services={filteredServices}
            violations={filteredViolations}
            achievements={filteredAchievements}
            homeVisits={filteredHomeVisits}
            programEvaluations={programEvaluations}
            activeCounselor={activeCounselor}
            onNavigateToForm={handleNavigateToForm}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToStudioPdf={() => handleOpenPusatBerkas({ docId: 'studio-laporan' })}
            onNavigateToEvaluasi={() => setCurrentView('evaluasi-program')}
            onOpenPusatBerkas={handleOpenPusatBerkas}
            onUpdateViolationStatus={handleUpdateViolationStatus}
            onUpdateServiceStatus={handleUpdateServiceStatus}
          />
        );
      case 'peringatan':
        return (
          <PeringatanView
            students={filteredStudents}
            violations={filteredViolations}
            services={filteredServices}
            serviceEvaluations={serviceEvaluations}
            activeCounselor={activeCounselor}
            initialFilter={peringatanFilter}
            onNavigateToTab={handleNavigateToTab}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
          />
        );
      case 'evaluasi-bk':
      case 'evaluasi-program':
      case 'evaluasi':
        return (
          <EvaluasiProgramView
            evaluations={programEvaluations}
            serviceEvaluations={serviceEvaluations}
            services={filteredServices}
            students={filteredStudents}
            activeCounselor={activeCounselor}
            onSaveEvaluation={handleSaveEvaluation}
            onDeleteEvaluation={handleDeleteEvaluation}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onDeleteServiceEvaluation={handleDeleteServiceEvaluation}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onOpenPusatBerkas={handleOpenPusatBerkas}
            onBack={() => setCurrentView('lainnya')}
          />
        );
      case 'prota':
      case 'program-tahunan':
        return (
          <ProtaView
            evaluations={programEvaluations}
            services={filteredServices}
            violations={filteredViolations}
            students={filteredStudents}
            activeCounselor={activeCounselor}
            onSaveEvaluation={handleSaveEvaluation}
            onNavigateToTab={handleNavigateToTab}
            onBack={() => setCurrentView('lainnya')}
          />
        );
      case 'dokumen-bk':
      case 'pusat-berkas':
      case 'studio-pdf':
      case 'pdf-maker':
      case 'studio-pdf-maker':
        return (
          <PusatBerkasView
            students={filteredStudents}
            services={filteredServices}
            violations={filteredViolations}
            achievements={filteredAchievements}
            homeVisits={filteredHomeVisits}
            programEvaluations={programEvaluations}
            serviceEvaluations={serviceEvaluations}
            activeCounselor={activeCounselor}
            allCounselors={allCounselors}
            activeRole={effectiveActiveRole}
            preset={
              currentView === 'dokumen-bk' || currentView === 'pusat-berkas'
                ? pusatBerkasPreset
                : DEFAULT_STUDIO_LAPORAN_PRESET
            }
            onClearPreset={() => setPusatBerkasPreset(null)}
            liveBackupState={{
              students,
              violations,
              services,
              logs,
              achievements,
              homeVisits,
              programEvaluations,
              serviceEvaluations,
              allCounselors,
            }}
            onNavigateToTab={handleNavigateToTab}
            onSaveEvaluation={handleSaveEvaluation}
            onDeleteEvaluation={handleDeleteEvaluation}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onDeleteServiceEvaluation={handleDeleteServiceEvaluation}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onAddActivityLog={handleAddAttendanceActivityLog}
            onAttendanceChanged={() => triggerBackgroundAutoSync()}
            onSyncAttendanceViolations={handleSyncAttendanceViolations}
          />
        );
      case 'persetujuan-sekolah':
        return isSuperAdmin(activeCounselor) ? (
          <SuperAdminSchoolsView activeCounselor={activeCounselor} />
        ) : (
          <DashboardView
            students={filteredStudents}
            totalSchoolStudentsCount={effectiveSchoolStudentsCount}
            assignedOnlyStudentsCount={effectiveAssignedStudentsCount}
            totalServicesCount={serverCounts?.services}
            isLoadingCounts={isLoadingCounts}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            onOpenRombelAmpuSetting={handleOpenRombelAmpuSetting}
            violations={filteredViolations}
            services={filteredServices}
            logs={filteredLogs}
            achievements={filteredAchievements}
            serviceEvaluations={serviceEvaluations}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToForm={handleNavigateToForm}
            onHandleAttentionItem={handleHandleAttentionItem}
            onOpenMenu={() => setMobileMenuOpen(true)}
            onTindakLanjuti={(v) => setPembinaanTargetViolation(v)}
            onOpenViolationDetail={(v) => {
              setViolationInitialTab('arsip');
              setViolationInitialSearch(v.ticketId || v.studentName || '');
              setViolationInitialOpenId(v.id);
              setCurrentView('arsip-pembinaan');
            }}
            onUpdateViolationStatus={handleUpdateViolationStatus}
            onUpdateServiceStatus={handleUpdateServiceStatus}
            onEditService={(srv) => setEditingService(srv)}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onOpenOnboardingAction={(action) => {
              if (action === 'import-siswa') {
                setPendingDataSiswaAction('import');
                setCurrentView('data-siswa');
              } else {
                try {
                  sessionStorage.setItem('bk_settings_subtab', action);
                } catch {}
                setCurrentView('pengaturan');
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: action } }));
                }, 50);
              }
            }}
            onLogout={handleLogout}
          />
        );
      case 'diagnosa-data':
        return activeCounselor ? (
          <DiagnosaDataView
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            students={students}
            filteredStudents={filteredStudents}
            services={services}
            filteredServices={filteredServices}
            totalSchoolStudentsCount={effectiveSchoolStudentsCount}
            assignedOnlyStudentsCount={effectiveAssignedStudentsCount}
            totalServicesCount={effectiveServicesCount}
            showAllSchoolStudents={showAllSchoolStudents}
            onWorkspaceUpdated={handleWorkspaceRestoredOrSwitched}
            onSwitchAccountCleanly={handleLogout}
            onNavigate={handleNavigateToTab}
          />
        ) : null;
      case 'pengaturan':
        return (
          <PengaturanView
            activeCounselor={activeCounselor}
            allCounselors={allCounselors}
            students={students}
            onUpdateCounselor={handleUpdateCounselor}
            onChangeCounselor={handleChangeCounselor}
            onCreateCounselor={handleCreateCounselor}
            onDeleteCounselor={handleDeleteCounselor}
            onResetToFreshSchool={handleResetToFreshSchool}
            activeRole={effectiveActiveRole}
            onSwitchActiveRole={handleSwitchActiveRole}
            onNavigate={handleNavigateToTab}
            onWorkspaceSwitched={handleWorkspaceRestoredOrSwitched}
            onLogout={handleLogout}
          />
        );
      case 'google-sync':
        return (
          <GoogleIntegrationView
            onDataImported={handleGoogleDataImported}
            activeCounselor={activeCounselor}
          />
        );
      case 'backup-restore':
        return (
          <BackupRestoreView
            activeCounselor={activeCounselor}
            liveState={{
              students,
              violations,
              services,
              logs,
              achievements,
              homeVisits,
              programEvaluations,
              serviceEvaluations,
              allCounselors,
            }}
            onBack={() => setCurrentView('lainnya')}
            onClearAllStudents={handleClearAllStudents}
            onAddStudent={handleAddStudent}
            onNavigateToGoogleSync={() => setCurrentView('google-sync')}
            onDataRestored={() => {
              const sid = getActiveSchoolId();
              setStudents(getCloudCollectionData('bk_students', sid));
              setViolations(getCloudCollectionData('bk_violations', sid));
              setServices(getCloudCollectionData('bk_services', sid));
              setLogs(getCloudCollectionData('bk_logs', sid));
              setAchievements(getCloudCollectionData('bk_achievements', sid));
              setHomeVisits(getCloudCollectionData('bk_home_visits', sid));
              setProgramEvaluations(getCloudCollectionData('bk_program_evaluations', sid));
              setServiceEvaluations(getCloudCollectionData('bk_service_evaluations', sid));
              forceFullCloudSync().catch(() => {});
            }}
          />
        );
      case 'surat-panggilan':
        return (
          <PanggilanOrangTuaView
            students={filteredStudents}
            activeCounselor={activeCounselor}
          />
        );
      case 'lainnya':
      case 'menu-lainnya':
        return (
          <ErrorBoundary
            moduleName="Audit"
            onHideModule={() => setCurrentView('data-siswa')}
            onNavigateHome={() => setCurrentView('dashboard')}
          >
            <LainnyaView
              onNavigate={handleNavigateToTab}
              activeCounselor={activeCounselor}
              allCounselors={allCounselors}
              onLogout={handleLogout}
              students={filteredStudents}
              violations={filteredViolations}
              services={filteredServices}
              onClearAllStudents={handleClearAllStudents}
              onAddStudent={handleAddStudent}
            />
          </ErrorBoundary>
        );
      case 'profil-siswa':
      case 'profil': {
        const targetStudent =
          filteredStudents.find(
            (s) =>
              s.id === selectedProfileStudentId ||
              (s.name && s.name.trim().toLowerCase() === String(selectedProfileStudentId || '').trim().toLowerCase())
          ) ||
          filteredStudents[0];

        if (!targetStudent) {
          return (
            <div className="bg-white rounded-2xl p-8 border border-gray-200 text-center max-w-md mx-auto my-12">
              <p className="text-sm text-gray-500 font-bold">Data siswa tidak ditemukan.</p>
              <button
                type="button"
                onClick={() => setCurrentView('dashboard')}
                className="mt-3 px-4 py-2 bg-[#00685f] text-white rounded-xl text-xs font-bold"
              >
                Kembali ke Beranda
              </button>
            </div>
          );
        }

        return (
          <ProfilSiswaView
            student={targetStudent}
            students={filteredStudents}
            violations={filteredViolations}
            services={filteredServices}
            achievements={filteredAchievements}
            homeVisits={filteredHomeVisits}
            activeCounselor={activeCounselor}
            onBack={() => {
              setCurrentView(previousView || 'dashboard');
            }}
            onNavigateToForm={handleNavigateToForm}
            onNavigateToTab={handleNavigateToTab}
            onUpdateViolation={handleUpdateViolation}
            onSelectStudent={(sId) => setSelectedProfileStudentId(sId)}
          />
        );
      }
      default:
        return (
          <DashboardView
            students={filteredStudents}
            totalSchoolStudentsCount={schoolAllStudents.length}
            assignedOnlyStudentsCount={assignedOnlyStudentsCount}
            showAllSchoolStudents={showAllSchoolStudents}
            onToggleShowAllSchoolStudents={setShowAllSchoolStudents}
            onOpenRombelAmpuSetting={handleOpenRombelAmpuSetting}
            violations={filteredViolations}
            services={filteredServices}
            logs={filteredLogs}
            achievements={filteredAchievements}
            serviceEvaluations={serviceEvaluations}
            activeCounselor={activeCounselor}
            activeRole={effectiveActiveRole}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToForm={handleNavigateToForm}
            onHandleAttentionItem={handleHandleAttentionItem}
            onOpenMenu={() => setMobileMenuOpen(true)}
            onTindakLanjuti={(v) => setPembinaanTargetViolation(v)}
            onOpenViolationDetail={(v) => {
              setViolationInitialTab('arsip');
              setViolationInitialSearch(v.ticketId || v.studentName || '');
              setViolationInitialOpenId(v.id);
              setCurrentView('arsip-pembinaan');
            }}
            onUpdateViolationStatus={handleUpdateViolationStatus}
            onUpdateServiceStatus={handleUpdateServiceStatus}
            onEditService={(srv) => setEditingService(srv)}
            onEvaluateService={(srv) => setGlobalEvalServiceTarget(srv)}
            onSaveServiceEvaluation={handleSaveServiceEvaluation}
            onOpenOnboardingAction={(action) => {
              if (action === 'import-siswa') {
                setPendingDataSiswaAction('import');
                setCurrentView('data-siswa');
              } else {
                try {
                  sessionStorage.setItem('bk_settings_subtab', action);
                } catch {}
                setCurrentView('pengaturan');
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: action } }));
                }, 50);
              }
            }}
            onLogout={handleLogout}
          />
        );
    }
  };

  // Helper function to allow view change from header/dashboard quick links
  const onNavigateToTab = (
    tab: string,
    query?: string,
    presetJournal?: {
      className?: string;
      topic?: string;
      subject?: string;
      startTime?: string;
      endTime?: string;
      period?: string;
    }
  ) => {
    if (tab === 'jadwal' || tab === 'jadwal-mengajar') {
      setCurrentView('dashboard');
      return;
    }
    if (query) {
      setSearchQuery(query);
    }
    if (presetJournal) {
      setPresetJournalData(presetJournal);
    }
    if (tab === 'absensi') {
      if (query) {
        setSelectedAbsensiClass(query);
      }
      setCurrentView('absensi');
    } else if (tab === 'home-visit' || tab === 'homevisit') {
      const currentIdx = layananSubTab === 'sesi' ? 0 : layananSubTab === 'homevisit' ? 1 : 2;
      setLayananTabDirection(1 >= currentIdx ? 1 : -1);
      setLayananSubTab('homevisit');
      setCurrentView('layanan-bk');
    } else if (tab === 'panggilan-ortu' || tab === 'panggilan-orang-tua' || tab === 'panggilan') {
      const currentIdx = layananSubTab === 'sesi' ? 0 : layananSubTab === 'homevisit' ? 1 : 2;
      setLayananTabDirection(2 >= currentIdx ? 1 : -1);
      setLayananSubTab('panggilan');
      setCurrentView('layanan-bk');
    } else if (tab === 'layanan-bk' || tab === 'sesi') {
      const currentIdx = layananSubTab === 'sesi' ? 0 : layananSubTab === 'homevisit' ? 1 : 2;
      setLayananTabDirection(0 >= currentIdx ? 1 : -1);
      setLayananSubTab('sesi');
      setCurrentView('layanan-bk');
    } else if (tab === 'studio-pdf' || tab === 'pdf-maker' || tab === 'studio-pdf-maker') {
      handleOpenPusatBerkas({ docId: 'studio-laporan' });
    } else if (tab === 'pusat-berkas') {
      handleOpenPusatBerkas();
    } else {
      setCurrentView(tab);
    }
  };

  const handleLogout = async () => {
    activeSessionUidRef.current = null;
    clearExpiredGoogleToken();
    await cleanResetBeforeAccountSwitch(500);
    try {
      await signOut(auth);
    } catch {}
    // Perangkat bersama: bersihkan seluruh sesi, pilihan sekolah, & cache data sekolah sebelumnya
    clearSharedDeviceSchoolData();
    switchSchoolWorkspace(DEFAULT_SCHOOL_CONFIG, { skipReconnectEvent: true });
    setActiveRole('admin_sekolah');
    setActiveCounselor(null);
    activeCounselorRef.current = null;
    setIsLoggedIn(false);
    setAuthBlockedMessage(null);
    setLoginSchoolNotice(null);
    pendingDeepLinkRef.current = null;
    setPendingDeepLinkView(null);
    clearLandingFadeTimers();
    setLoginRegisterMode(null);
    setLoginFadeActive(false);
    setUnauthPhase('landing');
    setCurrentView('dashboard');
    setSelectedAbsensiClass(undefined);
    setSearchQuery('');
    setServerCounts(null);
    setHasLoadedServerCounts(false);
    try {
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
    } catch {}
    setStudents([]);
    setViolations([]);
    setServices([]);
    setLogs([]);
    setAchievements([]);
    setHomeVisits([]);
    setProgramEvaluations([]);
    setServiceEvaluations([]);
    setAllCounselors([]);
    showToast('Anda telah keluar. Sesi dan data perangkat telah dibersihkan.', 'info');
  };

  if (!authChecked && hasStoredSessionHint()) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#FAF9F5] flex items-center justify-center p-6 text-center">
        <div className="bg-white border-2 border-[#141418] rounded-2xl px-6 py-5 shadow-[3px_3px_0px_#141418] space-y-1">
          <p
            className="text-xl font-extrabold text-[#141418] tracking-[-0.04em]"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            ELING BK<span className="text-[#FF5C35]">.</span>
          </p>
          <p className="text-xs font-semibold text-[#52525B]">Membuka Beranda...</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn || !activeCounselor) {
    const effectivePhase = authBlockedMessage ? 'login' : unauthPhase;
    const showLoginLayer = effectivePhase === 'transitioning' || effectivePhase === 'login';
    const showLandingLayer = effectivePhase === 'landing' || effectivePhase === 'transitioning';
    const loginOpacity = effectivePhase === 'login' || (effectivePhase === 'transitioning' && loginFadeActive) ? 1 : 0;
    const landingOpacity = effectivePhase === 'transitioning' && loginFadeActive ? 0 : 1;

    return (
      <div className="relative min-h-[100dvh] w-full bg-[#FAF9F5]">
        {showLoginLayer && (
          <div
            className="min-h-[100dvh] w-full"
            style={{
              opacity: loginOpacity,
              transition: effectivePhase === 'transitioning' ? 'opacity 500ms ease-in-out' : 'none',
            }}
          >
            {firebaseConnectionError && (
              <div className="bg-red-600 text-white px-4 py-3 text-xs sm:text-sm font-extrabold flex flex-wrap items-center justify-between gap-2 shadow-md relative z-[1200]">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>GAGAL KONEK FIREBASE: {firebaseConnectionError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFirebaseConnectionError(null);
                    testConnection().then((res) => {
                      if (!res.ok && res.error && !isTargetAlreadyExistsError(res.error)) setFirebaseConnectionError(res.error);
                    }).catch((err: any) => {
                      const msg = err?.message || String(err);
                      if (!isTargetAlreadyExistsError(msg)) setFirebaseConnectionError(msg);
                    });
                  }}
                  className="px-3 py-1 rounded-lg bg-white text-red-700 text-xs font-extrabold cursor-pointer"
                >
                  Coba Lagi
                </button>
              </div>
            )}
            <LoginView
              allCounselors={allCounselors}
              externalAuthMessage={authBlockedMessage}
              onClearExternalAuthMessage={() => setAuthBlockedMessage(null)}
              onCreateNewCounselor={handleCreateCounselor}
              initialRegisterMode={loginRegisterMode}
              onBackToLanding={() => {
                clearLandingFadeTimers();
                setAuthBlockedMessage(null);
                setLoginRegisterMode(null);
                setLoginFadeActive(false);
                setUnauthPhase('landing');
              }}
              onLoginSuccess={(counselor, schoolMismatchNotice) => {
                setLoginSchoolNotice(schoolMismatchNotice || null);
                void activateAuthenticatedSession(counselor);
              }}
            />
          </div>
        )}

        {showLandingLayer && (
          <div
            className="fixed inset-0 z-20 bg-[#FAF9F5]"
            style={{
              opacity: landingOpacity,
              transition: effectivePhase === 'transitioning' ? 'opacity 500ms ease-in-out' : 'none',
            }}
          >
            <LandingView onTap={handleLandingTap} />
          </div>
        )}

        <ToastContainer />
      </div>
    );
  }

  const getPageTitle = (view: string) => {
    switch (view) {
      case 'data-siswa':
        return searchQuery ? `Siswa (Pencarian: "${searchQuery}")` : 'Siswa';
      case 'kelola-guru-piket':
      case 'guru-piket':
        return 'Kelola Guru Pencatat';
      case 'absensi':
        return selectedAbsensiClass ? `Absensi Kelas ${selectedAbsensiClass}` : 'Absensi';
      case 'rujukan-piket':
      case 'rujukan':
      case 'catat':
      case 'catat-pelanggaran':
      case 'catat-kasus':
        return 'Kedisiplinan';
      case 'arsip-pembinaan':
      case 'arsip-pelanggaran':
      case 'arsip-restitusi':
      case 'pelanggaran':
        return 'Arsip Pembinaan';
      case 'tambah-layanan':
      case 'input-konseling':
      case 'layanan-konseling':
      case 'konseling':
      case 'form-layanan':
        return 'Input Layanan BK';
      case 'layanan-bk':
      case 'layanan':
        return 'Data Layanan';
      case 'laporan-rekap':
      case 'laporan':
        return 'Rekap';
      case 'evaluasi-bk':
      case 'evaluasi-program':
      case 'evaluasi':
        return 'Evaluasi';
      case 'prota':
      case 'program-tahunan':
        return 'Program Tahunan (Prota)';
      case 'jurnal-harian':
      case 'jurnal':
        return 'Jurnal BK';
      case 'persetujuan-sekolah':
        return 'Kelola Sekolah';
      case 'diagnosa-data':
        return 'Diagnosa Data';
      case 'pengaturan':
        return isSuperAdminViewActive ? 'Profil Super Admin' : 'Pengaturan';
      case 'google-sync':
        return 'Sinkronisasi Drive';
      case 'backup-restore':
        return 'Backup & Restore';
      case 'asesmen-bk':
      case 'asesmen':
        return 'Asesmen & AKPD Siswa';
      case 'pembinaan-pendisiplinan':
      case 'pembinaan':
      case 'pendisiplinan':
        return 'Pembinaan & Pendisiplinan';
      case 'dokumen-bk':
      case 'pusat-berkas':
      case 'studio-pdf':
      case 'pdf-maker':
      case 'studio-pdf-maker':
        return 'Dokumen BK';
      case 'apresiasi':
      case 'catat-apresiasi':
        return 'Apresiasi';
      case 'panggilan-ortu':
      case 'panggilan-orang-tua':
      case 'surat-panggilan':
        return 'Panggilan Orang Tua';
      case 'riwayat-layanan':
      case 'riwayat':
      case 'riwayat-konseling':
        return 'Data Layanan';
      case 'profil-siswa':
      case 'profil':
        return 'Profil Siswa';
      case 'peringatan':
        return 'Peringatan & Tindak Lanjut';
      default:
        return 'Beranda';
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <div
      className="neo-outer-bg app-root"
      data-sidebar-pinned={isSidebarPinned ? 'true' : 'false'}
    >
      <div className="neo-phone-shell flex flex-col app-main-column">
        {/* Top Header bar: ELING BK + School + Role Pill + Search + Date + Quick Input (+) */}
        <Header
          activeCounselor={activeCounselor}
          allCounselors={allCounselors}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onNavigateToStudent={handleNavigateToStudentTab}
          onToggleSidebar={() => setMobileMenuOpen((v) => !v)}
          services={filteredServices}
          violations={filteredViolations}
          homeVisits={filteredHomeVisits}
          students={filteredStudents}
          onNavigateToTab={handleNavigateToTab}
          onNavigateToForm={handleNavigateToForm}
          onEditService={(srv) => setEditingService(srv)}
          onAddServiceOnDate={() => handleNavigateToForm('tambah-layanan')}
          onOpenQuickInput={handleOpenQuickInput}
          onLogout={handleLogout}
          activeRole={effectiveActiveRole}
          onSwitchActiveRole={handleSwitchActiveRole}
        />

        {/* Central Workspace with padding-bottom 96px for fixed 4-item BottomNavBar */}
        <main className="flex-1 app-workspace">
          {loginSchoolNotice && (
            <div className="max-w-[1280px] mx-auto mb-3 bg-[#FFF8E1] text-[#141418] px-4 py-2.5 rounded-2xl border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs sm:text-[13px] font-bold min-w-0">
                <Info className="w-4 h-4 text-[#B45309] shrink-0" />
                <span>{loginSchoolNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setLoginSchoolNotice(null)}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#141418]/25 text-[11px] font-extrabold text-[#141418] cursor-pointer shrink-0 hover:bg-gray-50"
              >
                Mengerti
              </button>
            </div>
          )}
          {firebaseConnectionError && (
            <div className="max-w-[1280px] mx-auto mb-4 bg-red-600 text-white px-4 py-3 rounded-2xl shadow-md flex flex-wrap items-center justify-between gap-3 border border-red-700">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm font-extrabold">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>GAGAL KONEK FIREBASE: {firebaseConnectionError}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!auth.currentUser && /permission|izin|insufficient/i.test(firebaseConnectionError) && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await googleSignIn();
                        setFirebaseConnectionError(null);
                        if (!isSuperAdminViewActive || activeCounselor?.schoolId) {
                          await reconnectRealtimeFirestoreSync(500);
                        }
                        showToast('Sesi Cloud Firebase terverifikasi.', 'success');
                      } catch (err: any) {
                        const msg = err?.message || String(err);
                        if (!isTargetAlreadyExistsError(msg)) {
                          setFirebaseConnectionError(msg);
                        }
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-300 text-[#0b1c30] text-xs font-extrabold hover:bg-amber-200 cursor-pointer shrink-0"
                  >
                    <span>Verifikasi Google BK</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isReconnectingCloud}
                  onClick={async () => {
                    if (isReconnectingCloud) return;
                    setIsReconnectingCloud(true);
                    setFirebaseConnectionError(null);
                    try {
                      if (!isSuperAdminViewActive || activeCounselor?.schoolId) {
                        await reconnectRealtimeFirestoreSync(500);
                      }
                    } catch (err: any) {
                      const msg = err?.message || String(err);
                      if (!isTargetAlreadyExistsError(msg)) {
                        setFirebaseConnectionError(msg);
                      }
                    } finally {
                      setIsReconnectingCloud(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-red-700 text-xs font-extrabold hover:bg-red-50 cursor-pointer shrink-0 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isReconnectingCloud ? 'animate-spin' : ''}`} />
                  <span>{isReconnectingCloud ? 'Menghubungkan...' : 'Hubungkan Ulang'}</span>
                </button>
              </div>
            </div>
          )}
          <div className="max-w-[1280px] mx-auto app-content-container">
            {/* Tombol Kembali & Judul Halaman Aktif (hanya untuk halaman yang belum punya judul sendiri) */}
            {![
              'dashboard',
              'persetujuan-sekolah',
              'lainnya',
              'menu-lainnya',
              'layanan-bk',
              'layanan',
              'riwayat-layanan',
              'riwayat',
              'riwayat-konseling',
              'data-siswa',
              'absensi',
              'jurnal-harian',
              'jurnal',
              'laporan-rekap',
              'laporan',
              'evaluasi-program',
              'evaluasi-bk',
              'evaluasi',
              'tambah-layanan',
              'input-konseling',
              'layanan-konseling',
              'konseling',
              'form-layanan',
            ].includes(currentView) && (
              <div className="mb-3 neo-card px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setCurrentView(isSuperAdminViewActive ? 'persetujuan-sekolah' : 'dashboard')}
                    className="w-8 h-8 rounded-[9px] bg-[#FFC224] border border-[#141418]/15 shadow-2xs flex items-center justify-center text-[#141418] cursor-pointer shrink-0 active:scale-95 transition-transform"
                    title={isSuperAdminViewActive ? 'Kembali ke Kelola Sekolah' : 'Kembali ke Beranda'}
                    aria-label="Kembali"
                  >
                    <ArrowLeft className="w-4 h-4 stroke-[2.3]" />
                  </button>

                  <div className="min-w-0">
                    <p className="font-mono text-[9px] font-bold uppercase tracking-wider text-[#52525B] leading-none">
                      ELING BK
                    </p>
                    <h1
                      className="text-[15px] font-extrabold text-[#141418] tracking-[-0.02em] truncate leading-tight mt-0.5"
                      style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                    >
                      {getPageTitle(currentView)}
                    </h1>
                  </div>
                </div>
              </div>
            )}

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${effectiveActiveRole}_${currentView}`}
                variants={PAGE_SHAPE_MORPH_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{ duration: 0.24, ease: SHAPE_MORPH_EASE }}
                style={{ transformOrigin: 'center top', willChange: 'clip-path, transform, opacity' }}
              >
                {renderMainView()}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Global Toast Notifications Banner */}
      <ToastContainer />

      {/* Floating White Cream Expandable Sidebar (Tablet & Laptop) */}
      <SideNavRail
        currentView={currentView}
        onNavigate={(tab) => {
          setMobileMenuOpen(false);
          handleNavigateToTab(tab);
        }}
        activeCounselor={activeCounselor}
        activeRole={effectiveActiveRole}
        rujukanBaruCount={rujukanBaruCount}
        pendingRemindersCount={pendingRemindersCount}
        isSuperAdminView={isSuperAdminViewActive}
        isPinned={isSidebarPinned}
        onTogglePin={handleToggleSidebarPin}
        onOpenQuickInput={handleOpenQuickInput}
        onSwitchActiveRole={handleSwitchActiveRole}
        onLogout={handleLogout}
      />

      {/* Floating White Cream Mobile Capsule Pill (< 768px only) */}
      <BottomNavBar
        currentView={currentView}
        onNavigate={(tab) => {
          setMobileMenuOpen(false);
          handleNavigateToTab(tab);
        }}
        studentCount={effectiveNavStudentCount}
        isLoadingStudentCount={isLoadingCounts}
        rujukanBaruCount={rujukanBaruCount}
        pendingRemindersCount={pendingRemindersCount}
        isSuperAdmin={isSuperAdminViewActive}
        activeRole={effectiveActiveRole}
        isMenuOpen={mobileMenuOpen}
        onToggleMenu={() => {
          setQuickInputOpen(false);
          setMobileMenuOpen((v) => !v);
        }}
        onOpenQuickInput={handleOpenQuickInput}
        onLogout={handleLogout}
      />

      {/* Quick Input Menu (5 pilihan khusus input dari halaman mana pun) */}
      <QuickInputMenu
        isOpen={quickInputOpen}
        anchor={quickInputAnchor}
        onClose={() => setQuickInputOpen(false)}
        onSelect={handleQuickInputSelect}
      />

      {/* Mobile Grouped Menu Sheet (item di luar kapsul bawah HP) */}
      <MobileMenuSheet
        isOpen={mobileMenuOpen}
        currentView={currentView}
        activeCounselor={activeCounselor}
        activeRole={effectiveActiveRole}
        rujukanBaruCount={rujukanBaruCount}
        onClose={() => setMobileMenuOpen(false)}
        onNavigate={handleNavigateToTab}
        onSwitchActiveRole={handleSwitchActiveRole}
        onLogout={handleLogout}
      />

      {/* Karakter Pengingat Melayang Eling (Berbatik Guru BK) */}
      <ElingMascotWidget
        currentView={currentView}
        activeCounselor={activeCounselor}
        activeRole={effectiveActiveRole}
        schoolId={getActiveSchoolId()}
        students={filteredStudents}
        violations={filteredViolations}
        services={filteredServices}
        isSidebarPinned={isSidebarPinned}
        selectedProfileStudent={
          currentView === 'profil-siswa' || currentView === 'profil'
            ? filteredStudents.find(
                (s) =>
                  s.id === selectedProfileStudentId ||
                  (s.name &&
                    s.name.trim().toLowerCase() ===
                      String(selectedProfileStudentId || '').trim().toLowerCase())
              ) || filteredStudents[0] || null
            : null
        }
        onNavigateToTab={handleNavigateToTab}
        onOpenAbsensiClass={(cls) => {
          setSelectedAbsensiClass(cls);
          setCurrentView('absensi');
        }}
        onOpenCatatLayanan={(studentId) => handleNavigateToForm('tambah-layanan', studentId)}
      />

      {/* Modal Form Pembinaan 3 Langkah (Tindak Lanjut Rujukan Piket & Riwayat Lama) */}
      <FormPembinaanModal
        violation={pembinaanTargetViolation}
        student={
          pembinaanTargetViolation
            ? filteredStudents.find(
                (s) =>
                  s.id === pembinaanTargetViolation.studentId ||
                  (s.name &&
                    pembinaanTargetViolation.studentName &&
                    s.name.trim().toLowerCase() ===
                      pembinaanTargetViolation.studentName.trim().toLowerCase())
              ) || null
            : null
        }
        activeCounselor={activeCounselor}
        onClose={() => setPembinaanTargetViolation(null)}
        onSubmit={handleSavePembinaan}
        prefillDraft={pembinaanPrefillDraft}
        onClearPrefillDraft={() => setPembinaanPrefillDraft(null)}
        allViolations={filteredViolations}
        schoolId={getActiveSchoolId()}
        onSaveCaseAiAdvice={handleSaveCaseAiAdvice}
        onDelegationAction={handleCaseDelegationAction}
        onOpenPengaturanKelas={handleOpenPengaturanKelas}
      />

      {/* Edit Scheduled Service Modal */}
      <EditLayananModal
        key={editingService?.id || 'edit-layanan-empty'}
        service={editingService}
        students={filteredStudents}
        onSave={(updated) => {
          handleUpdateService(updated);
          setEditingService(null);
        }}
        onDelete={(id) => {
          handleDeleteService(id, true);
          setEditingService(null);
        }}
        onClose={() => setEditingService(null)}
      />

      {/* Layanan Comprehensive Detail & Document Preview Modal */}
      <LayananDetailModal
        service={detailService}
        isOpen={detailService !== null}
        onClose={() => setDetailService(null)}
        onEdit={(srv) => {
          setDetailService(null);
          setEditingService(srv);
        }}
        onDelete={(id) => {
          handleDeleteService(id, true);
          setDetailService(null);
        }}
        onUpdateStatus={(id, status) => {
          handleUpdateServiceStatus(id, status);
          if (detailService && detailService.id === id) {
            setDetailService({ ...detailService, status });
          }
        }}
      />

      {/* Pop-up Wajib Langsung Setelah Simpan Input Layanan */}
      {pendingPostSaveService && (
        <div className="fixed inset-0 z-[75] bg-[#0b1c30]/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="liquid-glass-strong w-full max-w-md rounded-3xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-teal-500/15 border border-white/75 text-[#00685f] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#00685f] bg-teal-500/10 px-2 py-0.5 rounded-md">
                  Konfirmasi Evaluasi Layanan
                </span>
                <h3 className="text-lg font-extrabold text-[#0b1c30] mt-1">
                  Layanan Tersimpan. Nilai Layanan Ini Sekarang?
                </h3>
                <p className="text-xs sm:text-sm text-[#3d4947] mt-1 leading-relaxed">
                  Layanan{' '}
                  <strong className="text-[#0b1c30]">
                    {pendingPostSaveService.problem || pendingPostSaveService.serviceType}
                  </strong>{' '}
                  sudah tersimpan. Evaluasi Layanan menjadi satu-satunya sumber data untuk Evaluasi Program BK.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/60">
              <button
                type="button"
                onClick={() => {
                  showToast(
                    'Layanan ditandai "Belum Dievaluasi" di pengingat Beranda dan daftar layanan.',
                    'info'
                  );
                  setPendingPostSaveService(null);
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#3d4947] liquid-glass-btn cursor-pointer"
              >
                Nanti Saja
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingPostSaveService;
                  setPendingPostSaveService(null);
                  setGlobalEvalServiceTarget(target);
                }}
                className="px-4 py-2.5 rounded-xl liquid-glass-primary text-white text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                Nilai Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Evaluasi Layanan Pop-up Form (dipicu dari Post-Save Prompt, Beranda, atau Riwayat) */}
      {globalEvalServiceTarget && (
        <EvaluasiWizardModal
          key={`${globalEvalServiceTarget.id}-${
            serviceEvaluations.find(
              (ev) => !ev.isDeleted && String(ev.serviceId || '').trim() === String(globalEvalServiceTarget.id).trim()
            )?.updatedAt || 'new'
          }`}
          isOpen={Boolean(globalEvalServiceTarget)}
          onClose={() => setGlobalEvalServiceTarget(null)}
          onSave={(savedEval, printPdfAfterSave) => {
            handleSaveServiceEvaluation(savedEval);
            setGlobalEvalServiceTarget(null);
            showToast('Evaluasi Layanan berhasil disimpan!', 'success');
            if (printPdfAfterSave) {
              downloadSingleEvaluationCardPDF(savedEval, activeCounselor);
            }
          }}
          services={filteredServices}
          activeCounselor={activeCounselor}
          initialEvaluation={
            serviceEvaluations.find(
              (ev) => !ev.isDeleted && String(ev.serviceId || '').trim() === String(globalEvalServiceTarget.id).trim()
            ) ||
            programEvaluations.find(
              (ev) =>
                !ev.isDeleted &&
                ev.evaluationScope !== 'program' &&
                ev.evaluationScope !== 'kebutuhan-awal' &&
                ev.evaluationScope !== 'rencana-tahunan' &&
                ev.evaluationScope !== 'prota-dinamis' &&
                String(ev.serviceId || '').trim() === String(globalEvalServiceTarget.id).trim()
            ) ||
            null
          }
          presetService={globalEvalServiceTarget}
          availableClasses={Array.from(
            new Set(filteredStudents.map((st) => st.class).filter(Boolean))
          ).sort()}
        />
      )}


      {/* Global 1-Item Safe Delete Confirmation Modal (Pengganti confirm() native) */}
      {deleteConfirmModal && (
        <div className="fixed inset-0 z-[1050] bg-[#141418]/55 flex items-center justify-center p-4">
          <div className="w-full max-w-[372px] bg-white rounded-[18px] border-[2px] border-[#141418] shadow-[5px_5px_0px_#141418] p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-[12px] bg-[#FFE5E0] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[#B42318] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 stroke-[2.3]" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#B42318] bg-[#FFE5E0] border-[1.4px] border-[#141418] px-2 py-0.5 rounded-full">
                  Konfirmasi Hapus
                </span>
                <h3
                  className="text-[17px] font-extrabold text-[#141418] mt-1.5 leading-tight"
                  style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                >
                  {deleteConfirmModal.title}
                </h3>
                <p className="text-[13px] font-medium text-[#3F3F46] mt-1.5 leading-relaxed">
                  {deleteConfirmModal.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t-[1.5px] border-[#141418]/15">
              <button
                type="button"
                onClick={() => setDeleteConfirmModal(null)}
                className="min-h-[44px] px-4 rounded-[12px] bg-[#FAF9F5] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12.5px] font-extrabold text-[#141418] cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const cb = deleteConfirmModal.onConfirm;
                  setDeleteConfirmModal(null);
                  cb();
                }}
                className="min-h-[44px] px-4 rounded-[12px] bg-[#FF5C35] text-white border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12.5px] font-extrabold cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all"
              >
                {deleteConfirmModal.confirmLabel || 'Ya, Hapus 1 Ini Saja'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Neo-Swiss Alert / Confirm Dialog Modal */}
      <NeoDialogModal />
    </div>
    </MotionConfig>
  );
}
