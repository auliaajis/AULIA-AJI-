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

  // Character idle/wave/still animation (completely calm on form views)
  const mascotAnimate = isOnFormView
    ? { rotate: 0, y: 0, scaleY: 1, scaleX: 1 }
    : isWaving
      ? {
          rotate: isRight ? [0, 5, -4, 3, -2, 0] : [0, -5, 4, -3, 2, 0],
          y: [0, -5, 0, -2, 0],
          scaleX: [1, 1.04, 1.02, 1],
          scaleY: [1, 1.04, 1.02, 1],
        }
      : isIdlePulse
        ? {
            rotate: isRight ? [0, 1.8, -1.4, 0] : [0, -1.8, 1.4, 0],
            y: [0, -2, 0],
            scaleY: [1, 0.96, 1.01, 1],
            scaleX: [1, 1.02, 0.99, 1],
          }
        : {
            rotate: 0,
            y: 0,
            scaleX: isExpanded ? 1.05 : 1,
            scaleY: isExpanded ? 1.05 : 1,
          };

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

  // Compact idle state (KEADAAN DIAM): peeking head button on the left/right edge right above navigation capsule
  if (!isExpanded) {
    return (
      <>
        <div
          ref={containerRef}
          className={`fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+64px)] md:bottom-4 z-[45] transition-opacity duration-200 ${
            isChatOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
          } ${isRight ? 'right-1.5 md:right-4' : `left-1.5 ${desktopLeftOffset}`}`}
          style={{
            transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.75, x: isRight ? 18 : -18 }}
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
        </div>

        {renderInsightModal()}
      </>
    );
  }

  // Expanded state (KEADAAN MUNCUL): ~35vh tall full-body Eling sliding in smoothly from left + wavy comic cloud bubble
  return (
    <>
      <motion.div
        key="eling-big-stage"
        ref={containerRef}
        initial={{ x: isRight ? 110 : -110, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: isRight ? 110 : -110, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 310, damping: 26, mass: 0.9 }}
        className={`fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+60px)] md:bottom-3 z-[45] flex items-end gap-0 max-w-[calc(100vw-8px)] pointer-events-none ${
          isRight ? 'right-1 md:right-4 flex-row-reverse' : `left-0.5 ${desktopLeftOffset} flex-row`
        }`}
        style={{
          transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
        }}
      >
        {/* Full-body standing 3D Eling (~35% screen height, never clipped) */}
        <div className="relative shrink-0 flex flex-col items-center pointer-events-none">
          {/* Red-orange comic starburst badge floating clearly ABOVE & RIGHT of head (no overlap with face/forehead/hair) */}
          {renderStarburstBadge(
            'w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]',
            '-top-[34px] -right-[16px]',
            'text-[15px] sm:text-[16px]'
          )}

          {/* Small circular eye-slash button beside Eling's WAIST (outside body, never covers bubble text) */}
          <button
            type="button"
            onClick={handleToggleQuickHide}
            aria-label="Sembunyikan Eling"
            title="Sembunyikan Eling sementara"
            className={`pointer-events-auto absolute top-[57%] -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-white/95 hover:bg-white border border-[#141418]/18 shadow-[0_3px_10px_rgba(20,20,24,0.16)] text-[#3F3F46] hover:text-[#141418] flex items-center justify-center cursor-pointer active:scale-90 transition-all ${
              isRight ? '-left-[26px]' : '-right-[26px]'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5 stroke-[2.2]" />
          </button>

          {/* Interactive standing full-body Korpri character (~35vh, unclipped) */}
          <motion.button
            type="button"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onClick={handleMascotClick}
            aria-label={`Ketuk Eling untuk buka ${insightReport.pageTitle}`}
            title={`Ketuk Eling untuk buka ${insightReport.pageTitle}`}
            animate={mascotAnimate}
            transition={{
              duration: isWaving ? 1.15 : isIdlePulse ? 1.05 : 0.28,
              ease: 'easeInOut',
            }}
            style={{ transformOrigin: 'bottom center' }}
            className="pointer-events-auto relative z-10 flex flex-col items-center cursor-pointer select-none touch-none bg-transparent border-0 p-0 focus:outline-none"
          >
            <img
              src={avatarMeta.image}
              alt="Eling"
              draggable={false}
              className="h-[34vh] min-h-[215px] max-h-[295px] w-auto object-contain pointer-events-none select-none drop-shadow-[0_8px_16px_rgba(20,20,24,0.2)]"
            />
          </motion.button>

          {/* Soft ground shadow right beneath Eling's shoes */}
          <div
            aria-hidden="true"
            className="w-[74px] sm:w-[88px] h-[10px] -mt-[5px] rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(20, 20, 24, 0.28) 0%, rgba(20, 20, 24, 0.08) 55%, rgba(20, 20, 24, 0) 80%)',
            }}
          />
        </div>

        {/* Comic Cloud Speech Bubble (scalloped cloud outline, dark comic stroke, tail pointing straight toward Eling's mouth) */}
        <AnimatePresence>
          <motion.div
            key="eling-comic-cloud"
            initial={{ opacity: 0, scale: 0.45, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.52, y: 8 }}
            transition={{ type: 'spring', stiffness: 390, damping: 20, mass: 0.8 }}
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
            className={`pointer-events-auto relative self-start mt-[14px] ${
              isRight ? 'mr-[14px]' : 'ml-[10px]'
            } w-[min(238px,calc(100vw-134px))] sm:w-[272px]`}
          >
            {/* Scalloped comic cloud SVG backdrop with dark ink stroke + tail pointing to Eling's mouth */}
            <svg
              aria-hidden="true"
              viewBox="0 0 300 200"
              preserveAspectRatio="none"
              className={`absolute inset-0 w-full h-full overflow-visible pointer-events-none drop-shadow-[0_10px_22px_rgba(20,20,24,0.18)] ${
                isRight ? '-scale-x-100' : ''
              }`}
            >
              <path
                d="M 48 16 C 68 -2, 108 0, 132 10 C 158 -3, 200 -2, 224 14 C 254 8, 286 22, 288 48 C 304 68, 304 102, 290 124 C 296 154, 272 178, 240 176 C 218 194, 178 194, 154 180 C 128 196, 86 194, 66 176 C 36 180, 16 164, 14 140 C -2 126, -2 102, 8 88 L -22 66 L 14 62 C 14 34, 28 14, 48 16 Z"
                fill="#FFFDF6"
                stroke="#141418"
                strokeWidth="3"
                strokeLinejoin="round"
              />
            </svg>

            {/* Inner content centered cleanly with equal left-right padding */}
            <div className="relative z-10 px-7 pt-6 pb-5 text-[#141418] text-center">
              {/* Subtle warm comic halftone accent dot glow */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-2 right-3 w-10 h-10 rounded-full bg-[#FFC224]/20 blur-md -z-10"
              />

              {/* Close X button (stays top-right corner, clear of centered text) */}
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                aria-label="Tutup pengingat"
                className="absolute top-2.5 right-3.5 w-6 h-6 rounded-full bg-white/85 hover:bg-[#FCEEC2] border border-[#141418]/12 text-[#52525B] hover:text-[#141418] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>

              {/* Friendly direct comic message (centered) */}
              <p className="text-[12px] sm:text-[13px] text-[#27272A] leading-[1.42] text-center">
                <strong className="font-extrabold text-[#141418]">
                  {greeting} {teacherCall},
                </strong>{' '}
                {activeReminder ? activeReminder.message : encouragement}
              </p>

              {/* Action yellow pill button (centered) */}
              <div className="mt-2.5 flex items-center justify-center gap-1.5 flex-wrap">
                {activeReminder ? (
                  <button
                    type="button"
                    onClick={activeReminder.action}
                    className="h-8 px-3.5 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 text-[11px] sm:text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_3px_10px_rgba(255,194,36,0.4)] max-w-full"
                  >
                    <span className="truncate">{activeReminder.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsExpanded(false);
                      setIsChatOpen(true);
                    }}
                    className="h-8 px-3.5 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 text-[11px] sm:text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_3px_10px_rgba(255,194,36,0.4)]"
                  >
                    <span>Ajak Eling Ngobrol</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                  </button>
                )}
              </div>

              {/* Dots + prev/next micro controls when multiple reminders */}
              {reminderCount > 1 && (
                <div className="mt-2 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Pengingat sebelumnya"
                    className="w-5 h-5 rounded-full hover:bg-[#FCEEC2] text-[#71717A] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex items-center gap-1" aria-label="Indikator pengingat">
                    {reminders.map((r, i) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setActiveIndex(i)}
                        aria-label={`Lihat pengingat ${i + 1}`}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          i === clampedIndex
                            ? 'w-3.5 bg-[#FFC224]'
                            : 'w-1.5 bg-[#141418]/20 hover:bg-[#141418]/40'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Pengingat berikutnya"
                    className="w-5 h-5 rounded-full hover:bg-[#FCEEC2] text-[#71717A] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </motion.div>

      {renderInsightModal()}
    </>
  );
};

export default ElingMascotWidget;
