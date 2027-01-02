import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import {
  ActiveRoleMode,
  AttendanceDoc,
  ClassAttendanceRecord,
  CounselingService,
  Counselor,
  Student,
  ViolationRecord,
} from '../types';
import { getCloudCollectionData, subscribeCloudCollection } from '../utils/firestoreSync';
import {
  fetchSchoolAttendances,
  mergeAttendancesToClassRecords,
} from '../utils/attendanceSync';
import { isValidSchoolId } from '../utils/schoolConfig';
import { buildSchoolClassGroups, useSchoolCustomClasses } from '../utils/schoolClasses';
import { getAssignedRombelList, isAdministrator } from '../utils/accessControl';
import {
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanReporterName,
  isCaseDelegatedToWali,
  isRujukanBaruPiket,
} from '../utils/rujukanHelper';
import { isRealNonDummyService, isRealNonDummyViolation } from '../utils/purgeDummyData';
import { isServiceDelegatedToUser } from '../utils/delegationHelper';
import {
  ELING_PREFS_UPDATED_EVENT,
  ElingPreferences,
  getDailyEncouragement,
  getElingAccountKey,
  getElingAvatarMeta,
  getElingTimeGreeting,
  getTeacherPoliteCall,
  loadElingPrefs,
  loadSeenElingAutoIds,
  markElingAutoIdsSeen,
  saveElingPrefs,
} from '../utils/elingConfig';
import ElingChatModal from './ElingChatModal';
import { buildElingPageInsights, ElingInsightItem } from '../utils/elingInsights';

const AUTO_POP_PREFIXES = ['ref-', 'abs-', 'due-', 'del-in-', 'del-ret-'];

interface ElingReminder {
  id: string;
  message: string;
  actionLabel: string;
  action: () => void;
}

interface ElingMascotWidgetProps {
  currentView: string;
  activeCounselor?: Counselor | null;
  activeRole?: ActiveRoleMode;
  schoolId: string;
  students: Student[];
  violations: ViolationRecord[];
  services: CounselingService[];
  isSidebarPinned?: boolean;
  selectedProfileStudent?: Student | null;
  onNavigateToTab: (tab: string, searchQuery?: string) => void;
  onOpenAbsensiClass: (className: string) => void;
  onOpenCatatLayanan?: (studentId?: string) => void;
}

const FORM_VIEWS = new Set([
  'tambah-layanan',
  'input-konseling',
  'layanan-konseling',
  'konseling',
  'form-layanan',
  'catat',
  'catat-pelanggaran',
  'catat-kasus',
  'apresiasi',
  'catat-apresiasi',
  'pusat-berkas',
  'dokumen-bk',
  'studio-pdf',
  'pdf-maker',
  'studio-pdf-maker',
  'panggilan-ortu',
  'panggilan-orang-tua',
  'panggilan',
  'surat-panggilan',
  'home-visit',
  'homevisit',
  'jurnal-harian',
  'jurnal',
]);

const toLocalYmd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const ElingMascotWidget: React.FC<ElingMascotWidgetProps> = ({
  currentView,
  activeCounselor,
  activeRole,
  schoolId,
  students,
  violations,
  services,
  isSidebarPinned = false,
  selectedProfileStudent = null,
  onNavigateToTab,
  onOpenAbsensiClass,
  onOpenCatatLayanan,
}) => {
  const accountKey = getElingAccountKey(activeCounselor);
  const [prefs, setPrefs] = useState<ElingPreferences>(() => loadElingPrefs(activeCounselor));
  const [isExpanded, setIsExpanded] = useState(false);
  const [isWaving, setIsWaving] = useState(false);
  const [isIdlePulse, setIsIdlePulse] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [cloudAttendances, setCloudAttendances] = useState<AttendanceDoc[]>([]);
  const [legacyAttendanceHistory, setLegacyAttendanceHistory] = useState<ClassAttendanceRecord[]>(() =>
    getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
  );
  const [now, setNow] = useState<Date>(() => new Date());

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasAutoBloomedRef = useRef(false);
  const autoShrinkTimerRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ x: number; side: 'left' | 'right'; moved: boolean } | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  // Sync prefs per account & listen to live changes from Profil
  useEffect(() => {
    setPrefs(loadElingPrefs(activeCounselor));
  }, [accountKey, activeCounselor]);

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.accountKey === accountKey) {
        setPrefs(loadElingPrefs(activeCounselor));
      }
    };
    window.addEventListener(ELING_PREFS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(ELING_PREFS_UPDATED_EVENT, onUpdated);
  }, [accountKey, activeCounselor]);

  // Live attendance sync matching AbsensiView (canonical `attendances` + legacy `bk_attendance_history`)
  useEffect(() => {
    setLegacyAttendanceHistory(
      getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
    );
    const unsub = subscribeCloudCollection<ClassAttendanceRecord>(
      'bk_attendance_history',
      (list) => setLegacyAttendanceHistory(list),
      schoolId
    );

    let mounted = true;
    const loadCanonicalAttendances = () => {
      if (!isValidSchoolId(schoolId)) return;
      fetchSchoolAttendances(schoolId)
        .then((docs) => {
          if (mounted) setCloudAttendances(docs);
        })
        .catch(() => {});
    };
    loadCanonicalAttendances();
    const onLocalAttChange = () => {
      setLegacyAttendanceHistory(
        getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
      );
      loadCanonicalAttendances();
    };
    window.addEventListener('bk_attendance_history_changed', onLocalAttChange);

    return () => {
      mounted = false;
      unsub();
      window.removeEventListener('bk_attendance_history_changed', onLocalAttChange);
    };
  }, [schoolId]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(t);
  }, []);

  const isOnFormView = FORM_VIEWS.has(currentView);
  const isHiddenByPref =
    prefs.visibility === 'hidden' ||
    (prefs.visibility === 'dashboard' && currentView !== 'dashboard');

  // Subtle occasional blink / micro-sway when visible & NOT filling a form
  useEffect(() => {
    if (isExpanded || isHiddenByPref || prefs.isQuickHidden || isOnFormView) {
      setIsIdlePulse(false);
      return;
    }
    const interval = window.setInterval(() => {
      setIsIdlePulse(true);
      window.setTimeout(() => setIsIdlePulse(false), 1150);
    }, 6400);
    return () => window.clearInterval(interval);
  }, [isExpanded, isHiddenByPref, prefs.isQuickHidden, isOnFormView]);

  // Close comic bubble when clicking outside (shrinks smoothly to peeking head state)
  useEffect(() => {
    if (!isExpanded) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [isExpanded]);

  const { customClasses } = useSchoolCustomClasses(schoolId);
  const activeStudents = useMemo(
    () => (students || []).filter((s) => s && s.isDeleted !== true),
    [students]
  );
  const schoolClassGroups = useMemo(
    () => buildSchoolClassGroups(activeStudents, customClasses, schoolId),
    [activeStudents, customClasses, schoolId]
  );

  const isAdminOrSuper = isAdministrator(activeCounselor || undefined, activeRole);
  const assignedRombels = useMemo(
    () => getAssignedRombelList(activeCounselor || undefined),
    [activeCounselor]
  );

  const realViolations = useMemo(
    () => (violations || []).filter((v) => v && v.isDeleted !== true && isRealNonDummyViolation(v)),
    [violations]
  );
  const realServices = useMemo(
    () => (services || []).filter((s) => s && s.isDeleted !== true && isRealNonDummyService(s)),
    [services]
  );

  const attendanceHistory = useMemo(
    () => mergeAttendancesToClassRecords(cloudAttendances, legacyAttendanceHistory, activeStudents),
    [cloudAttendances, legacyAttendanceHistory, activeStudents]
  );

  const todayStr = useMemo(() => toLocalYmd(now), [now]);

  // Deterministic contextual insight for the current active page
  const insightReport = useMemo(
    () =>
      buildElingPageInsights({
        currentView,
        targetStudent: selectedProfileStudent,
        students: activeStudents,
        violations: realViolations,
        services: realServices,
        attendanceHistory,
        allClasses: schoolClassGroups.allLabels,
        assignedRombels,
        isAdminOrSuper,
        activeCounselor,
        activeRole,
        schoolId,
        now,
      }),
    [
      currentView,
      selectedProfileStudent,
      activeStudents,
      realViolations,
      realServices,
      attendanceHistory,
      schoolClassGroups.allLabels,
      assignedRombels,
      isAdminOrSuper,
      activeCounselor,
      activeRole,
      schoolId,
      now,
    ]
  );

  // Priority-ordered live reminders (exact same rules & order)
  const reminders = useMemo<ElingReminder[]>(() => {
    const list: ElingReminder[] = [];

    // 1. Rujukan baru belum ditangani
    const newReferrals = realViolations.filter(
      (v) =>
        isRujukanBaruPiket(v) &&
        !v.archivedFromRujukan &&
        getRujukanItemStatus(v) === 'Baru' &&
        !isCaseDelegatedToWali(v)
    );
    if (newReferrals.length > 0) {
      const first = newReferrals[0];
      const reporter = getRujukanReporterName(first);
      const cat = getRujukanCategoryLabel(first);
      list.push({
        id: `ref-${first.id}`,
        message:
          newReferrals.length === 1
            ? `ada 1 rujukan baru untuk ${first.studentName || 'siswa'} (${cat}) dari ${reporter}.`
            : `ada ${newReferrals.length} rujukan baru belum ditangani. Terbaru: ${first.studentName || 'siswa'} dari ${reporter}.`,
        actionLabel: 'Tinjau Rujukan',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('rujukan-piket');
        },
      });
    }

    // 1b. Pelimpahan Layanan BK masuk untuk penerima / dikembalikan ke BK
    const incomingDelegations = realServices.filter(
      (s) =>
        s.delegation?.status === 'dilimpahkan' &&
        isServiceDelegatedToUser(s, activeCounselor, activeRole, schoolId)
    );
    if (incomingDelegations.length > 0) {
      const first = incomingDelegations[0];
      const studentName = first.students?.[0]?.name || 'siswa';
      const sender = first.delegation?.delegatedByName || first.counselorName || 'Guru BK';
      list.push({
        id: `del-in-${first.id}`,
        message:
          incomingDelegations.length === 1
            ? `ada 1 pelimpahan layanan untuk ${studentName} dari ${sender}.`
            : `ada ${incomingDelegations.length} pelimpahan layanan menunggu tindak lanjut Anda. Terbaru: ${studentName}.`,
        actionLabel: 'Buka Beranda',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('dashboard');
        },
      });
    }

    const returnedDelegations = realServices.filter(
      (s) => s.delegation?.status === 'dikembalikan_bk'
    );
    if (returnedDelegations.length > 0) {
      const first = returnedDelegations[0];
      const studentName = first.students?.[0]?.name || 'siswa';
      const byName = first.delegation?.respondedByName || first.delegation?.recipientName || 'penerima';
      list.push({
        id: `del-ret-${first.id}`,
        message: `pelimpahan ${studentName} dikembalikan ke BK oleh ${byName}.`,
        actionLabel: 'Tindak Lanjuti',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('dashboard');
        },
      });
    }

    // 2. Kelas ampuan belum diabsen hari ini (Admin/Super: semua kelas)
    const attendedTodaySet = new Set<string>();
    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true) return;
      if (String(rec.date || '').slice(0, 10) !== todayStr) return;
      const clsKey = String(rec.class || '').replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
      if (clsKey) attendedTodaySet.add(clsKey);
    });

    const targetClasses = isAdminOrSuper
      ? schoolClassGroups.allLabels
      : assignedRombels.length > 0
        ? assignedRombels
        : schoolClassGroups.allLabels;

    const missingClasses = targetClasses.filter((cls) => {
      const key = String(cls || '').replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
      return key && !attendedTodaySet.has(key);
    });

    if (missingClasses.length > 0) {
      const firstMissing = missingClasses[0];
      list.push({
        id: `abs-${todayStr}-${firstMissing}`,
        message:
          missingClasses.length === 1
            ? `kelas ${firstMissing} belum diabsen hari ini, mau saya bukakan?`
            : `ada ${missingClasses.length} kelas belum diabsen hari ini (${missingClasses.slice(0, 2).join(', ')}${missingClasses.length > 2 ? ', dll' : ''}).`,
        actionLabel: `Bukakan Absensi ${firstMissing}`,
        action: () => {
          setIsExpanded(false);
          onOpenAbsensiClass(firstMissing);
        },
      });
    }

    // 3. Tindak lanjut jatuh tempo
    const overdueCases = realViolations.filter((v) => {
      const st = getRujukanItemStatus(v);
      if (st === 'Selesai') return false;
      const dueDate = String(v.delegation?.batasWaktuLapor || v.restitutionDeadline || '').slice(0, 10);
      if (dueDate && dueDate <= todayStr) return true;
      const vDate = String(v.date || '').slice(0, 10);
      return Boolean(vDate && vDate < todayStr && st === 'Sudah Ditindaklanjuti');
    });
    if (overdueCases.length > 0) {
      const first = overdueCases[0];
      list.push({
        id: `due-${first.id}`,
        message:
          overdueCases.length === 1
            ? `tindak lanjut untuk ${first.studentName || 'siswa'} sudah perlu diperiksa lagi.`
            : `ada ${overdueCases.length} tindak lanjut yang sudah jatuh tempo menunggu evaluasi.`,
        actionLabel: 'Buka Tindak Lanjut',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('rujukan-piket');
        },
      });
    }

    // 4. Siswa Alpa beruntun / poin naik tajam
    const alpaCountMap = new Map<string, number>();
    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true || !Array.isArray(rec.records)) return;
      rec.records.forEach((r: any) => {
        const st = String(r?.status || '').toUpperCase();
        if (st !== 'A' && st !== 'ALPA') return;
        const id = String(r.studentId || '').trim();
        if (id) alpaCountMap.set(id, (alpaCountMap.get(id) || 0) + 1);
      });
    });

    const highRiskStudent = activeStudents
      .map((st) => ({
        student: st,
        alpa: alpaCountMap.get(String(st.id)) || 0,
        pts: Number(st.violationPoints || 0),
      }))
      .filter((x) => x.alpa >= 3 || x.pts >= 25)
      .sort((a, b) => b.pts + b.alpa * 10 - (a.pts + a.alpa * 10))[0];

    if (highRiskStudent) {
      const reasons: string[] = [];
      if (highRiskStudent.alpa >= 3) reasons.push(`${highRiskStudent.alpa}x Alpa`);
      if (highRiskStudent.pts >= 25) reasons.push(`${highRiskStudent.pts} poin`);
      list.push({
        id: `risk-${highRiskStudent.student.id}`,
        message: `${highRiskStudent.student.name} (${highRiskStudent.student.class}) tercatat ${reasons.join(' · ')}, yuk kita pantau.`,
        actionLabel: 'Buka Profil Siswa',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('profil-siswa', highRiskStudent.student.id);
        },
      });
    }

    // 5. Jadwal layanan hari ini
    const todayServices = realServices.filter(
      (s) => String(s.date || '').slice(0, 10) === todayStr && s.status === 'Terjadwal'
    );
    if (todayServices.length > 0) {
      const first = todayServices[0];
      const targetName = first.students?.[0]?.name || first.targetType || 'siswa';
      list.push({
        id: `srv-${first.id}`,
        message:
          todayServices.length === 1
            ? `ada jadwal ${first.serviceType} bersama ${targetName} hari ini${first.startTime ? ` pukul ${first.startTime}` : ''}.`
            : `ada ${todayServices.length} jadwal layanan BK hari ini.`,
        actionLabel: 'Lihat Layanan',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('layanan-bk');
        },
      });
    }

    return list;
  }, [
    realViolations,
    attendanceHistory,
    todayStr,
    isAdminOrSuper,
    schoolClassGroups.allLabels,
    assignedRombels,
    activeStudents,
    realServices,
    onNavigateToTab,
    onOpenAbsensiClass,
  ]);

  const reminderCount = reminders.length;
  const clampedIndex = reminderCount > 0 ? Math.min(activeIndex, reminderCount - 1) : 0;
  const activeReminder = reminderCount > 0 ? reminders[clampedIndex] : null;

  useEffect(() => {
    if (activeIndex >= reminders.length && reminders.length > 0) {
      setActiveIndex(reminders.length - 1);
    }
  }, [reminders.length, activeIndex]);

  // Auto-popup BIG state ONLY when there is a NEW unseen reminder among:
  // rujukan masuk (ref-), kelas belum diabsen (abs-), pantauan jatuh tempo (due-), pelimpahan (del-in-/del-ret-).
  // Never repeats the same reminder ID once shown!
  useEffect(() => {
    if (isHiddenByPref || prefs.isQuickHidden || isOnFormView || isChatOpen) return;
    const hasOpenDialog =
      typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));
    if (hasOpenDialog) return;

    const triggerable = reminders.filter((r) =>
      AUTO_POP_PREFIXES.some((prefix) => r.id.startsWith(prefix))
    );
    if (triggerable.length === 0) return;

    const seenSet = loadSeenElingAutoIds(activeCounselor);
    const firstNewIdx = reminders.findIndex(
      (r) =>
        AUTO_POP_PREFIXES.some((prefix) => r.id.startsWith(prefix)) &&
        !seenSet.has(r.id)
    );
    if (firstNewIdx === -1) return;

    markElingAutoIdsSeen(
      activeCounselor,
      triggerable.map((r) => r.id)
    );
    hasAutoBloomedRef.current = true;

    const timer = window.setTimeout(() => {
      setActiveIndex(firstNewIdx);
      setIsExpanded(true);
      setIsWaving(true);
      window.setTimeout(() => setIsWaving(false), 1250);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [reminders, activeCounselor, isHiddenByPref, prefs.isQuickHidden, isOnFormView, isChatOpen]);

  if (isHiddenByPref) {
    return null;
  }

  const avatarMeta = getElingAvatarMeta(prefs.avatar);
  const teacherCall = getTeacherPoliteCall(prefs.avatar, activeCounselor);
  const greeting = getElingTimeGreeting(now);
  const encouragement = getDailyEncouragement(now);
  const isRight = prefs.side === 'right';

  const handleToggleQuickHide = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (autoShrinkTimerRef.current) {
      window.clearTimeout(autoShrinkTimerRef.current);
      autoShrinkTimerRef.current = null;
    }
    const nextHidden = !prefs.isQuickHidden;
    if (nextHidden) {
      setIsExpanded(false);
    } else {
      setIsWaving(true);
      window.setTimeout(() => setIsWaving(false), 1100);
    }
    const updated = saveElingPrefs(activeCounselor, { isQuickHidden: nextHidden });
    setPrefs(updated);
  };

  const handleMascotClick = () => {
    if (dragStartRef.current?.moved) return;
    if (autoShrinkTimerRef.current) {
      window.clearTimeout(autoShrinkTimerRef.current);
      autoShrinkTimerRef.current = null;
    }
    // Every tap on Eling opens the contextual insight panel directly for the active page
    setIsExpanded(false);
    setIsChatOpen(true);
  };

  const handleOpenCatatLayananFromInsight = (studentId?: string) => {
    setIsChatOpen(false);
    const targetId =
      studentId ||
      (insightReport.pageKey === 'profil-siswa' ? selectedProfileStudent?.id : undefined);
    if (onOpenCatatLayanan) {
      onOpenCatatLayanan(targetId);
    } else {
      onNavigateToTab('tambah-layanan');
    }
  };

  const handleExecuteInsightAction = (item: ElingInsightItem) => {
    setIsChatOpen(false);
    if (item.actionType === 'open-absensi') {
      if (item.targetParam) {
        onOpenAbsensiClass(item.targetParam);
      } else {
        onNavigateToTab('absensi');
      }
      return;
    }
    if (item.actionType === 'open-student') {
      if (item.targetParam) {
        onNavigateToTab('profil-siswa', item.targetParam);
      } else {
        onNavigateToTab('data-siswa');
      }
      return;
    }
    if (item.actionType === 'catat-layanan') {
      handleOpenCatatLayananFromInsight(item.targetParam);
      return;
    }
    onNavigateToTab(item.targetTab || 'dashboard', item.targetParam);
  };

  const renderInsightModal = () => (
    <ElingChatModal
      isOpen={isChatOpen}
      avatarChoice={prefs.avatar}
      activeCounselor={activeCounselor}
      students={activeStudents}
      insightReport={insightReport}
      onExecuteInsightAction={handleExecuteInsightAction}
      onOpenCatatLayanan={() => handleOpenCatatLayananFromInsight()}
      onClose={() => setIsChatOpen(false)}
    />
  );

  // Drag left / right along bottom and persist side per account
  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartRef.current = { x: e.clientX, side: prefs.side, moved: false };
    setDragOffsetX(0);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    if (Math.abs(dx) > 8) {
      dragStartRef.current.moved = true;
    }
    setDragOffsetX(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current) return;
    const { moved } = dragStartRef.current;
    const clientX = e.clientX;
    setDragOffsetX(0);

    if (moved && typeof window !== 'undefined') {
      const nextSide = clientX > window.innerWidth / 2 ? 'right' : 'left';
      if (nextSide !== prefs.side) {
        const nextPrefs = saveElingPrefs(activeCounselor, { side: nextSide });
        setPrefs(nextPrefs);
      }
      window.setTimeout(() => {
        if (dragStartRef.current) dragStartRef.current.moved = false;
        dragStartRef.current = null;
      }, 40);
    } else {
      dragStartRef.current = null;
    }
  };

  const desktopLeftOffset = isSidebarPinned ? 'md:left-[252px]' : 'md:left-[84px]';
  const positionClass = isRight
    ? 'right-2.5 md:right-4'
    : `left-2 ${desktopLeftOffset}`;

  const goPrev = () => {
    if (reminderCount <= 1) return;
    setActiveIndex((prev) => (prev - 1 + reminderCount) % reminderCount);
  };

  const goNext = () => {
    if (reminderCount <= 1) return;
    setActiveIndex((prev) => (prev + 1) % reminderCount);
  };

  // Compact hidden state: ONLY the small circular eye button stays!
  if (prefs.isQuickHidden) {
    return (
      <>
        <div
          ref={containerRef}
          className={`fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+62px)] md:bottom-5 z-[45] ${positionClass}`}
        >
          <motion.button
            type="button"
            initial={{ scale: 0.75, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileTap={{ scale: 0.9 }}
            onClick={handleToggleQuickHide}
            aria-label="Munculkan Eling"
            title="Munculkan karakter Eling"
            className="relative w-10 h-10 rounded-full bg-white/92 backdrop-blur-md border border-[#141418]/12 shadow-[0_6px_18px_rgba(20,20,24,0.16)] text-[#141418] flex items-center justify-center cursor-pointer hover:bg-white transition-colors"
          >
            <Eye className="w-[18px] h-[18px] stroke-[2.2]" />
            {reminderCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#EF4444] text-white border-[1.5px] border-white text-[9px] font-extrabold flex items-center justify-center leading-none tabular-nums">
                {reminderCount > 9 ? '9+' : reminderCount}
              </span>
            )}
          </motion.button>
        </div>

        {renderInsightModal()}
      </>
    );
  }

  const renderStarburstBadge = (sizeClass: string, posClass: string, textClass: string) => (
    <motion.div
      key={`badge-${reminderCount}`}
      initial={{ scale: 0.65, rotate: -14 }}
      animate={{ scale: 1, rotate: -6 }}
      transition={{ type: 'spring', stiffness: 460, damping: 18 }}
      aria-label={`${reminderCount} pengingat`}
      className={`pointer-events-none absolute z-30 flex items-center justify-center drop-shadow-[0_3px_6px_rgba(220,38,38,0.45)] ${sizeClass} ${posClass}`}
    >
      <svg viewBox="0 0 44 44" className="w-full h-full overflow-visible" aria-hidden="true">
        <path
          d="M22 1 L26.5 9.6 L36 6.2 L33.5 15.8 L42.5 20.5 L34 25.5 L36.8 35.5 L26.8 32.8 L22 42.5 L17.2 32.8 L7.2 35.5 L10 25.5 L1.5 20.5 L10.5 15.8 L8 6.2 L17.5 9.6 Z"
          fill={reminderCount > 0 ? '#FF5722' : '#00C875'}
          stroke="#141418"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M22 5.2 L25.6 11.8 L32.8 9.2 L30.8 16.5 L37.6 20.2 L31.2 24.2 L33.2 31.8 L25.6 29.6 L22 36.8 L18.4 29.6 L10.8 31.8 L12.8 24.2 L6.4 20.2 L13.2 16.5 L11.2 9.2 L18.4 11.8 Z"
          fill={reminderCount > 0 ? '#FBBF24' : '#4ADE80'}
          opacity="0.92"
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-black leading-none tabular-nums ${textClass}`}
        style={{
          color: reminderCount > 0 ? '#DC2626' : '#065F46',
          textShadow: '0 1px 0 #FFFFFF, 0 -1px 0 #FFFFFF, 1px 0 0 #FFFFFF, -1px 0 0 #FFFFFF',
        }}
      >
        {reminderCount > 0 ? (reminderCount > 9 ? '9+' : reminderCount) : '✓'}
      </span>
    </motion.div>
  );

  // Compact idle state (KEADAAN DIAM) + Expanded follow-up bubble (KEADAAN TERBUKA) with separate sizes & AnimatePresence
  return (
    <>
      <AnimatePresence mode="wait">
        {!isExpanded ? (
          <motion.div
            key="eling-floating-collapsed"
            ref={containerRef}
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: isChatOpen ? 0 : 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.65 }}
            transition={{ type: 'spring', stiffness: 400, damping: 26 }}
            className={`fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+64px)] md:bottom-4 z-[45] ${
              isChatOpen ? 'pointer-events-none' : ''
            } ${isRight ? 'right-1.5 md:right-4' : `left-1.5 ${desktopLeftOffset}`}`}
            style={{
              transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
            }}
          >
            <motion.div
              animate={
                isIdlePulse && !isOnFormView
                  ? { opacity: 1, scale: [1, 1.04, 1], rotate: isRight ? [0, 4, -3, 0] : [0, -4, 3, 0], x: 0 }
                  : { opacity: 1, scale: 1, rotate: 0, x: 0 }
              }
              transition={
                isIdlePulse && !isOnFormView
                  ? { duration: 0.9, ease: 'easeInOut' }
                  : { type: 'spring', stiffness: 400, damping: 24 }
              }
              className="relative"
            >
              {/* Starburst notification badge remains visible right above-right of peeking head */}
              {renderStarburstBadge(
                'w-[26px] h-[26px]',
                isRight ? '-top-3 -left-2.5' : '-top-3 -right-2.5',
                'text-[10.5px]'
              )}

              <button
                type="button"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onClick={handleMascotClick}
                aria-label={`Buka ${insightReport.pageTitle} (${reminderCount} pengingat)`}
                title={`Ketuk Eling untuk buka ${insightReport.pageTitle}`}
                className="relative w-[54px] h-[54px] rounded-full bg-gradient-to-b from-[#FFF8E1] to-white border-[2.5px] border-white ring-[1.5px] ring-[#141418]/15 shadow-[0_8px_22px_rgba(20,20,24,0.2)] overflow-hidden flex items-end justify-center cursor-grab active:cursor-grabbing active:scale-95 transition-transform select-none touch-none"
              >
                <img
                  src={avatarMeta.headImage}
                  alt="Eling"
                  draggable={false}
                  className="w-[96%] h-[96%] object-contain object-bottom pointer-events-none select-none translate-y-[2px]"
                />
              </button>
            </motion.div>
          </motion.div>
        ) : (
          <motion.div
            key="eling-big-stage"
            ref={containerRef}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => setIsExpanded(false)}
            className="fixed inset-0 z-[85] bg-[#0b1220]/56 backdrop-blur-md flex flex-col justify-end overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Pengingat Eling"
          >
            {/* Floating X button top-right corner of screen */}
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.78 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.78 }}
              transition={{ type: 'spring', stiffness: 280, damping: 24 }}
              whileTap={{ scale: 0.9 }}
              onClick={(e) => {
                e.stopPropagation();
                setIsExpanded(false);
              }}
              aria-label="Tutup pengingat"
              className="fixed top-[calc(max(14px,env(safe-area-inset-top)))] right-4 z-[90] w-10 h-10 rounded-full bg-white/88 hover:bg-white text-[#141418] border border-white/60 shadow-[0_8px_24px_rgba(0,0,0,0.22)] backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-5 h-5 stroke-[2.3]" />
            </motion.button>

            {/* Unified stage: large full-body Eling at bottom-left + greeting cloud & frosted reminder card */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-[600px] mx-auto flex items-end gap-2 sm:gap-4 px-2.5 sm:px-5 pt-14 pb-[calc(max(16px,env(safe-area-inset-bottom))+10px)] ${
                isRight ? 'flex-row-reverse' : 'flex-row'
              }`}
            >
              {/* LEFT: Large full-body Eling rising smoothly with bottom-anchored spring + gentle wave */}
              <motion.div
                initial={{ y: 120, opacity: 0, scaleX: 0.88, scaleY: 0.82 }}
                animate={{ y: 0, opacity: 1, scaleX: 1, scaleY: 1 }}
                exit={{
                  y: 96,
                  opacity: 0,
                  scaleX: 0.88,
                  scaleY: 0.82,
                  transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
                }}
                transition={{
                  type: 'spring',
                  stiffness: 210,
                  damping: 20,
                  mass: 0.95,
                  opacity: { duration: 0.24, ease: 'easeOut' },
                }}
                style={{ transformOrigin: 'bottom center' }}
                className="relative shrink-0 flex flex-col items-center z-20 will-change-transform"
              >
                {/* Comic starburst badge clearly above & right of head */}
                {renderStarburstBadge(
                  'w-[40px] h-[40px] sm:w-[44px] sm:h-[44px]',
                  '-top-[26px] -right-[6px]',
                  'text-[14px] sm:text-[15px]'
                )}

                {/* Small eye-slash button neatly beside waist */}
                <button
                  type="button"
                  onClick={handleToggleQuickHide}
                  aria-label="Sembunyikan Eling"
                  title="Sembunyikan Eling sementara"
                  className={`pointer-events-auto absolute top-[57%] -translate-y-1/2 z-30 w-8 h-8 rounded-full bg-white/90 hover:bg-white border border-white/70 shadow-[0_6px_16px_rgba(0,0,0,0.22)] text-[#141418] flex items-center justify-center cursor-pointer active:scale-90 transition-all ${
                    isRight ? '-left-[14px]' : '-right-[14px]'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5 stroke-[2.2]" />
                </button>

                <button
                  type="button"
                  onClick={handleMascotClick}
                  aria-label={`Ketuk Eling untuk buka ${insightReport.pageTitle}`}
                  title={`Ketuk Eling untuk buka ${insightReport.pageTitle}`}
                  className="pointer-events-auto relative z-10 flex flex-col items-center cursor-pointer select-none bg-transparent border-0 p-0 focus:outline-none"
                >
                  <motion.img
                    src={avatarMeta.image}
                    alt="Eling"
                    draggable={false}
                    animate={{
                      y: [0, -6, 0, -4, 0],
                      rotate: [-1.4, 1.5, -0.8, 1.6, -1.4],
                    }}
                    transition={{
                      duration: 4.4,
                      repeat: Infinity,
                      ease: 'easeInOut',
                      delay: 0.16,
                    }}
                    style={{ transformOrigin: 'bottom center' }}
                    className="h-[52vh] min-h-[260px] max-h-[460px] sm:h-[55vh] sm:max-h-[520px] max-w-[38vw] sm:max-w-[240px] w-auto object-contain object-bottom drop-shadow-[0_14px_26px_rgba(0,0,0,0.42)] will-change-transform"
                  />
                </button>

                {/* Soft ground shadow right beneath shoes */}
                <motion.div
                  aria-hidden="true"
                  animate={{
                    scaleX: [1, 0.92, 0.99, 0.93, 1],
                    opacity: [0.42, 0.31, 0.4, 0.32, 0.42],
                  }}
                  transition={{
                    duration: 4.4,
                    repeat: Infinity,
                    ease: 'easeInOut',
                    delay: 0.16,
                  }}
                  className="w-[74px] sm:w-[98px] h-[10px] -mt-[5px] rounded-full pointer-events-none"
                  style={{
                    background:
                      'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.5) 0%, rgba(0, 0, 0, 0.16) 55%, rgba(0, 0, 0, 0) 80%)',
                  }}
                />
              </motion.div>

              {/* RIGHT: Small thin-bordered greeting cloud + frosted-glass reminder card */}
              <motion.div
                key="eling-comic-cloud"
                initial={{ opacity: 0, scale: 0.84, y: 24 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.82,
                  y: 20,
                  transition: { duration: 0.18, ease: [0.4, 0, 1, 1] },
                }}
                transition={{
                  type: 'spring',
                  stiffness: 240,
                  damping: 22,
                  mass: 0.88,
                  delay: 0.06,
                  opacity: { duration: 0.22, ease: 'easeOut', delay: 0.06 },
                }}
                style={{ transformOrigin: isRight ? 'right bottom' : 'left bottom' }}
                onTouchStart={(e) => {
                  swipeStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  if (swipeStartXRef.current === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
                  const dx = endX - swipeStartXRef.current;
                  swipeStartXRef.current = null;
                  if (dx < -35) goNext();
                  else if (dx > 35) goPrev();
                }}
                className="pointer-events-auto flex-1 min-w-0 flex flex-col gap-2.5 pb-2 will-change-transform"
              >
                {/* Small thin-bordered greeting cloud */}
                <div className="relative shrink-0 w-full max-w-[248px] sm:max-w-[280px] self-center">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 260 96"
                    preserveAspectRatio="none"
                    className={`absolute inset-0 w-full h-full overflow-visible pointer-events-none drop-shadow-[0_10px_22px_rgba(0,0,0,0.22)] ${
                      isRight ? '-scale-x-100' : ''
                    }`}
                  >
                    <path
                      vectorEffect="non-scaling-stroke"
                      d="M 38 14 C 58 0, 92 2, 118 10 C 148 -2, 188 0, 210 12 C 236 8, 256 22, 254 42 C 264 60, 252 80, 228 82 C 206 94, 168 94, 144 84 C 118 96, 78 94, 56 84 C 30 88, 12 76, 12 58 L -14 54 L 12 40 C 12 22, 22 12, 38 14 Z"
                      fill="#FFFDF6"
                      stroke="#141418"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <div className="relative z-10 px-6 py-4 text-center">
                    <p className="text-[12px] sm:text-[13px] font-extrabold text-[#141418] leading-snug">
                      {greeting} {teacherCall}
                    </p>
                    <p className="mt-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#00685f] leading-tight">
                      {reminderCount > 0 ? `${reminderCount} Pengingat Aktif` : 'Semua Aman Hari Ini'}
                    </p>
                  </div>
                </div>

                {/* Frosted-glass reminder card */}
                <div className="p-4 rounded-[22px] bg-white/86 backdrop-blur-md shadow-[0_10px_28px_rgba(11,18,32,0.2)] text-center space-y-3">
                  <p className="text-[12.5px] sm:text-[13px] text-[#141418] font-medium leading-relaxed">
                    {activeReminder ? activeReminder.message : encouragement}
                  </p>

                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    {activeReminder ? (
                      <button
                        type="button"
                        onClick={activeReminder.action}
                        className="h-9 px-4 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_4px_12px_rgba(255,194,36,0.42)] max-w-full"
                      >
                        <span className="truncate">{activeReminder.actionLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleMascotClick}
                        className="h-9 px-4 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_4px_12px_rgba(255,194,36,0.42)]"
                      >
                        <span>Lihat Insight Halaman</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                      </button>
                    )}
                  </div>

                  {reminderCount > 1 && (
                    <div className="pt-0.5 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={goPrev}
                        aria-label="Pengingat sebelumnya"
                        className="w-6 h-6 rounded-full bg-white/75 hover:bg-[#FFF3CC] text-[#52525B] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <div className="flex items-center gap-1.5" aria-label="Indikator pengingat">
                        {reminders.map((r, i) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setActiveIndex(i)}
                            aria-label={`Lihat pengingat ${i + 1}`}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              i === clampedIndex
                                ? 'w-4 bg-[#FFC224]'
                                : 'w-1.5 bg-[#141418]/20 hover:bg-[#141418]/40'
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={goNext}
                        aria-label="Pengingat berikutnya"
                        className="w-6 h-6 rounded-full bg-white/75 hover:bg-[#FFF3CC] text-[#52525B] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {renderInsightModal()}
    </>
  );
};

export default ElingMascotWidget;
