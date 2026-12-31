import { useState, useMemo, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Student,
  ViolationRecord,
  CounselingService,
  ActivityLog,
  StudentAchievement,
  Counselor,
  ProgramEvaluation,
  ActiveRoleMode,
  ClassAttendanceRecord,
  BKJournalEntry,
} from '../types';
import { getCloudCollectionData, subscribeCloudCollection } from '../utils/firestoreSync';
import { buildSchoolClassGroups, useSchoolCustomClasses } from '../utils/schoolClasses';
import { WaliKelasConfig } from '../utils/classNormalizer';
import { isRealNonDummyService, isRealNonDummyViolation } from '../utils/purgeDummyData';
import {
  formatCompactRujukanDate,
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanReporterName,
  getRujukanSpecificBehaviors,
  getViolationSortMs,
  isCaseDelegatedToWali,
  isRujukanBaruPiket,
} from '../utils/rujukanHelper';
import {
  Search,
  ChevronRight,
  X,
  Check,
  Heart,
  ShieldAlert,
  Star,
  BookOpen,
  Clock,
} from 'lucide-react';
import { isAdministrator } from '../utils/accessControl';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';
import DashboardMonitorAnalyticsCard from './DashboardMonitorAnalyticsCard';
import DashboardAttentionModal, {
  AttentionItem,
  AttentionKind,
  getAttentionBadgeClass,
} from './DashboardAttentionModal';
import ServiceDelegationResponseModal from './ServiceDelegationResponseModal';
import { isServiceDelegatedToUser } from '../utils/delegationHelper';

export interface AttentionHandlePayload {
  studentId?: string;
  studentName: string;
  studentClass: string;
  problem: string;
  description: string;
  violation?: ViolationRecord;
}

interface DashboardViewProps {
  students: Student[];
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  totalServicesCount?: number;
  isLoadingCounts?: boolean;
  showAllSchoolStudents?: boolean;
  onToggleShowAllSchoolStudents?: (showAll: boolean) => void;
  onOpenRombelAmpuSetting?: () => void;
  violations: ViolationRecord[];
  services: CounselingService[];
  logs: ActivityLog[];
  achievements?: StudentAchievement[];
  serviceEvaluations?: ProgramEvaluation[];
  programEvaluations?: ProgramEvaluation[];
  activeCounselor?: Counselor;
  activeRole?: ActiveRoleMode;
  onNavigateToTab: (
    tab: string,
    searchQuery?: string,
    presetJournal?: {
      className?: string;
      topic?: string;
      subject?: string;
      startTime?: string;
      endTime?: string;
      period?: string;
    }
  ) => void;
  onNavigateToForm: (form: string, selectStudentId?: string) => void;
  onHandleAttentionItem?: (payload: AttentionHandlePayload) => void;
  onOpenMenu?: () => void;
  onOpenViolationDetail?: (violation: ViolationRecord) => void;
  onTindakLanjuti?: (violation: ViolationRecord) => void;
  onUpdateViolationStatus?: (id: string, status: any, progress: string) => void;
  onUpdateServiceStatus?: (id: string, status: any, followUp?: string) => void;
  onEditService?: (service: CounselingService) => void;
  onEvaluateService?: (service: CounselingService) => void;
  onSaveServiceEvaluation?: (evaluation: ProgramEvaluation) => void;
  onOpenOnboardingAction?: (action: 'kelas' | 'import-siswa' | 'walikelas') => void;
  onLogout?: () => void;
}

const getInitials = (name: string): string => {
  const clean = String(name || 'BK')
    .replace(/,\s*(S\.?Pd|M\.?Pd|S\.?Psi|S\.?Ag|S\.?Kom|M\.?Si).*$/i, '')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const getTimeGreeting = (date: Date): string => {
  const h = date.getHours();
  if (h < 11) return 'Selamat pagi,';
  if (h < 15) return 'Selamat siang,';
  if (h < 18) return 'Selamat sore,';
  return 'Selamat malam,';
};

const toSortMs = (dateStr?: string, timeStr?: string, fallback?: string | number): number => {
  const d = String(dateStr || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const tRaw = String(timeStr || '00:00').replace('.', ':').slice(0, 5);
    const t = /^\d{2}:\d{2}$/.test(tRaw) ? tRaw : '00:00';
    const ms = new Date(`${d}T${t}:00`).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  if (typeof fallback === 'number' && !Number.isNaN(fallback)) return fallback;
  if (typeof fallback === 'string') {
    const ms = new Date(fallback).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
};

const STUDENT_AVATAR_PALETTES = [
  { bg: '#FFE4E6', text: '#BE123C', border: '#FDA4AF' }, // Rose
  { bg: '#EDE9FE', text: '#6D28D9', border: '#C4B5FD' }, // Violet
  { bg: '#E0F2FE', text: '#0369A1', border: '#7DD3FC' }, // Sky
  { bg: '#DCFCE7', text: '#15803D', border: '#86EFAC' }, // Emerald
  { bg: '#FEF3C7', text: '#B45309', border: '#FCD34D' }, // Amber
  { bg: '#E0E7FF', text: '#4338CA', border: '#A5B4FC' }, // Indigo
  { bg: '#FCE7F3', text: '#BE185D', border: '#F9A8D4' }, // Pink
  { bg: '#CCFBF1', text: '#0F766E', border: '#5EEAD4' }, // Teal
];

const getStudentAvatarStyle = (seed: string) => {
  const str = String(seed || 'siswa').toLowerCase().trim();
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return STUDENT_AVATAR_PALETTES[hash % STUDENT_AVATAR_PALETTES.length];
};

const getUrgencyStripeColor = (kind: AttentionKind): string => {
  if (kind === 'Rujukan Guru') return '#EF4444'; // merah rujukan baru
  if (kind === 'Pelimpahan') return '#2D6BFF'; // biru pelimpahan masuk
  if (kind === 'Tindak Lanjut') return '#F59E0B'; // kuning tindak lanjut
  return '#2D6BFF'; // biru perlu dibina
};

const isSameCalendarDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const formatRelativeTime = (sortMs: number, fallbackDate: string | undefined, nowDate: Date): string => {
  if (!sortMs || sortMs <= 0 || Number.isNaN(sortMs)) {
    return formatCompactRujukanDate(fallbackDate);
  }
  const dt = new Date(sortMs);
  if (Number.isNaN(dt.getTime())) {
    return formatCompactRujukanDate(fallbackDate);
  }

  const diffMs = nowDate.getTime() - sortMs;
  if (diffMs < 0) {
    return isSameCalendarDay(dt, nowDate) ? 'baru saja' : formatCompactRujukanDate(fallbackDate);
  }

  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'baru saja';
  if (diffMin < 60) return `${diffMin} mnt lalu`;

  if (isSameCalendarDay(dt, nowDate)) {
    const hrs = Math.max(1, Math.floor(diffMin / 60));
    return `${hrs} jam lalu`;
  }

  const yesterday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 1);
  if (isSameCalendarDay(dt, yesterday)) {
    return 'kemarin';
  }

  return formatCompactRujukanDate(fallbackDate);
};

export default function DashboardView({
  students = [],
  totalSchoolStudentsCount,
  isLoadingCounts = false,
  violations = [],
  services = [],
  achievements = [],
  activeCounselor,
  activeRole,
  onNavigateToTab,
  onNavigateToForm,
  onHandleAttentionItem,
  onOpenMenu,
  onOpenViolationDetail,
  onUpdateViolationStatus,
  onOpenOnboardingAction,
}: DashboardViewProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [studentQuery, setStudentQuery] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [showAttentionModal, setShowAttentionModal] = useState<boolean>(false);
  const [selectedDelegationService, setSelectedDelegationService] = useState<CounselingService | null>(null);
  const [showRecentModal, setShowRecentModal] = useState<boolean>(false);
  const [dismissedOnboarding, setDismissedOnboarding] = useState<boolean>(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  const schoolId = activeCounselor?.schoolId || getActiveSchoolId();
  const schoolCfg = getSchoolConfig(schoolId);
  const isAdmin = useMemo(
    () => isAdministrator(activeCounselor, activeRole),
    [activeCounselor, activeRole]
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // Close search dropdown on outside click
  useEffect(() => {
    if (!searchFocused) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [searchFocused]);

  // Real Firestore cloud collections for wali kelas, attendance history & daily journals
  const [waliKelasList, setWaliKelasList] = useState<WaliKelasConfig[]>(() =>
    getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', schoolId)
  );
  const [attendanceHistory, setAttendanceHistory] = useState<ClassAttendanceRecord[]>(() =>
    getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
  );
  const [dailyJournals, setDailyJournals] = useState<BKJournalEntry[]>(() =>
    getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId)
  );

  useEffect(() => {
    setWaliKelasList(getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', schoolId));
    setAttendanceHistory(getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId));
    setDailyJournals(getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId));
    const unsubW = subscribeCloudCollection<WaliKelasConfig>(
      'bk_walikelas_config',
      (list) => setWaliKelasList(list),
      schoolId
    );
    const unsubA = subscribeCloudCollection<ClassAttendanceRecord>(
      'bk_attendance_history',
      (list) => setAttendanceHistory(list),
      schoolId
    );
    const unsubJ = subscribeCloudCollection<BKJournalEntry>(
      'bk_daily_journals',
      (list) => setDailyJournals(list || []),
      schoolId
    );
    return () => {
      unsubW();
      unsubA();
      unsubJ();
    };
  }, [schoolId]);

  const activeStudents = useMemo(
    () => (students || []).filter((s) => s && s.isDeleted !== true),
    [students]
  );

  const realStudentTotal = useMemo(
    () => Math.max(activeStudents.length, totalSchoolStudentsCount ?? 0),
    [activeStudents.length, totalSchoolStudentsCount]
  );

  const { customClasses: schoolCustomClasses } = useSchoolCustomClasses(schoolId);
  const schoolClassGroups = useMemo(
    () => buildSchoolClassGroups(activeStudents, schoolCustomClasses, schoolId),
    [activeStudents, schoolCustomClasses, schoolId]
  );
  const activeClassCount = schoolClassGroups.allLabels.length;

  const realViolations = useMemo(
    () => (violations || []).filter((v) => v && v.isDeleted !== true && isRealNonDummyViolation(v)),
    [violations]
  );

  const realServices = useMemo(
    () => (services || []).filter((s) => s && s.isDeleted !== true && isRealNonDummyService(s)),
    [services]
  );

  const realAchievements = useMemo(
    () => (achievements || []).filter((a) => a && a.isDeleted !== true),
    [achievements]
  );

  // Quick student search results in header
  const quickSearchMatches = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return [];
    return activeStudents
      .filter((s) => {
        const hay = `${s.name || ''} ${s.class || ''} ${s.nis || ''} ${s.nisn || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 5);
  }, [activeStudents, studentQuery]);

  // Monitor stats are now computed dynamically per selected period inside DashboardMonitorAnalyticsCard.

  /**
   * 4. PERLU PERHATIAN — 1 daftar gabungan urut paling mendesak:
   * - Rujukan Guru (status Baru dari guru lain, tampilkan nama guru pelapor)
   * - Tindak Lanjut (kasus proses / rujukan belum selesai)
   * - Perlu Dibina (siswa dari akumulasi Alpa >= 2 atau poin >= 15)
   */
  const allAttentionItems = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    const seenStudentIds = new Set<string>();
    const seenStudentNames = new Set<string>();
    const studentById = new Map<string, Student>();
    const studentByNameClass = new Map<string, Student>();

    activeStudents.forEach((st) => {
      if (st.id) studentById.set(String(st.id), st);
      if (st.name) {
        studentByNameClass.set(
          `${st.name.trim().toLowerCase()}|${String(st.class || '').trim().toLowerCase()}`,
          st
        );
      }
    });

    const markStudentSeen = (id: string, name: string, cls: string) => {
      if (id && id !== 'manual') seenStudentIds.add(String(id));
      if (name) {
        seenStudentNames.add(`${name.trim().toLowerCase()}|${cls.trim().toLowerCase()}`);
      }
    };

    const isStudentSeen = (id: string, name: string, cls: string) => {
      if (id && id !== 'manual' && seenStudentIds.has(String(id))) return true;
      return seenStudentNames.has(`${name.trim().toLowerCase()}|${cls.trim().toLowerCase()}`);
    };

    const resolveStudent = (v: ViolationRecord) => {
      return (
        (v.studentId && studentById.get(String(v.studentId))) ||
        studentByNameClass.get(
          `${String(v.studentName || '').trim().toLowerCase()}|${String(v.studentClass || '').trim().toLowerCase()}`
        ) ||
        null
      );
    };

    // A. Rujukan Guru berstatus Baru
    realViolations
      .filter(
        (v) =>
          isRujukanBaruPiket(v) &&
          !v.archivedFromRujukan &&
          getRujukanItemStatus(v) === 'Baru' &&
          !isCaseDelegatedToWali(v)
      )
      .sort((a, b) => getViolationSortMs(b) - getViolationSortMs(a))
      .forEach((v) => {
        const matched = resolveStudent(v);
        const sId = matched?.id || v.studentId || '';
        const sName = matched?.name || v.studentName || 'Siswa';
        const sClass = matched?.class || v.studentClass || '-';
        const cat = getRujukanCategoryLabel(v);
        const behavior = getRujukanSpecificBehaviors(v)[0];
        const reason =
          behavior && behavior.toLowerCase() !== cat.toLowerCase()
            ? `${cat} — ${behavior}`
            : cat;
        const pts = Number(matched?.violationPoints || v.pointsAdded || 0);
        items.push({
          key: `rujukan-${v.id}`,
          kind: 'Rujukan Guru',
          studentId: sId,
          studentName: sName,
          studentClass: sClass,
          reason,
          reporterName: getRujukanReporterName(v),
          urgencyScore: 1000 + Math.min(200, pts * 2),
          sortMs: getViolationSortMs(v),
          violation: v,
        });
        markStudentSeen(sId, sName, sClass);
      });

    // B. Tindak Lanjut (kasus belum selesai yang bukan Rujukan Guru Baru)
    const followUpCandidates = realViolations
      .filter((v) => {
        if (isCaseDelegatedToWali(v)) return false;
        const st = getRujukanItemStatus(v);
        if (st === 'Selesai') return false;
        if (isRujukanBaruPiket(v) && !v.archivedFromRujukan && st === 'Baru') return false;
        return true;
      })
      .sort((a, b) => getViolationSortMs(b) - getViolationSortMs(a));

    followUpCandidates.forEach((v) => {
      const matched = resolveStudent(v);
      const sId = matched?.id || v.studentId || '';
      const sName = matched?.name || v.studentName || 'Siswa';
      const sClass = matched?.class || v.studentClass || '-';
      if (isStudentSeen(sId, sName, sClass)) return;

      const st = getRujukanItemStatus(v);
      const cat = getRujukanCategoryLabel(v);
      const pts = Number(matched?.violationPoints || v.pointsAdded || 0);
      const reason =
        v.delegation?.status === 'dikembalikan_bk'
          ? `Dikembalikan wali · ${cat}`
          : st === 'Baru'
            ? `Belum ditangani · ${cat}`
            : `Dalam proses · ${cat}`;
      items.push({
        key: `tindak-${v.id}`,
        kind: 'Tindak Lanjut',
        studentId: sId,
        studentName: sName,
        studentClass: sClass,
        reason,
        urgencyScore: (st === 'Baru' ? 750 : 600) + Math.min(180, pts * 2),
        sortMs: getViolationSortMs(v),
        violation: v,
      });
      markStudentSeen(sId, sName, sClass);
    });

    // C. Perlu Dibina (akumulasi Alpa >= 2 atau poin >= 15)
    const alpaByKey = new Map<string, number>();
    const studentMetaByKey = new Map<string, { id: string; name: string; cls: string; pts: number }>();

    activeStudents.forEach((st) => {
      const key = st.id
        ? `id:${st.id}`
        : `nc:${(st.name || '').trim().toLowerCase()}|${(st.class || '').trim().toLowerCase()}`;
      studentMetaByKey.set(key, {
        id: st.id || '',
        name: st.name || 'Siswa',
        cls: st.class || '-',
        pts: Number(st.violationPoints || 0),
      });
    });

    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true || !Array.isArray(rec.records)) return;
      rec.records.forEach((r: any) => {
        const status = String(r?.status || '').toUpperCase();
        if (status !== 'A' && status !== 'ALPA') return;
        const matched =
          (r.studentId && studentById.get(String(r.studentId))) ||
          studentByNameClass.get(
            `${String(r.studentName || r.name || '').trim().toLowerCase()}|${String(rec.class || '').trim().toLowerCase()}`
          ) ||
          null;
        const id = matched?.id || r.studentId || '';
        const name = matched?.name || r.studentName || r.name || 'Siswa';
        const cls = matched?.class || rec.class || '-';
        const key = id
          ? `id:${id}`
          : `nc:${name.trim().toLowerCase()}|${cls.trim().toLowerCase()}`;
        alpaByKey.set(key, (alpaByKey.get(key) || 0) + 1);
        if (!studentMetaByKey.has(key)) {
          studentMetaByKey.set(key, {
            id,
            name,
            cls,
            pts: Number(matched?.violationPoints || 0),
          });
        }
      });
    });

    studentMetaByKey.forEach((meta, key) => {
      const alpa = alpaByKey.get(key) || 0;
      const pts = meta.pts;
      if (alpa < 2 && pts < 15) return;
      if (isStudentSeen(meta.id, meta.name, meta.cls)) return;

      const parts: string[] = [];
      if (alpa > 0) parts.push(`${alpa}x Alpa`);
      if (pts > 0) parts.push(`${pts} poin`);
      items.push({
        key: `dibina-${key}`,
        kind: 'Perlu Dibina',
        studentId: meta.id,
        studentName: meta.name,
        studentClass: meta.cls,
        reason: parts.join(' · '),
        urgencyScore: 200 + alpa * 25 + pts * 2,
        sortMs: 0,
      });
      markStudentSeen(meta.id, meta.name, meta.cls);
    });

    // A2. Pelimpahan Layanan BK masuk untuk penerima / dikembalikan ke BK
    realServices.forEach((s) => {
      const del = s.delegation;
      if (!del) return;
      const isIncoming = del.status === 'dilimpahkan' && isServiceDelegatedToUser(s, activeCounselor, activeRole, schoolId);
      const isReturnedToBk = del.status === 'dikembalikan_bk';
      if (!isIncoming && !isReturnedToBk) return;

      const st = s.students?.[0];
      const sId = st?.id || '';
      const sName = st?.name || 'Siswa';
      const sClass = st?.class || '-';
      const sortMs = toSortMs(s.date, s.startTime, del.respondedAt || del.delegatedAt);

      if (isReturnedToBk) {
        items.push({
          key: `del-ret-${s.id}`,
          kind: 'Tindak Lanjut',
          studentId: sId,
          studentName: sName,
          studentClass: sClass,
          reason: `Dikembalikan ke BK oleh ${del.respondedByName || del.recipientName}${del.responseNote ? ` · ${del.responseNote}` : ''}`,
          reporterName: del.respondedByName || del.recipientName,
          urgencyScore: 950,
          sortMs,
          service: s,
        });
      } else {
        items.push({
          key: `del-in-${s.id}`,
          kind: 'Pelimpahan',
          studentId: sId,
          studentName: sName,
          studentClass: sClass,
          reason: del.noteForRecipient
            ? `${del.targetLabel}: ${del.noteForRecipient}`
            : `Pelimpahan ${del.targetLabel} · ${s.problem || s.serviceType}`,
          reporterName: del.delegatedByName || s.counselorName || 'Guru BK',
          urgencyScore: 980,
          sortMs,
          service: s,
        });
      }
      markStudentSeen(sId, sName, sClass);
    });

    return items.sort((a, b) => {
      if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
      return b.sortMs - a.sortMs;
    });
  }, [activeStudents, realViolations, realServices, attendanceHistory, activeCounselor, activeRole, schoolId]);

  const topAttentionItems = useMemo(() => allAttentionItems.slice(0, 5), [allAttentionItems]);

  /**
   * KEGIATAN TERBARU — garis waktu vertikal gabungan dari 5 jenis:
   * Layanan (hati pink), Kedisiplinan (perisai merah), Absensi (centang hijau),
   * Apresiasi (bintang kuning), Jurnal (buku biru)
   */
  const allRecentActivities = useMemo(() => {
    type TimelineIconType = 'layanan' | 'kedisiplinan' | 'absensi' | 'apresiasi' | 'jurnal';
    type RecentRow = {
      key: string;
      typeLabel: string;
      title: string;
      description: string;
      relativeTime: string;
      sortMs: number;
      targetView: string;
      searchQuery?: string;
      violation?: ViolationRecord;
      icon: TimelineIconType;
      nodeBg: string;
      nodeRing: string;
      nodeText: string;
      tagClass: string;
    };

    const rows: RecentRow[] = [];

    realServices.forEach((s) => {
      const studentName = s.students?.[0]?.name || s.targetType || 'Layanan BK';
      const sortMs = toSortMs(s.date, s.startTime, (s as any).createdAt);
      rows.push({
        key: `srv-${s.id}`,
        typeLabel: 'Layanan',
        title: studentName,
        description: `${s.serviceType || 'Layanan BK'}${s.problem ? ` · ${s.problem}` : ''}`,
        relativeTime: formatRelativeTime(sortMs, s.date, now),
        sortMs,
        targetView: 'layanan-bk',
        searchQuery: s.students?.[0]?.name || undefined,
        icon: 'layanan',
        nodeBg: 'bg-[#EC4899]',
        nodeRing: 'ring-[#FCE7F3]',
        nodeText: 'text-white',
        tagClass: 'text-[#BE185D]',
      });
    });

    realViolations.forEach((v) => {
      const sortMs = getViolationSortMs(v);
      const cat = getRujukanCategoryLabel(v);
      rows.push({
        key: `vio-${v.id}`,
        typeLabel: 'Kedisiplinan',
        title: v.studentName || 'Siswa',
        description: `${v.studentClass ? `Kelas ${v.studentClass} · ` : ''}${cat}`,
        relativeTime: formatRelativeTime(sortMs, v.date, now),
        sortMs,
        targetView: 'rujukan-piket',
        searchQuery: v.studentName || undefined,
        violation: v,
        icon: 'kedisiplinan',
        nodeBg: 'bg-[#EF4444]',
        nodeRing: 'ring-[#FEE2E2]',
        nodeText: 'text-white',
        tagClass: 'text-[#B91C1C]',
      });
    });

    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true) return;
      const absentCount = Array.isArray(rec.records)
        ? rec.records.filter((r: any) =>
            ['A', 'I', 'S', 'ALPA', 'IZIN', 'SAKIT'].includes(String(r?.status || '').toUpperCase())
          ).length
        : 0;
      const sortMs = toSortMs(rec.date, undefined, rec.lastUpdatedIso || rec.updatedAt);
      rows.push({
        key: `att-${rec.id}`,
        typeLabel: 'Absensi',
        title: `Kelas ${rec.class || '-'}`,
        description:
          absentCount > 0 ? `Absensi tercatat · ${absentCount} tidak hadir` : 'Absensi tercatat · Semua hadir',
        relativeTime: formatRelativeTime(sortMs, rec.date, now),
        sortMs,
        targetView: 'absensi',
        icon: 'absensi',
        nodeBg: 'bg-[#00C875]',
        nodeRing: 'ring-[#D1FAE5]',
        nodeText: 'text-white',
        tagClass: 'text-[#047857]',
      });
    });

    realAchievements.forEach((a) => {
      const sortMs = toSortMs(a.date, a.time, (a as any).createdAt);
      rows.push({
        key: `ach-${a.id}`,
        typeLabel: 'Apresiasi',
        title: a.studentName || 'Siswa',
        description: `${a.achievementName || 'Apresiasi Siswa'}${a.pointsReward ? ` (+${a.pointsReward})` : ''}`,
        relativeTime: formatRelativeTime(sortMs, a.date, now),
        sortMs,
        targetView: 'apresiasi',
        searchQuery: a.studentName || undefined,
        icon: 'apresiasi',
        nodeBg: 'bg-[#FFC224]',
        nodeRing: 'ring-[#FEF3C7]',
        nodeText: 'text-[#141418]',
        tagClass: 'text-[#A16207]',
      });
    });

    (dailyJournals || []).forEach((j) => {
      if (!j || (j as any).isDeleted === true) return;
      const sortMs = toSortMs(j.date, j.startTime, j.createdAt);
      const title = j.target && j.target.trim() ? j.target.trim() : j.title || 'Jurnal BK';
      const desc =
        j.target && j.target.trim() && j.title
          ? `${j.activityType || 'Jurnal'} · ${j.title}`
          : j.activityType || j.description || 'Catatan Jurnal Harian';
      rows.push({
        key: `jrn-${j.id}`,
        typeLabel: 'Jurnal',
        title,
        description: desc,
        relativeTime: formatRelativeTime(sortMs, j.date, now),
        sortMs,
        targetView: 'jurnal-harian',
        icon: 'jurnal',
        nodeBg: 'bg-[#2D6BFF]',
        nodeRing: 'ring-[#DBEAFE]',
        nodeText: 'text-white',
        tagClass: 'text-[#1D4ED8]',
      });
    });

    return rows.sort((a, b) => b.sortMs - a.sortMs);
  }, [realServices, realViolations, attendanceHistory, realAchievements, dailyJournals, now]);

  const recentActivities = useMemo(() => allRecentActivities.slice(0, 3), [allRecentActivities]);
  const modalRecentActivities = useMemo(() => allRecentActivities.slice(0, 25), [allRecentActivities]);

  const handleOpenRecentActivity = (row: (typeof allRecentActivities)[number]) => {
    if (row.violation && onOpenViolationDetail) {
      onOpenViolationDetail(row.violation);
      return;
    }
    onNavigateToTab(row.targetView, row.searchQuery);
  };

  const showOnboardingGuide =
    !dismissedOnboarding &&
    !isLoadingCounts &&
    (realStudentTotal === 0 || activeClassCount === 0);

  const counselorName = activeCounselor?.name || 'Guru BK';
  const roleText = isAdmin ? 'Admin Sekolah' : 'Guru BK';
  const schoolNameUpper = String(schoolCfg.schoolName || 'Sekolah Aktif').toUpperCase();
  const initials = getInitials(counselorName);
  const hasPhotoAvatar =
    Boolean(activeCounselor?.avatar) &&
    /^(https?:|data:image\/|\/)/i.test(String(activeCounselor?.avatar || ''));

  const handleTangani = (item: AttentionItem) => {
    if (item.service?.delegation) {
      setSelectedDelegationService(item.service);
      return;
    }

    const payload: AttentionHandlePayload = {
      studentId: item.studentId || undefined,
      studentName: item.studentName,
      studentClass: item.studentClass,
      problem: `${item.kind}: ${item.reason}`,
      description:
        item.kind === 'Rujukan Guru' && item.reporterName
          ? `Tindak lanjut rujukan dari ${item.reporterName}. ${item.violation?.notes || item.reason}`
          : item.violation?.notes || item.reason,
      violation: item.violation,
    };

    if (onHandleAttentionItem) {
      onHandleAttentionItem(payload);
      return;
    }

    if (item.violation && onUpdateViolationStatus) {
      onUpdateViolationStatus(
        item.violation.id,
        'Guru BK',
        'Sedang ditangani melalui Layanan BK.'
      );
    }
    onNavigateToForm('tambah-layanan', item.studentId || undefined);
  };

  const handleOpenAttentionRow = (item: AttentionItem) => {
    if (item.service?.delegation) {
      setSelectedDelegationService(item.service);
      return;
    }
    if (item.violation && onOpenViolationDetail) {
      onOpenViolationDetail(item.violation);
      return;
    }
    if (item.violation) {
      onNavigateToTab('rujukan-piket', item.studentName);
      return;
    }
    onNavigateToTab('profil-siswa', item.studentId || item.studentName);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = studentQuery.trim();
    setSearchFocused(false);
    onNavigateToTab('data-siswa', q || undefined);
  };

  const handleFourDotMenuClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768 && onOpenMenu) {
      onOpenMenu();
      return;
    }
    onNavigateToTab('lainnya');
  };

  const timeGreeting = getTimeGreeting(now);
  const schoolNameReadable = String(schoolCfg.schoolName || 'Sekolah Aktif');

  return (
    <div className="relative space-y-4 pb-6 overflow-x-clip">
      {/* Subtle warm golden ambient glow top-right matching mockup */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 w-64 h-64 rounded-full opacity-55 -z-10"
        style={{
          background:
            'radial-gradient(circle, rgba(255, 209, 71, 0.36) 0%, rgba(255, 229, 148, 0.14) 45%, rgba(250, 249, 245, 0) 75%)',
        }}
      />

      {/* 1. KEPALA: sapaan ikut waktu, nama lengkap besar, peran & sekolah, foto bulat + menu kotak 4, kolom cari siswa kaca buram */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="space-y-3.5 pt-1"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-[#52525B] leading-snug">
              {timeGreeting}
            </p>
            <h1
              className="mt-0.5 text-[27px] sm:text-[32px] font-extrabold text-[#141418] leading-[1.06] tracking-[-0.03em] break-words"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              {counselorName}
            </h1>
            <div className="mt-2 flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-3.5 h-1.5 rounded-full bg-gradient-to-r from-[#FFC224] to-[#FFE082] shrink-0"
              />
              <p className="text-[12px] font-semibold text-[#52525B] leading-snug truncate">
                {roleText} &bull; {schoolNameReadable}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 pt-1">
            <button
              type="button"
              onClick={() => onNavigateToTab('pengaturan')}
              aria-label="Buka Profil Saya"
              title="Buka Profil & ganti foto"
              className="w-[54px] h-[54px] rounded-full bg-white p-[3px] border border-[#FFC224]/70 shadow-[0_4px_14px_rgba(20,20,24,0.1)] shrink-0 cursor-pointer active:scale-95 transition-transform"
            >
              <span
                className="w-full h-full rounded-full overflow-hidden bg-[#FFC224] flex items-center justify-center font-extrabold text-[15px] text-[#141418]"
                style={{ fontFamily: '"Space Mono", monospace' }}
              >
                {hasPhotoAvatar ? (
                  <img
                    referrerPolicy="no-referrer"
                    src={activeCounselor!.avatar}
                    alt={counselorName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initials
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={handleFourDotMenuClick}
              aria-label="Buka Menu"
              title="Buka Menu"
              className="w-11 h-11 rounded-[14px] bg-white/90 hover:bg-white border border-white shadow-[0_4px_14px_rgba(20,20,24,0.08)] text-[#141418] flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-[18px] h-[18px]"
                fill="currentColor"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="2.3" />
                <circle cx="16" cy="8" r="2.3" />
                <circle cx="8" cy="16" r="2.3" />
                <circle cx="16" cy="16" r="2.3" />
              </svg>
            </button>
          </div>
        </div>

        {/* Kolom Cari Siswa (kaca buram) */}
        <div ref={searchWrapRef} className="relative">
          <form onSubmit={handleSearchSubmit} className="relative flex items-center">
            <Search className="w-4 h-4 text-[#52525B] absolute left-4 pointer-events-none z-10" />
            <input
              type="text"
              value={studentQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setStudentQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Cari siswa"
              aria-label="Cari siswa"
              className="glass-search-input w-full pl-11 pr-9 h-[44px] text-[13.5px] font-medium text-[#141418] placeholder:text-[#52525B]/80 focus:outline-none"
            />
            {studentQuery && (
              <button
                type="button"
                onClick={() => setStudentQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-3 w-6 h-6 rounded-full hover:bg-black/8 text-[#52525B] flex items-center justify-center cursor-pointer z-10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          {searchFocused && studentQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-[16px] bg-white/95 backdrop-blur-md border border-[#141418]/10 shadow-[0_12px_28px_rgba(20,20,24,0.12)] overflow-hidden">
              {quickSearchMatches.length === 0 ? (
                <button
                  type="button"
                  onClick={handleSearchSubmit}
                  className="w-full px-3.5 py-3 text-left text-[12px] font-medium text-[#52525B] hover:bg-[#FAF9F5] cursor-pointer"
                >
                  Tidak ada hasil langsung. Tekan untuk cari &ldquo;{studentQuery.trim()}&rdquo; di halaman Siswa.
                </button>
              ) : (
                <div className="divide-y divide-[#141418]/8">
                  {quickSearchMatches.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setSearchFocused(false);
                        setStudentQuery('');
                        onNavigateToTab('profil-siswa', st.id || st.name);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#FFF8E1]/70 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-extrabold text-[#141418] truncate">
                          {st.name}
                        </p>
                        <p className="text-[11px] font-medium text-[#52525B] truncate">
                          Kelas {st.class || '-'}{st.nis ? ` · NIS ${st.nis}` : ''}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#52525B] shrink-0" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleSearchSubmit}
                    className="w-full px-3.5 py-2 bg-[#FAF9F5] text-center text-[11.5px] font-bold text-[#141418] hover:bg-[#ECEAE2]/70 cursor-pointer"
                  >
                    Lihat semua hasil di halaman Siswa
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </motion.section>

      {/* Panduan awal (muncul hanya jika sekolah benar-benar belum punya data kelas/siswa) */}
      {showOnboardingGuide && (
        <section className="neo-card overflow-hidden">
          <div className="px-4 py-2.5 bg-[#FFF3CC] border-b border-[#141418]/12 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#7A5300]">
                Panduan Langkah Awal Sekolah
              </p>
              <h2
                className="text-[14px] font-extrabold text-[#141418] leading-snug"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                Siapkan Data Sekolah dalam 3 Langkah
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setDismissedOnboarding(true)}
              aria-label="Sembunyikan panduan awal"
              className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-black/10 text-[#141418] shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="divide-y md:divide-y-0 md:grid md:grid-cols-3 md:divide-x divide-[#141418]/10">
            {[
              { num: '01', title: 'Buat Kelas', done: activeClassCount > 0, cta: activeClassCount > 0 ? 'Kelola' : 'Buat Kelas', action: 'kelas' as const },
              { num: '02', title: 'Import Siswa', done: realStudentTotal > 0, cta: realStudentTotal > 0 ? 'Lihat Siswa' : 'Import Excel', action: 'import-siswa' as const },
              { num: '03', title: 'Wali Kelas', done: waliKelasList.length > 0, cta: waliKelasList.length > 0 ? 'Kelola' : 'Atur Wali', action: 'walikelas' as const },
            ].map((step) => (
              <div key={step.num} className="px-4 py-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-md border border-[#141418]/15 flex items-center justify-center font-mono text-[10px] font-bold shrink-0 ${
                      step.done ? 'bg-[#00C875] text-[#141418]' : 'bg-[#FAF9F5] text-[#141418]'
                    }`}
                  >
                    {step.done ? <Check className="w-3 h-3 stroke-[3]" /> : step.num}
                  </span>
                  <span className="text-[12.5px] font-bold text-[#141418] truncate">{step.title}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenOnboardingAction) {
                      onOpenOnboardingAction(step.action);
                    } else if (step.action === 'import-siswa') {
                      onNavigateToTab('data-siswa');
                    } else {
                      onNavigateToTab('pengaturan');
                    }
                  }}
                  className="h-8 px-2.5 rounded-[9px] bg-[#141418] text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
                >
                  {step.cta}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. SATU KARTU GELAP TERPADU: MONITOR & GRAFIK (dengan pilihan Periode interaktif) */}
      <DashboardMonitorAnalyticsCard
        services={realServices}
        violations={realViolations}
        attendanceHistory={attendanceHistory}
        achievements={realAchievements}
        now={now}
        onNavigateToTab={(tab) => onNavigateToTab(tab)}
      />

      {/* 3. PERLU PERHATIAN (kaca buram putih, inisial warna unik per siswa, garis urgensi kiri) */}
      <section className="glass-dashboard-card overflow-hidden">
        <div
          className="px-4 py-3 border-b border-white/80 flex items-center justify-between gap-2"
          style={{
            background:
              'linear-gradient(135deg, rgba(255, 241, 232, 0.72) 0%, rgba(255, 250, 235, 0.52) 55%, rgba(255, 255, 255, 0.45) 100%)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <h2
              className="text-[15px] font-extrabold text-[#141418] leading-tight whitespace-nowrap"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              Perlu Perhatian
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-extrabold tabular-nums whitespace-nowrap shrink-0 shadow-[0_2px_8px_rgba(255,92,53,0.22)] ${
                allAttentionItems.length > 0
                  ? 'bg-[#FF5C35] text-white'
                  : 'bg-[#00C875] text-white'
              }`}
            >
              {allAttentionItems.length} Siswa
            </span>
          </div>

          {allAttentionItems.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAttentionModal(true)}
              className="inline-flex items-center gap-0.5 text-[11.5px] font-bold text-[#3F3F46] hover:text-[#141418] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <span>Lihat Semua</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>

        {topAttentionItems.length === 0 ? (
          <div className="p-5 text-center space-y-1.5">
            <div className="w-9 h-9 mx-auto rounded-full bg-[#DCFCE7] text-[#15803D] flex items-center justify-center">
              <Check className="w-4 h-4 stroke-[3]" />
            </div>
            <p className="text-[12.5px] font-extrabold text-[#141418]">
              Tidak ada kasus mendesak saat ini
            </p>
            <p className="text-[11px] font-medium text-[#52525B]">
              Rujukan baru, tindak lanjut, dan siswa perlu dibina akan muncul di sini.
            </p>
          </div>
        ) : (
          <div className="p-3 space-y-2">
            {topAttentionItems.map((item) => {
              const avatarPalette = getStudentAvatarStyle(item.studentId || item.studentName);
              const stripeColor = getUrgencyStripeColor(item.kind);
              return (
                <div
                  key={item.key}
                  onClick={() => handleOpenAttentionRow(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenAttentionRow(item);
                    }
                  }}
                  className="relative overflow-hidden rounded-[14px] bg-white/82 hover:bg-white border border-white shadow-[0_3px_12px_rgba(20,20,24,0.05)] pl-3.5 pr-2.5 py-2.5 flex items-center gap-2.5 transition-all cursor-pointer active:scale-[0.99]"
                >
                  {/* Garis warna kiri sesuai urgensi */}
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 w-[4px]"
                    style={{ backgroundColor: stripeColor }}
                  />

                  {/* Inisial siswa bulat berwarna beda tiap siswa (tanpa foto) */}
                  <span
                    aria-hidden="true"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[11.5px] font-extrabold shrink-0 border"
                    style={{
                      backgroundColor: avatarPalette.bg,
                      color: avatarPalette.text,
                      borderColor: avatarPalette.border,
                    }}
                  >
                    {getInitials(item.studentName)}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-extrabold text-[#141418] truncate leading-tight">
                      {item.studentName}
                    </p>
                    <div className="mt-1 flex items-center gap-1.5 min-w-0 overflow-hidden">
                      <span className="px-1.5 py-[1px] rounded-md bg-[#F4F4F5] text-[#3F3F46] text-[9.5px] font-bold whitespace-nowrap shrink-0">
                        {item.studentClass}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-[1px] rounded-md border text-[9.5px] font-extrabold leading-tight whitespace-nowrap shrink-0 ${getAttentionBadgeClass(
                          item.kind
                        )}`}
                      >
                        {item.kind}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-medium text-[#52525B] truncate leading-snug">
                      {item.reason}
                      {item.kind === 'Rujukan Guru' && item.reporterName
                        ? ` · ${item.reporterName}`
                        : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTangani(item);
                    }}
                    className="h-8 px-2.5 rounded-[10px] bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/12 text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform shadow-[0_2px_6px_rgba(255,194,36,0.28)]"
                  >
                    Tangani
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. KEGIATAN TERBARU (garis waktu vertikal berwarna hidup, maks 3 baris + Lihat Semua) */}
      <section className="glass-dashboard-card overflow-hidden">
        <div
          className="px-4 py-3 border-b border-white/80 flex items-center justify-between gap-2"
          style={{
            background:
              'linear-gradient(135deg, rgba(235, 244, 255, 0.7) 0%, rgba(245, 240, 255, 0.5) 55%, rgba(255, 255, 255, 0.45) 100%)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-full bg-white/90 border border-[#141418]/10 text-[#2D6BFF] flex items-center justify-center shrink-0">
              <Clock className="w-3.5 h-3.5 stroke-[2.4]" />
            </span>
            <h2
              className="text-[15px] font-extrabold text-[#141418] leading-tight"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              Kegiatan Terbaru
            </h2>
          </div>

          {allRecentActivities.length > 0 && (
            <button
              type="button"
              onClick={() => setShowRecentModal(true)}
              className="inline-flex items-center gap-0.5 text-[11.5px] font-bold text-[#3F3F46] hover:text-[#141418] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <span>Lihat Semua</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>

        {recentActivities.length === 0 ? (
          <div className="px-4 py-5 text-center text-[12px] font-medium text-[#52525B]">
            Belum ada kegiatan terbaru yang tercatat.
          </div>
        ) : (
          <div className="p-3.5 relative">
            {/* Vertical timeline rail */}
            <div
              aria-hidden="true"
              className="absolute left-[31px] top-7 bottom-7 w-[2px] rounded-full"
              style={{
                background:
                  'linear-gradient(180deg, rgba(20,20,24,0.16) 0%, rgba(20,20,24,0.1) 80%, rgba(20,20,24,0.02) 100%)',
              }}
            />

            <div className="space-y-2.5">
              {recentActivities.map((row) => {
                const IconComp =
                  row.icon === 'layanan'
                    ? Heart
                    : row.icon === 'kedisiplinan'
                      ? ShieldAlert
                      : row.icon === 'absensi'
                        ? Check
                        : row.icon === 'apresiasi'
                          ? Star
                          : BookOpen;
                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => handleOpenRecentActivity(row)}
                    className="w-full relative flex items-center gap-3 text-left rounded-[14px] hover:bg-white/75 px-1.5 py-1.5 -mx-1.5 transition-colors cursor-pointer"
                  >
                    <span
                      className={`relative z-10 w-8 h-8 rounded-full ring-[3px] ${row.nodeBg} ${row.nodeRing} ${row.nodeText} flex items-center justify-center shrink-0 shadow-xs`}
                    >
                      <IconComp className="w-4 h-4 stroke-[2.4]" />
                    </span>

                    <div className="min-w-0 flex-1 rounded-[12px] bg-white/72 border border-white/90 px-3 py-2 shadow-[0_2px_8px_rgba(20,20,24,0.04)] flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-extrabold text-[#141418] truncate leading-snug">
                          {row.title}
                        </p>
                        <p className="text-[11px] font-medium text-[#52525B] truncate leading-snug mt-0.5">
                          <span className={`font-bold ${row.tagClass}`}>{row.typeLabel}</span>
                          {' · '}
                          {row.description}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold text-[#52525B] whitespace-nowrap shrink-0 tabular-nums">
                        {row.relativeTime}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <DashboardAttentionModal
        isOpen={showAttentionModal}
        items={allAttentionItems}
        onClose={() => setShowAttentionModal(false)}
        onTangani={handleTangani}
        onOpenItem={handleOpenAttentionRow}
      />

      <ServiceDelegationResponseModal
        service={selectedDelegationService}
        activeCounselor={activeCounselor}
        schoolId={schoolId}
        onClose={() => setSelectedDelegationService(null)}
      />

      {/* Modal Lihat Semua Kegiatan Terbaru */}
      <AnimatePresence>
        {showRecentModal && (
          <motion.div
            key="recent-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setShowRecentModal(false)}
            className="fixed inset-0 z-[80] bg-[#141418]/35 flex items-end md:items-center justify-center p-0 md:p-4"
          >
            <motion.div
              key="recent-modal-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Semua Kegiatan Terbaru"
              initial={{ y: 36, opacity: 0.92 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0.92 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[540px] max-h-[88dvh] flex flex-col bg-white rounded-t-[22px] md:rounded-[20px] border border-[#141418]/12 shadow-[0_14px_40px_rgba(20,20,24,0.18)] overflow-hidden"
            >
              <div className="px-4 py-3 bg-[#FAF9F5] border-b border-[#141418]/10 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h2
                    className="text-[15px] font-extrabold text-[#141418] leading-tight"
                    style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                  >
                    Semua Kegiatan Terbaru
                  </h2>
                  <p className="text-[11px] font-medium text-[#52525B] mt-0.5 tabular-nums">
                    Menampilkan {modalRecentActivities.length} aktivitas terakhir
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRecentModal(false)}
                  aria-label="Tutup daftar kegiatan"
                  className="w-8 h-8 rounded-full bg-white hover:bg-[#ECEAE2] border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.2]" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 relative custom-scrollbar">
                <div
                  aria-hidden="true"
                  className="absolute left-[31px] top-7 bottom-7 w-[2px] bg-[#141418]/10"
                />
                <div className="space-y-2.5">
                  {modalRecentActivities.map((row) => {
                    const IconComp =
                      row.icon === 'layanan'
                        ? Heart
                        : row.icon === 'kedisiplinan'
                          ? ShieldAlert
                          : row.icon === 'absensi'
                            ? Check
                            : row.icon === 'apresiasi'
                              ? Star
                              : BookOpen;
                    return (
                      <button
                        key={`modal-${row.key}`}
                        type="button"
                        onClick={() => {
                          setShowRecentModal(false);
                          handleOpenRecentActivity(row);
                        }}
                        className="w-full relative flex items-center gap-3 text-left rounded-[12px] hover:bg-[#FAF9F5] py-1 transition-colors cursor-pointer"
                      >
                        <span
                          className={`relative z-10 w-8 h-8 rounded-full ring-[3px] ${row.nodeBg} ${row.nodeRing} ${row.nodeText} flex items-center justify-center shrink-0`}
                        >
                          <IconComp className="w-4 h-4 stroke-[2.4]" />
                        </span>
                        <div className="min-w-0 flex-1 border-b border-[#141418]/6 pb-2 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-extrabold text-[#141418] truncate leading-snug">
                              {row.title}
                            </p>
                            <p className="text-[11px] font-medium text-[#52525B] truncate leading-snug">
                              <span className={`font-bold ${row.tagClass}`}>{row.typeLabel}</span>
                              {' · '}
                              {row.description}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-[#52525B] whitespace-nowrap shrink-0 tabular-nums">
                            {row.relativeTime}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
