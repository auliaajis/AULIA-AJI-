import { useState, useMemo, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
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
  AlertTriangle,
  HeartHandshake,
  UserCheck,
  Award,
  Inbox,
  Clock,
} from 'lucide-react';
import { isAdministrator } from '../utils/accessControl';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';
import DashboardMonitorAnalyticsCard from './DashboardMonitorAnalyticsCard';
import DashboardAttentionModal, {
  AttentionItem,
  getAttentionBadgeClass,
} from './DashboardAttentionModal';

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

const useCountUp = (target: number, durationMs = 1000): number => {
  const [val, setVal] = useState(0);
  const hasInitializedRef = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || hasInitializedRef.current) {
      setVal(target);
      hasInitializedRef.current = true;
      return;
    }

    let rafId = 0;
    const startTs = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTs;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(Math.round(target * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setVal(target);
        hasInitializedRef.current = true;
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return val;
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

  // Real Firestore cloud collections for wali kelas & attendance history
  const [waliKelasList, setWaliKelasList] = useState<WaliKelasConfig[]>(() =>
    getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', schoolId)
  );
  const [attendanceHistory, setAttendanceHistory] = useState<ClassAttendanceRecord[]>(() =>
    getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
  );

  useEffect(() => {
    setWaliKelasList(getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', schoolId));
    setAttendanceHistory(getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId));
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
    return () => {
      unsubW();
      unsubA();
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

  /**
   * 2. MONITOR PENANGANAN — satu sumber data (`realViolations`), saling lepas:
   * Setiap kasus masuk TEPAT ke 1 kategori sehingga:
   * Total Kasus === Baru + Proses + Dilimpahkan + Selesai
   * Persen Tuntas === Math.round((Selesai / Total Kasus) * 100)
   */
  const handlingStats = useMemo(() => {
    let baru = 0;
    let proses = 0;
    let dilimpahkan = 0;
    let selesai = 0;

    realViolations.forEach((v) => {
      if (!v.archivedFromRujukan && isCaseDelegatedToWali(v)) {
        dilimpahkan += 1;
        return;
      }
      const st = getRujukanItemStatus(v);
      if (st === 'Selesai') {
        selesai += 1;
      } else if (st === 'Sudah Ditindaklanjuti') {
        proses += 1;
      } else {
        baru += 1;
      }
    });

    const totalKasus = baru + proses + dilimpahkan + selesai;
    const selesaiPercent = totalKasus > 0 ? Math.round((selesai / totalKasus) * 100) : 0;
    const baruPct = totalKasus > 0 ? (baru / totalKasus) * 100 : 0;
    const prosesPct = totalKasus > 0 ? (proses / totalKasus) * 100 : 0;
    const dilimpahkanPct = totalKasus > 0 ? (dilimpahkan / totalKasus) * 100 : 0;
    const selesaiPct = totalKasus > 0 ? (selesai / totalKasus) * 100 : 0;

    return {
      totalKasus,
      baru,
      proses,
      dilimpahkan,
      selesai,
      selesaiPercent,
      baruPct,
      prosesPct,
      dilimpahkanPct,
      selesaiPct,
    };
  }, [realViolations]);

  const animTotalKasus = useCountUp(handlingStats.totalKasus, 950);
  const animBaru = useCountUp(handlingStats.baru, 950);
  const animProses = useCountUp(handlingStats.proses, 950);
  const animDilimpahkan = useCountUp(handlingStats.dilimpahkan, 950);
  const animSelesai = useCountUp(handlingStats.selesai, 950);
  const animSelesaiPercent = useCountUp(handlingStats.selesaiPercent, 1050);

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

    return items.sort((a, b) => {
      if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
      return b.sortMs - a.sortMs;
    });
  }, [activeStudents, realViolations, attendanceHistory]);

  const topAttentionItems = useMemo(() => allAttentionItems.slice(0, 5), [allAttentionItems]);

  /**
   * KEGIATAN TERBARU — maksimal 3 baris gabungan dari:
   * Layanan, Absensi, Kedisiplinan, Apresiasi
   */
  const recentActivities = useMemo(() => {
    type RecentRow = {
      key: string;
      typeLabel: string;
      title: string;
      subtitle: string;
      dateLabel: string;
      sortMs: number;
      targetView: string;
      iconBoxClass: string;
      icon: 'layanan' | 'absensi' | 'kedisiplinan' | 'apresiasi';
    };

    const rows: RecentRow[] = [];

    realServices.forEach((s) => {
      const studentName = s.students?.[0]?.name || s.targetType || 'Layanan BK';
      rows.push({
        key: `srv-${s.id}`,
        typeLabel: 'Layanan',
        title: s.serviceType || 'Layanan BK',
        subtitle: studentName,
        dateLabel: formatCompactRujukanDate(s.date),
        sortMs: toSortMs(s.date, s.startTime),
        targetView: 'layanan-bk',
        iconBoxClass: 'bg-[#2D6BFF] text-white',
        icon: 'layanan',
      });
    });

    realViolations.forEach((v) => {
      rows.push({
        key: `vio-${v.id}`,
        typeLabel: 'Kedisiplinan',
        title: `${v.studentName || 'Siswa'}${v.studentClass ? ` (${v.studentClass})` : ''}`,
        subtitle: getRujukanCategoryLabel(v),
        dateLabel: formatCompactRujukanDate(v.date),
        sortMs: getViolationSortMs(v),
        targetView: 'rujukan-piket',
        iconBoxClass: 'bg-[#FF5C35] text-white',
        icon: 'kedisiplinan',
      });
    });

    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true) return;
      const absentCount = Array.isArray(rec.records)
        ? rec.records.filter((r: any) => ['A', 'I', 'S', 'ALPA', 'IZIN', 'SAKIT'].includes(String(r?.status || '').toUpperCase())).length
        : 0;
      rows.push({
        key: `att-${rec.id}`,
        typeLabel: 'Absensi',
        title: `Absensi Kelas ${rec.class || '-'}`,
        subtitle: absentCount > 0 ? `${absentCount} tidak hadir` : 'Semua hadir',
        dateLabel: formatCompactRujukanDate(rec.date),
        sortMs: toSortMs(rec.date, undefined, rec.lastUpdatedIso || rec.updatedAt),
        targetView: 'absensi',
        iconBoxClass: 'bg-[#00C875] text-[#141418]',
        icon: 'absensi',
      });
    });

    realAchievements.forEach((a) => {
      rows.push({
        key: `ach-${a.id}`,
        typeLabel: 'Apresiasi',
        title: a.achievementName || 'Apresiasi Siswa',
        subtitle: `${a.studentName || 'Siswa'}${a.pointsReward ? ` (+${a.pointsReward})` : ''}`,
        dateLabel: formatCompactRujukanDate(a.date),
        sortMs: toSortMs(a.date, a.time),
        targetView: 'apresiasi',
        iconBoxClass: 'bg-[#FFC224] text-[#141418]',
        icon: 'apresiasi',
      });
    });

    return rows.sort((a, b) => b.sortMs - a.sortMs).slice(0, 3);
  }, [realServices, realViolations, attendanceHistory, realAchievements]);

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

      {/* 2. SATU KARTU GELAP TERPADU: MONITOR & GRAFIK */}
      <DashboardMonitorAnalyticsCard
        monitorStats={handlingStats}
        animTotalKasus={animTotalKasus}
        animBaru={animBaru}
        animProses={animProses}
        animDilimpahkan={animDilimpahkan}
        animSelesai={animSelesai}
        animSelesaiPercent={animSelesaiPercent}
        services={realServices}
        violations={realViolations}
        attendanceHistory={attendanceHistory}
        achievements={realAchievements}
        now={now}
        onNavigateToTab={(tab) => onNavigateToTab(tab)}
      />

      {/* 4. PERLU PERHATIAN (1 daftar gabungan maksimal 5 teratas) */}
      <section className="neo-card overflow-hidden">
        <div className="px-4 py-3 bg-[#FAF9F5] border-b border-[#141418]/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              className="text-[15px] font-extrabold text-[#141418] leading-tight flex items-center gap-1.5"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              <AlertTriangle className="w-4 h-4 text-[#FF5C35] shrink-0" />
              <span>Perlu Perhatian</span>
            </h2>
            <p className="text-[11px] font-medium text-[#52525B] mt-0.5 leading-snug">
              Gabungan rujukan guru, tindak lanjut &amp; pembinaan
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-white border border-[#141418]/12 font-mono text-[10.5px] font-bold text-[#141418] tabular-nums whitespace-nowrap shrink-0">
            {allAttentionItems.length} Total
          </span>
        </div>

        {topAttentionItems.length === 0 ? (
          <div className="p-5 text-center space-y-2">
            <p className="text-[12.5px] font-bold text-[#141418]">
              Tidak ada kasus mendesak saat ini
            </p>
            <p className="text-[11px] font-medium text-[#52525B]">
              Rujukan baru, tindak lanjut, dan siswa perlu dibina akan muncul di sini.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-[#141418]/10">
              {topAttentionItems.map((item) => (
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
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FFF8E1]/55 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-1.5 py-[1px] rounded-md border text-[9.5px] font-extrabold leading-tight whitespace-nowrap ${getAttentionBadgeClass(
                          item.kind
                        )}`}
                      >
                        {item.kind}
                      </span>
                      <span className="text-[11px] font-bold text-[#52525B]">
                        {item.studentClass}
                      </span>
                    </div>
                    <p className="text-[13px] font-extrabold text-[#141418] leading-snug break-words">
                      {item.studentName}
                    </p>
                    <p className="text-[11.5px] font-medium text-[#52525B] leading-snug break-words">
                      {item.reason}
                      {item.kind === 'Rujukan Guru' && item.reporterName
                        ? ` · Pelapor: ${item.reporterName}`
                        : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTangani(item);
                    }}
                    className="h-9 px-3 rounded-[10px] bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 text-[11.5px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform inline-flex items-center gap-1"
                  >
                    <HeartHandshake className="w-3.5 h-3.5 shrink-0" />
                    <span>Tangani</span>
                  </button>
                </div>
              ))}
            </div>

            {allAttentionItems.length > 5 && (
              <div className="px-4 py-2.5 bg-[#FAF9F5] border-t border-[#141418]/10">
                <button
                  type="button"
                  onClick={() => setShowAttentionModal(true)}
                  className="w-full h-9 px-3 rounded-[10px] bg-white hover:bg-[#FFF3CC]/70 text-[#141418] border border-[#141418]/14 text-[12px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>Lihat Semua ({allAttentionItems.length})</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* KEGIATAN TERBARU (maksimal 3 baris gabungan layanan, absensi, kedisiplinan, apresiasi) */}
      <section className="neo-card overflow-hidden">
        <div className="px-4 py-2.5 bg-[#FAF9F5] border-b border-[#141418]/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
            <h2
              className="text-[13px] font-extrabold text-[#141418] leading-tight"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              Kegiatan Terbaru
            </h2>
          </div>
          <span className="font-mono text-[9.5px] font-bold text-[#52525B] whitespace-nowrap">
            3 terakhir
          </span>
        </div>

        {recentActivities.length === 0 ? (
          <div className="px-4 py-4 text-center text-[12px] font-medium text-[#52525B]">
            Belum ada kegiatan terbaru yang tercatat.
          </div>
        ) : (
          <div className="divide-y divide-[#141418]/8">
            {recentActivities.map((row) => {
              const IconComp =
                row.icon === 'layanan'
                  ? HeartHandshake
                  : row.icon === 'absensi'
                    ? UserCheck
                    : row.icon === 'apresiasi'
                      ? Award
                      : Inbox;
              return (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => onNavigateToTab(row.targetView)}
                  className="w-full px-4 py-2.5 flex items-center gap-3 text-left hover:bg-[#FAF9F5] transition-colors cursor-pointer"
                >
                  <span
                    className={`w-8 h-8 rounded-[10px] border border-[#141418]/12 flex items-center justify-center shrink-0 ${row.iconBoxClass}`}
                  >
                    <IconComp className="w-4 h-4 stroke-[2.2]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-bold text-[#141418] truncate leading-snug">
                      {row.title}
                    </p>
                    <p className="text-[11px] font-medium text-[#52525B] truncate leading-snug">
                      {row.typeLabel} · {row.subtitle}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-bold text-[#52525B] whitespace-nowrap shrink-0 tabular-nums">
                    {row.dateLabel}
                  </span>
                </button>
              );
            })}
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
    </div>
  );
}
