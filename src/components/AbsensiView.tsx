import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { SHAPE_MORPH_SPRING } from '../utils/shapeMorph';
import {
  Student,
  ClassAttendanceRecord,
  StudentAttendance,
  AttendanceDoc,
  AttendanceStatusCode,
  AttendanceInputRole,
  ActiveRoleMode,
} from '../types';
import { downloadAttendanceRecapPDF, formatIndonesianDate } from '../utils/pdfGenerator';
import { 
  softDeleteFromFirestore,
  saveToFirestore,
  fetchCloudAttendance,
  flushPendingCloudQueue,
  getCloudCollectionData
} from '../utils/firestoreSync';
import {
  ATTENDANCE_ROLE_OPTIONS,
  fetchAllSchoolStudentsSnapshot,
  fetchAllStudentsForAttendance,
  fetchSchoolAttendances,
  getAbsensiShareUrl,
  mergeAttendancesToClassRecords,
  normalizeAttendanceClassKey,
  normalizeAttendanceDateStr,
  resolveAttendanceTargetSchoolId,
  saveClassAttendancesToCloud,
  softDeleteClassAttendancesInCloud,
  toAttendanceCode,
} from '../utils/attendanceSync';
import { getSchoolConfig, getActiveSchoolId, isValidSchoolId, buildSchoolStamp, matchesSchoolOrLegacy, sanitizeSchoolId } from '../utils/schoolConfig';
import { getDeletedIds, registerDeletedId } from '../utils/deletionTracker';
import { showToast } from '../utils/toast';
import { isValidDeleteId, safeFilterSingleDelete } from '../utils/safeDelete';
import { 
  ArrowLeft,
  Calendar, 
  UserCheck, 
  Trash2, 
  Users, 
  CheckCircle2, 
  X, 
  FileSpreadsheet, 
  Search, 
  Eye, 
  AlertTriangle, 
  ChevronRight, 
  RefreshCw, 
  Info,
  ClipboardList,
  Edit3,
  RotateCcw,
  Share2,
  Copy,
  Check,
  ExternalLink,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  Plus,
  Upload,
  UserPlus,
  Settings,
  Printer,
} from 'lucide-react';
import type { PusatBerkasPreset } from './PusatBerkasView';
import {
  compareClassNames,
  compareStudentNamesAZ,
  normalizeCanonicalClassName,
} from '../utils/classNormalizer';
import {
  buildSchoolClassGroups,
  useSchoolCustomClasses,
  addSchoolCustomClasses,
} from '../utils/schoolClasses';
import {
  filterAttendanceHistory,
  isAdministrator,
  resolveImmutableCounselorSchoolId,
} from '../utils/accessControl';

interface AbsensiViewProps {
  students: Student[];
  activeCounselor: {
    id?: string;
    uid?: string;
    counselorId?: string;
    name: string;
    role?: string;
    jabatan?: string;
    schoolId?: string | null;
    allowedClasses?: string[] | string;
    assignedClassIds?: string[];
    assignedRombel?: string[];
    isSuperAdmin?: boolean;
  };
  activeRole?: ActiveRoleMode;
  showAllSchoolStudents?: boolean;
  onToggleShowAllSchoolStudents?: (showAll: boolean) => void;
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  initialClass?: string;
  onAddActivityLog: (title: string, description: string, studentName: string, studentClass: string, type: 'attendance') => void;
  onAttendanceChanged?: () => void;
  onSyncAttendanceViolations?: (
    records: StudentAttendance[],
    date: string,
    className: string,
    pointWeight: number
  ) => number;
  onBackToDashboard?: () => void;
  onOpenDataSiswaAction?: (action: 'import' | 'add-student') => void;
  onOpenPengaturanKelas?: () => void;
  onOpenPusatBerkas?: (preset: PusatBerkasPreset) => void;
  embeddedRecapOnly?: boolean;
  initialRecapClass?: string;
  initialRecapStart?: string;
  initialRecapEnd?: string;
}

// Normalization helper for robust class name comparisons
const normalizeClassStr = (str: string = ''): string => {
  return String(str || '')
    .toLowerCase()
    .replace(/^kelas\s+/i, '')
    .replace(/^kls\s+/i, '')
    .replace(/^siswa\s+/i, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
};

const normalizeDateStr = (dateStr: string = ''): string => {
  if (!dateStr) return '';
  return String(dateStr).trim().slice(0, 10);
};

const STATUS_META: Record<AttendanceStatusCode, {
  label: string;
  chipClass: string;
  optionClass: string;
}> = {
  H: {
    label: 'HADIR',
    chipClass: 'bg-emerald-50 text-emerald-700 border-emerald-400 hover:bg-emerald-100',
    optionClass: 'text-emerald-700 hover:bg-emerald-50',
  },
  T: {
    label: 'TERLAMBAT',
    chipClass: 'bg-orange-50 text-orange-700 border-orange-400 hover:bg-orange-100',
    optionClass: 'text-orange-700 hover:bg-orange-50',
  },
  S: {
    label: 'SAKIT',
    chipClass: 'bg-amber-50 text-amber-800 border-amber-400 hover:bg-amber-100',
    optionClass: 'text-amber-800 hover:bg-amber-50',
  },
  I: {
    label: 'IZIN',
    chipClass: 'bg-blue-50 text-blue-700 border-blue-400 hover:bg-blue-100',
    optionClass: 'text-blue-700 hover:bg-blue-50',
  },
  A: {
    label: 'ALPA',
    chipClass: 'bg-rose-50 text-rose-700 border-rose-400 hover:bg-rose-100',
    optionClass: 'text-rose-700 hover:bg-rose-50',
  },
};

function resolveDefaultInputRole(counselorRole?: string, activeRole?: ActiveRoleMode): AttendanceInputRole {
  if (activeRole === 'admin_sekolah') return 'Admin Sekolah';
  if (activeRole === 'guru_bk') return 'Guru BK';
  const raw = String(counselorRole || '').toLowerCase();
  if (raw.includes('wali')) return 'Wali Kelas';
  if (raw.includes('piket')) return 'Guru Piket';
  if (raw.includes('mapel')) return 'Guru Mapel';
  if (raw.includes('admin') || raw.includes('koordinator')) return 'Admin Sekolah';
  return 'Guru BK';
}

export default function AbsensiView({
  students,
  activeCounselor,
  activeRole,
  initialClass,
  onAddActivityLog,
  onAttendanceChanged,
  onSyncAttendanceViolations,
  onOpenDataSiswaAction,
  onOpenPengaturanKelas,
  onOpenPusatBerkas,
  embeddedRecapOnly = false,
  initialRecapClass,
  initialRecapStart,
  initialRecapEnd,
}: AbsensiViewProps) {
  // Navigation Tabs: 'input' | 'matrix' | 'history' | 'recap'
  const [activeTab, setActiveTab] = useState<'input' | 'matrix' | 'history' | 'recap'>('input');

  // Auto-sync settings for Alpa / Tanpa Keterangan
  const [alpaPointWeight] = useState<number>(() => {
    const saved = localStorage.getItem('bk_alpa_point_weight');
    return saved ? Number(saved) || 20 : 20;
  });

  const [autoSyncAlpa] = useState<boolean>(() => {
    const saved = localStorage.getItem('bk_auto_sync_alpa');
    return saved !== 'false';
  });

  // Note/keterangan modal state
  const [noteModal, setNoteModal] = useState<Student | null>(null);

  // Dropdown status open state (studentId)
  const [openDropdownStudentId, setOpenDropdownStudentId] = useState<string | null>(null);

  // Undo stack for quick revert
  const [undoStack, setUndoStack] = useState<Array<{
    snapshot: Record<string, StudentAttendance>;
    label: string;
  }>>([]);

  // Confirmation modal before final save / delete / restore
  const [showSaveConfirmModal, setShowSaveConfirmModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [syncAlpaOnConfirm, setSyncAlpaOnConfirm] = useState(true);
  const [pendingDeleteRecordId, setPendingDeleteRecordId] = useState<string | null>(null);
  const [showRestoreAttConfirm, setShowRestoreAttConfirm] = useState(false);

  // Swipe gesture state
  const [swipeState, setSwipeState] = useState<{
    studentId: string;
    startX: number;
    startY: number;
    deltaX: number;
    isHorizontal: boolean | null;
  } | null>(null);
  const swipeTriggeredRef = useRef<boolean>(false);

  // Resolve schoolId berdasarkan akun yang login (aulia -> sch_20320262; sch_20320123 dilebur ke sch_20320262)
  const resolvedSchoolId = useMemo(() => {
    if (
      activeCounselor &&
      (activeCounselor.schoolId || (activeCounselor as any).schoolNpsn || (activeCounselor as any).npsn)
    ) {
      return resolveAttendanceTargetSchoolId(resolveImmutableCounselorSchoolId(activeCounselor as any));
    }
    return resolveAttendanceTargetSchoolId(getActiveSchoolId());
  }, [activeCounselor]);

  // Roster penuh sekolah dari satu kali getDocs (tanpa limit, tanpa onSnapshot, tanpa filter Rombel Ampu)
  const [rosterStudents, setRosterStudents] = useState<Student[]>([]);
  const [isLoadingRoster, setIsLoadingRoster] = useState<boolean>(true);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [serverTotalStudents, setServerTotalStudents] = useState<number>(0);
  const [studentsRefreshNonce, setStudentsRefreshNonce] = useState<number>(0);
  const [showEmptyClassesAccordion, setShowEmptyClassesAccordion] = useState<boolean>(false);
  const [showQuickAddClassModal, setShowQuickAddClassModal] = useState<boolean>(false);
  const [quickClassInput, setQuickClassInput] = useState<string>('');
  const [isSavingQuickClass, setIsSavingQuickClass] = useState<boolean>(false);

  const isUserAdmin = isAdministrator(activeCounselor as any, activeRole);
  const { customClasses, isLoadingClasses, refreshClasses } = useSchoolCustomClasses(resolvedSchoolId);

  // Bersihkan state lokal saat schoolId berganti (anti-leakage antar sekolah)
  useEffect(() => {
    setRosterStudents([]);
    setServerTotalStudents(0);
    setSelectedClass(initialClass ? normalizeCanonicalClassName(initialClass) : '');
    setMatrixClass('');
    setRecapClass('');
  }, [resolvedSchoolId]);

  // Gabungkan roster cloud dengan props.students (termasuk sch_20320123 jika sch_20320262) tanpa duplikasi
  const effectiveRosterStudents = useMemo(() => {
    const byId = new Map<string, Student>();
    const seenKeyToId = new Map<string, string>();
    const deletedSet = new Set(getDeletedIds());

    const pushStudent = (st: Student) => {
      if (!st || !st.id || (st as any).isDeleted === true || deletedSet.has(String(st.id))) return;
      const stSid = sanitizeSchoolId((st as any).schoolId || (st as any).sekolahId || resolvedSchoolId);
      const isSchoolMatch =
        stSid === resolvedSchoolId ||
        (resolvedSchoolId === 'sch_20320262' && stSid === 'sch_20320123') ||
        matchesSchoolOrLegacy(st, resolvedSchoolId);
      if (!isSchoolMatch) return;

      const canonicalCls = normalizeCanonicalClassName(st.class || (st as any).kelas || (st as any).className || '');
      const normalizedSt: Student = {
        ...st,
        schoolId: resolvedSchoolId,
        class: canonicalCls || st.class || '-',
      };

      const cleanNisn = String(normalizedSt.nisn || normalizedSt.nis || '').trim().replace(/^'+/, '');
      const nisnKey = cleanNisn && cleanNisn !== '-' && cleanNisn.length >= 4 ? `nisn:${cleanNisn}` : '';
      const normName = String(normalizedSt.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const normCls = normalizeAttendanceClassKey(normalizedSt.class);
      const nameClsKey = normName ? `nc:${normName}::${normCls}` : '';

      const existingId =
        (byId.has(normalizedSt.id) ? normalizedSt.id : '') ||
        (nisnKey && seenKeyToId.get(nisnKey)) ||
        (nameClsKey && seenKeyToId.get(nameClsKey)) ||
        '';

      if (existingId) {
        const prev = byId.get(existingId);
        if (prev) {
          byId.set(existingId, {
            ...normalizedSt,
            ...prev,
            nisn: prev.nisn || normalizedSt.nisn,
            nis: prev.nis || normalizedSt.nis,
            class: prev.class && prev.class !== '-' ? prev.class : normalizedSt.class,
            schoolId: resolvedSchoolId,
          });
        }
        return;
      }

      byId.set(normalizedSt.id, normalizedSt);
      if (nisnKey) seenKeyToId.set(nisnKey, normalizedSt.id);
      if (nameClsKey) seenKeyToId.set(nameClsKey, normalizedSt.id);
    };

    rosterStudents.forEach(pushStudent);
    (students || []).forEach(pushStudent);

    return Array.from(byId.values()).sort(compareStudentNamesAZ);
  }, [rosterStudents, students, resolvedSchoolId]);

  const effectiveTotalStudents = Math.max(serverTotalStudents, effectiveRosterStudents.length);

  // Ringkasan Grid Kelas HANYA dari data siswa nyata sekolah ini + kelas buatan admin sekolah ini
  const {
    populatedClasses,
    emptyCustomClasses,
    allClasses,
    allLabels: availableClasses,
  } = useMemo(() => {
    return buildSchoolClassGroups(effectiveRosterStudents, customClasses, resolvedSchoolId);
  }, [effectiveRosterStudents, customClasses, resolvedSchoolId]);

  useEffect(() => {
    if (populatedClasses.length === 0 && emptyCustomClasses.length > 0) {
      setShowEmptyClassesAccordion(true);
    } else if (populatedClasses.length > 0 && emptyCustomClasses.length === 0) {
      setShowEmptyClassesAccordion(false);
    }
  }, [populatedClasses.length, emptyCustomClasses.length]);

  const ALL_CLASSES_OPTION = 'Semua Kelas';

  // Selected State for Form Input: '' = Tahap 1 (Grid Pilih Kelas), '7A'/dst = Tahap 2 (Absen Kelas)
  const [selectedClass, setSelectedClass] = useState<string>(() => {
    return initialClass ? normalizeCanonicalClassName(initialClass) : '';
  });

  useEffect(() => {
    if (initialClass) {
      setSelectedClass(normalizeCanonicalClassName(initialClass));
      setActiveTab('input');
    }
  }, [initialClass]);

  useEffect(() => {
    if (
      selectedClass &&
      selectedClass !== ALL_CLASSES_OPTION &&
      availableClasses.length > 0 &&
      !availableClasses.includes(selectedClass)
    ) {
      const normalized = normalizeCanonicalClassName(selectedClass);
      if (availableClasses.includes(normalized)) {
        setSelectedClass(normalized);
      } else {
        setSelectedClass('');
      }
    }
  }, [availableClasses, selectedClass]);

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const today = new Date();
    const tzOffset = today.getTimezoneOffset() * 60000;
    return new Date(today.getTime() - tzOffset).toISOString().slice(0, 10);
  });

  // State siswa kelas terpilih hasil query langsung Firestore (getDocs, zero onSnapshot, zero limit)
  const [loadedStudents, setLoadedStudents] = useState<Student[]>([]);
  const [loadedTotalCount, setLoadedTotalCount] = useState<number>(0);
  const [hasMoreStudents, setHasMoreStudents] = useState<boolean>(false);
  const [isLoadedAllStudents, setIsLoadedAllStudents] = useState<boolean>(true);
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [, setPageCursors] = useState<Record<number, any>>({});

  // Matrix class students fetched directly from Firestore so counts match Daftar Siswa
  const [matrixClassStudents, setMatrixClassStudents] = useState<Student[]>([]);

  // Reset pagination when class changes
  useEffect(() => {
    setPageNumber(1);
    setPageCursors({});
    setIsLoadedAllStudents(true);
  }, [selectedClass, resolvedSchoolId]);

  // Muat seluruh roster sekolah sekali dari Firestore untuk Grid Daftar Kelas (termasuk sch_20320123 jika sch_20320262)
  useEffect(() => {
    if (!isValidSchoolId(resolvedSchoolId)) {
      setRosterError('schoolId aktif belum valid. Muat ulang halaman atau periksa profil sekolah.');
      setIsLoadingRoster(false);
      return;
    }
    let active = true;
    setIsLoadingRoster(true);
    setRosterError(null);
    fetchAllSchoolStudentsSnapshot(resolvedSchoolId)
      .then((res) => {
        if (!active) return;
        setRosterStudents(res.students);
        setServerTotalStudents(res.totalStudents);
        setRosterError(null);
      })
      .catch((err: any) => {
        if (!active) return;
        console.error('[AbsensiView] Gagal memuat ringkasan kelas:', err);
        if ((students || []).length === 0) {
          setRosterError(err?.message || 'Gagal memuat daftar kelas dari Firestore.');
        } else {
          setRosterError(null);
        }
      })
      .finally(() => {
        if (active) setIsLoadingRoster(false);
      });
    return () => { active = false; };
  }, [resolvedSchoolId, studentsRefreshNonce]);

  const handleQuickAddClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickClassInput.trim()) return;
    setIsSavingQuickClass(true);
    try {
      const { added } = await addSchoolCustomClasses(resolvedSchoolId, quickClassInput, activeCounselor?.name);
      await refreshClasses(true);
      if (added.length > 0) {
        showToast(`Berhasil menambahkan ${added.length} kelas (${added.join(', ')}).`, 'success');
      } else {
        showToast('Semua kelas yang dimasukkan sudah ada di daftar kelas sekolah ini.', 'info');
      }
      setQuickClassInput('');
      setShowQuickAddClassModal(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menambahkan kelas.', 'error');
    } finally {
      setIsSavingQuickClass(false);
    }
  };

  // Muat seluruh siswa untuk kelas terpilih (Tahap 2) — TANPA limit & TIDAK query sebelum kelas dipilih
  useEffect(() => {
    if (!selectedClass) {
      setLoadedStudents([]);
      setLoadedTotalCount(0);
      setHasMoreStudents(false);
      setIsLoadingStudents(false);
      setStudentsError(null);
      return;
    }
    if (!isValidSchoolId(resolvedSchoolId)) {
      setStudentsError('schoolId aktif belum valid. Muat ulang halaman atau periksa profil sekolah.');
      setIsLoadingStudents(false);
      return;
    }
    let active = true;
    setIsLoadingStudents(true);
    setStudentsError(null);

    fetchAllStudentsForAttendance({
      schoolId: resolvedSchoolId,
      classFilter: selectedClass,
      loadAll: true,
    })
      .then((res) => {
        if (!active) return;
        setLoadedStudents(res.items);
        setLoadedTotalCount(res.totalCount);
        setHasMoreStudents(res.hasMore);
        setStudentsError(null);
      })
      .catch((err: any) => {
        if (!active) return;
        console.error('[AbsensiView] Gagal memuat siswa:', err);
        if (effectiveRosterStudents.length === 0) {
          setStudentsError(err?.message || 'Gagal memuat daftar siswa dari Firestore.');
        } else {
          setStudentsError(null);
        }
      })
      .finally(() => {
        if (active) setIsLoadingStudents(false);
      });

    return () => { active = false; };
  }, [resolvedSchoolId, selectedClass, studentsRefreshNonce]);

  const handleLoadAllRemainingStudents = async () => {
    if (isLoadingStudents || !selectedClass) return;
    setIsLoadingStudents(true);
    setStudentsError(null);
    try {
      const res = await fetchAllStudentsForAttendance({
        schoolId: resolvedSchoolId,
        classFilter: selectedClass,
        loadAll: true,
      });
      setLoadedStudents(res.items);
      setLoadedTotalCount(res.totalCount);
      setHasMoreStudents(false);
      setIsLoadedAllStudents(true);
      showToast(`Berhasil memuat semua ${res.items.length} siswa.`, 'success');
    } catch (err: any) {
      setStudentsError(err?.message || 'Gagal memuat semua siswa dari Firestore.');
    } finally {
      setIsLoadingStudents(false);
    }
  };

  // Current records loaded or created for selected class/date
  const [attendanceRecords, setAttendanceRecords] = useState<Record<string, StudentAttendance>>({});

  // Search & Filter state inside Input Form
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AttendanceStatusCode>('ALL');

  const [inputByName, setInputByName] = useState<string>(activeCounselor?.name || 'Guru BK');
  const [inputByRole, setInputByRole] = useState<AttendanceInputRole>(() =>
    resolveDefaultInputRole(activeCounselor?.role, activeRole)
  );
  useEffect(() => {
    if (activeCounselor?.name) setInputByName(activeCounselor.name);
    setInputByRole(resolveDefaultInputRole(activeCounselor?.role, activeRole));
  }, [activeCounselor?.name, activeCounselor?.role, activeRole]);

  // Share Form Absensi Modal State
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [copiedShareLink, setCopiedShareLink] = useState<boolean>(false);
  const absensiShareUrl = useMemo(() => getAbsensiShareUrl(resolvedSchoolId), [resolvedSchoolId]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(absensiShareUrl);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = absensiShareUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedShareLink(true);
    showToast('Link Form Absensi & Jurnal berhasil disalin! Siap dibagikan ke grup WA guru.', 'success');
    setTimeout(() => setCopiedShareLink(false), 3000);
  };

  // Canonical shared `attendances` docs + legacy `bk_attendance_history`
  const [cloudAttendances, setCloudAttendances] = useState<AttendanceDoc[]>([]);
  const [legacyHistory, setLegacyHistory] = useState<ClassAttendanceRecord[]>(() =>
    getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', resolvedSchoolId)
  );

  // Gabungan siswa unik untuk merge history & matrix
  const mergedRosterStudents = useMemo(() => {
    const map = new Map<string, Student>();
    effectiveRosterStudents.forEach((s) => { if (s?.id) map.set(s.id, s); });
    loadedStudents.forEach((s) => { if (s?.id) map.set(s.id, s); });
    matrixClassStudents.forEach((s) => { if (s?.id) map.set(s.id, s); });
    return Array.from(map.values());
  }, [effectiveRosterStudents, loadedStudents, matrixClassStudents]);

  const history = useMemo(() => {
    const merged = mergeAttendancesToClassRecords(cloudAttendances, legacyHistory, mergedRosterStudents);
    return filterAttendanceHistory(merged, activeCounselor as any, activeRole, {
      showAllSchoolStudents: true,
    });
  }, [cloudAttendances, legacyHistory, mergedRosterStudents, activeCounselor, activeRole]);

  const [isCloudSyncing, setIsCloudSyncing] = useState<boolean>(false);

  // One-shot `getDocs` fetch for `attendances` + `bk_attendance_history` (tanpa double fetch & tanpa onSnapshot)
  useEffect(() => {
    if (!isValidSchoolId(resolvedSchoolId)) return;
    let isMounted = true;

    const loadAttendanceDocs = () => {
      fetchSchoolAttendances(resolvedSchoolId)
        .then((docs) => {
          if (isMounted) setCloudAttendances(docs);
        })
        .catch(console.warn);

      fetchCloudAttendance(resolvedSchoolId)
        .then((cloudRecords) => {
          const deletedSet = new Set(getDeletedIds());
          if (isMounted && Array.isArray(cloudRecords)) {
            setLegacyHistory(cloudRecords.filter((h) => h && h.isDeleted !== true && !deletedSet.has(String(h.id))));
          }
        })
        .catch(console.warn);
    };

    loadAttendanceDocs();

    const onLocalAttendanceChange = () => {
      if (isMounted) loadAttendanceDocs();
    };
    window.addEventListener('bk_attendance_history_changed', onLocalAttendanceChange);

    return () => {
      isMounted = false;
      window.removeEventListener('bk_attendance_history_changed', onLocalAttendanceChange);
    };
  }, [resolvedSchoolId]);

  // Manual trigger to pull fresh Firestore data & flush offline writes
  const handleManualCloudRefresh = async () => {
    setIsCloudSyncing(true);
    setStudentsRefreshNonce((n) => n + 1);
    try {
      await flushPendingCloudQueue();
      const [latestShared, latestLegacy] = await Promise.all([
        fetchSchoolAttendances(resolvedSchoolId),
        fetchCloudAttendance(resolvedSchoolId),
      ]);
      if (Array.isArray(latestShared)) {
        setCloudAttendances(latestShared);
      }
      if (Array.isArray(latestLegacy)) {
        const deletedSet = new Set(getDeletedIds());
        setLegacyHistory(latestLegacy.filter((h) => h && h.isDeleted !== true && !deletedSet.has(String(h.id))));
      }
      showToast('Data absensi & daftar siswa berhasil disinkronkan dari Firestore!', 'success');
    } catch {
      showToast('Gagal menyinkronkan data dengan cloud. Periksa koneksi internet.', 'error');
    } finally {
      setIsCloudSyncing(false);
    }
  };

  // Manual restoration of canonical attendance data
  const handleRestoreAttendanceData = () => {
    setShowRestoreAttConfirm(true);
  };

  const executeRestoreAttendanceData = async () => {
    setShowRestoreAttConfirm(false);
    await handleManualCloudRefresh();
  };

  // Selected Detail Modal Record for Inspection
  const [detailModalRecord, setDetailModalRecord] = useState<ClassAttendanceRecord | null>(null);

  // Month & Year state for Matrix View
  const [matrixClass, setMatrixClass] = useState<string>(availableClasses[0] || '');
  const [matrixMonth, setMatrixMonth] = useState<string>(() => {
    const today = new Date();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    return `${today.getFullYear()}-${m}`;
  });

  // Recap Date Range State
  const getFirstDayOfMonth = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = d.getMonth();
    const firstDay = new Date(y, m, 1);
    const tzOffset = firstDay.getTimezoneOffset() * 60000;
    return new Date(firstDay.getTime() - tzOffset).toISOString().slice(0, 10);
  };

  const getTodayDateString = () => {
    const today = new Date();
    const tzOffset = today.getTimezoneOffset() * 60000;
    return new Date(today.getTime() - tzOffset).toISOString().slice(0, 10);
  };

  const [recapStartDate, setRecapStartDate] = useState<string>(() => initialRecapStart || getFirstDayOfMonth());
  const [recapEndDate, setRecapEndDate] = useState<string>(() => initialRecapEnd || getTodayDateString());
  const [recapClass, setRecapClass] = useState<string>(() => initialRecapClass || selectedClass || availableClasses[0] || '');

  // Keep recapClass in sync with selectedClass or availableClasses
  useEffect(() => {
    if (selectedClass && selectedClass !== ALL_CLASSES_OPTION) {
      setRecapClass(selectedClass);
    } else if (availableClasses.length === 0) {
      setRecapClass('');
    } else if (!recapClass || !availableClasses.includes(recapClass)) {
      setRecapClass(availableClasses[0]);
    }
  }, [selectedClass, availableClasses, recapClass]);

  // Keep matrixClass inside availableClasses when filter changes
  useEffect(() => {
    if (availableClasses.length === 0) {
      setMatrixClass('');
    } else if (!matrixClass || !availableClasses.includes(matrixClass)) {
      setMatrixClass(availableClasses[0]);
    }
  }, [availableClasses, matrixClass]);

  // Muat seluruh siswa kelas Matrix langsung dari Firestore saat Tab Matriks dibuka
  useEffect(() => {
    if (activeTab !== 'matrix' || !matrixClass || !isValidSchoolId(resolvedSchoolId)) return;
    let active = true;
    fetchAllStudentsForAttendance({ schoolId: resolvedSchoolId, classFilter: matrixClass })
      .then((res) => {
        if (active) setMatrixClassStudents(res.items);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [activeTab, matrixClass, resolvedSchoolId, studentsRefreshNonce]);

  // Save history directly to Firestore Realtime (optimistic React state + cloud write)
  const saveHistoryToStorage = async (updatedHistory: ClassAttendanceRecord[], singleRecord?: ClassAttendanceRecord) => {
    setLegacyHistory(updatedHistory);

    if (singleRecord && singleRecord.id) {
      saveToFirestore('bk_attendance_history', singleRecord, resolvedSchoolId).catch(console.warn);
    }

    window.dispatchEvent(new CustomEvent('bk_attendance_history_changed', { detail: updatedHistory }));
    if (onAttendanceChanged) {
      onAttendanceChanged();
    }
  };

  // Robust helper to find attendance record matching class and date
  const findMatchingRecord = (classTarget: string, dateTarget: string): ClassAttendanceRecord | undefined => {
    const targetNorm = normalizeClassStr(classTarget);
    const dateNorm = normalizeDateStr(dateTarget);

    return history.find((h: any) => {
      const hClassNorm = normalizeClassStr(h.class || h.className || h.kelas || '');
      const hDateNorm = normalizeDateStr(h.date);
      return hClassNorm === targetNorm && hDateNorm === dateNorm;
    });
  };

  // Check if current selected date already has a saved record
  const currentSavedRecord = useMemo(() => {
    return findMatchingRecord(selectedClass, selectedDate);
  }, [history, selectedClass, selectedDate]);

  // Class students sorted strictly A-Z (gabungan Firestore + effectiveRosterStudents agar tidak pernah kosong)
  const classStudentsSorted = useMemo(() => {
    if (!selectedClass) return [];
    const byId = new Map<string, Student>();
    const isAll = selectedClass === ALL_CLASSES_OPTION;
    const targetNorm = normalizeAttendanceClassKey(selectedClass);

    loadedStudents.forEach((st) => {
      if (st?.id) byId.set(st.id, st);
    });
    effectiveRosterStudents.forEach((st) => {
      if (!st?.id) return;
      if (isAll || normalizeAttendanceClassKey(st.class) === targetNorm) {
        if (!byId.has(st.id)) byId.set(st.id, st);
      }
    });

    return Array.from(byId.values()).sort(compareStudentNamesAZ);
  }, [loadedStudents, effectiveRosterStudents, selectedClass]);

  // Load attendance record when selected class, date, or classStudentsSorted changes
  // Terhubung ketat ke studentId (siswaId) + tanggal sehingga muncul kembali saat tanggal yang sama dibuka lagi
  useEffect(() => {
    const isAll = selectedClass === ALL_CLASSES_OPTION;
    const existingRecord = isAll ? undefined : findMatchingRecord(selectedClass, selectedDate);
    const dateNorm = normalizeDateStr(selectedDate);
    const newRecords: Record<string, StudentAttendance> = {};

    const byStudentIdOnDate = new Map<string, StudentAttendance>();
    const byNisnOnDate = new Map<string, StudentAttendance>();

    history
      .filter((h: any) => normalizeDateStr(h.date) === dateNorm)
      .forEach((h) => {
        (h.records || []).forEach((rec) => {
          if (rec?.studentId) byStudentIdOnDate.set(String(rec.studentId).trim(), rec);
          const recNisn = String((rec as any).nisn || rec.nis || '').trim();
          if (recNisn && recNisn !== '-') byNisnOnDate.set(recNisn, rec);
        });
      });

    // Overlay cloudAttendances langsung berdasarkan (studentId, date) untuk presisi penuh
    cloudAttendances
      .filter((docItem) => !docItem.isDeleted && normalizeAttendanceDateStr(docItem.date) === dateNorm)
      .forEach((docItem) => {
        const sid = String(docItem.studentId || '').trim();
        if (!sid) return;
        const mappedRec: StudentAttendance = {
          studentId: sid,
          studentName: docItem.studentName,
          nisn: (docItem as any).nisn || docItem.nis || '',
          nis: (docItem as any).nisn || docItem.nis || '',
          status: toAttendanceCode(docItem.status),
          notes: docItem.note || '',
          inputBy: docItem.inputBy,
          inputByRole: docItem.inputByRole,
          updatedAt: docItem.updatedAt || docItem.createdAt,
        };
        byStudentIdOnDate.set(sid, mappedRec);
        const docNisn = String(mappedRec.nisn || '').trim();
        if (docNisn && docNisn !== '-') byNisnOnDate.set(docNisn, mappedRec);
      });

    if (existingRecord) {
      existingRecord.records.forEach((rec) => {
        if (rec?.studentId) {
          byStudentIdOnDate.set(String(rec.studentId).trim(), {
            ...rec,
            ...(byStudentIdOnDate.get(String(rec.studentId).trim()) || {}),
          });
        }
      });
    }

    classStudentsSorted.forEach((student) => {
      const stNisn = String(student.nisn || student.nis || '').trim();
      const existing =
        byStudentIdOnDate.get(String(student.id).trim()) ||
        (stNisn && stNisn !== '-' ? byNisnOnDate.get(stNisn) : undefined);

      newRecords[student.id] = existing
        ? {
            ...existing,
            studentId: student.id,
            studentName: existing.studentName || student.name,
            nisn: existing.nisn || student.nisn || student.nis || '',
            nis: existing.nis || student.nisn || student.nis || '',
            class: student.class,
          } as StudentAttendance
        : ({
            studentId: student.id,
            studentName: student.name,
            nisn: student.nisn || student.nis || '',
            nis: student.nisn || student.nis || '',
            class: student.class,
            status: 'H',
            notes: '',
          } as StudentAttendance);
    });

    setAttendanceRecords(newRecords);
    setUndoStack([]);
    setOpenDropdownStudentId(null);
  }, [selectedClass, selectedDate, history, cloudAttendances, classStudentsSorted]);

  const absenNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    const offset = selectedClass === ALL_CLASSES_OPTION && !isLoadedAllStudents ? (pageNumber - 1) * 50 : 0;
    classStudentsSorted.forEach((st, idx) => {
      map.set(st.id, offset + idx + 1);
    });
    return map;
  }, [classStudentsSorted, selectedClass, isLoadedAllStudents, pageNumber]);

  // Filter students matching the selected class + search query + status filter (preserving A-Z attendance order)
  const filteredStudents = useMemo(() => {
    let result = classStudentsSorted;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (s) =>
          s &&
          (String(s.name || '').toLowerCase().includes(q) ||
            String(s.nis ?? '').toLowerCase().includes(q) ||
            String(s.nisn ?? '').toLowerCase().includes(q))
      );
    }

    if (statusFilter !== 'ALL') {
      result = result.filter((s) => {
        const rec = attendanceRecords[s.id];
        return rec && rec.status === statusFilter;
      });
    }

    return result;
  }, [classStudentsSorted, searchQuery, statusFilter, attendanceRecords]);

  // Set single student status + push undo snapshot
  const handleSetStatus = (studentId: string, status: AttendanceStatusCode, customLabel?: string) => {
    setAttendanceRecords((prev) => {
      const record = prev[studentId];
      if (!record || record.status === status) return prev;
      setUndoStack((stack) => [
        ...stack.slice(-19),
        {
          snapshot: { ...prev },
          label: customLabel || `${record.studentName}: ${STATUS_META[record.status].label} → ${STATUS_META[status].label}`,
        },
      ]);
      return {
        ...prev,
        [studentId]: {
          ...record,
          status,
        },
      };
    });
  };

  // Cara 1 - Tap Nama: siklus H -> T -> S -> I -> A -> H
  const handleTapNameCycle = (student: Student) => {
    if (swipeTriggeredRef.current) {
      swipeTriggeredRef.current = false;
      return;
    }
    const currentStatus: AttendanceStatusCode = attendanceRecords[student.id]?.status || 'H';
    const nextMap: Record<AttendanceStatusCode, AttendanceStatusCode> = {
      H: 'T',
      T: 'S',
      S: 'I',
      I: 'A',
      A: 'H',
    };
    handleSetStatus(student.id, nextMap[currentStatus]);
  };

  // Undo last status change (single or bulk)
  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setAttendanceRecords(last.snapshot);
    setUndoStack((prev) => prev.slice(0, -1));
    showToast(`Dibatalkan: ${last.label}`, 'info');
  };

  // Set single student notes/remarks
  const handleSetNotes = (studentId: string, notes: string) => {
    setAttendanceRecords((prev) => {
      const record = prev[studentId];
      if (!record) return prev;
      return {
        ...prev,
        [studentId]: {
          ...record,
          notes,
        },
      };
    });
  };

  // Bulk actions with Undo support
  const handleBulkSetStatus = (status: AttendanceStatusCode) => {
    setAttendanceRecords((prev) => {
      setUndoStack((stack) => [
        ...stack.slice(-19),
        {
          snapshot: { ...prev },
          label: `Tandai semua ${STATUS_META[status].label}`,
        },
      ]);
      const updated = { ...prev };
      Object.keys(updated).forEach((id) => {
        updated[id] = {
          ...updated[id],
          status,
        };
      });
      return updated;
    });
  };

  // Swipe handlers (Cara 3: Geser kanan = Hadir, Geser kiri = Alpa)
  const startSwipe = (studentId: string, clientX: number, clientY: number) => {
    swipeTriggeredRef.current = false;
    setSwipeState({
      studentId,
      startX: clientX,
      startY: clientY,
      deltaX: 0,
      isHorizontal: null,
    });
  };

  const moveSwipe = (studentId: string, clientX: number, clientY: number) => {
    setSwipeState((prev) => {
      if (!prev || prev.studentId !== studentId) return prev;
      const dx = clientX - prev.startX;
      const dy = clientY - prev.startY;
      let isHoriz = prev.isHorizontal;
      if (isHoriz === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        isHoriz = Math.abs(dx) > Math.abs(dy) * 1.25;
      }
      if (!isHoriz) {
        return { ...prev, isHorizontal: false, deltaX: 0 };
      }
      const clamped = Math.max(-85, Math.min(85, dx));
      return { ...prev, isHorizontal: true, deltaX: clamped };
    });
  };

  const endSwipe = (student: Student) => {
    setSwipeState((prev) => {
      if (!prev || prev.studentId !== student.id) return null;
      if (prev.isHorizontal) {
        if (prev.deltaX >= 52) {
          swipeTriggeredRef.current = true;
          handleSetStatus(student.id, 'H', `${student.name}: Geser kanan → HADIR`);
          showToast(`${student.name}: HADIR`, 'success');
        } else if (prev.deltaX <= -52) {
          swipeTriggeredRef.current = true;
          handleSetStatus(student.id, 'A', `${student.name}: Geser kiri → ALPA`);
          showToast(`${student.name}: ALPA`, 'info');
        }
      }
      return null;
    });
  };

  // Open Save confirmation modal first
  const handleRequestSaveAttendance = () => {
    const recordsArray = Object.values(attendanceRecords) as StudentAttendance[];
    if (recordsArray.length === 0) return;
    setSyncAlpaOnConfirm(autoSyncAlpa);
    setShowSaveConfirmModal(true);
  };

  // Confirmed Save/Submit attendance record -> write directly to canonical `attendances` + mirror
  const handleConfirmSaveAttendance = async () => {
    const activeSid = resolvedSchoolId;
    if (!isValidSchoolId(activeSid)) {
      showToast('Gagal: schoolId aktif belum valid', 'error');
      return;
    }
    const rawRecordsArray = Object.values(attendanceRecords) as StudentAttendance[];
    if (rawRecordsArray.length === 0) return;

    const studentById = new Map(classStudentsSorted.map((st) => [st.id, st]));
    const recordsArray = rawRecordsArray.map((rec) => {
      const st = studentById.get(rec.studentId);
      const cleanNisn = String(rec.nisn || st?.nisn || rec.nis || st?.nis || '').trim();
      const recClass = String((rec as any).class || st?.class || (selectedClass === ALL_CLASSES_OPTION ? '' : selectedClass)).trim();
      return {
        ...rec,
        nisn: cleanNisn,
        nis: cleanNisn,
        class: recClass,
        schoolId: activeSid,
      };
    });

    setIsSaving(true);
    try {
      const targetNorm = normalizeClassStr(selectedClass);
      const dateNorm = normalizeDateStr(selectedDate);
      const recordId = `att-${selectedClass.replace(/\s+/g, '-').toLowerCase()}-${selectedDate}`;
      const d = new Date();
      const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} WIB`;
      const timestampLabel = `${formatIndonesianDate(d.toISOString().split('T')[0])}, ${timeStr}`;
      const cleanInputBy = inputByName.trim() || activeCounselor?.name || 'Guru BK';
      const stamp = buildSchoolStamp({ ok: true, schoolId: activeSid, npsn: getSchoolConfig(activeSid).npsn || '20320262', schoolName: getSchoolConfig(activeSid).schoolName || 'SMP N 2 Susukan' } as any, cleanInputBy);

      // 1. Write all student docs to single shared Firestore collection `attendances` (selalu pakai schoolId aktif + nisn + tanggal + kelas + status)
      const savedDocs = await saveClassAttendancesToCloud({
        schoolId: activeSid,
        date: selectedDate,
        classId: selectedClass === ALL_CLASSES_OPTION ? '' : selectedClass,
        records: recordsArray,
        inputBy: cleanInputBy,
        inputByRole,
      });

      // Optimistically reflect saved `attendances` in local state immediately
      setCloudAttendances((prev) => {
        const byId = new Map(prev.map((docItem) => [docItem.id, docItem]));
        savedDocs.forEach((docItem) => byId.set(docItem.id, docItem));
        return Array.from(byId.values());
      });

      // 2. Mirror grouped record to `bk_attendance_history` for backward compatibility
      const newRecord: ClassAttendanceRecord = {
        ...stamp,
        id: recordId,
        class: selectedClass,
        date: selectedDate,
        records: recordsArray.map((r) => ({
          ...r,
          inputBy: cleanInputBy,
          inputByRole,
          updatedAt: d.toISOString(),
        })),
        updatedAt: timestampLabel,
        submittedBy: cleanInputBy,
        inputBy: cleanInputBy,
        inputByRole,
        lastUpdatedIso: d.toISOString(),
      };

      const existingIndex = legacyHistory.findIndex((h: any) => {
        return (
          h.id === recordId ||
          (normalizeClassStr(h.class || h.className || h.kelas || '') === targetNorm &&
            normalizeDateStr(h.date) === dateNorm)
        );
      });

      let updatedHistory = [...legacyHistory];
      if (existingIndex > -1) {
        updatedHistory[existingIndex] = newRecord;
      } else {
        updatedHistory = [newRecord, ...updatedHistory];
      }

      await saveHistoryToStorage(updatedHistory, newRecord);

      let syncedCount = 0;
      if (syncAlpaOnConfirm && onSyncAttendanceViolations) {
        const alpaRecords = recordsArray.filter((r) => r.status === 'A');
        if (alpaRecords.length > 0) {
          syncedCount = onSyncAttendanceViolations(
            alpaRecords,
            selectedDate,
            selectedClass,
            alpaPointWeight
          );
        }
      }

      const sick = recordsArray.filter((r) => r.status === 'S').length;
      const izin = recordsArray.filter((r) => r.status === 'I').length;
      const alpa = recordsArray.filter((r) => r.status === 'A').length;
      const terlambat = recordsArray.filter((r) => r.status === 'T').length;

      const description = `Mengisi absensi harian ${selectedClass} tanggal ${formatIndonesianDate(selectedDate)} (${cleanInputBy} - ${inputByRole}). (Terlambat: ${terlambat}, Sakit: ${sick}, Izin: ${izin}, Alpa: ${alpa})`;
      onAddActivityLog(
        `Absensi Harian ${selectedClass}`,
        description,
        'Semua Siswa',
        selectedClass,
        'attendance'
      );

      flushPendingCloudQueue().catch(console.warn);

      setShowSaveConfirmModal(false);
      if (syncedCount > 0) {
        showToast(`Absensi ${selectedClass} (${formatIndonesianDate(selectedDate)}) tersimpan ke koleksi attendances! (+${syncedCount} Alpa masuk Pembinaan)`, 'success');
      } else {
        showToast(`Absensi ${selectedClass} (${formatIndonesianDate(selectedDate)}) berhasil disimpan!`, 'success');
      }
    } catch (err: any) {
      console.error('Save attendance failed:', err);
      showToast(err?.message || 'Gagal menyimpan absensi ke Cloud Firestore.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Delete history item (soft delete in `attendances` + `bk_attendance_history`)
  const handleDeleteHistory = (recordId: string) => {
    setPendingDeleteRecordId(recordId);
  };

  const executeDeleteHistory = async (recordId: string) => {
    setPendingDeleteRecordId(null);
    if (!isValidDeleteId(recordId)) {
      showToast('Gagal: ID arsip absensi tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const targetRecord = history.find((h) => h.id === recordId);
    const res = safeFilterSingleDelete(legacyHistory, recordId);
    if (res.ok) {
      await saveHistoryToStorage(res.next);
    }
    registerDeletedId(recordId);

    if (targetRecord) {
      await softDeleteClassAttendancesInCloud(
        resolvedSchoolId,
        targetRecord.date,
        targetRecord.class,
        activeCounselor?.name || 'Guru BK'
      ).catch(console.warn);
      setCloudAttendances((prev) =>
        prev.filter(
          (d) =>
            !(
              normalizeDateStr(d.date) === normalizeDateStr(targetRecord.date) &&
              normalizeClassStr(d.className || d.classId) === normalizeClassStr(targetRecord.class)
            )
        )
      );
    }

    await softDeleteFromFirestore('bk_attendance_history', targetRecord || recordId, {
      customSchoolId: resolvedSchoolId,
      deletedBy: activeCounselor?.name || 'Guru BK',
      deletedReason: 'Dihapus dari riwayat absensi',
      entityType: 'Absensi',
      nama: targetRecord ? `${targetRecord.class} (${targetRecord.date})` : recordId,
      kelas: targetRecord?.class || '',
    });
    if (detailModalRecord && detailModalRecord.id === recordId) {
      setDetailModalRecord(null);
    }
    showToast('Arsip absensi dihapus dan dipindahkan ke Sampah', 'info');
  };

  // Quick statistics for current selection
  const stats = useMemo(() => {
    const total = classStudentsSorted.length;
    if (total === 0) return { H: 0, T: 0, S: 0, I: 0, A: 0, percent: 0, total: 0 };

    const recordsArray = Object.values(attendanceRecords) as StudentAttendance[];
    const H = recordsArray.filter((r) => r.status === 'H').length;
    const T = recordsArray.filter((r) => r.status === 'T').length;
    const S = recordsArray.filter((r) => r.status === 'S').length;
    const I = recordsArray.filter((r) => r.status === 'I').length;
    const A = recordsArray.filter((r) => r.status === 'A').length;
    const percent = Math.round(((H + T) / total) * 100);

    return { H, T, S, I, A, percent, total };
  }, [attendanceRecords, classStudentsSorted]);

  // Download PDF Recap Trigger
  const handleDownloadRecap = () => {
    const recordsInRange = history.filter(
      (h) => normalizeClassStr(h.class) === normalizeClassStr(recapClass) && h.date >= recapStartDate && h.date <= recapEndDate
    );
    if (recordsInRange.length === 0) {
      showToast(`Belum ada data absensi tercatat untuk ${recapClass} pada rentang tanggal ${recapStartDate} s.d ${recapEndDate}`, 'error');
      return;
    }

    downloadAttendanceRecapPDF(
      recapClass,
      recapStartDate,
      recapEndDate,
      mergedRosterStudents,
      history
    );
  };

  // Matrix View Calculations
  const matrixData = useMemo(() => {
    const monthRecords = history.filter(
      (h) => normalizeClassStr(h.class) === normalizeClassStr(matrixClass) && h.date.startsWith(matrixMonth)
    );

    // Get sorted unique dates in this month
    const datesRecorded = Array.from(new Set(monthRecords.map((h) => h.date))).sort();

    // Map by studentId -> date -> StudentAttendance (gunakan hasil query Firestore kelas matriks atau roster)
    const studentClassList = matrixClassStudents.length > 0
      ? [...matrixClassStudents].sort(compareStudentNamesAZ)
      : effectiveRosterStudents
          .filter((s) => normalizeClassStr(s.class) === normalizeClassStr(matrixClass))
          .sort(compareStudentNamesAZ);

    const studentMap: Record<string, {
      student: Student;
      recordsByDate: Record<string, StudentAttendance | undefined>;
      totalH: number;
      totalT: number;
      totalS: number;
      totalI: number;
      totalA: number;
      percent: number;
    }> = {};

    studentClassList.forEach((st) => {
      studentMap[st.id] = {
        student: st,
        recordsByDate: {},
        totalH: 0,
        totalT: 0,
        totalS: 0,
        totalI: 0,
        totalA: 0,
        percent: 0,
      };
    });

    monthRecords.forEach((m) => {
      m.records.forEach((r) => {
        if (studentMap[r.studentId]) {
          studentMap[r.studentId].recordsByDate[m.date] = r;
          if (r.status === 'H') studentMap[r.studentId].totalH += 1;
          if (r.status === 'T') studentMap[r.studentId].totalT += 1;
          if (r.status === 'S') studentMap[r.studentId].totalS += 1;
          if (r.status === 'I') studentMap[r.studentId].totalI += 1;
          if (r.status === 'A') studentMap[r.studentId].totalA += 1;
        }
      });
    });

    // Calculate percentage per student
    const totalDaysCount = datesRecorded.length;
    Object.values(studentMap).forEach((item) => {
      if (totalDaysCount > 0) {
        item.percent = Math.round(((item.totalH + item.totalT) / totalDaysCount) * 100);
      } else {
        item.percent = 100;
      }
    });

    // High Risk / Frequent Absentees (S/I/A/T >= 3 or A >= 2)
    const alertStudents = Object.values(studentMap).filter(
      (item) => item.totalA >= 2 || (item.totalS + item.totalI + item.totalA + item.totalT) >= 3
    );

    return {
      monthRecords,
      datesRecorded,
      studentClassList,
      studentMap,
      totalDaysCount,
      alertStudents,
    };
  }, [history, matrixClass, matrixMonth, effectiveRosterStudents, matrixClassStudents]);

  if (embeddedRecapOnly) {
    return (
      <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
        <div>
          <h3 className="text-[16px] font-extrabold text-[#141418]">
            Rekapitulasi Absensi Siap Cetak (PDF)
          </h3>
          <p className="text-[12px] text-[#52525B] font-medium mt-0.5 leading-relaxed">
            Unduh berkas PDF resmi rekap kehadiran siswa per kelas dan rentang tanggal untuk arsip sekolah atau rapat Wali Murid.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-[10.5px] font-extrabold text-[#52525B] uppercase tracking-wider block">
              Kelas Target
            </label>
            <select
              value={recapClass}
              onChange={(e) => setRecapClass(e.target.value)}
              className="w-full text-xs bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] rounded-xl py-2.5 px-3 font-extrabold focus:outline-none cursor-pointer"
            >
              {availableClasses.length === 0 ? (
                <option value="">Belum ada kelas di sekolah ini</option>
              ) : (
                availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] font-extrabold text-[#52525B] uppercase tracking-wider block">
              Mulai Tanggal
            </label>
            <input
              type="date"
              value={recapStartDate}
              onChange={(e) => setRecapStartDate(e.target.value)}
              className="w-full text-xs bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] rounded-xl py-2.5 px-3 font-extrabold focus:outline-none cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] font-extrabold text-[#52525B] uppercase tracking-wider block">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={recapEndDate}
              onChange={(e) => setRecapEndDate(e.target.value)}
              className="w-full text-xs bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] rounded-xl py-2.5 px-3 font-extrabold focus:outline-none cursor-pointer"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t-2 border-[#141418]/10">
          <button
            type="button"
            onClick={handleDownloadRecap}
            className="px-5 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold text-xs rounded-xl flex items-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Unduh Rekap PDF</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-[110px] md:pb-8">
      {/* Header Ringkas + Tombol Bagikan Form Absensi + Tab (Input / Matriks / Riwayat) */}
      <div className="neo-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <span className="inline-block font-mono text-[9px] font-bold uppercase tracking-[0.06em] text-[#05603A] bg-[#E7FBF0] border-[1.3px] border-[#141418] px-2 py-0.5 rounded-full">
              Presensi Harian
            </span>
            <h1 className="font-display text-[19px] font-extrabold text-[#141418] mt-1 leading-tight tracking-[-0.02em]">
              Absensi Siswa Harian
            </h1>
            <p className="text-[11.5px] font-medium text-[#52525B] mt-0.5">
              {getSchoolConfig(resolvedSchoolId).schoolName} &bull;{' '}
              {selectedClass ? `Kelas ${selectedClass}` : 'Pilih Kelas'} &bull;{' '}
              {formatIndonesianDate(selectedDate)}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenPusatBerkas && (
              <button
                type="button"
                onClick={() =>
                  onOpenPusatBerkas({
                    docId: 'rekap-absensi-kelas',
                    className:
                      selectedClass && selectedClass !== ALL_CLASSES_OPTION
                        ? selectedClass
                        : recapClass || undefined,
                    startDate: recapStartDate,
                    endDate: recapEndDate,
                  })
                }
                className="neo-btn-sm px-2.5 py-2 bg-[#FAF9F5] text-[#141418] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                title="Cetak Rekap Absensi di Dokumen BK"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleManualCloudRefresh}
              disabled={isCloudSyncing}
              className="neo-btn-sm px-2.5 py-2 bg-[#FAF9F5] text-[#141418] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
              title="Sinkronkan data absensi dengan Cloud"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCloudSyncing ? 'animate-spin' : ''}`} />
              <span>{isCloudSyncing ? '...' : 'Sync'}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowShareModal(true)}
          className="neo-btn w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#00C875] text-[#141418] text-[13px] font-extrabold"
        >
          <Share2 className="w-4 h-4 shrink-0" strokeWidth={2.4} />
          <span>Bagikan Form Absensi</span>
        </button>

        <div className="grid grid-cols-3 gap-1 bg-[#ECEAE2] border-[1.6px] border-[#141418] p-1 rounded-[12px]">
          <button
            type="button"
            onClick={() => setActiveTab('input')}
            className={`relative min-h-[36px] px-1.5 py-1.5 rounded-[9px] text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'input'
                ? 'text-[#141418]'
                : 'text-[#52525B] hover:text-[#141418]'
            }`}
          >
            {activeTab === 'input' && (
              <motion.span
                layoutId="absensi-tab-morph"
                transition={SHAPE_MORPH_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-[9px] bg-[#FFC224] border-[1.5px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418]"
              />
            )}
            <span className="relative z-10">Input</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('matrix')}
            className={`relative min-h-[36px] px-1.5 py-1.5 rounded-[9px] text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1 ${
              activeTab === 'matrix'
                ? 'text-[#141418]'
                : 'text-[#52525B] hover:text-[#141418]'
            }`}
          >
            {activeTab === 'matrix' && (
              <motion.span
                layoutId="absensi-tab-morph"
                transition={SHAPE_MORPH_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-[9px] bg-[#FFC224] border-[1.5px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418]"
              />
            )}
            <span className="relative z-10">Matriks</span>
            {matrixData.alertStudents.length > 0 && (
              <span className="relative z-10 w-2 h-2 rounded-full bg-[#FF5C35] border border-[#141418] shrink-0" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`relative min-h-[36px] px-1.5 py-1.5 rounded-[9px] text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'history'
                ? 'text-[#141418]'
                : 'text-[#52525B] hover:text-[#141418]'
            }`}
          >
            {activeTab === 'history' && (
              <motion.span
                layoutId="absensi-tab-morph"
                transition={SHAPE_MORPH_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-[9px] bg-[#FFC224] border-[1.5px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418]"
              />
            )}
            <span className="relative z-10">Riwayat</span>
          </button>
        </div>
      </div>

      {/* TAB 1: INPUT ABSENSI HARIAN (2 TAHAP: GRID PILIH KELAS -> ABSENSI KELAS) */}
      {activeTab === 'input' && !selectedClass && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#bcc9c6]/40 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#0b1c30]">Pilih Kelas untuk Absensi</h2>
                <p className="text-xs text-[#3d4947] font-medium mt-0.5">
                  Klik salah satu kelas untuk mulai mengisi absensi tanggal {formatIndonesianDate(selectedDate)}
                  {effectiveTotalStudents > 0 ? ` • Total ${effectiveTotalStudents} Siswa` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="text-xs bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl py-2 px-3 font-extrabold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40 cursor-pointer"
                />
                {effectiveTotalStudents > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedClass(ALL_CLASSES_OPTION)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#FFF5D6] border-[1.5px] border-[#141418] rounded-xl text-xs font-extrabold text-[#141418] cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Semua ({effectiveTotalStudents})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStudentsRefreshNonce((n) => n + 1)}
                  disabled={isLoadingRoster}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#f8faf9] hover:bg-gray-100 border border-[#bcc9c6]/60 rounded-xl text-xs font-bold text-[#00685f] cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRoster ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {(isLoadingRoster || isLoadingClasses) && populatedClasses.length === 0 && emptyCustomClasses.length === 0 ? (
              <div className="py-12 text-center text-[#3d4947] space-y-2">
                <RefreshCw className="w-7 h-7 mx-auto text-[#00685f] animate-spin" />
                <p className="text-sm font-extrabold text-[#0b1c30]">Memuat daftar kelas...</p>
                <p className="text-xs">Mengambil data siswa &amp; pengaturan kelas sekolah.</p>
              </div>
            ) : rosterError && populatedClasses.length === 0 && emptyCustomClasses.length === 0 ? (
              <div className="p-8 text-center space-y-3 bg-rose-50/60 rounded-2xl border border-rose-200/70">
                <AlertTriangle className="w-8 h-8 mx-auto text-rose-600" />
                <p className="text-sm font-extrabold text-rose-900">Gagal memuat daftar kelas</p>
                <p className="text-xs text-rose-800 max-w-md mx-auto">{rosterError}</p>
                <button
                  type="button"
                  onClick={() => setStudentsRefreshNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Coba Lagi</span>
                </button>
              </div>
            ) : populatedClasses.length === 0 && emptyCustomClasses.length === 0 ? (
              <div className="rounded-[20px] border-[2px] border-dashed border-[#141418]/25 bg-[#FAF9F5] p-6 sm:p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#FFF5D6] border-[1.8px] border-[#141418] text-[#141418] flex items-center justify-center mx-auto shadow-[2px_2px_0px_#141418]">
                  <Users className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-[#141418]">
                    Belum ada data siswa di sekolah ini.
                  </h3>
                  <p className="text-xs text-[#52525B] max-w-md mx-auto leading-relaxed">
                    Daftar kelas akan muncul otomatis dari data siswa sekolah Anda atau dari kelas yang dibuat admin di Pengaturan Kelas.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenDataSiswaAction) onOpenDataSiswaAction('import');
                      else showToast('Buka menu Data Siswa untuk import siswa dari Excel/CSV.', 'info');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import Siswa dari Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isUserAdmin) {
                        setShowQuickAddClassModal(true);
                      } else if (onOpenPengaturanKelas) {
                        onOpenPengaturanKelas();
                      } else {
                        showToast('Hanya Admin Sekolah yang dapat menambah kelas di Pengaturan Kelas.', 'info');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#FFC224] hover:bg-[#ffd052] text-[#141418] text-xs font-extrabold border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Kelas</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenDataSiswaAction) onOpenDataSiswaAction('add-student');
                      else showToast('Buka menu Data Siswa untuk menambah siswa manual.', 'info');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-gray-50 text-[#141418] text-xs font-extrabold border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Tambah Siswa Manual</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {populatedClasses.length > 0 && (
                  <div className="grid grid-cols-3 gap-2.5">
                    {populatedClasses.map((cls) => {
                      const savedRec = findMatchingRecord(cls.label, selectedDate);
                      return (
                        <button
                          key={cls.key}
                          type="button"
                          onClick={() => setSelectedClass(cls.label)}
                          className={`rounded-[16px] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] p-2.5 text-left transition-all cursor-pointer flex flex-col justify-between min-h-[96px] active:translate-y-[2px] active:shadow-none ${
                            savedRec ? 'bg-[#E7FBF0]' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1 w-full">
                            <span
                              className="text-[20px] font-extrabold tracking-tight leading-none text-[#141418]"
                              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                            >
                              {cls.label}
                            </span>
                            {savedRec ? (
                              <span className="font-mono text-[8.5px] font-bold px-1.5 py-0.5 rounded-full bg-[#00C875] text-[#141418] border border-[#141418] shrink-0">
                                OK
                              </span>
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[#141418] shrink-0 mt-0.5 stroke-[2.5]" />
                            )}
                          </div>

                          <div className="space-y-0.5 mt-2">
                            <p className="font-mono text-[10.5px] font-bold tabular-nums text-[#141418]">
                              {cls.total} Siswa
                            </p>
                            <p className="font-mono text-[9.5px] font-bold text-[#52525B] tabular-nums whitespace-nowrap">
                              L:{cls.male} P:{cls.female}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {emptyCustomClasses.length > 0 && (
                  <div className="rounded-2xl border border-[#bcc9c6]/60 bg-[#FAF9F5] p-3 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowEmptyClassesAccordion((prev) => !prev)}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-[#141418]">
                          Kelas Belum Terisi ({emptyCustomClasses.length})
                        </span>
                        <span className="text-[10px] font-semibold text-[#52525B]">
                          Dibuat admin &bull; klik untuk buka/lipat
                        </span>
                      </div>
                      {showEmptyClassesAccordion ? (
                        <ChevronUp className="w-4 h-4 text-[#141418] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#141418] shrink-0" />
                      )}
                    </button>

                    {showEmptyClassesAccordion && (
                      <div className="grid grid-cols-3 gap-2.5 pt-1">
                        {emptyCustomClasses.map((cls) => (
                          <button
                            key={cls.key}
                            type="button"
                            onClick={() => setSelectedClass(cls.label)}
                            className="rounded-[16px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] p-2.5 text-left transition-all cursor-pointer flex flex-col justify-between min-h-[86px] bg-[#FFFBF0] active:translate-y-[1.5px] active:shadow-none"
                          >
                            <div className="flex items-start justify-between gap-1 w-full">
                              <span
                                className="text-[18px] font-extrabold tracking-tight leading-none text-[#7A5300]"
                                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                              >
                                {cls.label}
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#7A5300] shrink-0 mt-0.5 stroke-[2.5]" />
                            </div>
                            <div className="space-y-0.5 mt-2">
                              <p className="font-mono text-[10px] font-bold tabular-nums text-[#7A5300]">
                                0 Siswa
                              </p>
                              <p className="font-mono text-[9px] font-bold text-[#52525B] tabular-nums whitespace-nowrap">
                                L:0 P:0
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Tambah Kelas Cepat untuk Admin Sekolah */}
      {showQuickAddClassModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0b1c30]/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isSavingQuickClass && setShowQuickAddClassModal(false)}
        >
          <form
            onSubmit={handleQuickAddClassSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-md p-5 border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#141418]">Tambah Kelas Sekolah</h3>
                <p className="text-xs text-[#52525B] mt-0.5">
                  Format kelas konsisten: 7A, 8B, 9C. Bisa sekaligus rentang seperti 7A-7D.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingQuickClass}
                onClick={() => setShowQuickAddClassModal(false)}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-extrabold text-[#141418] block">
                Nama atau Rentang Kelas
              </label>
              <input
                type="text"
                required
                autoFocus
                value={quickClassInput}
                onChange={(e) => setQuickClassInput(e.target.value)}
                placeholder="Contoh: 7A atau 7A-7D, 8A-8D"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F5] border border-[#141418]/30 text-sm font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
              {onOpenPengaturanKelas && (
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickAddClassModal(false);
                    onOpenPengaturanKelas();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Pengaturan Kelas</span>
                </button>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isSavingQuickClass}
                  onClick={() => setShowQuickAddClassModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingQuickClass}
                  className="px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {isSavingQuickClass ? 'Menyimpan...' : 'Simpan Kelas'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'input' && Boolean(selectedClass) && (
        <div className="space-y-4">
          {/* Bar Kembali ke Daftar Kelas + Judul Kelas */}
          <div className="bg-white rounded-2xl p-4 border border-[#bcc9c6]/40 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedClass('');
                  setSearchQuery('');
                  setStatusFilter('ALL');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#f8faf9] hover:bg-[#e6f4f1] border border-[#bcc9c6]/60 text-xs font-extrabold text-[#00685f] cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali ke Daftar Kelas</span>
              </button>
              <div>
                <h2 className="text-base sm:text-lg font-black text-[#0b1c30] tracking-tight">
                  {selectedClass === ALL_CLASSES_OPTION ? 'Semua Kelas' : `Kelas ${selectedClass}`} - {classStudentsSorted.length} Siswa
                </h2>
                <p className="text-[11px] font-semibold text-[#3d4947]">
                  Tanggal {formatIndonesianDate(selectedDate)} &bull; Urutan A-Z &bull; Kunci NISN
                </p>
              </div>
            </div>
          </div>

          {/* Panel Pilih Kelas Target, Tanggal, Petugas & Peran */}
          <div className="bg-white rounded-2xl p-4 border border-[#bcc9c6]/40 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-[11px] font-extrabold text-[#3d4947] uppercase tracking-wider block">
                Ganti Kelas
              </label>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full text-xs bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl py-2.5 px-3 font-extrabold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40 cursor-pointer"
              >
                <option value={ALL_CLASSES_OPTION}>
                  Semua Kelas ({effectiveTotalStudents} Siswa)
                </option>
                {allClasses.map((cls) => (
                  <option key={cls.key} value={cls.label}>
                    Kelas {cls.label} ({cls.total} Siswa)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-extrabold text-[#3d4947] uppercase tracking-wider block">
                Tanggal Absensi
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full text-xs bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl py-2.5 px-3 font-extrabold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-extrabold text-[#3d4947] uppercase tracking-wider block">
                Peran Penginput
              </label>
              <select
                value={inputByRole}
                onChange={(e) => setInputByRole(e.target.value as AttendanceInputRole)}
                className="w-full text-xs bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl py-2.5 px-3 font-extrabold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40 cursor-pointer"
              >
                {ATTENDANCE_ROLE_OPTIONS.map((roleOpt) => (
                  <option key={roleOpt} value={roleOpt}>
                    {roleOpt}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-[#f8faf9] border border-[#bcc9c6]/40 rounded-xl p-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-[#e6f4f1] text-[#00685f] flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] uppercase font-bold text-[#3d4947]">Nama Penginput</p>
                  <input
                    type="text"
                    value={inputByName}
                    onChange={(e) => setInputByName(e.target.value)}
                    placeholder="Nama petugas..."
                    className="w-full text-xs font-extrabold text-[#0b1c30] bg-transparent focus:outline-none truncate"
                  />
                </div>
              </div>
              <span className="text-xs font-extrabold text-[#00685f] shrink-0">
                {stats.total} Siswa
              </span>
            </div>
          </div>

          {/* 5 Kotak Status (HADIR / TERLAMBAT / SAKIT / IZIN / ALPA) */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'H' ? 'ALL' : 'H')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                statusFilter === 'H'
                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                  : 'bg-white hover:bg-emerald-50/40 border-[#bcc9c6]/40 text-[#0b1c30]'
              }`}
            >
              <p className={`text-[11px] font-black uppercase tracking-wider ${statusFilter === 'H' ? 'text-emerald-100' : 'text-emerald-700'}`}>
                HADIR
              </p>
              <p className="text-2xl font-black mt-1 tabular-nums">{stats.H}</p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'T' ? 'ALL' : 'T')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                statusFilter === 'T'
                  ? 'bg-orange-500 text-white border-orange-600 shadow-sm'
                  : 'bg-white hover:bg-orange-50/40 border-[#bcc9c6]/40 text-[#0b1c30]'
              }`}
            >
              <p className={`text-[11px] font-black uppercase tracking-wider ${statusFilter === 'T' ? 'text-orange-100' : 'text-orange-700'}`}>
                TERLAMBAT
              </p>
              <p className="text-2xl font-black mt-1 tabular-nums">{stats.T}</p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'S' ? 'ALL' : 'S')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                statusFilter === 'S'
                  ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                  : 'bg-white hover:bg-amber-50/40 border-[#bcc9c6]/40 text-[#0b1c30]'
              }`}
            >
              <p className={`text-[11px] font-black uppercase tracking-wider ${statusFilter === 'S' ? 'text-amber-100' : 'text-amber-700'}`}>
                SAKIT
              </p>
              <p className="text-2xl font-black mt-1 tabular-nums">{stats.S}</p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'I' ? 'ALL' : 'I')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                statusFilter === 'I'
                  ? 'bg-blue-600 text-white border-blue-700 shadow-sm'
                  : 'bg-white hover:bg-blue-50/40 border-[#bcc9c6]/40 text-[#0b1c30]'
              }`}
            >
              <p className={`text-[11px] font-black uppercase tracking-wider ${statusFilter === 'I' ? 'text-blue-100' : 'text-blue-700'}`}>
                IZIN
              </p>
              <p className="text-2xl font-black mt-1 tabular-nums">{stats.I}</p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'A' ? 'ALL' : 'A')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer col-span-2 sm:col-span-1 ${
                statusFilter === 'A'
                  ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                  : 'bg-white hover:bg-rose-50/40 border-[#bcc9c6]/40 text-[#0b1c30]'
              }`}
            >
              <p className={`text-[11px] font-black uppercase tracking-wider ${statusFilter === 'A' ? 'text-rose-100' : 'text-rose-700'}`}>
                ALPA
              </p>
              <p className="text-2xl font-black mt-1 tabular-nums">{stats.A}</p>
            </button>
          </div>

          {currentSavedRecord && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <span className="font-semibold">
                Absensi {selectedClass} ({formatIndonesianDate(selectedDate)}) sudah tercatat &bull; Diinput terakhir oleh{' '}
                <strong>{currentSavedRecord.inputBy || currentSavedRecord.submittedBy}</strong>
                {currentSavedRecord.inputByRole ? ` (${currentSavedRecord.inputByRole})` : ''} pada {currentSavedRecord.updatedAt}.
              </span>
              <span className="font-extrabold px-2 py-0.5 bg-amber-100 rounded-lg shrink-0">Mode Koreksi / Edit</span>
            </div>
          )}

          {/* Pencarian Live + Hint Geser + Tombol Batal / Undo */}
          <div className="bg-white rounded-2xl p-3.5 border border-[#bcc9c6]/40 shadow-2xs space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari nama / NISN siswa..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full text-xs pl-10 pr-8 py-2.5 bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#1A5C4A]/40"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {statusFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('ALL')}
                  className="px-3 py-2.5 text-xs font-bold text-[#0b1c30] bg-gray-100 hover:bg-gray-200 rounded-xl cursor-pointer shrink-0"
                >
                  Semua ({stats.total})
                </button>
              )}

              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className={`flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-extrabold border transition-all shrink-0 ${
                  undoStack.length > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 cursor-pointer'
                    : 'bg-gray-50 text-gray-400 border-gray-200 cursor-not-allowed'
                }`}
                title="Kembalikan perubahan status terakhir"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Batal / Undo{undoStack.length > 0 ? ` (${undoStack.length})` : ''}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#3d4947] px-0.5">
              <span className="font-extrabold text-[#0b1c30]">
                {isLoadingStudents && classStudentsSorted.length === 0
                  ? 'Memuat siswa...'
                  : `Menampilkan ${filteredStudents.length} dari ${classStudentsSorted.length} siswa - ${selectedClass}`}
              </span>
              <div className="flex items-center gap-2">
                {!isLoadingStudents && !studentsError && loadedStudents.length < loadedTotalCount && (
                  <button
                    type="button"
                    onClick={handleLoadAllRemainingStudents}
                    className="px-3 py-1 bg-[#00685f] hover:bg-[#005049] text-white rounded-lg text-[11px] font-extrabold cursor-pointer transition-all"
                  >
                    Muat Semua ({loadedTotalCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStudentsRefreshNonce((n) => n + 1)}
                  disabled={isLoadingStudents}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#f8faf9] hover:bg-gray-100 border border-[#bcc9c6]/60 rounded-lg text-[11px] font-bold text-[#00685f] cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingStudents ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>
          </div>

          {/* Daftar Siswa Absensi: Tiap nama langsung punya tombol Hadir / Sakit / Izin / Alpa / Telat di sampingnya */}
          <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-2xs overflow-hidden">
            {isLoadingStudents && classStudentsSorted.length === 0 ? (
              <div className="p-12 text-center text-[#3d4947] space-y-2">
                <RefreshCw className="w-7 h-7 mx-auto text-[#00685f] animate-spin" />
                <p className="text-sm font-extrabold text-[#0b1c30]">Memuat siswa...</p>
                <p className="text-xs text-[#3d4947]">
                  Mengambil data {selectedClass} langsung dari Firestore ({resolvedSchoolId}).
                </p>
              </div>
            ) : studentsError && classStudentsSorted.length === 0 ? (
              <div className="p-10 text-center space-y-3 bg-rose-50/60">
                <AlertTriangle className="w-9 h-9 mx-auto text-rose-600" />
                <p className="text-sm font-extrabold text-rose-900">Gagal memuat daftar siswa</p>
                <p className="text-xs text-rose-800 max-w-md mx-auto">{studentsError}</p>
                <button
                  type="button"
                  onClick={() => setStudentsRefreshNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold cursor-pointer transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Coba Lagi</span>
                </button>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="p-12 text-center text-[#3d4947] space-y-2">
                <Users className="w-10 h-10 mx-auto text-[#bcc9c6] mb-1" />
                <p className="text-sm font-bold text-[#0b1c30]">Tidak ada siswa ditemukan</p>
                <p className="text-xs mt-1">
                  Ubah kata kunci pencarian, klik Refresh, atau pilih kelas lain di atas.
                </p>
                <button
                  type="button"
                  onClick={() => setStudentsRefreshNonce((n) => n + 1)}
                  className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Coba Lagi</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {filteredStudents.map((student) => {
                  const record = attendanceRecords[student.id] || {
                    studentId: student.id,
                    studentName: student.name,
                    nisn: student.nisn || student.nis || '',
                    nis: student.nisn || student.nis || '',
                    status: 'H' as const,
                    notes: '',
                  };
                  const isSwipingThis = swipeState?.studentId === student.id && swipeState.isHorizontal;
                  const dragX = isSwipingThis ? swipeState.deltaX : 0;
                  const fullNis = String(student.nisn || student.nis || '-').trim();
                  const absenNo = absenNumberMap.get(student.id) || '-';

                  return (
                    <div
                      key={student.id}
                      onTouchStart={(e) => {
                        const t = e.touches[0];
                        if (t) startSwipe(student.id, t.clientX, t.clientY);
                      }}
                      onTouchMove={(e) => {
                        const t = e.touches[0];
                        if (t) moveSwipe(student.id, t.clientX, t.clientY);
                      }}
                      onTouchEnd={() => endSwipe(student)}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'mouse' && e.button === 0) {
                          startSwipe(student.id, e.clientX, e.clientY);
                        }
                      }}
                      onPointerMove={(e) => {
                        if (e.pointerType === 'mouse' && swipeState?.studentId === student.id) {
                          moveSwipe(student.id, e.clientX, e.clientY);
                        }
                      }}
                      onPointerUp={(e) => {
                        if (e.pointerType === 'mouse' && swipeState?.studentId === student.id) {
                          endSwipe(student);
                        }
                      }}
                      onPointerCancel={() => setSwipeState(null)}
                      style={{
                        transform: dragX ? `translateX(${dragX}px)` : undefined,
                      }}
                      className={`min-h-[76px] py-3 px-3 sm:px-5 flex items-center justify-between gap-2.5 sm:gap-3 transition-colors select-none touch-pan-y relative ${
                        dragX >= 35
                          ? 'bg-emerald-50/90'
                          : dragX <= -35
                            ? 'bg-rose-50/90'
                            : record.status === 'S'
                              ? 'bg-amber-50/35 hover:bg-amber-50/55'
                              : record.status === 'I'
                                ? 'bg-blue-50/35 hover:bg-blue-50/55'
                                : record.status === 'A'
                                  ? 'bg-rose-50/35 hover:bg-rose-50/55'
                                  : record.status === 'T'
                                    ? 'bg-orange-50/35 hover:bg-orange-50/55'
                                    : 'bg-white hover:bg-[#f8faf9]'
                      }`}
                    >
                      {/* Kiri: No + Avatar + Nama Lengkap + Info singkat */}
                      <div
                        onClick={() => handleTapNameCycle(student)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleTapNameCycle(student);
                          }
                        }}
                        className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0 cursor-pointer"
                      >
                        <span className="w-6 text-center text-sm sm:text-base font-black text-[#0b1c30] tabular-nums shrink-0">
                          {absenNo}
                        </span>

                        <div className="hidden sm:flex w-10 h-10 rounded-full bg-[#D6EFE9] text-[#1A5C4A] items-center justify-center text-xs font-extrabold shrink-0">
                          {student.initials}
                        </div>

                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] sm:text-[15px] font-extrabold text-[#0b1c30] leading-snug break-words">
                            {student.name}
                          </p>
                          <p className="text-[11px] font-semibold text-[#3d4947] mt-0.5 break-words">
                            NISN: {fullNis} &bull; Absen {absenNo}
                            {record.notes ? ` • Ket: ${record.notes}` : ''}
                            {record.inputBy ? ` • Diinput: ${record.inputBy}${record.inputByRole ? ` (${record.inputByRole})` : ''}` : ''}
                          </p>
                        </div>
                      </div>

                      {/* Kanan (Di Samping Nama): Tombol Langsung Sakit / Izin / Alpa / Hadir / Telat + Ket */}
                      <div
                        className="w-[174px] sm:w-auto shrink-0 grid grid-cols-3 sm:flex sm:items-center gap-1 sm:gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(['S', 'I', 'A', 'H', 'T'] as const).map((code) => {
                          const active = record.status === code;
                          const shortText =
                            code === 'S'
                              ? 'Sakit'
                              : code === 'I'
                                ? 'Izin'
                                : code === 'A'
                                  ? 'Alpa'
                                  : code === 'T'
                                    ? 'Telat'
                                    : 'Hadir';
                          const activeBtnClass =
                            code === 'S'
                              ? '!bg-amber-500 !text-white !border-amber-600 shadow-xs'
                              : code === 'I'
                                ? '!bg-blue-600 !text-white !border-blue-700 shadow-xs'
                                : code === 'A'
                                  ? '!bg-rose-600 !text-white !border-rose-700 shadow-xs'
                                  : code === 'T'
                                    ? '!bg-orange-500 !text-white !border-orange-600 shadow-xs'
                                    : '!bg-emerald-600 !text-white !border-emerald-700 shadow-xs';
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => handleSetStatus(student.id, code)}
                              aria-pressed={active}
                              className={`min-h-[36px] sm:min-h-[40px] px-1.5 sm:px-3 py-1 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer active:scale-95 text-center ${
                                active
                                  ? activeBtnClass
                                  : 'bg-[#f8faf9] border-gray-200 text-[#3d4947] hover:bg-gray-100'
                              }`}
                            >
                              {shortText}
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setNoteModal(student)}
                          className={`min-h-[36px] sm:min-h-[40px] px-1.5 sm:px-2.5 py-1 rounded-lg sm:rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0 transition-colors ${
                            record.notes
                              ? 'bg-[#00685f]/10 border-[#00685f]/40 text-[#00685f]'
                              : 'bg-[#f8faf9] border-gray-200 hover:bg-gray-100 text-[#3d4947]'
                          }`}
                          title="Tambah atau edit keterangan"
                          aria-label={`Keterangan untuk ${student.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5 shrink-0" />
                          <span>Ket</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pagination 50 siswa per halaman untuk mode "Semua Kelas" */}
            {!isLoadingStudents && !studentsError && selectedClass === ALL_CLASSES_OPTION && !isLoadedAllStudents && loadedTotalCount > 50 && (
              <div className="px-4 py-3 border-t border-[#bcc9c6]/30 bg-[#f8faf9] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#3d4947]">
                  Halaman {pageNumber} dari {Math.max(1, Math.ceil(loadedTotalCount / 50))} &bull; Total {loadedTotalCount} siswa
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pageNumber <= 1}
                    onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-xl border border-[#bcc9c6]/60 bg-white text-xs font-bold text-[#0b1c30] disabled:opacity-40 cursor-pointer"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadAllRemainingStudents}
                    className="px-3 py-1.5 rounded-xl bg-[#00685f]/10 hover:bg-[#00685f]/20 text-[#00685f] text-xs font-extrabold cursor-pointer"
                  >
                    Muat Semua
                  </button>
                  <button
                    type="button"
                    disabled={!hasMoreStudents}
                    onClick={() => setPageNumber((p) => p + 1)}
                    className="px-3 py-1.5 rounded-xl border border-[#bcc9c6]/60 bg-white text-xs font-bold text-[#0b1c30] disabled:opacity-40 cursor-pointer"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 1 Set Tombol Simpan Nempel (Sticky) di Bawah Layar */}
          <div className="sticky bottom-20 z-20 neo-card p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleBulkSetStatus('H')}
                className="neo-btn-sm px-2.5 py-2 text-[11.5px] font-extrabold text-[#141418] bg-[#E7FBF0]"
              >
                Hadir Semua
              </button>
              <button
                type="button"
                onClick={() => handleBulkSetStatus('A')}
                className="neo-btn-sm px-2.5 py-2 text-[11.5px] font-extrabold text-[#141418] bg-[#FFE5E0]"
              >
                Alpa Semua
              </button>
            </div>

            <button
              type="button"
              onClick={handleRequestSaveAttendance}
              disabled={filteredStudents.length === 0}
              className={`w-full min-h-[46px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-[12px] border-[1.8px] border-[#141418] text-[13px] font-extrabold transition-all ${
                filteredStudents.length === 0
                  ? 'bg-[#ECEAE2] text-[#71717A] cursor-not-allowed'
                  : 'bg-[#141418] text-[#FFFFFF] shadow-[3px_3px_0px_#00C875] cursor-pointer active:translate-y-[1.5px] active:shadow-none'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 text-[#00C875]" />
              <span>Simpan Absensi ({stats.total} Siswa)</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: MATRIKS & MONITORING KEHADIRAN BULANAN (User Friendly Monitoring) */}
      {activeTab === 'matrix' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Matrix Controls & Month Selector */}
          <div className="bg-white rounded-2xl p-5 border border-[#bcc9c6]/30 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                  Pilih Kelas
                </label>
                <select
                  value={matrixClass}
                  onChange={(e) => setMatrixClass(e.target.value)}
                  className="text-xs bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl py-2 px-3 font-extrabold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/50 cursor-pointer"
                >
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                  Pilih Bulan & Tahun
                </label>
                <input
                  type="month"
                  value={matrixMonth}
                  onChange={(e) => setMatrixMonth(e.target.value)}
                  className="text-xs bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl py-2 px-3 font-extrabold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/50 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#00685f] bg-[#00685f]/10 px-3 py-1.5 rounded-xl border border-[#00685f]/20">
                Total {matrixData.totalDaysCount} Hari Terrekam di Bulan Ini
              </span>
            </div>
          </div>

          {/* Attention Watchlist Card Grid (Siswa Rawan Tidak Hadir) */}
          <div className="bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-amber-500/5 rounded-2xl p-5 border border-amber-300/40 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600 animate-bounce" />
                <h3 className="text-sm font-extrabold text-[#0b1c30]">
                  Deteksi Dini Rawan Ketidakhadiran (Perhatian Khusus BK)
                </h3>
              </div>
              <span className="text-xs font-black bg-amber-200 text-amber-900 px-2.5 py-0.5 rounded-full">
                {matrixData.alertStudents.length} Siswa Terdeteksi
              </span>
            </div>

            {matrixData.alertStudents.length === 0 ? (
              <p className="text-xs text-gray-600 font-medium bg-white/70 p-3 rounded-xl border border-amber-200/50">
                🎉 Sangat Baik! Tidak ada siswa di {matrixClass} yang memiliki Alpa ≥ 2 atau total ketidakhadiran (S/I/A) ≥ 3 pada bulan {matrixMonth}.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {matrixData.alertStudents.map((item) => (
                  <div
                    key={item.student.id}
                    className="bg-white p-3.5 rounded-xl border border-amber-200 shadow-2xs flex flex-col justify-between space-y-2"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#0b1c30] break-words leading-snug">
                          {item.student.name}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-gray-400 shrink-0">
                          {item.student.class}
                        </span>
                      </div>
                      <p className="text-[10px] text-gray-500 font-mono">NISN: {item.student.nisn || item.student.nis || '-'}</p>
                    </div>

                    {/* Breakdown Badges */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-extrabold bg-red-100 text-red-800 px-2 py-0.5 rounded-md border border-red-200">
                        {item.totalA} Alpa
                      </span>
                      {item.totalT > 0 && (
                        <span className="text-[10px] font-extrabold bg-orange-100 text-orange-800 px-2 py-0.5 rounded-md border border-orange-200">
                          {item.totalT} Terlambat
                        </span>
                      )}
                      <span className="text-[10px] font-extrabold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md border border-amber-200">
                        {item.totalS} Sakit
                      </span>
                      <span className="text-[10px] font-extrabold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-md border border-blue-200">
                        {item.totalI} Izin
                      </span>
                    </div>

                    <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-[10px]">
                      <span className="text-gray-500 font-semibold">Kehadiran: {item.percent}%</span>
                      <span className="text-[#00685f] font-extrabold flex items-center gap-0.5">
                        Perlu Bimbingan BK <ChevronRight className="w-3 h-3" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Interactive Monthly Attendance Matrix Table */}
          <div className="bg-white rounded-2xl border border-[#bcc9c6]/30 shadow-xs overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-[#bcc9c6]/20 bg-[#f8fafa] flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-sm">
                  Matriks Kehadiran Siswa ({matrixClass} - {matrixMonth})
                </h3>
                <p className="text-[11px] text-gray-500 font-medium">
                  Tabel pemantauan visual status kehadiran harian per siswa dalam sebulan.
                </p>
              </div>

              {/* Legend Badges */}
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-extrabold">
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                  H = Hadir
                </span>
                <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-200">
                  T = Terlambat
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                  S = Sakit
                </span>
                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                  I = Izin
                </span>
                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200">
                  A = Alpa
                </span>
              </div>
            </div>

            <div className="overflow-x-auto max-w-full">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-100/80 text-[#0b1c30] font-black text-[11px] border-b border-gray-200">
                    <th className="p-3 pl-6 min-w-[40px]">No</th>
                    <th className="p-3 min-w-[180px]">Nama Siswa</th>
                    <th className="p-3 min-w-[80px]">NISN</th>
                    {matrixData.datesRecorded.map((dateStr) => {
                      const dayNum = dateStr.slice(8, 10);
                      return (
                        <th
                          key={dateStr}
                          className="p-2 text-center min-w-[36px] bg-gray-50 border-l border-gray-200/60"
                          title={`Tanggal ${dateStr}`}
                        >
                          {dayNum}
                        </th>
                      );
                    })}
                    <th className="p-3 text-center min-w-[45px] bg-emerald-50 text-emerald-900 border-l border-gray-200">H</th>
                    <th className="p-3 text-center min-w-[45px] bg-orange-50 text-orange-900">T</th>
                    <th className="p-3 text-center min-w-[45px] bg-amber-50 text-amber-900">S</th>
                    <th className="p-3 text-center min-w-[45px] bg-blue-50 text-blue-900">I</th>
                    <th className="p-3 text-center min-w-[45px] bg-red-50 text-red-900">A</th>
                    <th className="p-3 text-center min-w-[70px] bg-teal-50 text-teal-900">% Hadir</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-200/60 font-medium">
                  {matrixData.studentClassList.length === 0 ? (
                    <tr>
                      <td colSpan={9 + matrixData.datesRecorded.length} className="p-8 text-center text-gray-500">
                        Belum ada data siswa di {matrixClass}.
                      </td>
                    </tr>
                  ) : (
                    matrixData.studentClassList.map((student, idx) => {
                      const item = matrixData.studentMap[student.id];

                      return (
                        <tr key={student.id} className="hover:bg-[#f8f9ff] transition-colors">
                          <td className="p-3 pl-6 font-bold text-gray-400">{idx + 1}</td>
                          <td className="p-3 font-extrabold text-[#0b1c30]">{student.name}</td>
                          <td className="p-3 font-mono text-[10px] text-gray-500">{student.nisn || student.nis || '-'}</td>

                          {/* Daily matrix status cells */}
                          {matrixData.datesRecorded.map((dateStr) => {
                            const rec = item ? item.recordsByDate[dateStr] : undefined;
                            const status = rec ? rec.status : '-';

                            let bgClass = 'bg-gray-50 text-gray-300';
                            if (status === 'H') bgClass = 'bg-emerald-100 text-emerald-800 font-black';
                            if (status === 'T') bgClass = 'bg-orange-100 text-orange-800 font-black';
                            if (status === 'S') bgClass = 'bg-amber-100 text-amber-800 font-black';
                            if (status === 'I') bgClass = 'bg-blue-100 text-blue-800 font-black';
                            if (status === 'A') bgClass = 'bg-red-500 text-white font-black animate-pulse';

                            return (
                              <td
                                key={dateStr}
                                className="p-1.5 text-center border-l border-gray-200/50"
                              >
                                <span
                                  className={`inline-block w-6 h-6 rounded-md text-[10px] leading-6 align-middle ${bgClass}`}
                                  title={rec ? `${dateStr}: ${status} (${rec.notes || 'Tanpa Catatan'})` : 'Belum Dicatat'}
                                >
                                  {status}
                                </span>
                              </td>
                            );
                          })}

                          {/* Summary columns */}
                          <td className="p-2 text-center font-bold bg-emerald-50/60 text-emerald-800 border-l border-gray-200">
                            {item ? item.totalH : 0}
                          </td>
                          <td className="p-2 text-center font-bold bg-orange-50/60 text-orange-800">
                            {item ? item.totalT : 0}
                          </td>
                          <td className="p-2 text-center font-bold bg-amber-50/60 text-amber-800">
                            {item ? item.totalS : 0}
                          </td>
                          <td className="p-2 text-center font-bold bg-blue-50/60 text-blue-800">
                            {item ? item.totalI : 0}
                          </td>
                          <td className="p-2 text-center font-extrabold bg-red-50/60 text-red-700">
                            {item ? item.totalA : 0}
                          </td>
                          <td className="p-2 text-center font-black bg-teal-50/60 text-[#00685f]">
                            {item ? item.percent : 0}%
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: REKAP & RIWAYAT ABSENSI (DARI IN-APP & FORM SHARE) */}
      {activeTab === 'history' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl border border-[#bcc9c6]/30 shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-sm">Rekap Absensi per Kelas &amp; Tanggal</h3>
                <p className="text-xs text-gray-500 font-medium">
                  Gabungan input Guru BK, Admin Sekolah, Wali Kelas, Guru Piket, dan Guru Mapel (koleksi <code>attendances</code>).
                </p>
              </div>
              <span className="text-xs font-bold text-[#00685f] bg-[#00685f]/10 px-3 py-1 rounded-lg">
                Total {history.length} Berkas Tersimpan
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {history.length === 0 ? (
                <div className="col-span-full py-16 text-center text-gray-500 bg-gray-50 rounded-2xl border border-dashed border-gray-200 space-y-3">
                  <Info className="w-10 h-10 mx-auto text-gray-300 mb-1" />
                  <p className="text-sm font-bold text-[#0b1c30]">Belum ada riwayat absensi tercatat</p>
                  <p className="text-xs text-gray-500 max-w-md mx-auto">
                    Gunakan Form Input Harian atau bagikan Link Form Absensi ke Wali Kelas / Guru Piket.
                  </p>
                  <button
                    onClick={handleRestoreAttendanceData}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer active:scale-97"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Sinkronkan Ulang dari Cloud</span>
                  </button>
                </div>
              ) : (
                history.map((h) => {
                  const sCount = h.records.filter((r) => r.status === 'S').length;
                  const iCount = h.records.filter((r) => r.status === 'I').length;
                  const aCount = h.records.filter((r) => r.status === 'A').length;
                  const tCount = h.records.filter((r) => r.status === 'T').length;
                  const hCount = h.records.filter((r) => r.status === 'H').length;
                  const total = h.records.length;
                  const percent = total > 0 ? Math.round(((hCount + tCount) / total) * 100) : 0;
                  const lastAuthor = h.inputBy || h.submittedBy || 'Guru BK';
                  const lastRole = h.inputByRole ? ` (${h.inputByRole})` : '';

                  return (
                    <div
                      key={h.id}
                      className="bg-[#f8f9ff] hover:bg-[#f3f5ff] rounded-2xl p-4 border border-[#bcc9c6]/30 transition-all flex flex-col justify-between relative group shadow-2xs"
                    >
                      <div className="space-y-2">
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-sm font-black text-[#0b1c30]">{h.class}</span>
                            <p className="text-[10px] text-gray-500 font-mono flex items-center gap-1 mt-0.5">
                              <Calendar className="w-3 h-3 text-[#00685f]" />
                              {h.date}
                            </p>
                          </div>

                          <button
                            onClick={() => handleDeleteHistory(h.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-white cursor-pointer transition-colors"
                            title="Hapus riwayat"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Breakdown badges */}
                        <div className="flex items-center gap-1.5 flex-wrap pt-1">
                          <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md border border-emerald-200">
                            {percent}% Hadir ({hCount})
                          </span>
                          {tCount > 0 && (
                            <span className="text-[10px] font-bold bg-orange-100 text-orange-800 px-2 py-0.5 rounded-md border border-orange-200">
                              {tCount} Terlambat
                            </span>
                          )}
                          {sCount > 0 && (
                            <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md border border-amber-200">
                              {sCount} Sakit
                            </span>
                          )}
                          {iCount > 0 && (
                            <span className="text-[10px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-md border border-blue-200">
                              {iCount} Izin
                            </span>
                          )}
                          {aCount > 0 && (
                            <span className="text-[10px] font-black bg-red-100 text-red-800 px-2 py-0.5 rounded-md border border-red-200">
                              {aCount} Alpa
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-gray-200/60 space-y-2">
                        <p className="text-[10px] text-gray-600 font-semibold leading-snug">
                          Diinput terakhir oleh: <strong className="text-[#0b1c30]">{lastAuthor}{lastRole}</strong>
                          <br />
                          <span className="text-gray-400">{h.updatedAt}</span>
                        </p>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setSelectedClass(h.class);
                              setSelectedDate(h.date);
                              setActiveTab('input');
                            }}
                            className="px-2.5 py-1 bg-white hover:bg-[#e6f4f1] text-[#00685f] border border-[#00685f]/30 font-extrabold text-[10px] rounded-lg flex items-center gap-1 cursor-pointer transition-all"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Koreksi</span>
                          </button>
                          <button
                            onClick={() => setDetailModalRecord(h)}
                            className="px-3 py-1 bg-[#00685f] hover:bg-[#004d44] text-white font-extrabold text-[10px] rounded-lg flex items-center gap-1 cursor-pointer transition-all shadow-2xs active:scale-95"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Detail</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4 Rekap PDF dipusatkan ke Pusat Berkas */}

      {/* DETAIL INSPECTION MODAL FOR PAST ATTENDANCE RECORD */}
      {detailModalRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-teal-100 overflow-hidden my-8 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="bg-[#00685f] p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/10 rounded-xl">
                  <ClipboardList className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-200 bg-white/10 px-2 py-0.5 rounded">
                    Detail Berkas Absensi
                  </span>
                  <h3 className="text-base font-extrabold text-white mt-0.5">
                    {detailModalRecord.class} — {detailModalRecord.date}
                  </h3>
                </div>
              </div>

              <button
                onClick={() => setDetailModalRecord(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl text-center">
                  <p className="text-[10px] font-bold text-emerald-800 uppercase">Hadir (H)</p>
                  <p className="text-xl font-black text-emerald-700 mt-1">
                    {detailModalRecord.records.filter((r) => r.status === 'H').length}
                  </p>
                </div>

                <div className="bg-orange-50 border border-orange-200 p-3 rounded-xl text-center">
                  <p className="text-[10px] font-bold text-orange-800 uppercase">Terlambat (T)</p>
                  <p className="text-xl font-black text-orange-700 mt-1">
                    {detailModalRecord.records.filter((r) => r.status === 'T').length}
                  </p>
                </div>

                <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl text-center">
                  <p className="text-[10px] font-bold text-amber-800 uppercase">Sakit (S)</p>
                  <p className="text-xl font-black text-amber-700 mt-1">
                    {detailModalRecord.records.filter((r) => r.status === 'S').length}
                  </p>
                </div>

                <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl text-center">
                  <p className="text-[10px] font-bold text-blue-800 uppercase">Izin (I)</p>
                  <p className="text-xl font-black text-blue-700 mt-1">
                    {detailModalRecord.records.filter((r) => r.status === 'I').length}
                  </p>
                </div>

                <div className="bg-red-50 border border-red-200 p-3 rounded-xl text-center col-span-2 sm:col-span-1">
                  <p className="text-[10px] font-bold text-red-800 uppercase">Alpa (A)</p>
                  <p className="text-xl font-black text-red-700 mt-1">
                    {detailModalRecord.records.filter((r) => r.status === 'A').length}
                  </p>
                </div>
              </div>

              {/* Student Attendance Detail Table */}
              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-100 text-[#0b1c30] font-bold">
                    <tr>
                      <th className="p-3">Nama Siswa</th>
                      <th className="p-3">NISN</th>
                      <th className="p-3 text-center">Status</th>
                      <th className="p-3">Keterangan &amp; Penginput</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-medium">
                    {detailModalRecord.records.map((r) => {
                      let badge = 'bg-emerald-100 text-emerald-800';
                      if (r.status === 'T') badge = 'bg-orange-100 text-orange-800 font-black';
                      if (r.status === 'S') badge = 'bg-amber-100 text-amber-800';
                      if (r.status === 'I') badge = 'bg-blue-100 text-blue-800';
                      if (r.status === 'A') badge = 'bg-red-100 text-red-800 font-black';

                      return (
                        <tr key={r.studentId} className="hover:bg-gray-50">
                          <td className="p-3 font-extrabold text-[#0b1c30]">{r.studentName}</td>
                          <td className="p-3 font-mono text-[10px] text-gray-500">{(r as any).nisn || r.nis || '-'}</td>
                          <td className="p-3 text-center">
                            <span className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold ${badge}`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="p-3 text-gray-600">
                            <span>{r.notes || '-'}</span>
                            {r.inputBy && (
                              <span className="block text-[10px] text-[#00685f] font-bold mt-0.5">
                                Diinput oleh: {r.inputBy}{r.inputByRole ? ` (${r.inputByRole})` : ''}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="bg-gray-50 px-6 py-3.5 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-gray-500 font-medium">
                Terakhir diperbarui: <strong>{detailModalRecord.inputBy || detailModalRecord.submittedBy}</strong>
                {detailModalRecord.inputByRole ? ` (${detailModalRecord.inputByRole})` : ''} &bull; {detailModalRecord.updatedAt}
              </span>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setSelectedClass(detailModalRecord.class);
                    setSelectedDate(detailModalRecord.date);
                    setDetailModalRecord(null);
                    setActiveTab('input');
                  }}
                  className="px-4 py-2 bg-[#00685f] hover:bg-[#004d44] text-white font-extrabold text-xs rounded-xl transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Koreksi di Form Harian</span>
                </button>

                <button
                  onClick={() => setDetailModalRecord(null)}
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL BAGIKAN FORM ABSENSI & JURNAL KEGIATAN */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b1c30]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-[#bcc9c6]/50 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#e6f4f1] text-[#00685f] flex items-center justify-center shrink-0">
                  <Share2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#0b1c30]">Bagikan Form Absensi &amp; Jurnal</h3>
                  <p className="text-xs font-semibold text-[#3d4947]">
                    Untuk Wali Kelas, Guru Piket, &amp; Guru Mapel (tanpa perlu login BK)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#f8faf9] border border-[#bcc9c6]/50 space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#00685f]">
                Link Form Share Sekolah Ini
              </p>
              <p className="text-xs font-mono font-bold text-[#0b1c30] break-all select-all bg-white p-2.5 rounded-lg border border-gray-200">
                {absensiShareUrl}
              </p>
            </div>

            <p className="text-xs text-[#3d4947] leading-relaxed">
              Setiap isian absensi (Hadir / Terlambat / Sakit / Izin / Alpa) dan Jurnal Kegiatan dari link ini otomatis masuk ke rekap Guru BK secara real-time.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="py-2.5 px-4 bg-[#00685f] hover:bg-[#005049] text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                {copiedShareLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedShareLink ? 'Link Tersalin!' : 'Salin Link'}</span>
              </button>

              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Assalamu'alaikum Bapak/Ibu Guru, mohon bantuannya mengisi Form Absensi Siswa & Jurnal Kegiatan ${getSchoolConfig(resolvedSchoolId).schoolName} melalui link berikut (tanpa login):\n${absensiShareUrl}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Bagikan ke Grup WA</span>
              </a>
            </div>

            <div className="pt-1 flex items-center justify-between gap-2 border-t border-gray-100">
              <a
                href={absensiShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#00685f] hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Form Share di Tab Baru</span>
              </a>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI SIMPAN ABSENSI */}
      {showSaveConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b1c30]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-[#bcc9c6]/40 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-gray-100">
              <div className="w-10 h-10 rounded-xl bg-[#D6EFE9] text-[#1A5C4A] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#0b1c30]">Konfirmasi Simpan Absensi</h3>
                <p className="text-xs font-semibold text-[#3d4947]">
                  Simpan absensi {selectedClass} - {formatIndonesianDate(selectedDate)}?
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#f8faf9] border border-gray-200 text-xs font-bold text-[#0b1c30] space-y-1">
              <div>
                Hadir: <span className="text-emerald-700 font-black">{stats.H}</span>,{' '}
                Terlambat: <span className="text-orange-700 font-black">{stats.T}</span>,{' '}
                Sakit: <span className="text-amber-700 font-black">{stats.S}</span>,{' '}
                Izin: <span className="text-blue-700 font-black">{stats.I}</span>,{' '}
                Alpa: <span className="text-rose-700 font-black">{stats.A}</span>
              </div>
              <p className="text-[11px] font-semibold text-[#3d4947]">
                Penginput: {inputByName || activeCounselor.name} ({inputByRole})
              </p>
            </div>

            {stats.A > 0 && onSyncAttendanceViolations && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50/70 border border-rose-200 cursor-pointer text-xs text-rose-950">
                <input
                  type="checkbox"
                  checked={syncAlpaOnConfirm}
                  onChange={(e) => setSyncAlpaOnConfirm(e.target.checked)}
                  className="mt-0.5 rounded accent-rose-600 cursor-pointer"
                />
                <span className="font-semibold leading-snug">
                  Masukkan {stats.A} siswa Alpa ke Pembinaan (+{alpaPointWeight} poin)
                </span>
              </label>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setShowSaveConfirmModal(false)}
                className="flex-1 py-2.5 px-4 bg-gray-100 hover:bg-gray-200 text-[#0b1c30] font-extrabold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirmSaveAttendance}
                className="flex-1 py-2.5 px-4 bg-[#00685f] hover:bg-[#005049] disabled:opacity-60 text-white font-black text-xs rounded-xl transition-colors cursor-pointer shadow-xs"
              >
                {isSaving ? 'Menyimpan...' : 'Ya, Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POP-UP KETERANGAN SAKIT / IZIN / ALPA / TERLAMBAT */}
      {noteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-gray-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-[#D6EFE9] rounded-xl text-[#1A5C4A] shrink-0">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-black text-[#0b1c30]">Keterangan Kehadiran</h4>
                  <p className="text-xs font-semibold text-[#3d4947] break-words">{noteModal.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNoteModal(null)}
                className="p-1 rounded-lg hover:bg-gray-100 text-gray-400 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">
                Pilih Alasan Cepat:
              </label>
              <div className="flex flex-wrap gap-1.5">
                {['Demam & Batuk', 'Surat Dokter', 'Izin Keluarga', 'Tanpa Kabar', 'Terlambat Masuk'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleSetNotes(noteModal.id, preset)}
                    className="text-[11px] font-bold bg-[#f8faf9] hover:bg-gray-100 text-[#0b1c30] px-2.5 py-1 rounded-lg border border-gray-200 cursor-pointer"
                  >
                    +{preset}
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              placeholder="Tulis keterangan..."
              value={attendanceRecords[noteModal.id]?.notes || ''}
              onChange={(e) => handleSetNotes(noteModal.id, e.target.value)}
              className="w-full text-xs p-2.5 bg-[#f8faf9] border border-gray-200 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-[#1A5C4A]/40"
            />

            <button
              type="button"
              onClick={() => setNoteModal(null)}
              className="w-full py-2.5 bg-[#00685f] hover:bg-[#005049] text-white text-xs font-black rounded-xl transition-all cursor-pointer"
            >
              Simpan Keterangan
            </button>
          </div>
        </div>
      )}
      {pendingDeleteRecordId && (() => {
        const targetHist = history.find((h) => h.id === pendingDeleteRecordId);
        return (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Konfirmasi Hapus Arsip Absensi</h3>
                <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                  Hapus arsip absensi {targetHist ? `${targetHist.class} (${targetHist.date})` : 'ini'} saja? Arsip absensi lain tidak akan terhapus.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteRecordId(null)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => executeDeleteHistory(pendingDeleteRecordId)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus 1 Ini Saja
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {showRestoreAttConfirm && (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#00685f] flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Pulihkan Arsip Absensi?</h3>
                <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                  Pulihkan arsip data absensi kelas (data cadangan lokal) ke sistem dan sinkronkan ke Cloud?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRestoreAttConfirm(false)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeRestoreAttendanceData}
                className="px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold cursor-pointer"
              >
                Ya, Pulihkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
